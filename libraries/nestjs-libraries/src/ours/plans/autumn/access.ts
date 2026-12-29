// OURS (2026-12-21): what a workspace billed by Autumn may do, from the
// local copy of its plan (step 7). Shared by PlanService, which checks before
// the work, and standard.write.ts, which checks again as the work commits.
import type { OursAutumnCustomer } from '@prisma/client';
import type { PlanDefinition } from '../plans.config';
import { trialOnlyMode } from '../plans.config';
import { refundEnds } from './agreement';
import { findOffer, offerOf, trialPostLimit } from './offers';
import type { AutumnPlanState } from './customers';
import { features } from './validation';

// A workspace billed by Autumn (OURS_BILLING_MODE=autumn) with its row in
// the local copy. Access and limits come from that copy, so
// posting never waits on Autumn (ours/docs/autumn-billing.md, "Limits and
// access"). Our plans are scheduling only: their limits are the scheduler
// plans', with channels and posts as Autumn grants them.
export type AutumnAccess = {
  status: AutumnPlanState['status'] | 'pending';
  balances: AutumnPlanState['balances'];
  // a cancelled plan that has run out, or a sign-up never set up in Autumn
  ended: boolean;
  // OURS (2026-12-23): cancelled for a full refund that a person still has to send
  refunding?: boolean;
  // OURS (2026-12-28): false when that payment never went through
  owed?: boolean;
  // OURS (2026-12-24): the smaller plan they have asked to move to, and when.
  // Until then no more channels than it includes can be connected.
  movingTo?: { name: string; channels: number; on: Date | null };
  // the bigger one they have asked to move to, which they don't have yet
  movingUp?: { name: string; channels: number; on: Date | null };
  // OURS (2026-12-27): how many posts the running trial can schedule, counted
  // since it started. paidFrom: when the paid plan starts and the limit goes,
  // or null when the trial has been cancelled.
  trialPosts?: { limit: number; since: Date | null; paidFrom: Date | null };
};

const PENDING_FOR = 14 * 24 * 60 * 60 * 1000;

const autumnGranted = (balances: AutumnPlanState['balances'], feature: string, fallback: number) => {
  const granted = balances[feature]?.granted;
  return typeof granted === 'number' && Number.isFinite(granted) && granted >= 0 ? granted : fallback;
};

// OURS (2026-12-22): a trial from before the move has reached its end. Autumn
// can still list it for a moment, which would read as a paid plan; it never
// becomes one. Standard bought later has no trial end.
export const carriedTrialOver = (
  row: { carriedTrialEndsAt?: Date | null } | null, plan: { status: string; trialEndsAt: Date | null }, now: Date
) => !!row?.carriedTrialEndsAt && ['trialing', 'active', 'canceling'].includes(plan.status) && !!plan.trialEndsAt && +plan.trialEndsAt <= +now;

// Autumn's answer, with such a trial read as no plan.
export const settledPlan = (row: { carriedTrialEndsAt?: Date | null } | null, plan: AutumnPlanState, now: Date): AutumnPlanState =>
  carriedTrialOver(row, plan, now) ? { ...plan, planId: null, status: 'none', ending: false, nextPlanId: null, nextStartsAt: null } : plan;

// OURS (2026-12-23): whether a saved plan is set to end. "ending" is only read
// where the status can't say it, so a row saved before it was kept, or while an
// older version of the app ran, is never misread.
export const savedEnding = (row: { status: string; ending: boolean }) =>
  row.status === 'canceling' || (row.status === 'past_due' && row.ending);

// OURS (2026-12-28): whether someone who has ended their plan (refundAskedAt) gets
// a payment back: only one made in the 14 days before they did. Otherwise the
// payment those days are for never went through (customers.ts, endUnpaid).
export const owesRefund = (row: { refundAskedAt: Date | null; paidFrom: Date | null }) =>
  !!row.refundAskedAt && !!row.paidFrom && refundEnds(row.paidFrom) >= row.refundAskedAt;

