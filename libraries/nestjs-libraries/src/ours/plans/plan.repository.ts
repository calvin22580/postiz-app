// OURS (2026-12-17): keep hosted evidence outside every legacy checkout and decision path.
// OURS (2026-12-17): isolate scheduler sandbox checks from payment activation.
import { reconcile, reserve, release, type SchedulerHold } from './autumn/scheduler';
// OURS (2026-12-16): Recognise scheduler decisions in revision and replay checks.
// OURS: which plan an organisation is on and what it has used this billing month
// (Milestone 7). Every query is scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { lockStandard, requirePayment } from './standard.write';
import { acceptsStandardPeriod, type StandardReservation, type StandardRow } from './standard.period';
import { Prisma, Role } from '@prisma/client';
import { createHash } from 'crypto';
import dayjs from 'dayjs';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  keepsBillingDate,
  schedulerTestMode,
  LOCAL_PAYMENT_PROVIDERS,
  KNOWN_PAID_PLANS,
  standardRequested,
  standardSales,
  trialOnlyMode,
  TRIAL_PLAN_KEY,
  trialDays,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';
import { listChannelPictures } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';
import type {
  BillingReversal, BillingReviewNote, BillingUpdate, CheckoutOutcome, CurrentBilling,
} from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

const isUniqueClash = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// Private rollback sentinel so applyBillingUpdate can abort its transaction
// cleanly (dropping any plan row created inside it) and still return a normal
// BillingResult.
class AbortBillingUpdate extends Error {
  constructor(readonly result: BillingResult) {
    super('abort billing update');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// all we keep of the provider's id for a payment page
// (ours_checkout_reservation.sessionDigest)
const checkoutDigest = (checkoutId: string) => createHash('sha256').update(checkoutId).digest('hex');

// No account closure attempt holds the plan row at this time: none took it
// (closingBy empty), or its hold lapsed (closingUntil passed). A hold with no
// closingUntil is one whose cancellation call may still be running, and
// never lapses by itself (ours/erasure/account.deletion.ts).
const notHeld = (now: Date): { OR: Prisma.OursPlanSubscriptionWhereInput[] } =>
  ({ OR: [{ closingBy: null }, { closingUntil: { lte: now } }] });

// a paid-up or ended decision from a payment provider
export type BillingDecision = Exclude<BillingUpdate, { state: 'ignore' }>;

// OURS (2026-12-18): a payment page record never tied to a page is given up
// after this long, once the provider has listed every page and names none
// for it. A page takes seconds to make, and the provider's list isn't
// delayed the way its search is.
export const UNOPENED_CHECKOUT_MS = 60 * 60 * 1000;

// OURS (2026-12-18): what recording a refund or dispute did, for PlanService's log.
export type ReversalResult =
  // access bought by the refunded or disputed interval ended now
  | 'ended'
  // it reverses the interval the plan is on, which was already over
  | 'ended-already'
  // kept for a person; the plan wasn't on that interval, or nothing ends
  | 'recorded'
  // a dispute we won: its hold on the interval is lifted
  | 'released'
  // refused: no plan row, or the subscription is another organisation's
  | 'refused';

// What applying a decision did, for PlanService's log. pages: our records of
// payment pages that completed with this subscription and settled with this
// decision (never the provider's ids for them).
export type BillingResult = BillingOutcome & { pages?: string[] };
type BillingOutcome =
  | { result: 'scope-mismatch' }
  // the plan is now on this subscription (other: the live one it replaced)
  | { result: 'started'; other?: string }
  // a renewal, or the same decision again
  | { result: 'unchanged' }
  // refused: account closure took the organisation before this confirmation;
  // the subscription is on record, and the plan isn't given back
  | { result: 'closed' }
  // OURS (2026-12-18): refused: the paid interval was fully refunded or is
  // disputed (ours_billing_review), so it gives no access
  | { result: 'reversed' }
  // the plan ended with this subscription
  | { result: 'ended' }
  // the end is kept, though the plan isn't on this subscription
  | { result: 'recorded' }
  // not applied: another decision for the organisation was saved after this
  // one was read, so the provider may have changed since. What the read saw
  // is kept (keepSighting); the caller reads the provider again.
  | { result: 'stale' }
  // refused: the subscription ended for good, so it can't be live again; the
  // plan is left as if the end had come after this
  | { result: 'ended-before' }
  // refused: the subscription is on record for another organisation
  | { result: 'other-organisation' }
  // refused: the plan is on another of the provider's subscriptions (other),
  // which is on record for another organisation, so it can't be kept on
  // record for this one; the plan stays on it until a person looks
  | { result: 'held'; other: string };

const noStandardPeriod: Pick<StandardRow, 'standardPaidFrom' | 'standardPaidThrough' | 'standardPeriodRequired'> = {
  standardPaidFrom: null, standardPaidThrough: null, standardPeriodRequired: null,
};
const planSelect = {
  standardPeriodRequired: true,
  standardPaidFrom: true,
  standardPaidThrough: true,
  standardNoGraceAt: true,
  plan: true,
  trialEndsAt: true,
  paymentProvider: true,
  externalId: true,
  startedAt: true,
} as const;

const recordSelect = {
  id: true,
  state: true,
  terminal: true,
  endedAt: true,
  liveRevision: true,
  endedRevision: true,
  latestEndedAt: true,
  decided: true,
} as const;
type BillingRecord = Prisma.OursBillingSubscriptionGetPayload<{ select: typeof recordSelect }>;

// When a subscription's current end started, once a read that saw it ended
// is counted. from: the billing revision the read started at. A read that
// started after the subscription was last seen live (from >= liveRevision)
// is in the current end, which starts at the earliest such read's end date,
// so an unpaid/paused read and a cancellation date the end the same
// whichever is saved first — including when another subscription moved
// billingRevision before the first end read saved, leaving tentative date
// evidence on the still-live record (even if an outdated or discovery live
// sighting later advanced liveRevision without clearing endedRevision).
// endedRevision records the billing revision at which the first end (or
// tentative end) in this stretch was saved (never raised or lowered by later
// stale reads), so a live read with from > endedRevision is guaranteed to
// have started after that end committed, and endedRevision is cleared only
// when a recovery is causally proven (or on a non-terminal live sighting).
// latest: the read is the decision being applied, so it is in the current
// end even when a live sighting saved late can't be placed before or after
// it; the end is then dated from it alone, and counts as read after that
// sighting, so later reads of the same end keep its date until the
// subscription is seen live again. savedAt: the billing revision the write
// runs at (defaults to from). null: the read may be from before the
// subscription was last live, or wouldn't move the end date earlier.
const endWith = (
  known: BillingRecord,
  endedAt: Date,
  from: number,
  latest: boolean,
  savedAt: number = from
) => {
  const afterLive = from >= known.liveRevision;
  if (afterLive && known.endedRevision !== null) {
    if (!latest && known.endedAt && known.endedAt <= endedAt) {
      return null;
    }
    return {
      endedAt: known.endedAt && known.endedAt < endedAt ? known.endedAt : endedAt,
      endedRevision: known.endedRevision,
    };
  }
  return latest || afterLive
    ? { endedAt, endedRevision: Math.max(savedAt, known.liveRevision) }
    : null;
};

const closureSelect = {
  plan: true,
  trialEndsAt: true,
  paymentProvider: true,
  externalId: true,
  closedAt: true,
  closingBy: true,
  closingUntil: true,
} as const;

type ClosurePlan = Prisma.OursPlanSubscriptionGetPayload<{ select: typeof closureSelect }>;

// What account closure checks for one organisation
// (ours/erasure/account.deletion.ts): its plan row (null: it never had one),
// every subscription decision on record for it, how many payment pages
// opened for it haven't been settled by their own outcome yet, and how many
// other owners have a membership that isn't disabled and an account that
// isn't deleted but isn't activated yet (activating would let them look
// after it).
export type ClosureBilling = {
  organizationId: string;
  plan: ClosurePlan | null;
  // OURS (2026-12-21): its row in the local copy of Autumn's plans (step 8),
  // or null when Autumn doesn't bill it
  autumn?: { state: string; status: string; changingUntil: Date | null } | null;
  subscriptions: { paymentProvider: string; externalId: string; state: string; terminal: boolean }[];
  openCheckouts: number;
  inactiveOwners: number;
};

// What account closure found for the organisations a user owns
// (UserOrganization role SUPERADMIN). Another owner only counts while they
// can look after the business: their membership isn't disabled and their
// account is activated and not deleted.
export type AccountClosure = {
  // no other owner counts, or account closure already closed it: it closes
  // with the account, after the billing check
  sole: ClosureBilling[];
  // another owner counts: the user leaves it, and it carries on
  shared: string[];
  // the user isn't one of its owners any more: ownership changed since the
  // organisations were read
  lost: string[];
};

// What settling a payment page's record did, for PlanService's log. page:
// our record's id, never the provider's id for the page.
export type CheckoutResult =
  // it no longer holds account closure
  | { result: 'settled'; page: string }
  // settled before: a repeat
  | { result: 'already'; page: string }
  // no page recorded for this organisation and provider has this id (opened
  // before records were kept, never tied to its id, or not ours): nothing settled
  | { result: 'unknown' }
  // completed, and tied to its subscription, but no decision about that
  // subscription has been applied for the organisation yet: the decision
  // settles it (applyBillingUpdate)
  | { result: 'waiting'; page: string }
  // completed, but its record is already tied to another subscription: left
  // open for a person to check
  | { result: 'unconfirmed'; page: string };

@Injectable()
export class PlanRepository {
  constructor(
    private _plan: PrismaRepository<'oursPlanSubscription'>,
    private _usage: PrismaRepository<'oursUsageCounter'>,
    private _aiUsage: PrismaRepository<'oursAiUsage'>,
    private _transaction: PrismaTransaction
  ) {}

  schedulerAccess(orgId: string) {
    return reconcile(this._transaction.model, orgId);
  }

  reserveScheduler(orgId: string, period: string) {
    return reserve(this._transaction.model, orgId, period);
  }

  releaseScheduler(orgId: string, hold: SchedulerHold) {
    return release(this._transaction.model, orgId, hold);
  }

  getPlan(orgId: string) {
    return this._plan.model.oursPlanSubscription.findUnique({
      where: { organizationId: orgId },
      select: { ...planSelect, hostedScope: true },
    });
  }

  // OURS (2026-12-19): the currency kept for the organisation, and whether
  // it has ever started a payment (a subscription, or a payment page record),
  // which before currencies were kept was always in the price's own.
  billingCurrency(orgId: string) {
    return this._transaction.model.$transaction(async (tx) => {
      const row = await tx.oursPlanSubscription.findUnique({
        where: { organizationId: orgId },
        select: { billingCurrency: true, paymentProvider: true, externalId: true },
      });
      const history = !!row && (row.paymentProvider !== 'none' || !!row.externalId ||
        !!(await tx.oursCheckoutReservation.count({ where: { organizationId: orgId }, take: 1 })));
      return { stored: row?.billingCurrency ?? null, history };
    });
  }

  // OURS (2026-12-19): keeps the currency of the organisation's first
  // checkout. An earlier one stays. Answers the currency now kept.
  async keepBillingCurrency(orgId: string, currency: string) {
    await this._plan.model.oursPlanSubscription.updateMany({
      where: { organizationId: orgId, billingCurrency: null },
      data: { billingCurrency: currency },
    });
    return (await this._plan.model.oursPlanSubscription.findUnique({
      where: { organizationId: orgId }, select: { billingCurrency: true },
    }))?.billingCurrency ?? null;
  }

  // OURS (2026-12-19): the provider says the organisation's customer is
  // billed in this currency, so it is the one kept from now on.
  async setBillingCurrency(orgId: string, currency: string) {
    await this._plan.model.oursPlanSubscription.updateMany({
      where: { organizationId: orgId }, data: { billingCurrency: currency },
    });
  }

  // OURS (2026-12-15): a signed completion can bind a subscription before
  // its first bill is clear. This read never grants access or settles a page.
  // A conflict must not be mistaken for permission to start another Checkout.
  billingForManagement(orgId: string, paymentProvider: string) {
    return this._transaction.model.$transaction(async (tx) => {
      const row = await tx.oursPlanSubscription.findUnique({
        where: { organizationId: orgId, hostedScope: null },
        select: { plan: true, paymentProvider: true, externalId: true, closedAt: true },
      });
      if (!row || row.closedAt) return null;
      let externalId = row.externalId;
      if (row.paymentProvider === 'none' && !externalId && row.plan === TRIAL_PLAN_KEY) {
        const pages = await tx.oursCheckoutReservation.findMany({
          where: {
            organizationId: orgId, paymentProvider, sessionDigest: { not: null }, externalId: { not: null },
            OR: [{ settledAt: null, outcome: null }, { settledAt: { not: null }, outcome: 'completed' }],
          },
          select: { externalId: true, settledAt: true },
        });
        if (!pages.length) return null;
        // A first payment can also be paused or unpaid. Its page has
        // settled, but the subscription can still renew until a permanent end.
        const records = await tx.oursBillingSubscription.findMany({
          where: { organizationId: orgId, paymentProvider },
          select: { externalId: true, terminal: true, decided: true },
        });
        const history = new Map(records.map(record => [record.externalId, record]));
        const ids = new Set<string>();
        for (const page of pages) {
          if (!page.externalId) continue;
          const record = history.get(page.externalId);
          if (!record?.terminal && (!page.settledAt || record?.decided)) ids.add(page.externalId);
        }
        if (!ids.size) return null;
        if (ids.size !== 1) return 'conflict' as const;
        [externalId] = ids;
      } else if (row.paymentProvider !== paymentProvider) {
        return null;
      }
      if (!externalId || !(await tx.organization.count({ where: { id: orgId, deletedAt: null } })) ||
          await this.hasOtherPlanOwner(tx, orgId, paymentProvider, externalId) ||
          await tx.oursBillingSubscription.count({
            where: { paymentProvider, externalId, NOT: { organizationId: orgId } }, take: 1,
          })) return 'conflict' as const;
      return { paymentProvider, externalId };
    }, { isolationLevel: 'RepeatableRead' });
  }

  // Read-only, including for an unopened workspace. A local trial is fine,
  // but a paid plan, closure or any payment history rules out a sandbox.
  canUseAutumnSandbox(orgId: string) {
    return this._transaction.model.$transaction(async (tx) => {
      const where = { organizationId: orgId };
      const org = await tx.organization.findFirst({
        where: { id: orgId, deletedAt: null, paymentId: null, subscription: null },
        select: { id: true },
      });
      if (!org) return false;
      const row = await tx.oursPlanSubscription.findUnique({
        where, select: { ...closureSelect, billingRevision: true, hostedScope: true },
      });
      if (row && (
        row.hostedScope != null || row.plan !== TRIAL_PLAN_KEY || row.paymentProvider !== 'none' || row.externalId !== null ||
        row.closedAt || row.closingBy || row.closingUntil || row.billingRevision !== 0
      )) return false;
      return !(await tx.oursBillingSubscription.count({ where })) &&
        !(await tx.oursCheckoutReservation.count({ where }));
    }, { isolationLevel: 'RepeatableRead' });
  }

  // the first time we see an organisation it starts a trial; an existing row
  // is never changed here
  async startTrial(orgId: string, trialEndsAt: Date) {
    try {
      return await this._plan.model.oursPlanSubscription.upsert({
        where: { organizationId: orgId },
        create: { organizationId: orgId, plan: 'trial', trialEndsAt },
        update: {},
        select: { ...planSelect, hostedScope: true },
      });
    } catch (e) {
      // two first requests at once: the other one created the row
      if (isUniqueClash(e)) {
        return (await this.getPlan(orgId))!;
      }
      throw e;
    }
  }

  // externalId: the provider's subscription id (Stripe), left as it is when
  // not given. startedAt: when the allowance month starts (the billing
  // date); not given keeps the one on record (a change of plan on the same
  // subscription). Only while account closure hasn't taken the organisation
  // and doesn't hold it, in one conditional update: false (nothing set)
  // otherwise, so a plan set by hand (test mode) can't give a closing
  // business a plan. The plan row must exist (PlanService.current makes it).
  async setPlan(orgId: string, plan: string, paymentProvider: string, externalId?: string, startedAt?: Date) {
    const { count } = await this._plan.model.oursPlanSubscription.updateMany({
      where: { organizationId: orgId, hostedScope: null, closedAt: null, ...notHeld(new Date()) },
      data: { plan, paymentProvider, externalId, ...noStandardPeriod, trialEndsAt: null, ...(startedAt ? { startedAt } : {}) },
    });
    return count === 1;
  }

  // Where the organisation's billing stands: one more each time a payment
  // provider's decision is applied or a new live sighting is recorded. 0
  // before its plan row exists, which starts at 0.
  // sighting: a paid-up read of one of the organisation's subscriptions that
  // the same delivery made before it knew where this billing stood (the
  // event named no organisation, or another one), so it can't be placed
  // among the organisation's decisions. It is kept first, once, as a read
  // saved after another decision is (keepSighting): never applied, so it
  // gives no plan, but an end of that subscription then ends a free trial it
  // replaced, and advancing billingRevision together with liveRevision makes
  // any earlier unpaid read retry and returns the updated revision for the
  // next provider read. Kept here, before the provider is read again, so a
  // read that conflicts or fails next can't lose it. Nothing is kept for an
  // unsupported price, another organisation's subscription, or an
  // organisation without a plan row, so no trial starts for one.
  async billingRevision(
    orgId: string,
    sighting?: { paymentProvider: string; update: Extract<BillingDecision, { state: 'live' }>; observedAt: Date }
  ) {
    if (!sighting || sighting.update.orgId !== orgId || !KNOWN_PAID_PLANS.some((p) => p.key === sighting.update.planKey)) {
      const row = await this._plan.model.oursPlanSubscription.findUnique({
        where: { organizationId: orgId },
        select: { billingRevision: true },
      });
      return row?.billingRevision ?? 0;
    }
    return this._transaction.model.$transaction(async (tx) => {
      // the plan row every decision for the organisation waits its turn on
      const { count } = await tx.oursPlanSubscription.updateMany({
        where: { organizationId: orgId },
        data: { updatedAt: new Date() },
      });
      const row = count
        ? await tx.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: { billingRevision: true, hostedScope: true } })
        : null;
      if (!row) {
        return 0;
      }
      if (row.hostedScope != null) return row.billingRevision;
      const { paymentProvider, update, observedAt } = sighting;
      return this.keepSighting(tx, paymentProvider, update, undefined, row.billingRevision, observedAt);
    });
  }

