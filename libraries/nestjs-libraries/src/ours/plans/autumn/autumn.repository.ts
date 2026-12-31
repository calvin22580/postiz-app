// OURS (2026-12-20): the local copy of each workspace's Autumn plan and the
// usage outbox (OURS_BILLING_MODE=autumn). Every query is scoped by
// organisation, except the sweeps, which pick up due rows of every workspace.
//
// A worker claims a row by pushing its nextAttemptAt to the end of a short
// lease. Only that worker, holding that exact lease, can then reschedule it,
// so a slow container can never cut short another container's claim.
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import dayjs from 'dayjs';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { AutumnPlanState } from './customers';
import { TRIAL_PLAN_KEY } from '../plans.config';
import { savedEnding } from './access';
import { EARLY_REMINDER_DAYS, monthAfter, onCalendar, REMINDER_DAYS, trialLength, trialReminders } from './agreement';
import { offerOf } from './offers';
import { selected } from './scheduler.api';

const MINUTE = 60_000;
// 1, 2, 4 … minutes, at most an hour apart
export const retryDelay = (attempts: number) => Math.min(2 ** Math.max(attempts - 1, 0), 60) * MINUTE;
// Autumn forgets an idempotency key after 24 hours: an older unsent count
// could be counted twice, so it waits for a person instead.
export const USAGE_WINDOW = 23 * 60 * MINUTE;
const LEASE = 2 * MINUTE;
// The daily check reads each ready workspace again this long after its last read.
export const RECHECK_AFTER = 24 * 60 * MINUTE;

// OURS (2026-12-21): when to read a workspace again: a day on, or a minute
// after its trial or paid period ends, if sooner. Those are the moments a
// plan changes by itself (a trial ends or is paid for, a cancelled plan
// stops, a renewal is paid or fails), so the copy the app's limits read
// (PlanService) is put right even if Autumn's webhook doesn't come.
export const nextCheck = (plan: AutumnPlanState, readAt: Date) => {
  const day = +readAt + RECHECK_AFTER;
  const ends = [plan.trialEndsAt, plan.periodEnd]
    // a read in the minute after an end still checks again just after it
    .filter((end): end is Date => !!end && +end + MINUTE > +readAt)
    .map((end) => +end + MINUTE);
  return new Date(Math.min(day, ...ends));
};

// OURS (2026-12-23): the payment to send a reminder for next, or null: the
// first one after a free trial, then the last one in each six months (ours/docs/
// autumn-billing.md, "Reminders"). from: reminderFrom. The six months begin the
// day after it, by the UK calendar, and the payment to remind about is the one
// whose next comes after they end. A trial carried over from before the move
// never charges.
// OURS (2026-12-24): also every payment for a year, and the first one after a
// move to another plan, which isn't what they paid last.
const sixMonthsOver = (from: Date) =>
  onCalendar(from, (day) => {
    const start = day.startOf('day').add(1, 'day');
    const end = start.add(6, 'month');
    // 30 August to the end of February, which has no 30th
    return end.date() === start.date() ? end : end.add(1, 'day');
  });
