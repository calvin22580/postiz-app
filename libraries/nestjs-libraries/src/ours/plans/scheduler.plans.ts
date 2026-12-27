// OURS (2026-12-16): monthly USD test offers. Keep keys distinct from the
// existing Pro plan. Copy only the selected prices and caps, never upstream
// features or future entitlement changes. See ours/docs/stripe-rollout.md.
import type { PlanDefinition, PlanLimits } from './plans.config';

const schedulingOnly: PlanLimits = {
  channels: 0,
  postsScheduled: 1_000_000, // upstream's finite ceiling, provisional for this test
  captionWeeks: 0,
  rewrites: 0,
  profileBuilds: 0,
  platforms: 0,
  blogPosts: 0,
  photoEdits: 0,
  trackedSearches: 0,
  aiSpendUsd: 0,
};

const monthly = (name: string, cents: number, channels: number, teamMembers = false): PlanDefinition => ({
  key: 'scheduler_' + name.toLowerCase(),
  name,
  summary: 'Schedule your own posts in Calendar.',
  monthlyPence: cents, // existing API field holds minor currency units
  limits: { ...schedulingOnly, channels },
  ...(teamMembers && { teamMembers }),
});

// OURS (2026-12-19): the currency the scheduler prices are set in (their
// default currency in Stripe). Standard can also be sold in the currencies of
// the price's currency options (plans.config.ts billingCurrencies).
export const SCHEDULER_CURRENCY = 'usd';

// OURS (2026-12-17): the sole offer in the local recurring catalogue.
export const SCHEDULER_STANDARD = monthly('Standard', 2900, 5);

export const SCHEDULER_PLANS = [
  SCHEDULER_STANDARD,
  monthly('Team', 3900, 10, true),
  monthly('Pro', 4900, 30, true),
  monthly('Ultimate', 9900, 100, true),
];

export const schedulerPlan = (key: string) => SCHEDULER_PLANS.find((p) => p.key === key);

// Keep the same trial row, expiry and counter even when changing catalogues.
export const schedulerTrial = (trial: PlanDefinition): PlanDefinition => ({
  ...trial,
  summary: 'Try scheduling your own posts in Calendar.',
  limits: { ...schedulingOnly, channels: trial.limits.channels, postsScheduled: trial.limits.postsScheduled },
});