  // Applies a payment provider's decision about one subscription. Webhooks
  // can be handled at the same time, in more than one process, and their
  // reads of the provider can come back in any order, so:
  // - every decision for the organisation takes its plan row first: the next
  //   one waits there until this one commits, then reads what it wrote;
  // - readFrom is the organisation's billingRevision noted before the
  //   provider was read. The decision is applied only if it hasn't moved, so
  //   no decision is applied after one read later. Otherwise it is 'stale':
  //   nothing is applied, and the caller reads again. No clock decides the
  //   order. Without readFrom the caller vouches that it read the provider
  //   after every decision saved so far;
  // - each subscription keeps the latest decision applied to it
  //   (ours_billing_subscription), and an end is kept even when the plan
  //   isn't on that subscription yet, so a first confirmation saved after it
  //   can't start the plan.
  // observedAt: when the provider was read, kept as a record and as the
  // allowance month's start when the provider gives none. A missing plan row
  // is created inside this transaction with the normal trial length
  // (trialDays()) and rolled back if ownership fails or a stale read arrives
  // before any plan row existed, so a misdirected delivery or a losing
  // first-notification race never starts an unopened business's free trial.
  // A paid-up read that couldn't be applied (another decision was saved
  // meanwhile, or the delivery didn't know the organisation yet, see
  // billingRevision) is kept on the subscription's record, once: it is never
  // applied as live, but an end of that subscription then ends a free trial
  // it replaced, as if that confirmation had been saved first.
  // coalesceLive: true only after this delivery has already retried once
  // following a stale read. When the plan and subscription are already live
  // on this exact plan at the latest revision with no tentative end evidence,
  // a duplicate retried live read coalesces into an applied unchanged update
  // (still advancing billingRevision and liveRevision together) instead of
  // invalidating concurrent live deliveries into retries. Only a repeat of a
  // decision already applied (decided) coalesces, and never once account
  // closure has taken the organisation, so a sighting that was never applied
  // can't become the decision that settles a payment page.
  // A decision applied marks the subscription's record decided, and settles
  // the record of a payment page that completed with that subscription for
  // the organisation (settleCheckout tied it), in the same step.
  async applyBillingUpdate(
    paymentProvider: string,
    update: BillingDecision,
    observedAt: Date,
    readFrom?: number,
    coalesceLive = false
  ): Promise<BillingResult> {
    const { orgId, externalId } = update;
    const live = update.state === 'live';
    try {
      return await this._transaction.model.$transaction(async (tx): Promise<BillingResult> => {
        const { count: created } = await tx.oursPlanSubscription.createMany({
          data: [
            {
              organizationId: orgId,
              plan: TRIAL_PLAN_KEY,
              trialEndsAt: dayjs().add(trialDays(), 'day').toDate(),
            },
          ],
          skipDuplicates: true,
        });
        const { billingRevision, closedAt, hostedScope, ...before } = await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: { updatedAt: new Date() },
          select: { billingRevision: true, closedAt: true, hostedScope: true, ...planSelect },
        });
        if (hostedScope != null) throw new AbortBillingUpdate({ result: 'scope-mismatch' });
        let coalesced: BillingRecord | null = null;
        if (readFrom !== undefined && readFrom !== billingRevision) {
          if (created) {
            throw new AbortBillingUpdate({ result: 'stale' });
          }
          if (
            coalesceLive &&
            !closedAt &&
            update.state === 'live' &&
            before.paymentProvider === paymentProvider &&
            before.externalId === externalId &&
            // A stale paid read may only coalesce with the identical period.
            (!update.standardPeriod ||
              (before.standardPaidFrom?.getTime() === update.standardPeriod.standardPaidFrom.getTime() &&
               before.standardPaidThrough?.getTime() === update.standardPeriod.standardPaidThrough.getTime())) &&
            before.plan === update.planKey
          ) {
            const planKey = update.planKey;
            if (KNOWN_PAID_PLANS.some((p) => p.key === planKey)) {
              const existing = await tx.oursBillingSubscription.findFirst({
                where: { organizationId: orgId, paymentProvider, externalId },
                select: recordSelect,
              });
              if (
                existing &&
                existing.decided &&
                existing.state === 'live' &&
                !existing.terminal &&
                existing.liveRevision === billingRevision &&
                existing.endedAt === null &&
                existing.endedRevision === null
              ) {
                coalesced = existing;
              }
            }
          }
          if (!coalesced) {
            await this.keepSighting(tx, paymentProvider, update, readFrom, billingRevision, observedAt, before);
            return { result: 'stale' };
          }
        }
        // reads started from here on start after this one finished
        const saved = billingRevision + 1;
        // A plan that ended with this subscription before its record was kept
        // (rows from before 12/12/2026) keeps that first end through repeats,
        // until the subscription is seen live again
        const endedBefore =
          !live &&
          before.plan === TRIAL_PLAN_KEY &&
          before.paymentProvider === paymentProvider &&
          before.externalId === externalId &&
          before.trialEndsAt &&
          before.trialEndsAt < update.endedAt
            ? before.trialEndsAt
            : null;
        let known = coalesced;
        if (!known) {
          known = await tx.oursBillingSubscription.findFirst({
            where: { organizationId: orgId, paymentProvider, externalId },
            select: recordSelect,
          });
          if (!known) {
            if (await this.hasOtherPlanOwner(tx, orgId, paymentProvider, externalId)) {
              throw new AbortBillingUpdate({ result: 'other-organisation' });
            }
            const { count } = await tx.oursBillingSubscription.createMany({
              data: [
                {
                  organizationId: orgId,
                  paymentProvider,
                  externalId,
                  state: update.state,
                  terminal: !live && update.terminal === true,
                  observedAt,
                  decided: true,
                  ...(live
                    ? { liveRevision: saved }
                    : {
                        endedAt: endedBefore || update.endedAt,
                        endedRevision: billingRevision,
                        latestEndedAt: update.endedAt,
                      }),
                },
              ],
              // already on record (for another organisation too): left as it is
              skipDuplicates: true,
            });
            if (!count) {
              known = await tx.oursBillingSubscription.findFirst({
                where: { organizationId: orgId, paymentProvider, externalId },
                select: recordSelect,
              });
              if (!known) {
                throw new AbortBillingUpdate({ result: 'other-organisation' });
              }
            }
          }
        }
        // on record for this organisation: the decision is applied, once
        await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: { billingRevision: saved },
          select: { id: true },
        });
        // applied: a payment page that completed with this subscription for
        // the organisation settles with it
        const decided = async (done: BillingOutcome): Promise<BillingResult> => {
          const pages = await this.settleCompleted(tx, orgId, paymentProvider, externalId);
          return pages.length ? { ...done, pages } : done;
        };
        let endedAt = live ? null : endedBefore || update.endedAt;
        // a paid-up read of it was kept for this organisation before: a live
        // decision, or a read that couldn't be applied (keepSighting). Its
        // liveRevision moves past 0 only for one of those.
        let wasLive = false;
        if (known) {
          if (live && known.terminal) {
            // the provider never makes it live again, so this was read before
            // the end, however it came to be saved after it
            await this.endOn(tx, orgId, paymentProvider, externalId, known.endedAt!, true);
            // only a decision applied ends it for good, so a page that
            // completed with it settles
            return decided({ result: 'ended-before' });
          }
          wasLive = known.liveRevision > 0;
          const end = live ? null : endWith(known, update.endedAt, billingRevision, true)!;
          endedAt = end?.endedAt || null;
          await tx.oursBillingSubscription.updateMany({
            where: { id: known.id, organizationId: orgId },
            data: live
              ? { state: 'live', observedAt, decided: true, liveRevision: saved, endedAt: null, endedRevision: null, latestEndedAt: null }
              : {
                  state: 'ended',
                  terminal: known.terminal || update.terminal === true,
                  observedAt,
                  decided: true,
                  liveRevision: known.liveRevision,
                  ...end,
                  latestEndedAt: update.endedAt,
                },
          });
        }
        if (update.state === 'ended') {
          // one seen paid up ends a free trial it replaced, as if that
          // confirmation had been saved first
          const ends = await this.endOn(tx, orgId, paymentProvider, externalId, endedAt!, wasLive);
          return decided({ result: ends ? 'ended' : 'recorded' });
        }
        if (closedAt) {
          // account closure took the organisation first: the subscription stays
          // on record for a person to cancel and refund, and no plan comes back
          return decided({ result: 'closed' });
        }
        // OURS (2026-12-18): the subscription can still be active with this
        // invoice paid after a full refund or while it is disputed. Every
        // later read of it lands here, whichever arrived first.
        if (update.standardPeriod && await tx.oursBillingReview.count({
          where: {
            organizationId: orgId, paymentProvider, externalId, reversesAccess: true,
            paidFrom: update.standardPeriod.standardPaidFrom,
          },
        })) {
          return decided({ result: 'reversed' });
        }
        const row = await tx.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: planSelect });
        // OURS (2026-12-17): never reclassify an existing Standard
        // subscription as a sandbox purchase after a mode change or end.
        const same = row?.paymentProvider === paymentProvider && row.externalId === externalId;
        const standard = paymentProvider === 'stripe' && update.planKey === SCHEDULER_STANDARD.key;
        const period = update.standardPeriod;
        const sandbox = standard && !period && schedulerTestMode() &&
          (!same || row.standardPeriodRequired === false);
        if (same && standard) {
          const matches = period ? acceptsStandardPeriod(row, period)
            : sandbox && !row.standardPaidFrom && !row.standardPaidThrough;
          if (!matches) return decided({ result: 'unchanged' });
        }
        if (same && row.plan === update.planKey) {
          // Never change startedAt or clear counters for a duplicate.
          if (period && (!row.standardPaidFrom || !row.standardPaidThrough ||
              period.standardPaidThrough > row.standardPaidThrough)) {
            await tx.oursPlanSubscription.update({
              where: { organizationId: orgId },
              // a new paid period: whatever stopped the wait for one is over
              data: { ...period, standardPeriodRequired: true, standardNoGraceAt: null }, select: { id: true },
            });
          }
          return decided({ result: 'unchanged' });
        }
        // read after every decision saved, so it wins over the subscription
        // the plan is on; a paid plan on another one may mean paying twice.
        // A plan that ended (back on "trial") is no second payment.
        const other =
          row && row.plan !== TRIAL_PLAN_KEY && row.paymentProvider === paymentProvider && row.externalId !== externalId
            ? row.externalId
            : null;
        if (row && !(await this.keepReplaced(tx, orgId, row, paymentProvider, externalId, observedAt))) {
          // this subscription's decision is on record, though the plan stays
          return decided({ result: 'held', other: row.externalId! });
        }
        await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: {
            plan: update.planKey,
            ...(period ?? noStandardPeriod),
            standardNoGraceAt: null,
            standardPeriodRequired: standard ? !sandbox : null,
            paymentProvider,
            externalId,
            trialEndsAt: null,
            ...(keepsBillingDate(row, paymentProvider, externalId) ? {} : { startedAt: update.billingAnchor || observedAt }),
          },
          select: { id: true },
        });
        return decided(other ? { result: 'started', other } : { result: 'started' });
      });
    } catch (e) {
      if (e instanceof AbortBillingUpdate) {
        return e.result;
      }
      throw e;
    }
  }

  // Whether another organisation's plan row already names this exact provider
  // and subscription (rows from before ours_billing_subscription existed,
  // including ended or closed plans). Checked inside a transaction under the
  // caller's plan-row lock before claiming a first billing record, so a
  // misdirected delivery can't bind another business's legacy subscription
  // (and preexisting duplicates across legacy plan rows fail closed for all
  // claimants until a person reconciles them). Returns only a boolean: no
  // other organisation's id or plan data is read, returned or logged.
  private async hasOtherPlanOwner(
    tx: Prisma.TransactionClient,
    orgId: string,
    paymentProvider: string,
    externalId: string
  ) {
    return (
      (await tx.oursPlanSubscription.count({
        where: { paymentProvider, externalId, NOT: { organizationId: orgId } },
        take: 1,
      })) > 0
    );
  }

  // Before the plan moves onto another subscription: keeps the provider's
  // subscription it leaves (a paid plan, or one that ended on it) on record
  // for the organisation, unless it is already. Plans from before
  // 12/12/2026 have none, and that subscription can still renew, or be
  // unpaid or paused, so it goes on record as not over for good, and account
  // closure waits until the provider says it is. A record already there is
  // left as it is. False when it is on record (or named on a legacy plan row)
  // for another organisation instead: it can't be kept for this one, so the
  // plan mustn't move off it.
  private async keepReplaced(
    tx: Prisma.TransactionClient,
    orgId: string,
    row: { plan: string; trialEndsAt: Date | null; paymentProvider: string; externalId: string | null },
    paymentProvider: string,
    externalId: string,
    observedAt: Date
  ) {
    if (
      !row.externalId ||
      LOCAL_PAYMENT_PROVIDERS.includes(row.paymentProvider) ||
      (row.paymentProvider === paymentProvider && row.externalId === externalId)
    ) {
      return true;
    }
    const known = await tx.oursBillingSubscription.findFirst({
      where: { organizationId: orgId, paymentProvider: row.paymentProvider, externalId: row.externalId },
      select: { id: true },
    });
    if (known) {
      return true;
    }
    if (await this.hasOtherPlanOwner(tx, orgId, row.paymentProvider, row.externalId)) {
      return false;
    }
    const ended = row.plan === TRIAL_PLAN_KEY;
    const { count } = await tx.oursBillingSubscription.createMany({
      data: [
        {
          organizationId: orgId,
          paymentProvider: row.paymentProvider,
          externalId: row.externalId,
          state: ended ? 'ended' : 'live',
          terminal: false,
          // a record only: the provider wasn't read for it
          observedAt,
          ...(ended && row.trialEndsAt ? { endedAt: row.trialEndsAt, latestEndedAt: row.trialEndsAt } : {}),
        },
      ],
      skipDuplicates: true,
    });
    if (count) {
      return true;
    }
    const created = await tx.oursBillingSubscription.findFirst({
      where: { organizationId: orgId, paymentProvider: row.paymentProvider, externalId: row.externalId },
      select: { id: true },
    });
    return !!created;
  }

  // A read saved after another decision for the organisation (stale), or a
  // discovery read made before the organisation's revision was known (from is
  // undefined), isn't applied: the provider may have changed since. What it
  // saw is still true of the time it was read, so it is kept, and the outcome
  // doesn't depend on which delivery finished first:
  // - seen live: whenever new live evidence is recorded (a new record, a
  //   known live record other than the first-payment duplicate below
  //   — including when liveRevision already matches billingRevision after
  //   another renewal, so an earlier in-flight unpaid read must retry even
  //   if the follow-up read is interrupted — a
  //   non-terminal ended record not already sighted at this revision, a
  //   terminal ended record never seen live before, or a terminal ended
  //   record where from > endedRevision proves a recovery after the first end
  //   committed), liveRevision and the plan's billingRevision advance
  //   together in this transaction. On a live record holding tentative end
  //   evidence, only a read started after that evidence committed
  //   (from > endedRevision) clears endedAt and endedRevision; an earlier or
  //   unplaced (discovery) live snapshot preserves the tentative date while
  //   still advancing both revisions together. Earlier reads then retry
  //   instead of slipping through, and overlapping reads started after the
  //   sighting know they came after it (from >= liveRevision). A free trial
  //   the subscription replaced ends with an ended record, as if this
  //   confirmation had been saved before the end (preserving an earlier end
  //   date on a terminal record when recovery isn't proven). Nothing is
  //   written and billingRevision does not advance for an unsupported price,
  //   a subscription on record for another organisation (blocked insert), a
  //   duplicate stale live sighting on a non-terminal ended record already at
  //   billingRevision (prevents concurrent recovery sightings livelocking
  //   each other), or a pre-end/unplaced live read arriving after a terminal
  //   end already known live (preserves the earlier end date without evidence
  //   of a recovery);
  // - seen ended, after it was last seen live: on an ended record the
  //   current end moves earlier (updating the plan's end date); on a still-
  //   live record (or a legacy currently paid plan matching this exact
  //   non-local provider and subscription with no billing record yet, seeded
  //   via skipDuplicates with decided: false) it keeps tentative date
  //   evidence (endedAt, endedRevision) for the next decision without
  //   changing state, terminal, billingRevision or the plan's active status.
  // Nothing about the plan's active status changes (no access is granted or
  // revoked from a stale read alone), and the record is never marked
  // decided, so a sighting settles no payment page.
  // Returns the organisation's billingRevision after this call.
  private async keepSighting(
    tx: Prisma.TransactionClient,
    paymentProvider: string,
    update: BillingDecision,
    from: number | undefined,
    billingRevision: number,
    observedAt: Date,
    plan?: { plan: string; paymentProvider: string; externalId: string | null }
  ): Promise<number> {
    const { orgId, externalId } = update;
    if (update.state === 'live') {
      if (!KNOWN_PAID_PLANS.some((p) => p.key === update.planKey)) {
        return billingRevision;
      }
      // a read started before this sighting is saved may have started before
      // it finished: advance liveRevision and billingRevision together so
      // earlier reads retry and later reads know they came after it
      const seenLive = billingRevision + 1;
      const known = await tx.oursBillingSubscription.findFirst({
        where: { organizationId: orgId, paymentProvider, externalId },
        select: recordSelect,
      });
      if (!known) {
        if (await this.hasOtherPlanOwner(tx, orgId, paymentProvider, externalId)) {
          // named on another organisation's plan row: leave this organisation's revision alone
          return billingRevision;
        }
        const { count } = await tx.oursBillingSubscription.createMany({
          data: [{ organizationId: orgId, paymentProvider, externalId, state: 'live', observedAt, liveRevision: seenLive }],
          skipDuplicates: true,
        });
        if (!count) {
          // on record for another organisation: leave this organisation's revision alone
          return billingRevision;
        }
        await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: { billingRevision: seenLive },
          select: { id: true },
        });
        return seenLive;
      }
      if (known.state !== 'ended') {
        // OURS (2026-12-17): a stale Standard read begun before this
        // undecided sighting adds no evidence. Advancing again would
        // invalidate the fresh reads needed to decide the first payment.
        // The caller still returns stale. Discovery and renewals still
        // advance the revision, as does any sighting over a tentative end.
        if (
          update.standardPeriod && from !== undefined && from < known.liveRevision &&
          known.state === 'live' && !known.decided && !known.terminal &&
          known.liveRevision === billingRevision && known.endedAt === null && known.endedRevision === null
        ) {
          return billingRevision;
        }
        const liveRevision = Math.max(known.liveRevision, seenLive);
        // Only a live read started after tentative end evidence committed
        // proves recovery; an earlier or unplaced (discovery) snapshot keeps
        // the tentative date while still advancing both revisions together.
        const clearsTentative =
          known.endedRevision === null || (from !== undefined && from > known.endedRevision);
        await tx.oursBillingSubscription.updateMany({
          where: { id: known.id, organizationId: orgId },
          data: clearsTentative
            ? { liveRevision, endedAt: null, endedRevision: null }
            : { liveRevision },
        });
        await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: { billingRevision: liveRevision },
          select: { id: true },
        });
        return liveRevision;
      }
      const provesRecovery = from !== undefined && known.endedRevision !== null && from > known.endedRevision;
      if (known.terminal) {
        if (known.liveRevision > 0 && !provesRecovery) {
          // ended for good and already known live: only a read started after
          // the first end committed proves a real recovery in between
          return billingRevision;
        }
      } else if (
        from !== undefined &&
        known.liveRevision === billingRevision &&
        known.endedRevision === null
      ) {
        // a live sighting on this non-terminal end is already on record at
        // this revision: avoid redundant writes and stale live reads
        // invalidating each other while recovery is in flight
        return billingRevision;
      }
      const liveRevision = Math.max(known.liveRevision, seenLive);
      // When the sighting may be later than the start of the end on record (a
      // non-terminal end, or a terminal end with causal proof of recovery),
      // the end is dated from the latest decision. On a terminal end never
      // seen live before without proof of recovery, keep the earlier end date
      // while recording that it was live so any free trial it replaced ends.
      const endedAt =
        known.terminal && !provesRecovery
          ? known.endedAt || known.latestEndedAt!
          : known.latestEndedAt || known.endedAt!;
      const endedRevision = known.terminal
        ? !provesRecovery && known.endedRevision !== null
          ? known.endedRevision
          : liveRevision
        : null;
      await tx.oursBillingSubscription.updateMany({
        where: { id: known.id, organizationId: orgId },
        data: { liveRevision, endedAt, endedRevision },
      });
      await this.endOn(tx, orgId, paymentProvider, externalId, endedAt, true);
      await tx.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: { billingRevision: liveRevision },
        select: { id: true },
      });
      return liveRevision;
    }
    if (from === undefined) {
      return billingRevision;
    }
    const known = await tx.oursBillingSubscription.findFirst({
      where: { organizationId: orgId, paymentProvider, externalId },
      select: recordSelect,
    });
    if (!known) {
      // Legacy currently paid plan (before billing records existed) on this
      // exact non-local provider and subscription: seed tentative end
      // evidence without ending access early, advancing billingRevision,
      // confirming a checkout (decided stays false), claiming a subscription
      // also named on another organisation's plan row, or touching another
      // organisation's record (skipDuplicates).
      if (
        plan &&
        plan.plan !== TRIAL_PLAN_KEY &&
        !LOCAL_PAYMENT_PROVIDERS.includes(paymentProvider) &&
        plan.paymentProvider === paymentProvider &&
        plan.externalId === externalId &&
        !(await this.hasOtherPlanOwner(tx, orgId, paymentProvider, externalId))
      ) {
        await tx.oursBillingSubscription.createMany({
          data: [
            {
              organizationId: orgId,
              paymentProvider,
              externalId,
              state: 'live',
              terminal: false,
              observedAt,
              endedAt: update.endedAt,
              endedRevision: billingRevision,
              decided: false,
            },
          ],
          skipDuplicates: true,
        });
      }
      return billingRevision;
    }
    const end = endWith(known, update.endedAt, from, false, billingRevision);
    if (end) {
      await tx.oursBillingSubscription.updateMany({ where: { id: known.id, organizationId: orgId }, data: end });
      if (known.state === 'ended') {
        await this.endOn(tx, orgId, paymentProvider, externalId, end.endedAt);
      }
    }
    return billingRevision;
  }

  // OURS (2026-12-21): a refund or dispute while Autumn bills
  // (autumn/reversals.ts). Kept once per provider object, as noteBillingReview,
  // and brought up to date as it moves on: a second partial refund's running
  // total, a dispute's new status (moved: announce it again), and a won
  // dispute closes the open entry for it.
  recordAutumnReversal(paymentProvider: string, note: BillingReviewNote, eventId?: string, now = new Date()) {
    const { orgId, externalId, kind, reference, reason, invoiceId, amount, currency } = note;
    return this._transaction.model.$transaction(async (tx) => {
      if (!(await tx.organization.count({ where: { id: orgId } }))) return { added: false, moved: false, more: 0 };
      // OURS (2026-12-30): one at a time, also across processes: the next one waits here, then reads what this one wrote
      await tx.oursAutumnCustomer.updateMany({ where: { organizationId: orgId }, data: { updatedAt: new Date() } });
      const about = { organizationId: orgId, paymentProvider, externalId };
      // OURS (2026-12-28): what we knew of, whole or part. A part refund after the whole one is a refund that failed
      const refund = kind === 'refund' || kind === 'partial-refund';
      const known = refund && await tx.oursBillingReview.findFirst({
        where: { ...about, reference, kind: { in: ['refund', 'partial-refund'] } }, orderBy: { amount: 'desc' }, select: { amount: true },
      });
      const { count: created } = await tx.oursBillingReview.createMany({
        data: [{ ...about, kind, reference, reason, invoiceId, amount, currency, eventId }],
        skipDuplicates: true,
      });
      // OURS (2026-12-30): a refund's also once a person has closed its entry, which stays closed: the owner is told of the next one by it
      const { count: changed } = await tx.oursBillingReview.updateMany({
        where: { ...about, kind, reference, ...(!refund && { resolvedAt: null }), NOT: { amount } }, data: { amount },
      });
      // OURS (2026-12-30): less than before: a refund failed. The payment's other entry (whole or part) must not go on saying more went back
      if (refund && amount != null) {
        await tx.oursBillingReview.updateMany({ where: { ...about, reference, kind: { in: ['refund', 'partial-refund'] }, amount: { gt: amount } }, data: { amount } });
      }
      // A dispute lost after its entry was closed (evidence sent, say) opens
      // it again: someone has to see it.
      const { count: reopened } = kind === 'dispute' && reason === 'lost' ? await tx.oursBillingReview.updateMany({
        where: { ...about, kind, reference, NOT: { reason } }, data: { reason, resolvedAt: null, resolution: null },
      }) : { count: 0 };
      const { count: moved } = await tx.oursBillingReview.updateMany({
        where: { ...about, kind, reference, resolvedAt: null, NOT: { reason } }, data: { reason },
      });
      if (kind === 'dispute-won') {
        await tx.oursBillingReview.updateMany({
          where: { ...about, kind: 'dispute', reference, resolvedAt: null },
          data: { resolvedAt: now, resolution: 'dispute-won' },
        });
      }
      return { added: created === 1, moved: moved + reopened > 0, more: refund && created + changed ? Math.max((amount ?? 0) - ((known && known.amount) || 0), 0) : 0 };
    });
  }

  // OURS (2026-12-21): closes an open entry that has since been dealt with
  // by the app itself (a renewal stopped on a later try).
  async resolveBillingReview(paymentProvider: string, orgId: string, kind: string, reference: string,
    reason: string, resolution: string, now = new Date()) {
    await this._transaction.model.$transaction((tx) => tx.oursBillingReview.updateMany({
      where: { organizationId: orgId, paymentProvider, kind, reference, reason, resolvedAt: null },
      data: { resolvedAt: now, resolution },
    }));
  }

  // OURS (2026-12-23): refunds asked for before then that are still open: no
  // full refund recorded since, not closed by a person, nor reminded already.
  lateRefunds(paymentProvider: string, askedBefore: Date) {
    return this._transaction.model.$transaction(async ({ oursBillingReview }) => {
      const asked = await oursBillingReview.findMany({
        where: { paymentProvider, kind: 'refund-asked', resolvedAt: null, createdAt: { lte: askedBefore } },
        orderBy: { createdAt: 'desc' }, take: 50,
      });
      if (!asked.length) return [];
      const since = await oursBillingReview.findMany({
        where: { paymentProvider, kind: { in: ['refund', 'partial-refund', 'refund-late'] }, organizationId: { in: asked.map((a) => a.organizationId) } },
        select: { organizationId: true, kind: true, reference: true, createdAt: true, invoiceId: true, amount: true },
      });
      // a refund of another payment isn't this one, when both name theirs. Part of
      // one is enough when that is all that was asked for (autumn/subscription.ts)
      return asked.filter((a) => !since.some((s) => s.organizationId === a.organizationId &&
        (s.kind === 'refund' ? s.createdAt >= a.createdAt && (!s.invoiceId || !a.invoiceId || s.invoiceId === a.invoiceId)
          : s.kind === 'partial-refund' ? s.createdAt >= a.createdAt && !!a.amount && !!a.invoiceId && s.invoiceId === a.invoiceId && (s.amount ?? 0) >= a.amount
          : s.reference === a.reference)));
    });
  }

  // OURS (2026-12-27): closes a refund they asked for once nothing is left to do:
  // Stripe has told us that payment went back, and they have started a later plan.
  // No plan isn't enough: Autumn can list none for a moment, and then nobody would
  // know the old one still has to be ended. Its refund and reminder entries go with
  // it. Left for a person: one with no invoice or amount, one sent only in part, a
  // refund nobody asked for in the app, and any business with an open dispute.
  // Returns how many were closed.
  closeRefunded(paymentProvider: string, now = new Date()) {
    return this._transaction.model.$transaction(async ({ oursBillingReview, oursAutumnCustomer }) => {
      const open = await oursBillingReview.findMany({
        where: { paymentProvider, kind: 'refund-asked', resolvedAt: null, invoiceId: { not: null }, amount: { gt: 0 } },
        select: { id: true, organizationId: true, reference: true, createdAt: true, invoiceId: true, amount: true },
      });
      if (!open.length) return 0;
      // refundAskedAt: they have asked for the plan they have now back too
      const plans = await oursAutumnCustomer.findMany({
        where: { organizationId: { in: [...new Set(open.map((a) => a.organizationId))] }, status: { not: 'none' }, refundAskedAt: null },
        select: { organizationId: true, planStartedAt: true },
      });
      const asked = open.filter((a) => plans.some((p) => p.organizationId === a.organizationId && !!p.planStartedAt && p.planStartedAt > a.createdAt));
      if (!asked.length) return 0;
      const others = await oursBillingReview.findMany({
        where: {
          paymentProvider, organizationId: { in: [...new Set(asked.map((a) => a.organizationId))] },
          // OURS (2026-12-28): a refund entry a person closed first still says it went back
          OR: [{ kind: { in: ['refund', 'partial-refund'] } }, { kind: { in: ['refund-late', 'dispute'] }, resolvedAt: null }],
        },
        select: { id: true, organizationId: true, kind: true, reference: true, createdAt: true, invoiceId: true, amount: true },
      });
      const done = asked.flatMap((a) => {
        const own = others.filter((o) => o.organizationId === a.organizationId);
        if (own.some((o) => o.kind === 'dispute')) return [];
        const sent = own.filter((o) => ['refund', 'partial-refund'].includes(o.kind) && o.invoiceId === a.invoiceId && o.createdAt >= a.createdAt);
        if (!sent.some((o) => (o.amount ?? 0) >= a.amount!)) return [];
        return [a, ...sent, ...own.filter((o) => o.kind === 'refund-late' && o.reference === a.reference)].map((o) => o.id);
      });
      if (!done.length) return 0;
      const { count } = await oursBillingReview.updateMany({ where: { id: { in: done }, resolvedAt: null }, data: { resolvedAt: now, resolution: 'refunded' } });
      return count;
    });
  }

  // OURS (2026-12-18): keeps something a person must look at, once per
  // provider object (a repeat changes nothing). Only for an organisation
  // that has a plan row, and never under another organisation's entry.
  async noteBillingReview(paymentProvider: string, note: BillingReviewNote, eventId?: string) {
    const { orgId, externalId, kind, reference, reason, invoiceId, amount, currency } = note;
    return this._transaction.model.$transaction(async (tx) => {
      // an organisation of ours, with or without a plan row yet (a first
      // purchase that couldn't be confirmed has none)
      if (!(await tx.organization.count({ where: { id: orgId } }))) return false;
      const { count } = await tx.oursBillingReview.createMany({
        data: [{
          organizationId: orgId, paymentProvider, externalId, kind, reference, reason, invoiceId, amount, currency, eventId,
        }],
        skipDuplicates: true,
      });
      return count === 1;
    });
  }

  // OURS (2026-12-18): a verified payment for the same invoice arrived after
  // all (the first read came before Stripe listed the payment). Only once
  // the plan row really holds that paid interval.
  async settleBillingReview(
    orgId: string, paymentProvider: string, externalId: string, invoiceId: string,
    period: { standardPaidFrom: Date; standardPaidThrough: Date }
  ) {
    const granted = await this._plan.model.oursPlanSubscription.count({
      where: { organizationId: orgId, paymentProvider, externalId, ...period },
    });
    if (!granted) return 0;
    const { count } = await this._transaction.model.$transaction((tx) => tx.oursBillingReview.updateMany({
      where: {
        organizationId: orgId, paymentProvider, externalId, invoiceId, resolvedAt: null,
        kind: { in: ['invoice', 'payment-unconfirmed'] },
      },
      data: { resolvedAt: new Date(), resolution: 'paid' },
    }));
    return count;
  }

  // OURS (2026-12-18): a refund or dispute the provider has verified for one
  // of the organisation's Standard subscriptions. Takes the plan row first,
  // like every billing decision, so it and a paid-up read of the same invoice
  // agree whichever is saved first: the entry is kept, and when it reverses a
  // paid interval the plan is on, that interval ends now. The plan stays on
  // the subscription (a later paid period gives access again, and the
  // provider's own cancellation ends it for good). A partial refund or an
  // inquiry is only kept. A dispute we won lifts that dispute's hold, so the
  // next verified read of the invoice restores what is left of the interval.
  recordReversal(paymentProvider: string, reversal: BillingReversal, eventId?: string, now = new Date()) {
    const { orgId, externalId, kind, reference, reason, invoiceId, amount, currency, period, reverses } = reversal;
    return this._transaction.model.$transaction(async (tx): Promise<{ result: ReversalResult; added: boolean }> => {
      const { count } = await tx.oursPlanSubscription.updateMany({
        where: { organizationId: orgId, hostedScope: null }, data: { updatedAt: new Date() },
      });
      if (count !== 1 ||
          await this.hasOtherPlanOwner(tx, orgId, paymentProvider, externalId) ||
          await tx.oursBillingSubscription.count({
            where: { paymentProvider, externalId, NOT: { organizationId: orgId } }, take: 1,
          })) return { result: 'refused', added: false };
      const about = { organizationId: orgId, paymentProvider, externalId };
      const { count: created } = await tx.oursBillingReview.createMany({
        data: [{
          ...about, kind, reference, reason, invoiceId, amount, currency, eventId,
          paidFrom: period?.paidFrom, paidThrough: period?.paidThrough, reversesAccess: reverses,
        }],
        skipDuplicates: true,
      });
      // a second partial refund of the same charge: keep the running total
      await tx.oursBillingReview.updateMany({
        where: { ...about, kind, reference, resolvedAt: null, NOT: { amount } }, data: { amount },
      });
      // a dispute that moved on (to lost, say): keep where it stands
      await tx.oursBillingReview.updateMany({
        where: { ...about, kind, reference, resolvedAt: null, NOT: { reason } }, data: { reason },
      });
      const added = created === 1;
      if (kind === 'dispute-won') {
        const lifted = await tx.oursBillingReview.updateMany({
          where: { ...about, kind: 'dispute', reference, reversesAccess: true },
          data: { reversesAccess: false, resolvedAt: now, resolution: 'dispute-won' },
        });
        return { result: lifted.count ? 'released' : 'recorded', added };
      }
      if (!reverses || !period) return { result: 'recorded', added };
      const interval = { ...about, hostedScope: null as string | null, standardPaidFrom: period.paidFrom };
      const ended = await tx.oursPlanSubscription.updateMany({
        where: { ...interval, standardPaidThrough: { gt: now } },
        // never before it began: the interval stays a valid, finished one.
        // No wait for a renewal payment follows a period that was taken back.
        data: { standardPaidThrough: now > period.paidFrom ? now : period.paidFrom, standardNoGraceAt: now },
      });
      if (ended.count) return { result: 'ended', added };
      // the interval the plan is on has already run out or been ended
      const over = await tx.oursPlanSubscription.updateMany({ where: interval, data: { standardNoGraceAt: now } });
      return { result: over.count ? 'ended-already' : 'recorded', added };
    });
  }

  // OURS (2026-12-18): the provider says the renewal that began at `from`
  // wasn't paid, so the short wait for its payment is over. Only while the
  // plan is still on the period before it: a late notice can't touch a
  // period that has since been paid for.
  async noteRenewalUnpaid(paymentProvider: string, orgId: string, externalId: string, from: Date, now = new Date()) {
    const { count } = await this._transaction.model.$transaction((tx) => tx.oursPlanSubscription.updateMany({
      where: {
        organizationId: orgId, hostedScope: null, paymentProvider, externalId, plan: SCHEDULER_STANDARD.key,
        standardNoGraceAt: null, standardPaidThrough: { lte: from },
      },
      data: { standardNoGraceAt: now },
    }));
    return count === 1;
  }

  // OURS (2026-12-18): lets go of a payment page record at once when the
  // provider refused to make its page, so the owner can try again straight
  // away. Only a record never tied to a page.
  async releaseCheckout(orgId: string, reservationId: string, now = new Date()) {
    const { count } = await this._transaction.model.$transaction((tx) => tx.oursCheckoutReservation.updateMany({
      where: { id: reservationId, organizationId: orgId, hostedScope: null, sessionDigest: null, externalId: null, settledAt: null },
      data: { settledAt: now, outcome: 'unopened' },
    }));
    return count === 1;
  }

  // OURS (2026-12-18): whether a payment page the provider lists is on
  // record and unsettled for the organisation, by the digest of its id. A
  // record that was never tied to its page (the reply was lost after the
  // page was made) is tied now, through the record id the page carries.
  ownsCheckout(orgId: string, paymentProvider: string, checkoutId: string, reference?: string) {
    const sessionDigest = checkoutDigest(checkoutId);
    return this._transaction.model.$transaction(async (tx) => {
      const where: Prisma.OursCheckoutReservationWhereInput = {
        organizationId: orgId, hostedScope: null, paymentProvider, settledAt: null,
      };
      if (await tx.oursCheckoutReservation.count({ where: { ...where, sessionDigest } })) return true;
      if (!reference) return false;
      const { count } = await tx.oursCheckoutReservation.updateMany({
        where: { ...where, id: reference, sessionDigest: null, externalId: null },
        data: { sessionDigest },
      });
      return count === 1;
    });
  }

  // OURS (2026-12-18): gives up payment page records that never became a
  // page: never tied to one, not named on any page the provider listed
  // (seen), and older than UNOPENED_CHECKOUT_MS. Without this, one failed
  // call to the provider would stop the organisation buying for good.
  async abandonUnopenedCheckouts(orgId: string, paymentProvider: string, seen: string[], now = new Date()) {
    const { count } = await this._transaction.model.$transaction((tx) => tx.oursCheckoutReservation.updateMany({
      where: {
        organizationId: orgId, hostedScope: null, paymentProvider, settledAt: null, sessionDigest: null,
        externalId: null, createdAt: { lt: new Date(now.getTime() - UNOPENED_CHECKOUT_MS) },
        ...(seen.length && { id: { notIn: seen } }),
      },
      data: { settledAt: now, outcome: 'unopened' },
    }));
    return count;
  }

  // OURS (2026-12-18): every unsettled payment page record of the
  // organisation is still waiting to be paid (no signed completion has
  // named a subscription for it), so going back to that page makes sense.
  async checkoutResumable(orgId: string, paymentProvider: string) {
    const pages = await this._transaction.model.$transaction((tx) => tx.oursCheckoutReservation.findMany({
      where: { organizationId: orgId, hostedScope: null, paymentProvider, settledAt: null },
      select: { externalId: true },
    }));
    return pages.length > 0 && pages.every((page) => !page.externalId);
  }

  // OURS (2026-12-17): only a completed signed session can bind this
  // immutable link. Keep checking it on renewal after settlement.
  stripeCheckoutState(orgId: string, externalId: string, check?: 'deletion' | 'cycle' | 'unspecified') {
    return this._transaction.model.$transaction(async tx => {
      const where = { organizationId: orgId, paymentProvider: 'stripe', externalId };
      const pages = await tx.oursCheckoutReservation.findMany({
        where: {
          organizationId: orgId, hostedScope: null, paymentProvider: 'stripe', sessionDigest: { not: null },
          OR: [{ externalId, outcome: 'completed' }, { settledAt: null, outcome: null }],
        },
        select: { id: true, externalId: true, settledAt: true, createdAt: true },
      });
      const matches = pages.filter(page => page.externalId === externalId);
      if (matches.length > 1) return 'conflict';
      const page = matches[0];
      // OURS (2026-12-17): without a current customer tag, never create
      // ownership. Require the original settled page and unique local owner.
      // OURS (2026-12-17): only the current, nonterminal Standard
      // subscription may request retries against an already settled page.
      if (check === 'cycle' && !page) return 'unknown';
      const renewal = (check === 'cycle' || check === 'unspecified') && !!page?.settledAt;
      if (check === 'deletion' || renewal) {
        const other = { paymentProvider: 'stripe', externalId, NOT: { organizationId: orgId } };
        if (!page?.settledAt ||
            !(await tx.organization.count({ where: { id: orgId, deletedAt: null } })) ||
            !(await tx.oursBillingSubscription.count({ where: {
              ...where, decided: true, ...(renewal && { terminal: false }),
            } })) ||
            await this.hasOtherPlanOwner(tx, orgId, 'stripe', externalId) ||
            await tx.oursCheckoutReservation.count({ where: other, take: 1 })) return 'conflict';
        const owner = renewal
          ? await this.standardRenewalOwner(tx, orgId, externalId, page)
          : await tx.oursPlanSubscription.count({ where });
        if (!owner) return 'conflict';
      }
      if (page) return page.settledAt ? 'linked' : 'bound';
      return pages.some(page => !page.externalId) ? 'pending' : 'unknown';
    }, { isolationLevel: 'RepeatableRead' });
  }

  // OURS (2026-12-17): before the first paid decision, an unpaid or
  // paused end settles Checkout but leaves the trial on none or on the
  // cancelled predecessor. Only the sole remaining subscription can recover.
  private async standardRenewalOwner(
    tx: Prisma.TransactionClient, orgId: string, externalId: string, page: { id: string; createdAt: Date }
  ) {
    const row = await tx.oursPlanSubscription.findFirst({
      where: { organizationId: orgId, closedAt: null },
      select: { plan: true, paymentProvider: true, externalId: true },
    });
    if (!row) return false;
    if (row.paymentProvider === 'stripe' && row.externalId === externalId) {
      return row.plan === SCHEDULER_STANDARD.key || row.plan === TRIAL_PLAN_KEY;
    }
    const first = row.paymentProvider === 'none' && row.externalId === null;
    const replacement = row.paymentProvider === 'stripe' && !!row.externalId;
    if (row.plan !== TRIAL_PLAN_KEY || !(first || replacement)) return false;

    const where = { organizationId: orgId, paymentProvider: 'stripe' };
    const records = await tx.oursBillingSubscription.findMany({
      where, select: { externalId: true, state: true, decided: true, terminal: true },
    });
    // The discovery read itself can advance liveRevision before the
    // second read. It does not turn an ended decision into a live one.
    const prior = new Set<string>();
    for (const record of records) {
      if (!record.decided || record.state !== 'ended') return false;
      if (record.externalId === externalId) continue; // checked nonterminal by the caller
      if (!record.terminal) return false;
      prior.add(record.externalId);
    }
    if (row.externalId && !prior.has(row.externalId)) return false;

    const pages = await tx.oursCheckoutReservation.findMany({
      where: {
        ...where, id: { not: page.id },
        OR: [{ settledAt: null }, { externalId: { not: null } }, { outcome: 'completed' }],
      },
      select: { externalId: true, settledAt: true, createdAt: true, outcome: true },
    });
    // An open, unaccounted-for or newer purchase makes this ambiguous.
    return pages.every(p => p.settledAt && p.outcome === 'completed' && p.externalId &&
      prior.has(p.externalId) && p.createdAt < page.createdAt);
  }

  // OURS (2026-12-17): a trial row can also mean unpaid or paused.
  // A returning scheduler customer needs a decided, permanent end, and
  // no other subscription or open page that could still take payment.
  schedulerCheckoutState(orgId: string, current: CurrentBilling) {
    return this._transaction.model.$transaction(
      tx => this.checkSchedulerCheckout(tx, orgId, current),
      { isolationLevel: 'RepeatableRead' }
    );
  }

  private async checkSchedulerCheckout(
    tx: Prisma.TransactionClient, orgId: string, current: CurrentBilling
  ): Promise<'ready' | 'blocked' | 'pending'> {
    // OURS (2026-12-17): a preflight can go stale before the provider
    // calls openCheckout. Recheck both unique signup rows under the plan lock.
    if (standardRequested()) {
      if (!standardSales() || trialOnlyMode()) return 'blocked';
      const markers = await tx.oursUsageCounter.count({
        where: {
          organizationId: orgId, period: 'lifetime', used: 1,
          metric: { in: ['publicTrialSignups', 'schedulerTrialSignups'] },
        },
      });
      if (markers !== 2) return 'blocked';
    }
    const { paymentProvider, externalId } = current;
    if (externalId ? paymentProvider !== 'stripe' : paymentProvider !== 'none') return 'blocked';
    const now = new Date();
    const row = await tx.oursPlanSubscription.findFirst({
      where: {
        organizationId: orgId, hostedScope: null, plan: TRIAL_PLAN_KEY, paymentProvider, externalId, closedAt: null, ...notHeld(now),
        ...(externalId && { trialEndsAt: { lte: now } }),
      },
      select: { id: true },
    });
    if (!row) return 'blocked';
    const where = { organizationId: orgId, paymentProvider: 'stripe' };
    if (await tx.oursCheckoutReservation.count({ where: { ...where, settledAt: null } })) return 'pending';
    const records = await tx.oursBillingSubscription.findMany({
      where, select: { externalId: true, state: true, decided: true, terminal: true },
    });
    const ended = records.every(r => r.decided && r.terminal && r.state === 'ended') &&
      (!externalId || records.some(r => r.externalId === externalId));
    return ended ? 'ready' : 'blocked';
  }

  // Right before a payment page that can start a subscription opens: records
  // it, unless account closure has taken the organisation or holds it
  // (holdAccount). Takes the plan row first with a conditional update, so it
  // waits while a closure or a billing decision holds the row and then sees
  // what that wrote. Answers the record's id, or null when the organisation
  // is closed or held (or has no plan row): open no page.
  openCheckout(orgId: string, paymentProvider: string, scheduler?: CurrentBilling) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursPlanSubscription.updateMany({
        where: { organizationId: orgId, hostedScope: null, closedAt: null, ...notHeld(new Date()) },
        data: { updatedAt: new Date() },
      });
      if (count !== 1) {
        return null;
      }
      // Repeat the check under the same row lock as settlement and billing
      // decisions. Two tabs can both have seen an available offer.
      if (standardRequested() && (!scheduler || paymentProvider !== 'stripe')) return null;
      if (scheduler && (await this.checkSchedulerCheckout(tx, orgId, scheduler)) !== 'ready') return null;
      const { id } = await tx.oursCheckoutReservation.create({
        data: { organizationId: orgId, paymentProvider },
        select: { id: true },
      });
      return id;
    });
  }

  // Ties a recorded payment page to the provider's id for it, once the page
  // exists and before its link is given out; only a digest of the id is
  // kept. Throws when it can't, and then the link mustn't be given out: the
  // record stays open, and account closure waits until a person checks.
  async bindCheckout(orgId: string, reservationId: string, checkoutId: string) {
    if (!checkoutId) {
      throw new Error('The payment page has no id');
    }
    const { count } = await this._transaction.model.$transaction((tx) =>
      tx.oursCheckoutReservation.updateMany({
        where: { id: reservationId, organizationId: orgId, hostedScope: null, sessionDigest: null, settledAt: null },
        data: { sessionDigest: checkoutDigest(checkoutId) },
      })
    );
    if (count !== 1) {
      throw new Error('The payment page record could not be tied to the page');
    }
  }

  // Settles the record of a payment page the provider says is over: only the
  // one tied to that page's own id, opened for the same organisation with
  // the same provider. An expired page started nothing, so it settles now.
  // A completed one is tied to the subscription its signed completion names,
  // once (a record already tied to another stays open for a person), and
  // settles when a decision about that subscription has been applied for
  // the organisation: now, if one already was, or with that decision
  // (applyBillingUpdate), whichever is saved second. A record kept from a
  // read that couldn't be applied, or of a subscription the plan moved off,
  // is no decision. Takes the plan row first, so it waits its turn with the
  // organisation's decisions and closure. Once only: a repeat finds it
  // settled. Leaves the plan alone, so it is as safe after account closure
  // as before it.
  settleCheckout(paymentProvider: string, checkout: CheckoutOutcome) {
    const { orgId, subscription } = checkout;
    const sessionDigest = checkoutDigest(checkout.checkoutId);
    return this._transaction.model.$transaction(async (tx): Promise<CheckoutResult> => {
      await tx.oursPlanSubscription.updateMany({ where: { organizationId: orgId }, data: { updatedAt: new Date() } });
      const page = await tx.oursCheckoutReservation.findFirst({
        where: { organizationId: orgId, hostedScope: null, paymentProvider, sessionDigest },
        select: { id: true, settledAt: true, externalId: true },
      });
      if (!page) {
        return { result: 'unknown' };
      }
      if (page.settledAt) {
        return { result: 'already', page: page.id };
      }
      if (!subscription) {
        const { count } = await tx.oursCheckoutReservation.updateMany({
          where: { id: page.id, organizationId: orgId, settledAt: null, externalId: null },
          data: { settledAt: new Date(), outcome: 'expired' },
        });
        return count ? { result: 'settled', page: page.id } : { result: 'unconfirmed', page: page.id };
      }
      if (page.externalId !== subscription) {
        const { count } = await tx.oursCheckoutReservation.updateMany({
          where: { id: page.id, organizationId: orgId, settledAt: null, externalId: null },
          data: { externalId: subscription },
        });
        if (!count) {
          return { result: 'unconfirmed', page: page.id };
        }
      }
      const settled = await this.settleCompleted(tx, orgId, paymentProvider, subscription);
      return settled.includes(page.id) ? { result: 'settled', page: page.id } : { result: 'waiting', page: page.id };
    });
  }

  // Settles the records of payment pages that completed with this
  // subscription for the organisation, once a decision about it has been
  // applied for the organisation (decided). Answers their ids.
  private async settleCompleted(
    tx: Prisma.TransactionClient,
    orgId: string,
    paymentProvider: string,
    externalId: string
  ) {
    const decided = await tx.oursBillingSubscription.count({
      where: { organizationId: orgId, paymentProvider, externalId, decided: true },
    });
    if (!decided) {
      return [];
    }
    const pages = await tx.oursCheckoutReservation.findMany({
      where: { organizationId: orgId, paymentProvider, externalId, settledAt: null, sessionDigest: { not: null } },
      select: { id: true },
    });
    if (!pages.length) {
      return [];
    }
    const ids = pages.map(({ id }) => id);
    await tx.oursCheckoutReservation.updateMany({
      where: { id: { in: ids }, organizationId: orgId, settledAt: null },
      data: { settledAt: new Date(), outcome: 'completed' },
    });
    return ids;
  }

  // Account closure's view of the organisations a user owns: who owns them
  // and their billing, without changing anything (the preview).
  accountClosure(userId: string, orgIds: string[]) {
    return this._transaction.model.$transaction((tx) => this.readClosure(tx, userId, orgIds, false));
  }

  // The check right before each of upstream's cancellations, all or none.
  // Takes the plan row of every organisation the user owns, in a fixed order
  // (making a missing one, as closeAccount does), reads who owns them and
  // their billing, and runs check on that; check throwing changes nothing.
  // Otherwise, in the same step, the ones that go are held for one closure
  // attempt (attempt: its own token, never the user's id, so two tabs of the
  // same account are two attempts): no payment page opens for them and no
  // plan is set by hand while upstream cancels, and closeAccount or
  // releaseAccount lets go. until: when the hold lapses, or null while one of
  // upstream's cancellation calls may be running, so it never lapses by
  // itself then. check decides whether another attempt's hold stops this
  // one. Nothing outside the database runs while the rows are taken.
  holdAccount(
    userId: string,
    attempt: string,
    orgIds: string[],
    trialEndsAt: Date,
    until: Date | null,
    check: (closure: AccountClosure) => void
  ) {
    const ids = [...new Set(orgIds)].sort();
    return this._transaction.model.$transaction(async (tx) => {
      await tx.oursPlanSubscription.createMany({
        data: ids.map((organizationId) => ({ organizationId, plan: TRIAL_PLAN_KEY, trialEndsAt })),
        skipDuplicates: true,
      });
      const closure = await this.readClosure(tx, userId, ids, true);
      check(closure);
      const sole = closure.sole.map(({ organizationId }) => organizationId);
      if (sole.length) {
        await tx.oursPlanSubscription.updateMany({
          where: { organizationId: { in: sole } },
          data: { closingBy: attempt, closingUntil: until },
        });
      }
      return closure;
    });
  }

  // Lets go of one closure attempt's hold on these organisations (it stopped
  // before the last check, and none of its cancellation calls is running).
  // Only that attempt's: another attempt's hold is left as it is. A closed
  // one stays closed.
  async releaseAccount(attempt: string, orgIds: string[]) {
    // an empty filter would match every hold
    if (!attempt) {
      return;
    }
    await this._plan.model.oursPlanSubscription.updateMany({
      where: { organizationId: { in: [...new Set(orgIds)] }, closingBy: attempt },
      data: { closingBy: null, closingUntil: null },
    });
  }

  // The last check of an account closure, all or none. Takes the plan row of
  // every organisation the user owns, in a fixed order, first making a
  // missing one (the trial a first visit would start, ending at
  // trialEndsAt), so payment pages, billing decisions and another owner's
  // closure for any of them wait. Only then reads who owns them and their
  // billing, and runs check on that; check throwing changes nothing.
  // Otherwise, in the same step, the user leaves the shared ones and the sole
  // ones are marked closed, so two owners closing their accounts at once
  // can't each leave the business to the other. After this, openCheckout
  // refuses the closed ones, which no longer need a hold: the closure
  // attempt that held them (attempt, which check has found still holds every
  // one) lets go in the same step. Another attempt's hold is left as it is.
  closeAccount(
    userId: string,
    orgIds: string[],
    trialEndsAt: Date,
    check: (closure: AccountClosure) => void,
    attempt?: string
  ) {
    const ids = [...new Set(orgIds)].sort();
    return this._transaction.model.$transaction(async (tx) => {
      await tx.oursPlanSubscription.createMany({
        data: ids.map((organizationId) => ({ organizationId, plan: TRIAL_PLAN_KEY, trialEndsAt })),
        skipDuplicates: true,
      });
      const closure = await this.readClosure(tx, userId, ids, true);
      check(closure);
      if (closure.shared.length) {
        await tx.userOrganization.deleteMany({
          where: { organizationId: { in: closure.shared }, userId, role: Role.SUPERADMIN },
        });
      }
      const sole = closure.sole.map(({ organizationId }) => organizationId);
      if (sole.length) {
        await tx.oursPlanSubscription.updateMany({
          where: { organizationId: { in: sole }, closedAt: null },
          data: { closedAt: new Date() },
        });
        if (attempt) {
          await tx.oursPlanSubscription.updateMany({
            where: { organizationId: { in: sole }, closingBy: attempt },
            data: { closingBy: null, closingUntil: null },
          });
        }
        // OURS (2026-12-21): a business that never reached Autumn is set
        // aside with it, so no later read of Autumn brings it back (step 8)
        await tx.oursAutumnCustomer.updateMany({
          where: { organizationId: { in: sole }, state: 'pending' },
          data: { state: 'closed' },
        });
        // OURS (2026-12-27): before upstream clears where they are
        await listChannelPictures(tx, sole);
      }
      return closure;
    });
  }

  // lock: take each plan row (it must exist) in the order given before
  // reading anything else, so the owners read are the ones after any closure
  // that held a row first
  private async readClosure(tx: Prisma.TransactionClient, userId: string, orgIds: string[], lock: boolean) {
    const select = { ...closureSelect, hostedScope: true };
    const plans: (Prisma.OursPlanSubscriptionGetPayload<{ select: typeof select }> | null)[] = [];
    for (const organizationId of orgIds) {
      plans.push(
        lock
          ? await tx.oursPlanSubscription.update({
              where: { organizationId },
              data: { updatedAt: new Date() },
              select,
            })
          : await tx.oursPlanSubscription.findUnique({ where: { organizationId }, select })
      );
    }
    const owners = await tx.userOrganization.findMany({
      where: { organizationId: { in: orgIds }, role: Role.SUPERADMIN },
      select: {
        organizationId: true,
        userId: true,
        disabled: true,
        user: { select: { activated: true, deletedAt: true } },
      },
    });
    const closure: AccountClosure = { sole: [], shared: [], lost: [] };
    for (const [index, organizationId] of orgIds.entries()) {
      const plan = plans[index];
      const others = owners.filter((owner) => owner.organizationId === organizationId && owner.userId !== userId);
      if (!owners.some((owner) => owner.organizationId === organizationId && owner.userId === userId)) {
        closure.lost.push(organizationId);
      } else if (!plan?.closedAt && others.some((o) => !o.disabled && o.user.activated && !o.user.deletedAt)) {
        closure.shared.push(organizationId);
      } else {
        const subscriptions = await tx.oursBillingSubscription.findMany({
          where: { organizationId },
          select: { paymentProvider: true, externalId: true, state: true, terminal: true },
        });
        const openCheckouts = await tx.oursCheckoutReservation.count({ where: { organizationId, settledAt: null } });
        const inactiveOwners = others.filter((o) => !o.disabled && !o.user.deletedAt && !o.user.activated).length;
        // the closure's checks take the row first, so a plan change on the
        // plan screen (AutumnSubscription.fenced) either sees the hold or
        // is seen here
        const autumnSelect = { state: true, status: true, changingUntil: true } as const;
        const autumn = lock
          ? (await tx.oursAutumnCustomer.updateMany({ where: { organizationId }, data: { updatedAt: new Date() } })).count
            ? await tx.oursAutumnCustomer.findUnique({ where: { organizationId }, select: autumnSelect })
            : null
          : await tx.oursAutumnCustomer.findUnique({ where: { organizationId }, select: autumnSelect });
        closure.sole.push({ organizationId, plan, subscriptions, openCheckouts, inactiveOwners, autumn });
      }
    }
    return closure;
  }

  // A paid subscription is over: back to an ended trial, so new work stops
  // until the owner picks a plan. Only the subscription the plan is on can
  // end it, so a late event about an older one changes nothing. A plan that
  // already ended with this subscription takes the end's date, which can
  // move when a delivery read earlier is saved later. orFreeTrial: the
  // subscription was seen paid up for the organisation, so a free trial it
  // replaced ends with it too, for a confirmation saved after the end or
  // never applied. True when a paid plan (or that free trial) ended.
  private async endOn(
    tx: Prisma.TransactionClient,
    orgId: string,
    paymentProvider: string,
    externalId: string,
    endedAt: Date,
    orFreeTrial = false
  ) {
    // the plan row is already held by this transaction
    const row = await tx.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: planSelect });
    const onIt = row?.paymentProvider === paymentProvider && row.externalId === externalId;
    // "none": never had a paid plan
    const ends =
      (onIt && row.plan !== TRIAL_PLAN_KEY) ||
      (orFreeTrial && row?.plan === TRIAL_PLAN_KEY && row.paymentProvider === 'none');
    const moves = onIt && row.plan === TRIAL_PLAN_KEY && row.trialEndsAt?.getTime() !== endedAt.getTime();
    if (ends || moves) {
      await tx.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: {
          plan: TRIAL_PLAN_KEY, paymentProvider, externalId, trialEndsAt: endedAt,
          // Stamp an undated pre-upgrade row before losing its only identifier.
          ...(onIt && paymentProvider === 'stripe' && row.plan === SCHEDULER_STANDARD.key &&
            row.standardPeriodRequired == null && { standardPeriodRequired: true }),
        },
        select: { id: true },
      });
    }
    return ends;
  }

  async getUsage(orgId: string, period: string) {
    const rows = await this._usage.model.oursUsageCounter.findMany({
      where: { organizationId: orgId, period },
      select: { metric: true, used: true },
    });
    return Object.fromEntries(rows.map((r) => [r.metric, r.used])) as Record<string, number>;
  }

  // Takes one unit if any is left, in a single conditional update, so double
  // clicks and parallel requests can't go past the limit.
  async claim(orgId: string, period: string, metric: string, limit: number, minimum = 0) {
    try {
      await this._usage.model.oursUsageCounter.upsert({
        where: {
          organizationId_period_metric: { organizationId: orgId, period, metric },
        },
        create: { organizationId: orgId, period, metric },
        update: {},
        select: { id: true },
      });
    } catch (e) {
      // a parallel request created the row first, which is all we need
      if (!isUniqueClash(e)) {
        throw e;
      }
    }
    const { count } = await this._usage.model.oursUsageCounter.updateMany({
      // OURS (2026-12-17): the pilot must claim exactly the reviewed next unit.
      where: { organizationId: orgId, period, metric, used: { gte: Math.max(0, minimum), lt: limit } },
      data: { used: { increment: 1 } },
    });
    return count === 1;
  }

  // OURS (2026-12-17): the paid interval, subscription and counter must
  // still agree after waiting for concurrent billing and usage writes.
  claimStandard(orgId: string, period: string, metric: string, limit: number, standard: StandardReservation) {
    return this._transaction.model.$transaction(async tx => {
      const row = await lockStandard(tx, orgId);
      requirePayment(row, standard);
      const key = { organizationId: orgId, period, metric };
      await tx.oursUsageCounter.createMany({ data: [key], skipDuplicates: true });
      const result = await tx.oursUsageCounter.updateMany({
        where: { ...key, used: { gte: 0, lt: limit } }, data: { used: { increment: 1 } },
      });
      requirePayment(row, standard);
      return result.count === 1;
    });
  }

  // returns a unit when the work it paid for didn't happen
  giveBack(orgId: string, period: string, metric: string) {
    return this._usage.model.oursUsageCounter.updateMany({
      where: { organizationId: orgId, period, metric, used: { gt: 0 } },
      data: { used: { decrement: 1 } },
    });
  }

  async aiSpendUsd(orgId: string, from: Date, to: Date) {
    const { _sum } = await this._aiUsage.model.oursAiUsage.aggregate({
      where: { organizationId: orgId, createdAt: { gte: from, lt: to } },
      _sum: { costUsd: true },
    });
    return Number(_sum.costUsd || 0);
  }
}