export const reminderPayment = (
  plan: Pick<PlanMoment, 'trialEndsAt' | 'periodEnd' | 'planId' | 'nextPlanId'> & { status: string },
  row?: { reminderFrom: Date | null; carriedTrialEndsAt: Date | null; planStartedAt: Date | null; refundAskedAt?: Date | null } | null
) => {
  // a plan set to end is "canceling" or "past_due", never one of these, and one
  // cancelled for a full refund may not say so yet
  if (!['trialing', 'active'].includes(plan.status) || row?.refundAskedAt) return null;
  const from = row?.reminderFrom;
  if (inTrialPeriod(plan)) return !row?.carriedTrialEndsAt && !(from && +from >= +plan.trialEndsAt!) ? plan.trialEndsAt : null;
  if (!plan.periodEnd || !from) return null;
  if (plan.nextPlanId || offerOf(plan.planId).interval === 'year') return from < plan.periodEnd ? plan.periodEnd : null;
  return monthAfter(plan.periodEnd, plan.trialEndsAt ?? row.planStartedAt ?? from) >= sixMonthsOver(from) ? plan.periodEnd : null;
};
// OURS (2026-12-25): the days we promised to remind them in (agreement.ts):
// nearer when the payment ends a free trial, by how long that trial is.
type Reminded = Pick<PlanMoment, 'trialEndsAt' | 'periodEnd'> & { startedAt?: Date | null; planStartedAt?: Date | null };
export const reminderDays = (plan: Reminded) => {
  const from = plan.startedAt ?? plan.planStartedAt;
  return inTrialPeriod(plan) ? trialReminders(from ? trialLength(from, plan.trialEndsAt!) : Infinity) : { early: EARLY_REMINDER_DAYS, last: REMINDER_DAYS };
};
// How long before the payment it is sent.
export const reminderLead = (plan: Reminded) => reminderDays(plan).last.sent * RECHECK_AFTER;
// OURS (2026-12-24): a payment that starts a year has an earlier reminder too
// (section 259 of the Act): how long before it, inside reminderDays().early, or
// null when that one has gone or there's only time for the other. For a move
// to paying by the year too, unless it was booked too late for one (planDays).
export const earlyReminder = (
  plan: Reminded & Pick<PlanMoment, 'planId' | 'nextPlanId'>,
  row: { earlyReminderFor?: Date | null } | null, payment: Date, now: Date
) => {
  if (offerOf(plan.nextPlanId ?? plan.planId).interval !== 'year' || +(row?.earlyReminderFor ?? 0) === +payment) return null;
  if (+payment - +now < reminderLead(plan) + RECHECK_AFTER) return null;
  return reminderDays(plan).early.sent * RECHECK_AFTER;
};
const REMINDER_RETRY = 30 * MINUTE;
const REFUND_RETRY = 5 * MINUTE;
// OURS (2026-12-23): the first payment of a plan, once it isn't in its trial
// and isn't unpaid. The day the trial ended, unless that payment took longer:
// one that first failed counts from when we saw it paid.
export const firstPaid = (
  plan: Pick<PlanMoment, 'status' | 'trialEndsAt' | 'periodEnd'>, readAt: Date, before?: { status: string } | null
) => {
  if (!['active', 'canceling'].includes(plan.status) || inTrialPeriod(plan)) return null;
  return plan.trialEndsAt && before?.status !== 'past_due' && +readAt - +plan.trialEndsAt < RECHECK_AFTER ? plan.trialEndsAt : readAt;
};
// OURS (2026-12-24): when the payment a full refund can be had for was made: a
// plan's first one, then each one that starts another year, from the day that
// year began, unless it took longer to go through. A move up keeps the year.
const PAID_LATE = 35 * RECHECK_AFTER;
// OURS (2026-12-26): the trial was over and read as paid, but Stripe takes the
// money up to an hour later, and only then did it fail. So the day kept is the
// trial's end: once it is paid, it counts from then. Only in the first month or
// year, and once: the day kept is a later one after that.
export const firstPaidLate = (
  plan: Pick<PlanMoment, 'status' | 'trialEndsAt' | 'periodEnd' | 'planId'>, readAt: Date,
  before: { status: string; paidFrom?: Date | null }
) => {
  const { trialEndsAt, periodEnd } = plan;
  if (before.status !== 'past_due' || !['active', 'canceling'].includes(plan.status) || !trialEndsAt || !periodEnd || +(before.paidFrom ?? 0) !== +trialEndsAt) return false;
  const first = dayjs.utc(trialEndsAt).add(1, offerOf(plan.planId).interval);
  return !inTrialPeriod(plan) && +periodEnd < +first + RECHECK_AFTER && +readAt - +trialEndsAt < PAID_LATE;
};
export const paidSince = (
  plan: Pick<PlanMoment, 'status' | 'startedAt' | 'trialEndsAt' | 'periodEnd' | 'planId'>, readAt: Date,
  before?: { status: string; paidFrom?: Date | null } | null
) => {
  const from = before?.paidFrom;
  if (!from) return firstPaid(plan, readAt, before);
  if (firstPaidLate(plan, readAt, before)) return readAt;
  if (!plan.periodEnd || !['active', 'canceling'].includes(plan.status) || inTrialPeriod(plan) || offerOf(plan.planId).interval !== 'year') return from;
  const began = dayjs.utc(plan.periodEnd).subtract(1, 'year').toDate();
  if (from >= began) {
    // renewed, seen as paid, and only then did the payment fail: from when it is
    // paid. Once, and only for the renewal, not for a later payment that failed.
    const first = plan.trialEndsAt ?? plan.startedAt;
    const renewal = !!first && +began - +first > RECHECK_AFTER;
    return renewal && before.status === 'past_due' && +from - +began < RECHECK_AFTER && +readAt - +began < PAID_LATE ? readAt : from;
  }
  return before.status !== 'past_due' && +readAt - +began < RECHECK_AFTER ? began : readAt;
};
type PlanRow = {
  planId?: string | null; nextPlanId?: string | null; nextStartsAt?: Date | null; movedAt?: Date | null; earlyReminderFor?: Date | null; paidPlanId?: string | null;
  status: string; trialEndsAt: Date | null; periodEnd: Date | null;
  planStartedAt: Date | null; reminderFrom: Date | null; reminderAt: Date | null; carriedTrialEndsAt: Date | null;
  paidFrom: Date | null; refundAskedAt: Date | null;
};
// What the row holds about the plan it last had. Autumn can briefly list no
// plan and then the same one again, so only another plan starts afresh.
export const samePlan = <Row extends Pick<PlanRow, 'planStartedAt'>>(plan: Pick<PlanMoment, 'startedAt'>, row: Row | null) =>
  row && (!plan.startedAt || !row.planStartedAt || +plan.startedAt === +row.planStartedAt) ? row : null;
// OURS (2026-12-24): the move they had booked, at its time, though Autumn listed
// no plan for a moment before it (stillBooked). Not one bought another time.
const cameAsBooked = (planId: string | null | undefined, startedAt: Date, row: Partial<PlanRow>) =>
  !!planId && !row.planId && planId === row.nextPlanId && !!row.nextStartsAt && Math.abs(+startedAt - +row.nextStartsAt) < 60 * MINUTE;
// OURS (2026-12-24): a business that moves to another of our plans carries on
// with us, but Autumn starts the new plan afresh. So it keeps the day it first
// started, and with it the free trial, the first payment and the reminders
// already sent. Not after a plan that was ending: that is a new start. Unless they
// had asked for a full refund: a move that was still being paid for then goes back
// too. A plan bought after that one had ended follows a row that says "none".
const carriedOn = <Plan extends PlanMoment>(plan: Plan, row: Partial<PlanRow> | null): Plan => {
  if (!plan.startedAt || !row?.planStartedAt || +plan.startedAt === +row.planStartedAt) return plan;
  const known = !!row.movedAt && +row.movedAt === +plan.startedAt;
  const moves = !!plan.planId && !!row.planId && plan.planId !== row.planId && row.status !== 'none' &&
    (!!row.refundAskedAt || !savedEnding(row as PlanRow & { ending: boolean }));
  return known || moves || cameAsBooked(plan.planId, plan.startedAt, row) ? { ...plan, startedAt: row.planStartedAt, movedAt: plan.startedAt } : plan;
};
// While Autumn lists no plan for a moment, the row keeps the move that was
// booked, to know it by when it comes.
const stillBooked = (plan: AutumnPlanState, row: PlanRow): AutumnPlanState =>
  plan.status === 'none' && row.nextPlanId && !row.refundAskedAt
    ? { ...plan, nextPlanId: row.nextPlanId, nextStartsAt: row.nextStartsAt ?? null } : plan;
