// OURS (2026-12-21): what a workspace billed by Autumn may do, from the
// local copy of its plan (step 7). Shared by PlanService, which checks before
// the work, and standard.write.ts, which checks again as the work commits.
import type { OursAutumnCustomer } from '@prisma/client';
import type { PlanDefinition } from '../plans.config';
import { trialOnlyMode } from '../plans.config';
import { SCHEDULER_STANDARD } from '../scheduler.plans';
import type { AutumnPlanState } from './customers';
import { features } from './validation';

// A workspace billed by Autumn (OURS_BILLING_MODE=autumn) with its row in
// the local copy. Access and limits come from that copy, so
// posting never waits on Autumn (ours/docs/autumn-billing.md, "Limits and
// access"). Standard is scheduling only: its limits are the scheduler
// Standard's, with channels and posts as Autumn grants them.
export type AutumnAccess = {
  status: AutumnPlanState['status'] | 'pending';
  balances: AutumnPlanState['balances'];
  // a trial or a cancelled plan that has run out, or a sign-up never set up in Autumn
  ended: boolean;
};

// A free trial or a cancelled plan whose end has passed, by the local copy.
export const ranOut = (copy: { status: string; trialEndsAt: Date | null; periodEnd: Date | null }, now: Date) => {
  const ends = copy.status === 'trialing' ? copy.trialEndsAt
    : copy.status === 'canceling' ? copy.periodEnd ?? copy.trialEndsAt : null;
  return !!ends && +ends <= +now;
};

const PENDING_FOR = 14 * 24 * 60 * 60 * 1000;

const autumnGranted = (balances: AutumnPlanState['balances'], feature: string, fallback: number) => {
  const granted = balances[feature]?.granted;
  return typeof granted === 'number' && Number.isFinite(granted) && granted >= 0 ? granted : fallback;
};

export function autumnPlan(copy: OursAutumnCustomer, now: Date) {
  const balances = (copy.balances && typeof copy.balances === 'object' ? copy.balances : {}) as AutumnPlanState['balances'];
  // a workspace from before the move whose trial is over has no plan to wait for
  const carriedOver = copy.state === 'pending' && !!copy.carriedTrialEndsAt && +copy.carriedTrialEndsAt <= +now;
  const pending = copy.state === 'pending' && !carriedOver;
  // set aside: the business closed before it reached Autumn
  const none = carriedOver || copy.state === 'closed';
  const status = pending ? 'pending' : none ? 'none' : copy.status as AutumnAccess['status'];
  // Autumn is read again just after a trial or period ends (the daily
  // check). Until then a renewal carries on, but a free trial and a cancelled
  // plan stop at their end: neither can have been paid for by itself.
  const ended = pending ? +copy.createdAt + PENDING_FOR <= +now : ranOut({ ...copy, status }, now);
  const access: AutumnAccess = { status, balances, ended };
  const plan: PlanDefinition = {
    ...SCHEDULER_STANDARD,
    limits: {
      ...SCHEDULER_STANDARD.limits,
      channels: autumnGranted(balances, features.channels, SCHEDULER_STANDARD.limits.channels),
      postsScheduled: autumnGranted(balances, features.postsScheduled, SCHEDULER_STANDARD.limits.postsScheduled),
    },
  };
  const inTrial = status === 'pending' || status === 'trialing' ||
    (status === 'canceling' && !!copy.trialEndsAt && +copy.trialEndsAt > +now);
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

// Why a workspace billed by Autumn can't start new work.
export const autumnStopped = (access: AutumnAccess, trialOnly = trialOnlyMode()) => {
  if (access.status === 'pending') {
    return 'We couldn’t finish setting up your free trial. Please get in touch and we’ll sort it out.';
  }
  if (access.status === 'past_due') {
    return 'Your last payment didn’t go through, so new work is paused. Update your card from the billing page on Plan and usage.';
  }
  return trialOnly
    ? 'Your free trial or plan has ended. New paid plans aren’t available right now, so new work is paused.'
    : 'Your free trial or plan has ended. Choose Standard on Plan and usage to keep going.';
};
