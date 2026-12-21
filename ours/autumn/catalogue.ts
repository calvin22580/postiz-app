// OURS (2026-12-20): what Kanosena sells, as Autumn holds it. Plain data,
// so the app's own tests can check it against the limits the app enforces
// (catalogue.spec.ts). autumn.config.ts hands it to Autumn's atmn CLI.
import type { Feature, Plan } from 'atmn';

// Autumn's default currency for this organisation is GBP; amounts are whole
// units, not pence. Standard costs 29 in each currency we sell in.
export const STANDARD_MONTHLY = 29;
// OURS (2026-12-21): launch is in GBP only (Calvin, 21/12/2026). EUR and USD
// wait for Autumn to switch multi-currency on for us; until then Autumn
// refuses their prices. They are pushed only when the push is run with
// OURS_AUTUMN_CURRENCIES=gbp,eur,usd (README.md, "Euros and dollars").
export const EXTRA_CURRENCIES = ['eur', 'usd'] as const;
export const extraCurrencies = (env: NodeJS.ProcessEnv = process.env) => {
  const asked = (env.OURS_AUTUMN_CURRENCIES ?? 'gbp').split(',').map((c) => c.trim().toLowerCase());
  // anything else is a typo, never something to push
  if (!asked.includes('gbp') || asked.some((c) => c !== 'gbp' && !(EXTRA_CURRENCIES as readonly string[]).includes(c))) {
    throw new Error('OURS_AUTUMN_CURRENCIES lists gbp and only eur or usd besides it.');
  }
  return EXTRA_CURRENCIES.filter((c) => asked.includes(c));
};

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

export const standardPlan = (currencies: readonly string[] = []): Plan => ({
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
    ...(currencies.length && {
      additionalCurrencies: currencies.map((currency) => ({ currency, amount: STANDARD_MONTHLY })),
    }),
  },
  freeTrial: { durationLength: TRIAL_DAYS, durationType: 'day', cardRequired: false, onEnd: 'bill' },
  items: [
    { featureId: 'channels', included: STANDARD_CHANNELS },
    { featureId: 'posts_scheduled', included: STANDARD_POSTS_PER_MONTH, reset: { interval: 'month' } },
  ],
});

// what a push sends without the switch: GBP only
export const standard = standardPlan();