// OURS (2026-12-23): Autumn may stop listing when a trial ended once it is
// over, or list no plan for a moment, so the plan keeps the end last read.
// Ended early by us in Stripe, it was over when we read that.
export const withTrialEnd = <Plan extends PlanMoment>(
  read: Plan, row: Partial<PlanRow> & Pick<PlanRow, 'planStartedAt' | 'trialEndsAt'> | null, readAt: Date
): Plan => {
  const plan = carriedOn(read, row);
  const trialEndsAt = plan.trialEndsAt ? null : samePlan(plan, row)?.trialEndsAt;
  if (!trialEndsAt) return plan;
  if (trialEndsAt <= readAt) return { ...plan, trialEndsAt };
  if (plan.status === 'none') return plan;
  return { ...plan, trialEndsAt: inTrialPeriod({ trialEndsAt, periodEnd: plan.periodEnd }) ? trialEndsAt : readAt };
};
// OURS (2026-12-24): the plan the period they are in was paid for in full. A
// move up in it pays only the difference, so this stays until the next period.
// Also while Autumn lists no plan for a moment, and when the same one is back
// in the period they moved up in.
const paidPlan = (plan: AutumnPlanState, row: PlanRow) => {
  const paid = row.paidPlanId ?? row.planId ?? null;
  if (!plan.planId) return paid;
  const samePeriod = row.planId
    ? plan.periodEnd && row.periodEnd && Math.abs(+plan.periodEnd - +row.periodEnd) < RECHECK_AFTER
    : plan.periodEnd && plan.movedAt && !cameAsBooked(plan.planId, plan.movedAt, row) &&
      plan.movedAt > dayjs.utc(plan.periodEnd).subtract(1, offerOf(plan.planId).interval).toDate();
  return samePlan(plan, row) && samePeriod ? paid ?? plan.planId : plan.planId;
};
const planDays = (plan: AutumnPlanState, row: PlanRow | null, readAt: Date) => {
  const same = samePlan(plan, row);
  const reminderFrom = same?.reminderFrom ??
    (plan.status === 'none' || inTrialPeriod(plan) ? null : plan.trialEndsAt ?? plan.startedAt ?? readAt);
  // OURS (2026-12-28): once they have ended it, no later read counts as a payment
  const paidFrom = same?.refundAskedAt ? same.paidFrom : paidSince(plan, readAt, same);
  const days = { reminderFrom, paidFrom, refundAskedAt: same?.refundAskedAt ?? null };
  const payment = reminderPayment(plan, {
    ...days, carriedTrialEndsAt: row?.carriedTrialEndsAt ?? null, planStartedAt: plan.startedAt ?? row?.planStartedAt ?? null,
  });
  // one waiting to be tried again keeps its turn (claimReminder), unless the
  // payment has moved
  const waiting = payment && row?.reminderAt && +(reminderPayment(row, row) ?? 0) === +payment ? row.reminderAt : null;
  // its time has come, but Autumn doesn't say yet whether it was taken
  if (!payment || payment <= readAt) return { ...days, reminderAt: waiting };
  const early = earlyReminder(plan, same, payment, readAt);
  const due = new Date(+payment - (early ?? reminderLead(plan)));
  // booked with less notice than that: the email that confirms it says the same
  if (plan.nextPlanId && plan.nextPlanId !== same?.nextPlanId && due <= readAt) {
    return early ? { ...days, earlyReminderFor: payment, reminderAt: new Date(+payment - reminderLead(plan)) } : { ...days, reminderFrom: payment, reminderAt: null };
  }
  // a booked change taken back: a payment for a year has its early one again
  const again = !!early && (plan.nextPlanId ?? null) !== (same?.nextPlanId ?? null);
  return { ...days, reminderAt: waiting && waiting > due && !again ? waiting : due };
};
// A reminder still waiting when its payment was taken: the same plan has moved
// on to a later period. Not one that ended, or whose payment failed or moved
// (to paying by the year too): customers.ts logs every try that fails, so those
// are seen there.
const missedReminder = (plan: AutumnPlanState, row: PlanRow, readAt: Date) => {
  const payment = row.reminderAt && samePlan(plan, row) && reminderPayment(row, row);
  return !!payment && payment <= readAt && ['active', 'canceling'].includes(plan.status) && !inTrialPeriod(plan) &&
    !!plan.periodEnd && plan.periodEnd > payment;
};
// OURS (2026-12-27): undoing scheduled posts in a free trial (giveBackUndone).
// A post this close to its time may already be on its way out.
const UNDO_MARGIN = 5 * 60_000;
// Autumn is only told while every try to send the row (USAGE_WINDOW) falls before
// the trial ends, so a paid month never has a trial's use taken away.
const TELL_BEFORE_END = 24 * 60 * 60_000;
// A use still unsent after this may never reach Autumn
const TELL_WAITING = 60 * 60_000;
const isUniqueClash = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// OURS (2026-12-21): the longest a plan change on the plan screen can hold
// off account closure: well past the few Autumn calls it makes (8 s each, or 25 s
// for one that may charge a card).
export const CHANGE_FENCE = 2 * 60_000;

// OURS (2026-12-22): a plan as notices.ts compares it, before and after a save
// paidFrom, refundAskedAt, carriedTrialEndsAt, paidPlanId, earlyReminderFor, trialPostsPerChannel: only what the row said before
// OURS (2026-12-24): planId: which of our plans, nextPlanId: a move that is booked
export type PlanMoment = Pick<AutumnPlanState, 'status' | 'ending' | 'startedAt' | 'movedAt' | 'trialEndsAt' | 'periodEnd'> &
  { planId?: string | null; nextPlanId?: string | null; nextStartsAt?: Date | null; paidFrom?: Date | null; refundAskedAt?: Date | null; carriedTrialEndsAt?: Date | null;
    paidPlanId?: string | null; earlyReminderFor?: Date | null; trialPostsPerChannel?: number | null };

