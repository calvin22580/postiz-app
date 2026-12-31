// OURS (2026-12-20): each workspace's Autumn customer and the local copy of
// its plan (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md).
//
// A new workspace gets a "pending" row in the transaction that creates it.
// The sweep (every minute, in any container) then creates the Autumn
// customer and saves the plan locally. A sweep that fails is tried again
// later, so sign-up never waits for Autumn. The free trial starts on the plan
// screen, once the owner has given a card (subscription.ts, 22/12/2026).
import { createHmac } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { owesRefund, settledPlan } from './access';
import { autumnMode } from '../plans.config';
import { autumn, AUTUMN_PROVIDER, AutumnBillingCustomer, AutumnCustomer, AutumnUnavailable, STANDARD_PLAN_ID } from './client';
import { findOffer, isOurPlan, offerOf } from './offers';
import { AutumnRepository, samePlan, withTrialEnd } from './autumn.repository';
import { AutumnNotices, FailedPayment } from './notices';
import { AutumnOutbox } from './outbox';
import { AdResultsService } from '../../ad-results/ad.results.service';
import { REFUND_CHASE_DAYS, refundEnds } from './agreement';
import { PlanService } from '../plan.service';

dayjs.extend(utc);

export type AutumnPlanState = {
  planId: string | null;
  status: 'none' | 'trialing' | 'active' | 'past_due' | 'canceling';
  // cancelled, so it ends with its period: always when "canceling", and when
  // an unpaid plan was cancelled too, which "past_due" alone doesn't say
  ending: boolean;
  // OURS (2026-12-28): when that was asked for, as Stripe has it
  cancelledAt?: Date | null;
  startedAt: Date | null;
  // OURS (2026-12-24): when Autumn started the plan they have since moved to.
  // startedAt then stays the day they first started (autumn.repository.ts, carriedOn)
  movedAt?: Date | null;
  trialEndsAt: Date | null;
  periodEnd: Date | null;
  // OURS (2026-12-24): the plan they move to when the period ends, or null
  nextPlanId: string | null;
  nextStartsAt: Date | null;
  currency: string | null;
  balances: Record<string, { granted: number; remaining: number; resetsAt: number | null }>;
};

// OURS (2026-12-27): how long the free trials from before the move to Autumn
// were. It never changes, whatever a new one's length is.
const CARRIED_TRIAL_DAYS = 14;

const date = (ms: number | null | undefined) => (ms == null ? null : new Date(ms));

// One free trial per person, by the address they signed up with: the most we
// know about the business at sign-up. Plus-tags and Gmail's dots are ignored,
// so they can't be used to start a second trial. Autumn gets only a keyed
// hash, which can't be turned back into the address without our secret.
export function trialFingerprint(email: string, secret = process.env.JWT_SECRET?.trim()) {
  if (!secret) throw new AutumnUnavailable();
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  const host = domain === 'googlemail.com' ? 'gmail.com' : domain;
  let name = local.split('+')[0];
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return 'kt1_' + createHmac('sha256', secret).update('autumn-trial:' + name + '@' + host).digest('hex');
}

type Invoice = AutumnBillingCustomer['invoices'][number];
// Our invoices since this plan started, oldest first. Not one from a plan they had before.
const ofPlan = (invoices: Invoice[], startedAt: Date | null | undefined, statuses: string[]) => invoices
  .filter((i) => i.plan_ids.some(isOurPlan) && statuses.includes(i.status) && i.total > 0 && i.created_at >= +(startedAt ?? 0) - 5 * MINUTE)
  .sort((a, b) => a.created_at - b.created_at);
// Those Stripe could still take, or that could still be paid.
const unpaid = (invoices: Invoice[], plan: Pick<AutumnPlanState, 'startedAt'>) => ofPlan(invoices, plan.startedAt, ['open', 'uncollectible']);

// From when an invoice is for the year that ends at periodEnd. The one that began
// paying by the year can be older: if the card was declined it is only paid later, on
// Stripe's page, and the year starts then. paid: oldest first.
export const yearStart = (periodEnd: Date, paid: Invoice[]) => {
  const from = dayjs.utc(periodEnd).subtract(1, 'year').subtract(1, 'hour');
  const byYear = (i?: Invoice) => !!i?.plan_ids.some((id) => isOurPlan(id) && findOffer(id)?.interval === 'year');
  const began = paid.filter((i, n) => byYear(i) && !byYear(paid[n - 1])).pop()?.created_at;
  return began && began >= +from.subtract(1, 'month') ? Math.min(began, +from) : +from;
};

