// OURS: which plan an organisation is on and what it has used this billing month
// (Milestone 7). Every query is scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { keepsBillingDate, PAID_PLANS, TRIAL_PLAN_KEY } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import type { BillingUpdate } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

const isUniqueClash = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

// a paid-up or ended decision from a payment provider
export type BillingDecision = Exclude<BillingUpdate, { state: 'ignore' }>;

// What applying a decision did, for PlanService's log.
export type BillingResult =
  // the plan is now on this subscription (other: the live one it replaced)
  | { result: 'started'; other?: string }
  // a renewal, or the same decision again
  | { result: 'unchanged' }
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
  | { result: 'other-organisation' };

const planSelect = {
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
} as const;
type BillingRecord = Prisma.OursBillingSubscriptionGetPayload<{ select: typeof recordSelect }>;

// When a subscription's current end started, once a read that saw it ended
// is counted. from: the billing revision the read started at. A read that
// started after the subscription was last seen live (from >= liveRevision)
// is in the current end, which starts at the earliest such read's end date,
// so an unpaid/paused read and a cancellation date the end the same
// whichever is saved first — including when another subscription moved
// billingRevision before the first end read saved, leaving tentative date
// evidence on the still-live record for the next decision. endedRevision
// records the billing revision at which the first end (or tentative end) in
// this stretch was saved (never lowered by a later stale read), so a live
// read with from > endedRevision is guaranteed to have started after that
// end committed. latest: the read is the decision being applied, so it is
// in the current end even when a live sighting saved late can't be placed
// before or after it; the end is then dated from it alone, and counts as
// read after that sighting, so later reads of the same end keep its date
// until the subscription is seen live again. savedAt: the billing revision
// the write runs at (defaults to from). null: the read may be from before
// the subscription was last live, or wouldn't move the end date earlier.
const endWith = (
  known: BillingRecord,
  endedAt: Date,
  from: number,
  latest: boolean,
  savedAt: number = from
) => {
  const afterLive = from >= known.liveRevision;
  if (afterLive && known.endedRevision !== null && known.endedRevision >= known.liveRevision) {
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

@Injectable()
export class PlanRepository {
  constructor(
    private _plan: PrismaRepository<'oursPlanSubscription'>,
    private _usage: PrismaRepository<'oursUsageCounter'>,
    private _aiUsage: PrismaRepository<'oursAiUsage'>,
    private _transaction: PrismaTransaction
  ) {}

  getPlan(orgId: string) {
    return this._plan.model.oursPlanSubscription.findUnique({
      where: { organizationId: orgId },
      select: planSelect,
    });
  }

  // the first time we see an organisation it starts a trial; an existing row
  // is never changed here
  async startTrial(orgId: string, trialEndsAt: Date) {
    try {
      return await this._plan.model.oursPlanSubscription.upsert({
        where: { organizationId: orgId },
        create: { organizationId: orgId, plan: 'trial', trialEndsAt },
        update: {},
        select: planSelect,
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
  // subscription).
  setPlan(orgId: string, plan: string, paymentProvider: string, externalId?: string, startedAt?: Date) {
    return this._plan.model.oursPlanSubscription.upsert({
      where: { organizationId: orgId },
      create: { organizationId: orgId, plan, paymentProvider, externalId, ...(startedAt ? { startedAt } : {}) },
      update: { plan, paymentProvider, externalId, trialEndsAt: null, ...(startedAt ? { startedAt } : {}) },
      select: planSelect,
    });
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
    if (!sighting || sighting.update.orgId !== orgId || !PAID_PLANS.some((p) => p.key === sighting.update.planKey)) {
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
        ? await tx.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: { billingRevision: true } })
        : null;
      if (!row) {
        return 0;
      }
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
  // allowance month's start when the provider gives none. The plan row must
  // exist (PlanService.current makes it).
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
  // invalidating concurrent live deliveries into retries.
  applyBillingUpdate(
    paymentProvider: string,
    update: BillingDecision,
    observedAt: Date,
    readFrom?: number,
    coalesceLive = false
  ) {
    const { orgId, externalId } = update;
    const live = update.state === 'live';
    return this._transaction.model.$transaction(async (tx): Promise<BillingResult> => {
      const { billingRevision, ...before } = await tx.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: { updatedAt: new Date() },
        select: { billingRevision: true, ...planSelect },
      });
      let coalesced: BillingRecord | null = null;
      if (readFrom !== undefined && readFrom !== billingRevision) {
        if (
          coalesceLive &&
          update.state === 'live' &&
          before.paymentProvider === paymentProvider &&
          before.externalId === externalId &&
          before.plan === update.planKey
        ) {
          const planKey = update.planKey;
          if (PAID_PLANS.some((p) => p.key === planKey)) {
            const existing = await tx.oursBillingSubscription.findFirst({
              where: { organizationId: orgId, paymentProvider, externalId },
              select: recordSelect,
            });
            if (
              existing &&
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
          await this.keepSighting(tx, paymentProvider, update, readFrom, billingRevision, observedAt);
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
      let count = 0;
      let known = coalesced;
      if (!known) {
        ({ count } = await tx.oursBillingSubscription.createMany({
          data: [
            {
              organizationId: orgId,
              paymentProvider,
              externalId,
              state: update.state,
              terminal: !live && update.terminal === true,
              observedAt,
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
        }));
        known = count
          ? null
          : await tx.oursBillingSubscription.findFirst({
              where: { organizationId: orgId, paymentProvider, externalId },
              select: recordSelect,
            });
        if (!count && !known) {
          return { result: 'other-organisation' };
        }
      }
      await tx.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: { billingRevision: saved },
        select: { id: true },
      });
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
          return { result: 'ended-before' };
        }
        wasLive = known.liveRevision > 0;
        const end = live ? null : endWith(known, update.endedAt, billingRevision, true)!;
        endedAt = end?.endedAt || null;
        await tx.oursBillingSubscription.updateMany({
          where: { id: known.id, organizationId: orgId },
          data: live
            ? { state: 'live', observedAt, liveRevision: saved, endedAt: null, endedRevision: null, latestEndedAt: null }
            : {
                state: 'ended',
                terminal: known.terminal || update.terminal === true,
                observedAt,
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
        return { result: ends ? 'ended' : 'recorded' };
      }
      const row = await tx.oursPlanSubscription.findUnique({ where: { organizationId: orgId }, select: planSelect });
      if (row?.paymentProvider === paymentProvider && row.externalId === externalId && row.plan === update.planKey) {
        // a renewal, or the same event twice: keep startedAt, which the
        // fair-use month counts from
        return { result: 'unchanged' };
      }
      // read after every decision saved, so it wins over the subscription
      // the plan is on; a paid plan on another one may mean paying twice.
      // A plan that ended (back on "trial") is no second payment.
      const other =
        row && row.plan !== TRIAL_PLAN_KEY && row.paymentProvider === paymentProvider && row.externalId !== externalId
          ? row.externalId
          : null;
      await tx.oursPlanSubscription.update({
        where: { organizationId: orgId },
        data: {
          plan: update.planKey,
          paymentProvider,
          externalId,
          trialEndsAt: null,
          ...(keepsBillingDate(row, paymentProvider, externalId) ? {} : { startedAt: update.billingAnchor || observedAt }),
        },
        select: { id: true },
      });
      return other ? { result: 'started', other } : { result: 'started' };
    });
  }

  // A read saved after another decision for the organisation (stale), or a
  // discovery read made before the organisation's revision was known (from is
  // undefined), isn't applied: the provider may have changed since. What it
  // saw is still true of the time it was read, so it is kept, and the outcome
  // doesn't depend on which delivery finished first:
  // - seen live: whenever new live evidence is recorded (a new record, a
  //   known live record — including when liveRevision already matches
  //   billingRevision after another renewal, clearing any tentative end date
  //   so an earlier in-flight unpaid read must retry even if the follow-up
  //   read is interrupted — a non-terminal ended record not already sighted
  //   at this revision, a terminal ended record never seen live before, or a
  //   terminal ended record where from > endedRevision proves a recovery
  //   after the first end committed), liveRevision and the plan's
  //   billingRevision advance together in this transaction. Earlier reads
  //   then retry instead of slipping through, and overlapping reads started
  //   after the sighting know they came after it (from >= liveRevision). A
  //   free trial the subscription replaced ends with an ended record, as if
  //   this confirmation had been saved before the end. Nothing is written and
  //   billingRevision does not advance for an unsupported price, a
  //   subscription on record for another organisation (blocked insert), a
  //   duplicate stale live sighting on a non-terminal ended record already at
  //   billingRevision (prevents concurrent recovery sightings livelocking
  //   each other), or a pre-end/unplaced live read arriving after a terminal
  //   end already known live (preserves the earlier end date without evidence
  //   of a recovery);
  // - seen ended, after it was last seen live: on an ended record the
  //   current end moves earlier (updating the plan's end date); on a still-
  //   live record it keeps tentative date evidence (endedAt, endedRevision)
  //   for the next decision without changing state, terminal, billingRevision
  //   or the plan's active status.
  // Nothing about the plan's active status changes (no access is granted or
  // revoked from a stale read alone).
  // Returns the organisation's billingRevision after this call.
  private async keepSighting(
    tx: Prisma.TransactionClient,
    paymentProvider: string,
    update: BillingDecision,
    from: number | undefined,
    billingRevision: number,
    observedAt: Date
  ): Promise<number> {
    const { orgId, externalId } = update;
    if (update.state === 'live') {
      if (!PAID_PLANS.some((p) => p.key === update.planKey)) {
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
        const liveRevision = Math.max(known.liveRevision, seenLive);
        await tx.oursBillingSubscription.updateMany({
          where: { id: known.id, organizationId: orgId },
          data: { liveRevision, endedAt: null, endedRevision: null },
        });
        await tx.oursPlanSubscription.update({
          where: { organizationId: orgId },
          data: { billingRevision: liveRevision },
          select: { id: true },
        });
        return liveRevision;
      }
      if (known.terminal && known.liveRevision > 0) {
        // ended for good and already known live: only a read started after
        // the first end committed proves a real recovery in between
        if (from === undefined || known.endedRevision === null || from <= known.endedRevision) {
          return billingRevision;
        }
      } else if (
        !known.terminal &&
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
      // The sighting may be later than the start of the end on record, so
      // the end is dated from the latest decision. One that ended for good
      // can't be live after it, so it counts as read after the sighting and
      // later reads of the same end join it; otherwise the next read dates it.
      const endedAt = known.latestEndedAt || known.endedAt!;
      await tx.oursBillingSubscription.updateMany({
        where: { id: known.id, organizationId: orgId },
        data: { liveRevision, endedAt, endedRevision: known.terminal ? liveRevision : null },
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
      // an end has nothing to set it against: the next read records it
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
        data: { plan: TRIAL_PLAN_KEY, paymentProvider, externalId, trialEndsAt: endedAt },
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
  async claim(orgId: string, period: string, metric: string, limit: number) {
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
      where: { organizationId: orgId, period, metric, used: { lt: limit } },
      data: { used: { increment: 1 } },
    });
    return count === 1;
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