// OURS (2026-12-23): a plan the owner hasn't been told about. Told by when it
// started, because Autumn can briefly list no plan and then the same one again.
export const isNewPlan = (before: PlanMoment, plan: PlanMoment) =>
  plan.status !== 'none' &&
  (before.startedAt && plan.startedAt ? +plan.startedAt > +before.startedAt : before.status === 'none');

// OURS (2026-12-24): the same business, now on another of our plans. Also when
// Autumn listed none just before a move that was booked (cameAsBooked).
export const movedPlan = (before: PlanMoment, plan: PlanMoment) =>
  !!plan.planId && (before.planId ? before.planId !== plan.planId : !!plan.movedAt && before.nextPlanId === plan.planId);

// Still in its free trial's period: the first paid one ends weeks later. The
// status alone can't say, because a trial past its end reads as "active"
// before Stripe has moved it on.
export const inTrialPeriod = (plan: Pick<PlanMoment, 'trialEndsAt' | 'periodEnd'>) =>
  !!plan.trialEndsAt && (!plan.periodEnd || +plan.periodEnd < +plan.trialEndsAt + RECHECK_AFTER);

export type Claim = { attempts: number; lease: Date; carriedTrialEndsAt?: Date };

// OURS (2026-12-21): what a workspace from before the move brings to Autumn
// (step 8). Its free trial: when it ends (or null when it never started one,
// so it can still start Standard's). undefined: not a plain free trial (a paid
// plan, a hosted pilot, any trace of a payment provider, a closed workspace
// or one being closed), so it is left for a person.
type Legacy = {
  plan: string; trialEndsAt: Date | null; paymentProvider: string; hostedScope: string | null; closedAt: Date | null;
  externalId: string | null; billingRevision: number; closingBy: string | null;
} | null;
export const carriedTrial = (legacy: Legacy): Date | null | undefined => {
  if (!legacy) return null;
  if (
    legacy.plan !== TRIAL_PLAN_KEY || legacy.paymentProvider !== 'none' || legacy.externalId ||
    legacy.billingRevision !== 0 || legacy.hostedScope || legacy.closedAt || legacy.closingBy
  ) {
    return undefined;
  }
  // OURS (2026-12-22): a trial with no end date on record was still running,
  // so it isn't one that never started: a person decides
  return legacy.trialEndsAt ?? undefined;
};
const legacySelect = {
  plan: true, trialEndsAt: true, paymentProvider: true, hostedScope: true, closedAt: true,
  externalId: true, billingRevision: true, closingBy: true,
} as const;

@Injectable()
export class AutumnRepository {
  private readonly logger = new Logger('AutumnRepository');

  constructor(
    private customers: PrismaRepository<'oursAutumnCustomer'>,
    private outbox: PrismaRepository<'oursUsageOutbox' | 'post' | 'oursPostSend'>,
    private organisations: PrismaRepository<'organization'>,
    private reviews: PrismaRepository<'oursBillingReview'>,
    // OURS (2026-12-21): plans from before the move, read for the import
    private plans: PrismaRepository<'oursPlanSubscription'>
  ) {}

  // A full refund or a dispute (open or lost) still open for review: the
  // plan was set to end because of it, so it can't simply be kept
  // (autumn/reversals.ts). A won dispute closes its entry, so the plan can
  // be kept again.
  // since: only what was noted after that, so an earlier plan's doesn't count.
  // OURS (2026-12-24): nor does the refund of a payment they asked back on an
  // earlier plan, when Stripe tells us late, after this one started.
  // OURS (2026-12-27): whenever: count what was noted before it too, because a
  // dispute on an earlier plan's payment ends this plan as well. Only the refund
  // of a payment they asked back on an earlier plan doesn't count.
  // OURS (2026-12-28): a date: also one that was only closed after it, like a dispute
  // we won since: if the renewal was stopped then, it wasn't the owner who did.
  async reversalHold(organizationId: string, since?: Date | null, whenever: boolean | Date = false) {
    const { oursBillingReview } = this.reviews.model;
    const earlier = since ? await oursBillingReview.findMany({
      where: { organizationId, paymentProvider: 'autumn', kind: 'refund-asked', invoiceId: { not: null }, createdAt: { lt: since } },
      select: { invoiceId: true },
    }) : [];
    const count = await oursBillingReview.count({
      where: {
        organizationId, paymentProvider: 'autumn',
        ...(whenever instanceof Date ? { AND: [{ OR: [{ resolvedAt: null }, { resolvedAt: { gte: whenever } }] }] } : { resolvedAt: null }),
        kind: { in: ['refund', 'dispute'] }, ...(since && !whenever && { createdAt: { gte: since } }),
        // a refund that names no payment still counts
        ...(earlier.length && {
          OR: [{ kind: 'dispute' }, { invoiceId: null }, { invoiceId: { notIn: earlier.map((e) => e.invoiceId!) } }],
        }),
      },
    });
    return count > 0;
  }

  // OURS (2026-12-28): the invoices support was asked to refund when they cancelled.
  async askedBack(organizationId: string, askedAt: Date) {
    const rows = await this.reviews.model.oursBillingReview.findMany({
      where: { organizationId, paymentProvider: 'autumn', kind: 'refund-asked', createdAt: { gte: new Date(+askedAt - 5 * MINUTE) } },
      select: { invoiceId: true },
    });
    return rows.map((row) => row.invoiceId);
  }

  // OURS (2026-12-28): the app's own notes about a plan they have cancelled for good,
  // kept with support's entries but closed from the start, so nobody is emailed about
  // them. In the database, so a restart doesn't lose them.
  private async keepNote(organizationId: string, kind: string, notes: { reference: string; invoiceId?: string; createdAt?: Date }[]) {
    await this.reviews.model.oursBillingReview.createMany({
      data: notes.map((note) => ({
        ...note, organizationId, paymentProvider: 'autumn', externalId: organizationId, kind, reason: 'app-note', resolvedAt: new Date(), resolution: 'noted',
      })),
      skipDuplicates: true,
    });
  }