export function autumnPlan(copy: OursAutumnCustomer, now: Date) {
  const balances = (copy.balances && typeof copy.balances === 'object' ? copy.balances : {}) as AutumnPlanState['balances'];
  // a workspace from before the move whose trial is over has no plan to wait for
  const carriedOver = copy.state === 'pending' && !!copy.carriedTrialEndsAt && +copy.carriedTrialEndsAt <= +now;
  const pending = copy.state === 'pending' && !carriedOver;
  // set aside: the business closed before it reached Autumn
  const none = carriedOver || copy.state === 'closed';
  const status = pending ? 'pending' : none ? 'none' : copy.status as AutumnAccess['status'];
  // Autumn reads the plan again just after the trial or period ends (the
  // daily check); until then a running trial or renewal carries on, but a
  // cancelled plan stops when its period does.
  // OURS (2026-12-22): a trial from before the move never charges, so it
  // stops at its end too. A new sign-up has nothing to use until its owner
  // starts the free trial with a card, so waiting for Autumn gives no access;
  // only a carried trial keeps going while it waits.
  const ends = copy.periodEnd ?? copy.trialEndsAt;
  // OURS (2026-12-23): cancelled for a full refund, so it's over already
  const refunding = !!copy.refundAskedAt && copy.status !== 'none';
  const ended = refunding ? true : pending ? !copy.carriedTrialEndsAt || +copy.createdAt + PENDING_FOR <= +now
    : savedEnding(copy) ? !!ends && +ends <= +now
    : carriedTrialOver(copy, copy, now);
  const { plan: sold } = offerOf(copy.planId);
  const channels = autumnGranted(balances, features.channels, sold.limits.channels);
  const next = findOffer(copy.nextPlanId)?.plan;
  const move = next && { name: next.name, channels: next.limits.channels, on: copy.nextStartsAt };
  const movingTo = move && move.channels < channels && move;
  const movingUp = move && move.channels > channels && move;
  const inTrial = status === 'pending' || status === 'trialing' ||
    (status === 'canceling' && !!copy.trialEndsAt && +copy.trialEndsAt > +now);
  // By the trial's own end, not Autumn's next answer: no one paying is held to it.
  const trialPosts = !ended && inTrial && copy.trialPostsPerChannel && copy.trialEndsAt && +copy.trialEndsAt > +now
    ? { limit: trialPostLimit(sold, copy.trialPostsPerChannel), since: copy.planStartedAt, paidFrom: savedEnding(copy) ? null : copy.trialEndsAt }
    : undefined;
  const access: AutumnAccess = { status, balances, ended, ...(refunding && { refunding, owed: owesRefund(copy) }), ...(movingTo && { movingTo }), ...(movingUp && { movingUp }), ...(trialPosts && { trialPosts }) };
  const plan: PlanDefinition = {
    ...sold,
    limits: {
      ...sold.limits,
      channels: movingTo ? movingTo.channels : channels,
      postsScheduled: autumnGranted(balances, features.postsScheduled, sold.limits.postsScheduled),
    },
  };
  return {
    row: {
      plan: plan.key, hostedScope: null as string | null, startedAt: copy.createdAt, trialEndsAt: copy.trialEndsAt,
      paymentProvider: 'autumn', externalId: null as string | null, billedBy: access,
      standardPeriodRequired: null as boolean | null, standardPaidFrom: null as Date | null,
      standardPaidThrough: null as Date | null, standardNoGraceAt: null as Date | null,
    },
    plan,
    status: (ended || status === 'none' || status === 'past_due' ? 'ended' : inTrial ? 'trial' : 'active') as
      'ended' | 'trial' | 'active',
  };
}

// OURS (2026-12-27): new work waits for a payment, and the plan goes on.
export const paymentFailed = (access: AutumnAccess) => access.status === 'past_due' && !access.ended && !access.refunding;

// Why a workspace billed by Autumn can't start new work.
export const autumnStopped = (access: AutumnAccess, trialOnly = trialOnlyMode()) => {
  if (access.status === 'pending') {
    return 'We’re still setting up your account. Please try again in a minute, or get in touch if this doesn’t change.';
  }
  if (access.refunding && access.owed === false) {
    // no plan can be chosen until a person has ended the old one in Stripe
    return 'You’ve cancelled, and your plan has ended, so new work is paused. Please get in touch if you’d like to start again.';
  }
  if (access.refunding) {
    return `You’ve cancelled for a full refund, so new work is paused.${trialOnly ? '' : ' You can choose a plan again once the refund is done.'}`;
  }
  if (paymentFailed(access)) {
    return 'Your last payment didn’t go through, so new work is paused. Update your card from the billing page on Plan and usage.';
  }
  // before the free trial starts, or once a trial or plan has ended
  return trialOnly
    ? 'You don’t have a plan at the moment and new ones aren’t available right now, so new work is paused.'
    : 'You don’t have a plan at the moment. Start one on Plan and usage to schedule posts and connect channels.';
};