// What has been paid of what a full refund would cover: a plan's first payment and
// any after it, or for a plan paid by the year, only the year it is in.
const startPaid = (
  plan: Pick<AutumnPlanState, 'planId' | 'startedAt' | 'periodEnd'>, row: { planStartedAt: Date | null } | null, invoices: Invoice[]
) => {
  const yearly = offerOf(plan.planId).interval === 'year';
  const { periodEnd } = plan;
  const paid = ofPlan(invoices, plan.startedAt ?? row?.planStartedAt, ['paid']);
  if (!yearly || !periodEnd) return paid;
  // an unpaid plan can still list the period before the one it is in
  const from = yearStart(periodEnd > new Date() ? periodEnd : dayjs.utc(periodEnd).add(1, 'year').toDate(), paid);
  return paid.filter((i) => i.created_at >= from && i.plan_ids.some((id) => isOurPlan(id) && findOffer(id)?.interval === 'year'));
};

// OURS (2026-12-28): the payment that didn't go through is one a full refund would
// cover: a plan's first, or one that starts a year. So cancelling ends the plan
// at once and nothing is owed. Not a later month's: that one can still be taken.
export const unpaidStart = (
  plan: Pick<AutumnPlanState, 'planId' | 'status' | 'startedAt' | 'periodEnd'>, row: { planStartedAt: Date | null } | null, invoices: Invoice[]
) => plan.status === 'past_due' && !startPaid(plan, row, invoices).length;

// What the workspace's Autumn customer says about its plan. scheduled: a move
// to another of our plans that hasn't happened yet.
const ourPlans = (customer: AutumnCustomer, status: 'active' | 'scheduled' = 'active') => customer.subscriptions.filter((s) =>
  isOurPlan(s.plan_id) && s.status === status && !s.add_on && (s.scope ?? 'customer') === 'customer');