  // The invoices that were still unpaid once they had cancelled: one paid later goes back.
  async noteUnpaid(organizationId: string, invoiceIds: string[]) {
    if (invoiceIds.length) await this.keepNote(organizationId, 'still-unpaid', invoiceIds.map((id) => ({ reference: id, invoiceId: id })));
  }

  async notedUnpaid(organizationId: string) {
    const rows = await this.reviews.model.oursBillingReview.findMany({
      where: { organizationId, paymentProvider: 'autumn', kind: 'still-unpaid' }, select: { invoiceId: true },
    });
    return rows.map((row) => row.invoiceId);
  }

  // The owner is still to hear how it ended. cancelledAt: when they cancelled.
  async noteToTell(organizationId: string, askedAt: Date, cancelledAt: Date) {
    await this.keepNote(organizationId, 'to-tell', [{ reference: `tell_${organizationId}_${+askedAt}`, createdAt: cancelledAt }]);
  }

  // When they cancelled, for the one request that is to tell them now. Null for any other.
  async claimToTell(organizationId: string, askedAt: Date) {
    const { oursBillingReview } = this.reviews.model;
    const about = { organizationId, paymentProvider: 'autumn', kind: 'to-tell', reference: `tell_${organizationId}_${+askedAt}`, resolution: 'noted' };
    const note = await oursBillingReview.findFirst({ where: about, select: { createdAt: true } });
    if (!note) return null;
    const { count } = await oursBillingReview.updateMany({ where: about, data: { resolution: 'told' } });
    return count === 1 ? note.createdAt : null;
  }

  // OURS (2026-12-24): invoices we know were refunded in full, so a later full
  // refund never counts them again. Autumn goes on listing them as paid.
  async refundedInvoices(organizationId: string) {
    const rows = await this.reviews.model.oursBillingReview.findMany({
      where: { organizationId, paymentProvider: 'autumn', kind: 'refund', invoiceId: { not: null } }, select: { invoiceId: true },
    });
    return rows.map((row) => row.invoiceId);
  }

  // A workspace with no row yet (made before the move, or by an owner
  // invite), the first time it is used in autumn mode: a pending row that
  // carries its free trial over (carriedTrial). Null when it is left for a
  // person, who sees it in importReport. Never changes an existing row.
  async importLegacy(organizationId: string) {
    // the scheduler sandbox workspace keeps its own Autumn setup
    if (selected(organizationId)) return null;
    const carried = await this.carried(organizationId);
    if (carried === undefined) return null;
    try {
      await this.customers.model.oursAutumnCustomer.create({
        data: { organizationId, carriedTrialEndsAt: carried }, select: { id: true },
      });
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
    }
    return this.find(organizationId);
  }

  private async carried(organizationId: string) {
    return carriedTrial(await this.plans.model.oursPlanSubscription.findUnique({ where: { organizationId }, select: legacySelect }));
  }

  // OURS (2026-12-23): whether importLegacy would bring the workspace over,
  // without doing it (PlanService.features).
  async importable(organizationId: string) {
    return !selected(organizationId) && (await this.carried(organizationId)) !== undefined;
  }

  // The dry run of the import: workspaces from before the move with no
  // Autumn row yet, by what the import will do. Ids only for those left for
  // a person. Workspaces that never opened a plan can start the free trial,
  // and closed ones are never brought in, so neither is counted. Reads at
  // most `take` workspaces and says when there were more.
  async importReport(now = new Date(), take = 5000) {
    const legacy = await this.plans.model.oursPlanSubscription.findMany({
      where: { closedAt: null }, select: { organizationId: true, ...legacySelect }, orderBy: { startedAt: 'asc' },
      take: take + 1,
    });
    const copies = await this.customers.model.oursAutumnCustomer.findMany({
      where: { organizationId: { in: legacy.slice(0, take).map((row) => row.organizationId) } },
      select: { organizationId: true },
    });
    const imported = new Set(copies.map((c) => c.organizationId));
    const report = { inTrial: 0, trialOver: 0, forAPerson: [] as string[], more: legacy.length > take };
    for (const row of legacy.slice(0, take)) {
      if (imported.has(row.organizationId) || selected(row.organizationId)) continue;
      const carried = carriedTrial(row);
      if (carried === undefined) report.forAPerson.push(row.organizationId);
      else if (carried && +carried <= +now) report.trialOver++;
      else report.inTrial++;
    }
    return report;
  }

  find(organizationId: string) {
    return this.customers.model.oursAutumnCustomer.findUnique({ where: { organizationId } });
  }

  // OURS (2026-12-21): account closure (ours/erasure/account.deletion.ts),
  // from the plan row it keeps: 'closed' once the business went with its
  // owner's account, 'closing' while a closure attempt holds it, or null.
  async closure(organizationId: string, now = new Date()) {
    const row = await this.plans.model.oursPlanSubscription.findUnique({
      where: { organizationId }, select: { closedAt: true, closingBy: true, closingUntil: true },
    });
    if (row?.closedAt) return 'closed' as const;
    if (row?.closingBy && (!row.closingUntil || +row.closingUntil > +now)) return 'closing' as const;
    return null;
  }

