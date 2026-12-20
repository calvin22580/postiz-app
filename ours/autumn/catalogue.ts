// OURS (2026-12-20): what Kanosena sells, as Autumn holds it. Plain data,
// so the app's own tests can check it against the limits the app enforces
// (catalogue.spec.ts). autumn.config.ts hands it to Autumn's atmn CLI.
import type { Feature, Plan } from 'atmn';

// Autumn's default currency for this organisation is GBP; amounts are whole
// units, not pence. Standard costs 29 in each currency we sell in.
export const STANDARD_MONTHLY = 29;
export const STANDARD_CURRENCIES = ['eur', 'usd'] as const;

// The free trial: no card, and when it ends unpaid the plan is removed, so
// access stops (onEnd 'revert'). One trial per business is enforced by the
// customer's fingerprint, set by the app when it creates the customer.
export const TRIAL_DAYS = 14;

export const STANDARD_CHANNELS = 5;
// the same finite ceiling the app uses today (scheduler.plans.ts)
export const STANDARD_POSTS_PER_MONTH = 1_000_000;

// Reused from the sandbox catalogue: the same ids the test tiers already count.
export const features: Feature[] = [
  { featureId: 'channels', name: 'Connected channels', type: 'metered', consumable: false },
  { featureId: 'posts_scheduled', name: 'Posts scheduled', type: 'metered', consumable: true },
];

export const standard: Plan = {
  planId: 'standard',
  // a new slug for any change that existing subscribers must not get
  versionSlug: 'v1',
  name: 'Standard',
  description: 'Schedule your own posts in Calendar.',
  group: 'kanosena',
  active: true,
  autoEnable: false,
  price: {
    amount: STANDARD_MONTHLY,
    interval: 'month',
    additionalCurrencies: STANDARD_CURRENCIES.map((currency) => ({ currency, amount: STANDARD_MONTHLY })),
  },
  freeTrial: { durationLength: TRIAL_DAYS, durationType: 'day', cardRequired: false, onEnd: 'revert' },
  items: [
    { featureId: 'channels', included: STANDARD_CHANNELS },
    { featureId: 'posts_scheduled', included: STANDARD_POSTS_PER_MONTH, reset: { interval: 'month' } },
  ],
};
