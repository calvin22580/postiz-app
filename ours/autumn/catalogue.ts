// OURS (2026-12-20): what Kanosena sells, as Autumn holds it. Plain data,
// so the app's own tests can check it against the limits the app enforces
// (catalogue.spec.ts). autumn.config.ts hands it to Autumn's atmn CLI.
import type { Feature, Plan } from 'atmn';
import { legacyFeatures, legacyPlans } from './legacy';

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

// The free trial starts with a card and charges nothing for 7 days. Then
// Standard is charged automatically, unless it was cancelled first (onEnd
// 'bill'; decided by Calvin, 22/12/2026). The app asks for this trial in full
// itself (startTrial in ours/plans/autumn/client.ts), and keeps to one per
// sign-up address.
// OURS (2026-12-25): it was 14 days (Calvin, 25/12/2026). A trial that started
// before this went live keeps its 14: the push must never migrate anyone.
export const TRIAL_DAYS = 7;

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
  freeTrial: { durationLength: TRIAL_DAYS, durationType: 'day', cardRequired: true, onEnd: 'bill' },
  items: [
    { featureId: 'channels', included: STANDARD_CHANNELS },
    { featureId: 'posts_scheduled', included: STANDARD_POSTS_PER_MONTH, reset: { interval: 'month' } },
  ],
});

// OURS (2026-12-24): the bigger plans, and all four by the year (Calvin,
// 24/12/2026: the same prices as upstream's). [name, channels, a month, a year].
// They differ from Standard only in price and channels. No free trial of their
// own: Autumn would start one whenever somebody moves to them, so the app asks
// for the trial itself, for new customers only (startTrial). In Autumn before
// the app sells them (OURS_BIGGER_PLANS). The old test plans already use the
// id "pro".
export const TIERS = [['Standard', STANDARD_CHANNELS, STANDARD_MONTHLY, 278], ['Team', 10, 39, 374], ['Pro', 30, 49, 470], ['Ultimate', 100, 99, 950]] as const;
export const biggerPlans = (currencies: readonly string[] = []): Plan[] =>
  TIERS.flatMap(([name, channels, month, year]) =>
    ([['month', month], ['year', year]] as const)
      .filter(([interval]) => name !== 'Standard' || interval === 'year')
      .map(([interval, amount]) => {
        const { freeTrial: _none, ...shared } = standardPlan();
        return {
          ...shared,
          planId: `${name.toLowerCase()}_${interval}`,
          name: interval === 'year' ? `${name}, yearly` : name,
          price: { amount, interval, ...(currencies.length && { additionalCurrencies: currencies.map((currency) => ({ currency, amount })) }) },
          items: [{ featureId: 'channels', included: channels }, ...shared.items!.slice(1)],
        } as Plan;
      }));

// OURS (2026-12-27): credits (ours/docs/credits.md), sold by the app with
// OURS_CREDIT_SALES: paid for once, on top of a plan, never repeated. Autumn only
// takes the payment: the credits themselves are kept by the app, so these hold no
// feature. 1 credit is a penny.
export const TOP_UPS = [500, 1000, 2500] as const;
export const topUps = (currencies: readonly string[] = []): Plan[] =>
  TOP_UPS.map((credits) => {
    const amount = credits / 100;
    const count = credits.toLocaleString('en-GB');
    return {
      planId: `credits_${credits}`,
      versionSlug: 'v1',
      name: `${count} credits`,
      description: `A one-off top-up of ${count} Kanosena credits.`,
      group: 'kanosena_credits',
      active: true,
      addOn: true,
      autoEnable: false,
      price: { amount, interval: 'one_off', ...(currencies.length && { additionalCurrencies: currencies.map((currency) => ({ currency, amount })) }) },
      items: [],
    } as Plan;
  });

// what a push sends without the switch: GBP only
export const standard = standardPlan();

// OURS (2026-12-21): everything a push sends, as plain data for the tests.
// testSide: the old sandbox plans too (autumn.config.ts decides when).
// multiCurrency is sent only to turn it on: a push without the switch leaves
// Autumn's setting as it is rather than turning it off.
export const pushContents = (testSide: boolean, currencies: readonly string[]) => ({
  features: [...features, ...(testSide ? legacyFeatures : [])],
  plans: [standardPlan(currencies), ...biggerPlans(currencies), ...topUps(currencies), ...(testSide ? legacyPlans : [])],
  settings: {
    ...(currencies.length > 0 && { multiCurrency: true }),
    // a renewal that goes unpaid stops the plan's features until it is paid,
    // as the app's own billing does today
    blockOverdueEntitlements: true,
    // must stay off: with it on, cancelling an unpaid plan ends it at once,
    // while our screen and email say it runs to the end of the month
    invoiceSettings: { voidOnSubscriptionDeletion: false },
  },
});