  // While the plan screen starts or keeps a plan (AutumnSubscription.fenced):
  // account closure refuses this business until it is let go of or lapses
  // (CHANGE_FENCE). Null when another change holds it, or there's no ready
  // customer.
  async fenceChange(organizationId: string, now = new Date()) {
    const until = new Date(+now + CHANGE_FENCE);
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'ready', OR: [{ changingUntil: null }, { changingUntil: { lte: now } }] },
      data: { changingUntil: until },
    });
    return count === 1 ? until : null;
  }

  async clearChange(organizationId: string, until: Date) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, changingUntil: until }, data: { changingUntil: null },
    });
  }

  // A pending row of a business that closed before it reached Autumn: out of
  // the sweep for good ('closed' is neither pending nor ready).
  async setAsideClosed(organizationId: string) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending' }, data: { state: 'closed' },
    });
  }

  async duePending(now = new Date(), take = 20) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: { state: 'pending', nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, works on a pending customer at a time.
  async claimPending(organizationId: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending', nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.find(organizationId);
    return row ? { attempts: row.attempts, lease, ...(row.carriedTrialEndsAt && { carriedTrialEndsAt: row.carriedTrialEndsAt }) } : null;
  }

  async retryPending(organizationId: string, claim: Claim, now = new Date()) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending', nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // OURS (2026-12-22): whether the free trial of this sign-up address is
  // still this workspace's to start: nobody else holds it, and the workspace
  // didn't bring a trial from before the move. Changes nothing.
  async trialOpen(organizationId: string, fingerprint: string) {
    const row = await this.find(organizationId);
    if (!row || row.carriedTrialEndsAt || (row.trialFingerprint && row.trialFingerprint !== fingerprint)) return false;
    const holder = await this.customers.model.oursAutumnCustomer.findUnique({
      where: { trialFingerprint: fingerprint }, select: { organizationId: true },
    });
    return !holder || holder.organizationId === organizationId;
  }

  // OURS (2026-12-23): the country chosen when Standard is started
  async saveCountry(organizationId: string, country: string) {
    await this.customers.model.oursAutumnCustomer.updateMany({ where: { organizationId }, data: { country } });
  }

  // OURS (2026-12-27): the limit on posts the owner was shown when they started
  // their free trial (offers.ts)
  async saveTrialPosts(organizationId: string, trialPostsPerChannel: number) {
    await this.customers.model.oursAutumnCustomer.updateMany({ where: { organizationId }, data: { trialPostsPerChannel } });
  }

  // Marks this workspace as the one that has the free trial for this sign-up
  // address. False when another workspace already has it.
  async claimTrial(organizationId: string, fingerprint: string) {
    const row = await this.find(organizationId);
    if (row?.trialFingerprint === fingerprint) return true;
    if (!row || row.trialFingerprint) return false;
    try {
      const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
        where: { organizationId, trialFingerprint: null }, data: { trialFingerprint: fingerprint },
      });
      return count === 1;
    } catch (e) {
      if (isUniqueClash(e)) return false;
      throw e;
    }
  }

  // readAt: when Autumn was read. The plan screen, a webhook and the daily
  // check can read Autumn at the same moment, so an older read never
  // replaces a newer one, whichever is saved last.
  // OURS (2026-12-22): returns what a ready row said before when this save
  // changed its status or took it past its trial's period, so the change is
  // told once (notices.ts), else null. Each write replaces exactly the row
  // just read: if another save got in first, it reads again.
  // OURS (2026-12-28): unsettled: what they owe or are owed couldn't be looked up (customers.ts, settle).
  async save(organizationId: string, read: AutumnPlanState, readAt = new Date(), unsettled = false): Promise<PlanMoment | null> {
    const copy = (plan: AutumnPlanState) => ({
      state: 'ready', planId: plan.planId, status: plan.status, ending: plan.ending, trialEndsAt: plan.trialEndsAt,
      periodEnd: plan.periodEnd, currency: plan.currency, balances: plan.balances, syncedAt: readAt,
      attempts: 0, nextAttemptAt: nextCheck(plan, readAt), nextPlanId: plan.nextPlanId ?? null, nextStartsAt: plan.nextStartsAt ?? null,
      ...(plan.startedAt && { planStartedAt: plan.startedAt, movedAt: plan.movedAt ?? null }),
    });
    for (let tries = 0; tries < 5; tries++) {
      const row = await this.find(organizationId);
      if (!row) {
        try {
          await this.customers.model.oursAutumnCustomer.create({
            data: { organizationId, ...copy(read), ...planDays(read, null, readAt), paidPlanId: read.planId }, select: { id: true },
          });
          return null;
        } catch (e) {
          if (!isUniqueClash(e)) throw e;
          continue; // made a moment ago
        }
      }
      // a row set aside for a closed business stays aside
      if (row.state === 'closed' || (row.syncedAt && row.syncedAt > readAt)) return null;
      // two reads at the same moment: the one with the later plan is the newer
      if (+(row.syncedAt ?? 0) === +readAt && read.startedAt && row.planStartedAt && row.planStartedAt > read.startedAt) return null;
      const plan = stillBooked(withTrialEnd(read, row, readAt), row);
      const days = planDays(plan, row, readAt);
      const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
        where: {
          organizationId, state: row.state, status: row.status, ending: row.ending, syncedAt: row.syncedAt,
          planStartedAt: row.planStartedAt, trialEndsAt: row.trialEndsAt, periodEnd: row.periodEnd,
          reminderFrom: row.reminderFrom, reminderAt: row.reminderAt, paidFrom: row.paidFrom, refundAskedAt: row.refundAskedAt,
          earlyReminderFor: row.earlyReminderFor,
        },
        data: {
          ...copy(plan), ...days, paidPlanId: paidPlan(plan, row),
          // cancelled on Stripe's page while unpaid: it may still have to be ended (customers.ts, keep), at once if we hadn't seen it
          ...(plan.status === 'past_due' && plan.ending && {
            nextAttemptAt: new Date(Math.min(+nextCheck(plan, readAt), +readAt + (samePlan(plan, row) ? 60 * MINUTE : REFUND_RETRY))),
          }),
          // a renewal still to be stopped, or a payment still to be voided (customers.ts, keep): tried again soon, then less often, at most an hour apart
          ...(days.refundAskedAt && plan.status !== 'none' && (!plan.ending || plan.status === 'past_due' || unsettled) && {
            nextAttemptAt: new Date(+readAt + Math.min(Math.max(+readAt - +days.refundAskedAt, REFUND_RETRY), 60 * MINUTE)),
          }),
        },
      });
      if (!count) continue;
      if (missedReminder(plan, row, readAt)) this.reminderMissed(organizationId);
      const before = {
        status: row.status, ending: savedEnding(row), startedAt: row.planStartedAt, trialEndsAt: row.trialEndsAt, periodEnd: row.periodEnd,
        paidFrom: row.paidFrom, refundAskedAt: row.refundAskedAt, carriedTrialEndsAt: row.carriedTrialEndsAt,
        planId: row.planId, movedAt: row.movedAt, nextPlanId: row.nextPlanId, nextStartsAt: row.nextStartsAt,
        paidPlanId: row.paidPlanId, earlyReminderFor: row.earlyReminderFor, trialPostsPerChannel: row.trialPostsPerChannel,
      } as PlanMoment;
      const moved = before.status !== plan.status || before.ending !== plan.ending || (before.status !== 'none' && inTrialPeriod(before) && !inTrialPeriod(plan)) ||
        isNewPlan(before, plan) || movedPlan(before, plan) || (plan.nextPlanId ?? null) !== (before.nextPlanId ?? null) ||
        (!!days.paidFrom && +days.paidFrom !== +(row.paidFrom ?? 0));
      return row.state === 'ready' && moved ? before : null;
    }
    // Only if other saves got in first every time: theirs are as fresh, and
    // the daily check reads the plan again.
    return null;
  }

  // OURS (2026-12-23): the owner cancelled for a full refund of the payment
  // made then. True for the one request that counts.
  // OURS (2026-12-28): or ended a plan whose payment didn't go through, so nothing
  // goes back. lastPaid: when they last did pay, or null (owesRefund). startedAt: the
  // plan's, in case it was never saved, so it is never taken for the next one's.
  async askRefund(organizationId: string, paidFrom: Date | null, askedAt: Date, lastPaid = paidFrom, startedAt?: Date | null) {
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'ready', paidFrom, refundAskedAt: null },
      // checked again soon, in case the renewal can't be stopped now
      data: { refundAskedAt: askedAt, paidFrom: lastPaid, ...(startedAt && { planStartedAt: startedAt }), nextAttemptAt: new Date(+askedAt + REFUND_RETRY) },
    });
    return count === 1;
  }

  // OURS (2026-12-28): that payment went through after all, as they ended the plan
  // or since, so it goes back like any other. True for the one request that counts.
  async paidAfterAll(organizationId: string, askedAt: Date, paidFrom: Date | null) {
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, refundAskedAt: askedAt, paidFrom }, data: { paidFrom: askedAt },
    });
    return count === 1;
  }

  // Said once, by the save that drops it. go-live.md says what to do.
  private reminderMissed(organizationId: string) {
    this.logger.warn(`Autumn notices: the payment reminder for ${organizationId} never went out, and the payment has been taken.`);
  }

  // OURS (2026-12-23): reminders before a payment, soonest due first
  async dueReminders(now = new Date(), take = 10) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: { state: 'ready', reminderAt: { lte: now } }, orderBy: { reminderAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // True for the one worker that may send it now. It is due again in half an
  // hour, or sooner when the payment is near, unless it is marked as sent, so one
  // that fails never holds up the others. Once the payment's time has passed
  // nothing is sent: it stays due only so the plan is read again (save).
  async claimReminder(organizationId: string, now = new Date()) {
    const row = await this.find(organizationId);
    if (row?.state !== 'ready' || !row.reminderAt || row.reminderAt > now) return false;
    const payment = reminderPayment(row, row);
    // half the time left, but longer than a send can take (notices.ts, deliver)
    const wait = payment && payment > now ? Math.min(REMINDER_RETRY, Math.max(Math.ceil((+payment - +now) / 2), MINUTE)) : REMINDER_RETRY;
    const again = payment ? new Date(+now + wait) : null;
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'ready', reminderAt: row.reminderAt }, data: { reminderAt: again },
    });
    return count === 1;
  }

  // Sent: the next one is counted from this payment. Not if another plan has
  // started since the row was read, or the payment has moved to another day.
  async markReminded(organizationId: string, payment: Date, reminderFrom: Date | null) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, reminderFrom, OR: [{ trialEndsAt: payment }, { periodEnd: payment }] }, data: { reminderFrom: payment, reminderAt: null },
    });
  }

  // OURS (2026-12-24): the earlier of a yearly payment's two: the other is next.
  async markEarlyReminded(organizationId: string, payment: Date, reminderFrom: Date | null, lead: number) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, reminderFrom, OR: [{ trialEndsAt: payment }, { periodEnd: payment }] },
      data: { earlyReminderFor: payment, reminderAt: new Date(+payment - lead) },
    });
  }

  // The daily check, which catches anything a webhook missed: ready
  // workspaces that are due (a save sets `nextAttemptAt` to nextCheck, a
  // failed check a little later), soonest due first, so one that keeps
  // failing goes behind the others.
  private staleWhere(now: Date): Prisma.OursAutumnCustomerWhereInput {
    return { state: 'ready', nextAttemptAt: { lte: now } };
  }

  async staleReady(now = new Date(), take = 10) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: this.staleWhere(now), orderBy: { nextAttemptAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, checks a workspace at a time.
  async claimStale(organizationId: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, ...this.staleWhere(now) },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.find(organizationId);
    return row ? { attempts: row.attempts, lease } : null;
  }

  // A failed check waits 1, 2, 4 … minutes, at most an hour, so a workspace
  // that can't be read never holds up the others.
  async retryStale(organizationId: string, claim: Claim, now = new Date()) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'ready', nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // The business name and the owner's email address: what the privacy
  // policy says Autumn receives. Never a deleted or unactivated owner. The id
  // is for our own use (ours/first-week) and stays here.
  // OURS (2026-12-28): whether they are in any other business as well
  async inOtherBusiness(userId: string, organizationId: string) {
    return (await this.organisations.model.organization.count({
      where: { id: { not: organizationId }, deletedAt: null, users: { some: { userId, disabled: false } } },
    })) > 0;
  }

  async owner(organizationId: string) {
    const org = await this.organisations.model.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: {
        name: true,
        users: {
          where: { role: Role.SUPERADMIN, disabled: false, user: { deletedAt: null, activated: true } },
          orderBy: { createdAt: 'asc' }, take: 1,
          select: { user: { select: { id: true, email: true } } },
        },
      },
    });
    const user = org?.users[0]?.user;
    return org && user?.email ? { id: user.id, name: org.name, email: user.email } : null;
  }

  // Usage is written with the work it counts, in the same transaction.
  async recordUsage(tx: Prisma.TransactionClient, usage: {
    organizationId: string; featureId: string; value: number; idempotencyKey: string; postId?: string;
  }) {
    await tx.oursUsageOutbox.create({ data: usage, select: { id: true } });
  }

  // OURS (2026-12-27): everything recorded for Autumn since then, sent or not.
  // Our copy of Autumn's own count is only as new as the last time it was read.
  async usedSince(organizationId: string, featureId: string, since: Date | null, tx?: Prisma.TransactionClient) {
    const { _sum } = await (tx ?? this.outbox.model).oursUsageOutbox.aggregate({
      where: { organizationId, featureId, ...(since && { createdAt: { gte: since } }) }, _sum: { value: true },
    });
    return _sum.value ?? 0;
  }

  // OURS (2026-12-27): gives back the place of each of these posts that was
  // removed well before its time. Read from the posts themselves, so a wrong id
  // gives nothing back. Nor does one that was ever sent, started or failed: a
  // failed post may be on the platform, and scheduling it again was free.
  // trial: when it started and ends. A use taken away is one more row, with a key
  // of the use's own, so it is taken away once.
  async giveBackUndone(organizationId: string, featureId: string, postIds: string[], trial: { since: Date | null; endsAt: Date }, now = new Date()) {
    const removed = await this.outbox.model.post.findMany({
      where: {
        id: { in: postIds }, organizationId, parentPostId: null, state: 'QUEUE', deletedAt: { not: null },
        publishedAt: null, releaseId: null, error: null, errors: { none: {} },
      },
      select: { id: true, publishDate: true, deletedAt: true },
    });
    const early = removed.filter((post) => +post.publishDate - +post.deletedAt! > UNDO_MARGIN).map((post) => post.id);
    if (!early.length) return 0;
    const sends = await this.outbox.model.oursPostSend.findMany({ where: { organizationId, rootId: { in: early } }, select: { rootId: true } });
    const started = new Set(sends.map((send) => send.rootId));
    const uses = await this.outbox.model.oursUsageOutbox.findMany({
      where: {
        organizationId, featureId, value: 1, postId: { in: early.filter((id) => !started.has(id)) },
        ...(trial.since && { createdAt: { gte: trial.since } }),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, postId: true, sentAt: true, createdAt: true },
    });
    // the last one, for a post that has used more than one
    const last = new Map(uses.map((use) => [use.postId, use]));
    // When Autumn isn't told, its own count stays high; the trial's limit
    // doesn't read it.
    const tell = (use: { sentAt: Date | null; createdAt: Date }) =>
      +trial.endsAt - +now > TELL_BEFORE_END && (!!use.sentAt || +now - +use.createdAt < TELL_WAITING);
    const { count } = await this.outbox.model.oursUsageOutbox.createMany({
      data: [...last.values()].map((use) => ({
        organizationId, featureId, value: -1, idempotencyKey: `undo:${use.id}`, postId: use.postId, sentAt: tell(use) ? null : now,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  private dueWhere(now: Date): Prisma.OursUsageOutboxWhereInput {
    return { sentAt: null, nextAttemptAt: { lte: now }, createdAt: { gt: new Date(+now - USAGE_WINDOW) } };
  }

  // Unsent usage of workspaces whose Autumn customer exists. Workspaces that
  // aren't ready yet are left out before the limit, so they can't hold up
  // everyone else's counts.
  async dueUsage(now = new Date(), take = 100) {
    const waiting = await this.outbox.model.oursUsageOutbox.groupBy({
      by: ['organizationId'], where: this.dueWhere(now),
    });
    if (!waiting.length) return [];
    const ready = await this.customers.model.oursAutumnCustomer.findMany({
      where: { organizationId: { in: waiting.map((w) => w.organizationId) }, state: 'ready' },
      select: { organizationId: true },
    });
    if (!ready.length) return [];
    return this.outbox.model.oursUsageOutbox.findMany({
      where: { ...this.dueWhere(now), organizationId: { in: ready.map((r) => r.organizationId) } },
      orderBy: { createdAt: 'asc' }, take,
    });
  }

  async claimUsage(id: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, ...this.dueWhere(now) },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.outbox.model.oursUsageOutbox.findUnique({ where: { id }, select: { attempts: true } });
    return row ? { attempts: row.attempts, lease } : null;
  }

  async usageSent(id: string, now = new Date()) {
    await this.outbox.model.oursUsageOutbox.updateMany({ where: { id, sentAt: null }, data: { sentAt: now } });
  }

  async retryUsage(id: string, claim: Claim, now = new Date()) {
    await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, sentAt: null, nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // Unsent counts too old to send safely: a person settles them.
  stuckUsage(now = new Date()) {
    return this.outbox.model.oursUsageOutbox.count({
      where: { sentAt: null, createdAt: { lte: new Date(+now - USAGE_WINDOW) } },
    });
  }
}