export function planState(customer: AutumnCustomer, now = Date.now()): AutumnPlanState {
  const subs = ourPlans(customer);
  const booked = ourPlans(customer, 'scheduled');
  // Two would be a billing mistake to look at, never something to guess. One
  // due now with none running is the moment of a move: it is read again.
  const moving = !subs.length && booked.some((s) => Math.abs(s.started_at - now) < 60 * 60_000);
  if (subs.length > 1 || booked.length > 1 || moving) throw new AutumnUnavailable();
  const sub = subs[0];
  const next = sub && booked[0];
  // a plan they are moving from is marked as cancelled too, but the business
  // carries on paying, so it isn't ending
  const ending = sub?.canceled_at != null && !next;
  const balances: AutumnPlanState['balances'] = {};
  for (const b of Object.values(customer.balances)) {
    balances[b.feature_id] = { granted: b.granted, remaining: b.remaining, resetsAt: b.next_reset_at ?? null };
  }
  // Unpaid and cancelling matter more than "in trial", so they come first.
  const status: AutumnPlanState['status'] = !sub ? 'none'
    : sub.past_due ? 'past_due'
    : ending ? 'canceling'
    : sub.trial_ends_at != null && sub.trial_ends_at > now ? 'trialing'
    : 'active';
  return {
    planId: sub?.plan_id ?? null, status, ending, cancelledAt: ending ? date(sub?.canceled_at) : null, startedAt: date(sub?.started_at), trialEndsAt: date(sub?.trial_ends_at),
    periodEnd: date(sub?.current_period_end), nextPlanId: next?.plan_id ?? null, nextStartsAt: date(next?.started_at), currency: customer.currency ?? null, balances,
  };
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const entryOf = (organizationId: string, invoice?: Invoice) => ({
  orgId: organizationId, externalId: organizationId, invoiceId: invoice?.stripe_id,
  amount: invoice && Math.round(invoice.total * 100), currency: invoice?.currency.toLowerCase(),
});

@Injectable()
export class AutumnCustomers implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('AutumnCustomers');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  // OURS (2026-12-28): whose unpaid payment is being settled right now (settle)
  private readonly settling = new Map<string, Promise<void>>();

  constructor(
    private repository: AutumnRepository, private outbox: AutumnOutbox, private notices: AutumnNotices, private plans: PlanService,
    private adResults: AdResultsService
  ) {}

  onApplicationBootstrap() {
    if (!autumnMode()) return;
    this.timer = setInterval(() => void this.sweep(), MINUTE);
    this.timer.unref();
    void this.reportImport();
  }

  // OURS (2026-12-21): the import's dry run (step 8), once at start-up:
  // workspaces from before the move are brought in the first time they're
  // used, so this only says what is still to come. Never throws.
  async reportImport() {
    try {
      const { inTrial, trialOver, forAPerson, more } = await this.repository.importReport();
      this.logger.log(
        `Autumn import still to come: ${inTrial} in a free trial (days left carried over), ${trialOver} with the trial over (no plan). ` +
        `Left for a person: ${forAPerson.length ? forAPerson.join(', ') : 'none'}.` +
        (more ? ' Only the first 5,000 workspaces were read.' : '')
      );
    } catch {
      this.logger.warn('Autumn import: the report could not be read.');
    }
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // Never throws. One sweep at a time in this process. Each step reads the
  // clock afresh, because a sweep can take longer than a claim lasts.
  sweep(): Promise<void> {
    if (!this.running) {
      this.running = this.run().finally(() => (this.running = undefined));
    }
    return this.running;
  }

  private async run() {
    try {
      for (const organizationId of await this.repository.duePending()) {
        await this.create(organizationId);
      }
    } catch {
      this.logger.warn('Autumn customers: the sweep stopped early; it runs again in a minute.');
    }
    await this.outbox.flush();
    await this.recheck();
    await this.remind();
    // OURS (2026-12-23): a person sends each refund, so support hears again
    try {
      await this.plans.remindLateRefunds(AUTUMN_PROVIDER, new Date(Date.now() - REFUND_CHASE_DAYS * 24 * 60 * 60_000));
    } catch {
      this.logger.warn('Autumn customers: late refunds could not be checked; it is tried again in a minute.');
    }
    try {
      await this.plans.closeRefunded(AUTUMN_PROVIDER);
    } catch {
      this.logger.warn('Autumn customers: finished refunds could not be closed; it is tried again in a minute.');
    }
  }

  // OURS (2026-12-23): emails a reminder before a payment, when one is due.
  // The plan is read again first, so nobody who has just cancelled gets one.
  private async remind() {
    try {
      for (const organizationId of await this.repository.dueReminders(new Date())) {
        if (!(await this.repository.claimReminder(organizationId, new Date()))) continue;
        try {
          await this.sync(organizationId);
          await this.notices.remind(organizationId);
        } catch {
          this.logger.warn(`Autumn customers: the payment reminder for ${organizationId} could not be sent yet; it will be tried again.`);
          // as the daily check: an outage doesn't hold up the sweep
          return;
        }
      }
    } catch {
      this.logger.warn('Autumn customers: the payment reminders stopped early; they carry on in a minute.');
    }
  }

  // The daily check: a few workspaces a minute that are due (a day after the
  // last read, or a minute after a trial or paid period ends) are read
  // again, so a missed webhook is put right within a day. A failed
  // read waits longer each time and ends this minute's batch, so an outage
  // doesn't hold up the sweep.
  private async recheck() {
    try {
      for (const organizationId of await this.repository.staleReady(new Date())) {
        const claim = await this.repository.claimStale(organizationId, new Date());
        if (!claim) continue;
        try {
          await this.sync(organizationId);
        } catch {
          this.logger.warn('Autumn customers: one plan could not be checked; it will be tried again.');
          await this.repository.retryStale(organizationId, claim, new Date()).catch(() => undefined);
          return;
        }
      }
    } catch {
      this.logger.warn('Autumn customers: the daily check stopped early; it carries on in a minute.');
    }
  }

  // Creates the Autumn customer of a pending workspace, with no plan yet.
  // True once saved. A workspace from before the move keeps the days its
  // trial had left, and one whose trial is over gets none; either way its
  // sign-up address then counts as having had the trial.
  async create(organizationId: string) {
    const claim = await this.repository.claimPending(organizationId, new Date());
    if (!claim) return false;
    try {
      // OURS (2026-12-21): account closure (step 8). Nothing is sent to
      // Autumn for a business being closed (tried again later, in case the
      // closure stops) or closed (set aside for good)
      const closure = await this.repository.closure(organizationId);
      if (closure === 'closed') {
        await this.repository.setAsideClosed(organizationId);
        return false;
      }
      if (closure === 'closing') throw new Error('Being closed');
      const owner = await this.repository.owner(organizationId);
      if (!owner) throw new Error('No owner yet');
      const fingerprint = trialFingerprint(owner.email);
      let readAt = new Date();
      let customer = await autumn.getOrCreateCustomer({
        customerId: organizationId, name: owner.name, email: owner.email, fingerprint,
      });
      // Autumn records the fingerprint but still gave a second trial when
      // tested on 20/12/2026, so the one-trial rule is kept here: no trial
      // of ours in Autumn for this fingerprint, and this workspace holds the
      // fingerprint in our database (unique, so two at once can't both).
      await this.tellTwoPlans(organizationId, customer);
      const hasPlan = planState(customer).planId !== null;
      const trialUsed = customer.trials_used.some((t) => isOurPlan(t.plan_id));
      // a carried trial only checks this workspace's own trial in Autumn
      const ownTrialUsed = customer.trials_used.some(
        (t) => isOurPlan(t.plan_id) && t.customer_id === organizationId);
      // OURS (2026-12-25): it keeps the length it was given, not Standard's 7 days
      const daysLeft = claim.carriedTrialEndsAt
        ? Math.min(Math.ceil((+claim.carriedTrialEndsAt - Date.now()) / DAY), CARRIED_TRIAL_DAYS) : undefined;
      // A trial carried over was already given before the move, so it is
      // kept even when the same address had another; the address is still
      // recorded where it can be, so no new workspace gets a fresh one.
      // the closure may have begun while Autumn was asked
      const closing = await this.repository.closure(organizationId);
      if (closing === 'closed') {
        await this.repository.setAsideClosed(organizationId);
        return false;
      }
      if (closing === 'closing') throw new Error('Being closed');
      if (daysLeft !== undefined && !hasPlan && !trialUsed) await this.repository.claimTrial(organizationId, fingerprint);
      const startTrial = daysLeft !== undefined && !hasPlan && !ownTrialUsed && daysLeft > 0;
      if (startTrial) {
        const { payment_url } = await autumn.carryTrial(organizationId, STANDARD_PLAN_ID, daysLeft);
        // A carried trial needs no card: a payment page is a mistake.
        if (payment_url) throw new Error('The free trial asked for payment');
        readAt = new Date();
        customer = await autumn.getCustomer(organizationId);
      }
      // Here a workspace has a free trial or no plan. Anything else (a plan
      // that started without a trial, also on a retry) stays pending and is
      // logged, never saved as "ready".
      const plan = planState(customer);
      if (plan.status !== 'trialing' && (startTrial || plan.status !== 'none')) throw new Error('Not a free trial');
      await this.repository.save(organizationId, plan, readAt);
      return true;
    } catch {
      this.logger.warn('Autumn customers: one could not be created yet; it will be tried again.');
      await this.repository.retryPending(organizationId, claim, new Date()).catch(() => undefined);
      return false;
    }
  }

  // OURS (2026-12-23): two of our plans would both be charged, and planState
  // refuses to guess between them, so support hears, once for each new one.
  private async tellTwoPlans(organizationId: string, customer: AutumnCustomer) {
    const plans = ourPlans(customer);
    if (plans.length < 2) return;
    await this.plans.noteReview(AUTUMN_PROVIDER, {
      orgId: organizationId, externalId: organizationId, kind: 'two-plans', advice: 'two-plans', reason: 'standard-twice',
      reference: `two_${organizationId}_${Math.max(...plans.map((p) => p.started_at))}`,
    });
  }

  // Reads the plan from Autumn into the local copy (the plan screen, the
  // nightly check and Autumn's webhooks use this). Throws AutumnUnavailable.
  async sync(organizationId: string) {
    const readAt = new Date();
    const customer = await autumn.getCustomer(organizationId);
    await this.tellTwoPlans(organizationId, customer);
    const read = planState(customer, +readAt);
    const row = await this.repository.find(organizationId);
    let plan = settledPlan(row, withTrialEnd(read, row, readAt), readAt);
    // OURS (2026-12-21): a payment page opened before the business closed
    // can still be paid; a person checks (ours/docs/autumn-billing.md), and
    // support hears, once for each plan.
    // OURS (2026-12-22): a trial started that way would charge the card at
    // its end, so it is set to end without charging (this moves no money).
    // Before saving, and a failure is thrown: the webhook or the check that
    // asked then tries again soon.
    if (['trialing', 'active', 'past_due'].includes(plan.status) && (await this.repository.closure(organizationId)) === 'closed') {
      this.logger.warn(`Autumn customers: closed business ${organizationId} has a plan (${plan.status}); a person should check it.`);
      if (plan.status === 'trialing') {
        await autumn.stop(organizationId, plan);
        plan = { ...plan, status: 'canceling', ending: true, nextPlanId: null, nextStartsAt: null };
      } else if (!plan.ending) {
        await this.plans.noteReview(AUTUMN_PROVIDER, {
          orgId: organizationId, externalId: organizationId, kind: 'closed-account', advice: 'closed-account', reason: 'paid-after-closing',
          reference: `closed_${organizationId}_${+(plan.startedAt ?? 0)}`,
        });
      }
    }
    return this.keep(organizationId, plan, readAt, row);
  }

  // OURS (2026-12-22): saves the plan to the local copy and, when that
  // changes its status, tells the business (notices.ts).
  // Returns the plan as it now is. row: as read just before.
  async keep(
    organizationId: string, plan: AutumnPlanState, readAt: Date,
    row: { status: string; planId: string | null; periodEnd: Date | null; refundAskedAt: Date | null; planStartedAt: Date | null; paidFrom: Date | null; trialEndsAt: Date | null } | null
  ) {
    // OURS (2026-12-28): bought and cancelled on Stripe's page before we had seen it.
    // Saved first, so it is the plan the row is about, and then ended below
    // (unless a newer read has been saved: null). Otherwise it is told as any other
    let unseen = plan.status === 'past_due' && plan.ending && row && !samePlan(plan, row) ? await this.repository.save(organizationId, plan, readAt) : null;
    if (unseen) row = await this.repository.find(organizationId);
    // OURS (2026-12-28): cancelled on Stripe's page while its first payment, or
    // one for a year, hadn't gone through. Not when a refund or dispute stopped
    // the renewal, also one closed since then (reversals.ts)
    if (plan.status === 'past_due' && plan.ending && row && !row.refundAskedAt && samePlan(plan, row)) {
      const customer = await autumn.billingCustomer(organizationId);
      if (unpaidStart(plan, row, customer.invoices) && !(await this.repository.reversalHold(organizationId, plan.startedAt ?? row.planStartedAt, plan.cancelledAt ?? true))) {
        // ended, now or by another read a moment ago: they are told that instead
        if ((await this.endUnpaid(organizationId, plan, readAt, row, customer, plan.cancelledAt)) || (await this.repository.find(organizationId))?.refundAskedAt) unseen = null;
      }
    }
    // OURS (2026-12-23): cancelled for a full refund while Autumn couldn't be
    // reached. A person ends the plan too, so a failure waits for the next read.
    if (row?.refundAskedAt && samePlan(plan, row) && plan.status !== 'none' && !plan.ending) {
      try {
        await autumn.stop(organizationId, plan);
        plan = { ...plan, status: plan.status === 'past_due' ? 'past_due' : 'canceling', ending: true, nextPlanId: null, nextStartsAt: null };
      } catch {
        this.logger.warn(`Autumn customers: ${organizationId} cancelled for a refund, but its plan still renews; it will be tried again.`);
      }
    }
    // OURS (2026-12-28): their plan is over, so what is still unpaid is voided, and
    // what was paid since goes back, also once the plan reads as paid again, and a
    // last time when a person has ended it
    let unsettled = false;
    const gone = plan.status === 'none';
    // the read that finds the plan gone is the last to look, and may know more than one
    // that is still at it. So it waits, and then looks itself if that is still to do
    while (gone && this.settling.has(organizationId)) await this.settling.get(organizationId);
    const asked = row?.refundAskedAt;
    let before: Awaited<ReturnType<AutumnRepository['save']>>;
    if (gone && row) {
      // saved as gone before anybody else looks, so nobody looks again once they can buy
      // another. After a failure it isn't saved, and is read as new again
      before = await this.alone(organizationId, async () => {
        // as it is now: another read may have seen to it since row was read
        const held = await this.repository.find(organizationId);
        if (held?.refundAskedAt && held.status !== 'none') {
          const over = { ...plan, planId: held.planId, startedAt: held.planStartedAt, periodEnd: held.periodEnd };
          await this.settle(organizationId, over, { ...held, refundAskedAt: held.refundAskedAt });
        }
        return this.repository.save(organizationId, plan, readAt);
      });
    } else {
      if (row && asked && samePlan(plan, row)) {
        const saved = { ...row, refundAskedAt: asked };
        // another request may be doing it: how that went is looked at again soon
        unsettled = this.settling.has(organizationId) || await this.alone(organizationId, () => this.settle(organizationId, plan, saved)).catch((e) => {
          // the plan is still saved, and this is tried again soon
          if (!(e instanceof AutumnUnavailable)) throw e;
          return true;
        });
      }
      before = await (unsettled ? this.repository.save(organizationId, plan, readAt, true) : this.repository.save(organizationId, plan, readAt));
    }
    before ??= unseen;
    if (before) await this.notices.changed(organizationId, before, plan, readAt, () => this.failed(organizationId));
    // OURS (2026-12-28): an advert led to it (ours/ad-results). Never throws.
    if (before) await this.adResults.planChanged(organizationId, before, plan, readAt);
    return plan;
  }

  // OURS (2026-12-28): what the email about a failed payment says of it (notices.ts).
  // The plan and its row are read again, so it is told as it is now.
  private async failed(organizationId: string): Promise<FailedPayment> {
    const readAt = new Date();
    const customer = await autumn.billingCustomer(organizationId);
    const row = await this.repository.find(organizationId);
    const plan = withTrialEnd(planState(customer, +readAt), row, readAt);
    // OURS (2026-12-30): Autumn can list no plan for a moment, so what became of the payment isn't known
    if (plan.status === 'none' && !row?.refundAskedAt) return null;
    // paid or cancelled since
    if (plan.status !== 'past_due' || plan.ending || row?.refundAskedAt) return { minor: null, endsNow: false, settled: true };
    // more than one: they are told of none in particular. Not a move that was declined
    const [one, another] = unpaid(customer.invoices, plan).filter((i) => i.plan_ids.includes(plan.planId!));
    return {
      minor: one && !another ? Math.round(one.total * 100) : null, currency: one?.currency, endsNow: unpaidStart(plan, row, customer.invoices),
    };
  }

  // OURS (2026-12-28): ends a plan whose payment didn't go through (unpaidStart).
  // The unpaid invoices are voided, so nothing can be taken any more, and it
  // counts as over from now. A person then ends it in Stripe, because Autumn
  // would work out a refund if it ended it. Support is told first, as for a refund.
  // One that was paid at that moment is refunded in full like any other (settle).
  // cancelledAt: when they did, if not just now. True for the one request that counts.
  async endUnpaid(
    organizationId: string, plan: AutumnPlanState, askedAt: Date,
    row: { status: string; planStartedAt: Date | null; paidFrom: Date | null; trialEndsAt: Date | null }, customer: AutumnBillingCustomer,
    cancelledAt?: Date | null
  ) {
    // another request, or Autumn's notice, may have just done it
    if ((await this.repository.find(organizationId))?.refundAskedAt) return false;
    const offer = offerOf(plan.planId);
    const invoices = unpaid(customer.invoices, plan);
    // the same for two requests at once, but not for a later one after a payment was seen: that one is new to support
    const reference = (invoice?: Invoice) =>
      `unpaid_${organizationId}_${invoice?.stripe_id ?? +(plan.startedAt ?? askedAt)}${row.paidFrom ? `_${+row.paidFrom}` : ''}`;
    for (const invoice of invoices.length ? invoices : [undefined]) {
      await this.plans.noteReview(AUTUMN_PROVIDER, {
        ...entryOf(organizationId, invoice), kind: 'cancelled-unpaid', reason: 'nothing-paid', advice: 'cancelled-unpaid', reference: reference(invoice),
      });
    }
    // read as paid before it failed: back to the payment before that, if any
    const first = plan.trialEndsAt ?? row.trialEndsAt ?? plan.startedAt ?? row.planStartedAt;
    const lastPaid = !row.paidFrom || refundEnds(row.paidFrom) < askedAt ? row.paidFrom
      : offer.interval === 'year' && first && +row.paidFrom - +first > DAY ? dayjs.utc(row.paidFrom).subtract(1, 'year').toDate() : null;
    // OURS (2026-12-30): not when another read has just saved it as gone: they were told then that it ended (notices.ts, changed)
    if (row.status === 'none' || (await this.repository.find(organizationId))?.status !== 'none') await this.repository.noteToTell(organizationId, askedAt, cancelledAt ?? askedAt);
    if (!(await this.repository.askRefund(organizationId, row.paidFrom, askedAt, lastPaid, plan.startedAt))) {
      // it was paid a moment ago, so the plan carries on: nothing for a person to end
      if (!(await this.repository.find(organizationId))?.refundAskedAt) {
        for (const invoice of invoices.length ? invoices : [undefined]) {
          await this.plans.resolveReview(AUTUMN_PROVIDER, organizationId, 'cancelled-unpaid', reference(invoice), 'nothing-paid', 'not-cancelled');
        }
      }
      return false;
    }
    // a read that began before this was saved doesn't know about it, and may be saving
    // the plan as gone. So this waits, and then looks itself: what is done stays done
    while (this.settling.has(organizationId)) await this.settling.get(organizationId);
    await this.alone(organizationId, async () => {
      // OURS (2026-12-30): once saved as gone nobody looks again, so it is looked at as it is now, for the last time.
      // Only at what they owed when they cancelled: what came after it is for a plan they have bought since
      const read = (await this.repository.find(organizationId))?.status === 'none' ? await autumn.billingCustomer(organizationId).catch(() => null) : null;
      const gone = read && !ourPlans(read).length;
      return this.settle(organizationId, gone ? { ...plan, status: 'none' } : plan, { ...row, refundAskedAt: askedAt, paidFrom: lastPaid },
        gone ? { ...read, invoices: read.invoices.filter((i: Invoice) => i.created_at < +askedAt || customer.invoices.some((c) => c.stripe_id === i.stripe_id)) } : customer);
    });
    // a failure waits for the next read (keep)
    if (!plan.ending) await autumn.stop(organizationId, plan).catch(() => undefined);
    return true;
  }

  // One request at a time settles a business's cancelled plan. Only when nobody is (settling).
  private async alone<T>(organizationId: string, work: () => Promise<T>) {
    const working = work();
    this.settling.set(organizationId, working.then(() => undefined, () => undefined));
    try {
      return await working;
    } finally {
      this.settling.delete(organizationId);
    }
  }

  // OURS (2026-12-28): what is left of a plan they have cancelled for good. Voids what
  // is still unpaid, and asks support to refund what was paid after they cancelled.
  // When nothing was owed, they are told once how it ended: that it goes back, or
  // that nothing was taken. Not before that is known: one that can't be voided or
  // looked up just now is tried again at the next read (keep).
  // customer: as read before they cancelled, by the request that did.
  // True while one of them can still be paid.
  private async settle(
    organizationId: string, plan: AutumnPlanState, row: { refundAskedAt: Date; planStartedAt: Date | null; paidFrom: Date | null }, customer?: AutumnBillingCustomer
  ): Promise<boolean> {
    const read = customer ?? (await autumn.billingCustomer(organizationId));
    // Autumn didn't list the plan for a moment, or lists another: it is read as new again
    if (plan.status === 'none' && ourPlans(read).length) throw new AutumnUnavailable();
    const { invoices } = read;
    const open = unpaid(invoices, plan);
    await this.noteUnpaid(organizationId, { startedAt: plan.startedAt ?? row.planStartedAt }, invoices);
    const left = await this.voidUnpaid(organizationId, { invoices }, plan);
    const now = invoices.map((i) => left.find((l) => l.stripe_id === i.stripe_id) ?? i);
    const payable = left.filter((i) => i.status !== 'paid');
    // the plan has gone, so it isn't read again: a person sees to one that can still be paid
    for (const invoice of plan.status === 'none' ? payable : []) {
      await this.plans.noteReview(AUTUMN_PROVIDER, {
        ...entryOf(organizationId, invoice), kind: 'cancelled-unpaid', reason: 'still-unpaid', advice: 'cancelled-unpaid',
        reference: `open_${organizationId}_${invoice.stripe_id}`,
      });
    }
    if (owesRefund(row)) {
      // only what was paid after that: subscription.ts asked for the rest, and one
      // it left out wasn't in those 14 days
      const noted = await this.repository.notedUnpaid(organizationId);
      const since = ofPlan(now, plan.startedAt ?? row.planStartedAt, ['paid'])
        .filter((i) => i.created_at >= +row.refundAskedAt || noted.includes(i.stripe_id));
      await this.askBack(organizationId, row.refundAskedAt, since);
      return !!payable.length;
    }
    const paid = startPaid(plan, row, now);
    if (paid.length) {
      await this.askBack(organizationId, row.refundAskedAt, paid);
      if (!(await this.repository.paidAfterAll(organizationId, row.refundAskedAt, row.paidFrom))) return !!payable.length;
      // only this request gets here, so they are told even when the note can't be read
      const cancelledAt = (await this.repository.claimToTell(organizationId, row.refundAskedAt).catch(() => null)) ?? row.refundAskedAt;
      await this.notices.refundAsked(organizationId, cancelledAt, (paid[0].currency || plan.currency || 'gbp').toUpperCase(), offerOf(plan.planId),
        paid.reduce((sum, i) => sum + Math.round(i.total * 100), 0));
      return !!payable.length;
    }
    // an unpaid plan with no unpaid invoice may have been paid a moment ago, so it is read again first
    if (left.length || (!open.length && customer && plan.status !== 'none')) return !!payable.length;
    const cancelledAt = await this.repository.claimToTell(organizationId, row.refundAskedAt);
    if (cancelledAt) await this.notices.endedUnpaid(organizationId, cancelledAt, offerOf(plan.planId));
    return false;
  }

  // Keeps which invoices of this plan were still unpaid once they had cancelled
  // (settle), also when they are paid before the next read. subscription.ts, refund too.
  async noteUnpaid(organizationId: string, plan: Pick<AutumnPlanState, 'startedAt'>, invoices: Invoice[]) {
    await this.repository.noteUnpaid(organizationId, ofPlan(invoices, plan.startedAt, ['draft', 'open', 'uncollectible']).map((i) => i.stripe_id));
  }

  // Asks support to refund these in full, once for each, unless that is done.
  private async askBack(organizationId: string, askedAt: Date, invoices: Invoice[]) {
    if (!invoices.length) return;
    const known = [...(await this.repository.askedBack(organizationId, askedAt)), ...(await this.repository.refundedInvoices(organizationId))];
    for (const invoice of invoices.filter((i) => !known.includes(i.stripe_id))) {
      await this.plans.noteReview(AUTUMN_PROVIDER, {
        ...entryOf(organizationId, invoice), kind: 'refund-asked', reason: 'within-14-days', advice: 'refund-in-full',
        reference: `asked_${organizationId}_${+askedAt}_${invoice.stripe_id}`,
      });
    }
  }

  // Voids what is unpaid. Returns the invoices that aren't void after that, as
  // they are now: paid a moment ago, or Autumn couldn't say. Never throws.
  private async voidUnpaid(organizationId: string, { invoices }: Pick<AutumnBillingCustomer, 'invoices'>, plan: AutumnPlanState) {
    const left: Invoice[] = [];
    for (const invoice of unpaid(invoices, plan)) {
      await (invoice.id ? autumn.voidInvoice(invoice.id) : Promise.reject(new AutumnUnavailable())).catch(() => left.push(invoice));
    }
    if (!left.length) return left;
    const now = await autumn.billingCustomer(organizationId).catch(() => null);
    const still = left.map((l) => now?.invoices.find((i: Invoice) => i.stripe_id === l.stripe_id) ?? l).filter((i) => i.status !== 'void');
    if (still.length) this.logger.warn(`Autumn customers: ${still.length} unpaid invoice(s) of ${organizationId} couldn't be voided; a person should check.`);
    return still;
  }
}
