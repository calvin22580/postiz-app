// OURS (2026-12-20): what Kanosena sells, as Autumn holds it. Plain data,
// so the app's own tests can check it against the limits the app enforces
// (catalogue.spec.ts). autumn.config.ts hands it to Autumn's atmn CLI.
import type { Feature, Plan } from 'atmn';

// Autumn's default currency for this organisation is GBP; amounts are whole
// units, not pence. Standard costs 29 in each currency we sell in.
export const STANDARD_MONTHLY = 29;
export const STANDARD_CURRENCIES = ['eur', 'usd'] as const;

// The free trial: no card to start. A card saved during the trial pays for
// Standard when it ends; with no card the trial just ends and access stops
// (onEnd 'bill', Autumn's documented behaviour for a no-card trial; checked
// again in the rehearsal before live). One trial per business: the app keeps
// to one per sign-up address (ours/plans/autumn/customers.ts).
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
  freeTrial: { durationLength: TRIAL_DAYS, durationType: 'day', cardRequired: false, onEnd: 'bill' },
  items: [
    { featureId: 'channels', included: STANDARD_CHANNELS },
    { featureId: 'posts_scheduled', included: STANDARD_POSTS_PER_MONTH, reset: { interval: 'month' } },
  ],
};
