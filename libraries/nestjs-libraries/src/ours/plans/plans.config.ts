// OURS (2026-12-16): Separate recognised plan keys from the isolated test catalogue.
// OURS: our plans (Milestone 7). Prices and allowances live here, in code,
// beside upstream's pricing.ts (USD, Stripe-only, left untouched).
//
// PLACEHOLDERS: every price and limit below is a first guess for testing, not
// a decision. Calvin tunes them here; nothing else needs to change.
//
// Allowances reset each month on the customer's billing date: the day their
// paid plan started (plan.service.ts usagePeriod).
import { isPhotoEditingEnabled } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

import { SCHEDULER_PLANS, SCHEDULER_STANDARD } from './scheduler.plans';

// What we count each month. Labels are written to finish the sentence
// "You've used all 5 …" and to sit under a meter on the plan screen.
export const METRICS = [
  {
    key: 'captionWeeks',
    label: 'weeks of posts written',
    title: 'Weeks of posts written',
  },
  {
    key: 'postsScheduled',
    label: 'scheduled posts',
    title: 'Posts scheduled',
  },
  {
    key: 'rewrites',
    label: 'new versions of a post',
    title: 'New versions of a post',
  },
  {
    key: 'profileBuilds',
    label: 'website reads',
    title: 'Website reads for your profile',
  },
  // blog posts B1: posts written for the business's website
  {
    key: 'blogPosts',
    label: 'blog posts',
    title: 'Blog posts written',
  },
  // photo touch-ups (09/12/2026): AI edits of the owner's own photos
  {
    key: 'photoEdits',
    label: 'photo touch-ups',
    title: 'Photo touch-ups',
  },
] as const;

export type MeteredKey = (typeof METRICS)[number]['key'];

// metrics that make an AI call, so they also count towards the fair-use cap
export const AI_METRICS: MeteredKey[] = ['captionWeeks', 'rewrites', 'profileBuilds', 'blogPosts', 'photoEdits'];

// Allowances that depend on a feature that may be switched off: blog posts
// and photo touch-ups are only shown once they are on (OURS_BLOG_POSTS,
// OURS_PHOTO_EDITS), so nobody is offered something they can't use yet.
const METRIC_SWITCHES: Partial<Record<MeteredKey, (env: NodeJS.ProcessEnv) => boolean>> = {
  blogPosts: (env) => env.OURS_BLOG_POSTS === 'true',
  photoEdits: isPhotoEditingEnabled,
};

export const shownMetrics = (env: NodeJS.ProcessEnv = process.env) =>
  METRICS.filter((m) => METRIC_SWITCHES[m.key]?.(env) ?? true);

export interface PlanLimits extends Record<MeteredKey, number> {
  // connected channels at any one time (not monthly)
  channels: number;
  // how many platforms a week of posts is written for (CAPTION_PLATFORMS)
  platforms: number;
  // Google searches we watch for the business at any one time ("How people
  // find you", D1), not monthly
  trackedSearches: number;
  // fair-use safety net: AI cost in USD per month (ours_ai_usage.costUsd).
  // Never shown to the owner as an amount.
  aiSpendUsd: number;
}

export interface PlanDefinition {
  key: string;
  name: string;
  // one plain line for the plan card
  summary: string;
  // price per month in minor currency units, before VAT (null for the trial)
  monthlyPence: number | null;
  limits: PlanLimits;
  // OURS (2026-12-24): people can be invited to the team; left out for no
  teamMembers?: boolean;
}

export const TRIAL_PLAN_KEY = 'trial';

// Paid plans, cheapest first. A posting week is 5 weekdays, one post per
// platform each day, so one platform is about 22 posts a month.
export const PAID_PLANS: PlanDefinition[] = [
  {
    key: 'starter',
    name: 'Starter',
    summary: 'A post every weekday on one platform.',
    monthlyPence: 7900, // PLACEHOLDER price
    limits: {
      // PLACEHOLDER limits
      captionWeeks: 5,
      postsScheduled: 25,
      rewrites: 20,
      // the same as the trial, so starting to pay never takes anything away
      profileBuilds: 3,
      channels: 2,
      platforms: 1,
      // blog posts B1, agreed 26/11/2026
      blogPosts: 2,
      // photo touch-ups, about 5p each (Nano Banana 3 at 2K)
      photoEdits: 10,
      trackedSearches: 10,
      aiSpendUsd: 8,
    },
  },
  {
    key: 'growth',
    name: 'Growth',
    summary: 'A post every weekday on two platforms.',
    monthlyPence: 14900, // PLACEHOLDER price
    limits: {
      // PLACEHOLDER limits
      captionWeeks: 5,
      postsScheduled: 50,
      rewrites: 60,
      profileBuilds: 4,
      channels: 4,
      platforms: 2,
      blogPosts: 4,
      photoEdits: 30,
      trackedSearches: 25,
      aiSpendUsd: 15,
    },
  },
  {
    key: 'pro',
    name: 'Pro',
    summary: 'A post every weekday on three platforms, with room to spare.',
    monthlyPence: 29900, // PLACEHOLDER price
    limits: {
      // PLACEHOLDER limits
      captionWeeks: 5,
      postsScheduled: 100,
      rewrites: 150,
      profileBuilds: 10,
      channels: 8,
      platforms: 3,
      blogPosts: 8,
      photoEdits: 60,
      trackedSearches: 50,
      aiSpendUsd: 30,
    },
  },
];

// Recognition is independent of sale. A stored scheduler key must never
// fall back to Starter (and unlock generation) when the test ends.
export const KNOWN_PAID_PLANS = [...PAID_PLANS, ...SCHEDULER_PLANS];

// New organisations start here. Enough to see one full week on every
// platform.
export const TRIAL_PLAN: PlanDefinition = {
  key: TRIAL_PLAN_KEY,
  name: 'Free trial',
  summary: 'One full week of posts on every platform, free.',
  monthlyPence: null,
  limits: {
    // PLACEHOLDER limits
    captionWeeks: 2,
    postsScheduled: 15,
    rewrites: 15,
    profileBuilds: 3,
    channels: 3,
    platforms: 3,
    blogPosts: 1,
    photoEdits: 5,
    trackedSearches: 10,
    aiSpendUsd: 3,
  },
};

const intFromEnv = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const trialDays = (env: NodeJS.ProcessEnv = process.env) =>
  intFromEnv(env.OURS_TRIAL_DAYS, 14); // PLACEHOLDER length

export const findPlan = (key: string | null | undefined) =>
  key === TRIAL_PLAN_KEY ? TRIAL_PLAN : PAID_PLANS.find((p) => p.key === key);

// Moving between paid plans on the same subscription keeps the billing date
// (Stripe keeps it when the price changes), so the allowance month carries on
// from the same day. A first paid plan, or a new subscription, starts afresh.
export const keepsBillingDate = (
  row: { plan: string; paymentProvider?: string; externalId?: string | null } | null,
  providerName: string,
  externalId?: string | null
) =>
  !!row &&
  row.plan !== TRIAL_PLAN_KEY &&
  row.paymentProvider === providerName &&
  (row.externalId || null) === (externalId || null);

// Payment providers that keep no subscription of their own: no plan yet
// (none), plans set by hand (manual) and simulated payments (test)
export const LOCAL_PAYMENT_PROVIDERS = ['none', 'manual', 'test'];

// How prices are shown. Steady Lamp Ltd may not be VAT registered yet, so VAT
// is only added when OURS_VAT_REGISTERED=true.
export const pricingDisplay = (env: NodeJS.ProcessEnv = process.env) => {
  const rate = Number.parseFloat(env.OURS_VAT_RATE || '');
  return {
    currency: (env.OURS_CURRENCY || 'GBP').trim().toUpperCase(),
    locale: (env.NEXT_PUBLIC_DEFAULT_LOCALE || 'en-GB').trim() || 'en-GB',
    vatRegistered: env.OURS_VAT_REGISTERED === 'true',
    vatRate: Number.isFinite(rate) && rate >= 0 && rate < 1 ? rate : 0.2,
  };
};

// OURS (2026-12-19): which currency an organisation is billed in. Kept here,
// apart from any payment provider, so another provider (Autumn) can be handed
// the same choice later. OURS_STANDARD_CURRENCIES lists the currencies a new
// customer may be offered besides the price's own (lowercase ISO 4217 codes,
// for example gbp,eur,usd). Unset: only the price's own currency, as before.
export const billingCurrencies = (env: NodeJS.ProcessEnv = process.env) => [
  ...new Set((env.OURS_STANDARD_CURRENCIES || '').split(',').map((c) => c.trim().toLowerCase()).filter((c) => /^[a-z]{3}$/.test(c))),
];

// The currency a visitor's country (two letters, as Cloudflare's CF-IPCountry
// sends it) suggests. Any other country gets the price's own currency.
const COUNTRY_CURRENCIES: Record<string, string[]> = {
  // the UK and the Crown Dependencies
  gbp: ['GB', 'GG', 'IM', 'JE'],
  // the euro area
  eur: ['AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL',
    'PT', 'SI', 'SK'],
};
export const countryCurrency = (country?: string | null) =>
  Object.keys(COUNTRY_CURRENCIES).find((c) => !!country && COUNTRY_CURRENCIES[c].includes(country.toUpperCase()));

// No payment page opened: the price isn't the one the owner was shown any
// more, or the customer is already billed in another currency.
export const PRICE_CHANGED = 'The price has changed since this page was loaded. Check it and choose again.';

// What a plan costs a month in each currency it can be bought in (minor
// units), as the payment provider holds it. currency: the price's own.
export interface PlanPrices {
  currency: string;
  amounts: Record<string, number>;
}

// What an organisation is offered, and checks out in. bound: the currency
// the provider's customer is already tied to. stored: the one kept for the
// organisation when it first started a checkout. history: it started one
// before currencies were kept, which was always in the price's own currency.
// Otherwise the visitor's country decides, among billingCurrencies(). A
// currency the price can't be bought in falls back to the price's own
// (fallback says which was wanted), except one the customer is tied to:
// nothing then (null).
export interface BillingChoice {
  currency: string;
  monthlyPence: number;
  fallback?: string;
}
export const chooseBillingCurrency = (
  prices: PlanPrices,
  org: { bound?: string | null; stored?: string | null; history?: boolean },
  country?: string | null,
  env: NodeJS.ProcessEnv = process.env
): BillingChoice | null => {
  const offered = countryCurrency(country);
  const wanted = org.bound || org.stored ||
    (!org.history && offered && billingCurrencies(env).includes(offered) ? offered : prices.currency);
  const amount = (currency: string) => {
    const value = prices.amounts[currency];
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  };
  const exact = amount(wanted);
  if (exact !== null) return { currency: wanted, monthlyPence: exact };
  const own = amount(prices.currency);
  // a business already held to a currency is never shown another one
  return org.bound || org.stored || own === null ? null : { currency: prices.currency, monthlyPence: own, fallback: wanted };
};

// "test": the owner can switch plans in the app and no payment is taken (for
// trying the product, labelled on screen). "stripe": the owner pays through
// Stripe Checkout and the plan changes when Stripe tells us the payment went
// through (plan.stripe.ts). "off" (the default): plans and usage are shown,
// and changing plan means getting in touch.
export type BillingMode = 'test' | 'stripe' | 'off';

// This isolated local mode must never select a payment provider.
export const autumnSandboxMode = () => process.env.OURS_BILLING_MODE === 'autumn-sandbox';
// OURS (2026-12-20): Autumn holds plans, trials and usage (the move to Autumn
// billing, ours/docs/autumn-billing.md). Off on the live site until the switch.
export const autumnMode = (env: NodeJS.ProcessEnv = process.env) => env.OURS_BILLING_MODE === 'autumn';
// OURS (2026-12-22): the "onboarding" signal after signing up or activating.
// With Autumn a new owner has no plan until they start the free trial, so the
// app opens Plan and usage ('plan'); someone who joined a team, and every
// other mode, keeps the signal they had (channel setup).
export const newOwnerLanding = (joined?: unknown, otherwise = 'true') => (autumnMode() && !joined ? 'plan' : otherwise);

// A live Stripe key takes real money, so it only counts when
// OURS_STRIPE_ALLOW_LIVE=true says so on purpose. Anything else falls back to
// "off", never to taking payments by accident.
export const stripeTestKey = (env: NodeJS.ProcessEnv = process.env) => {
  const key = (env.OURS_STRIPE_SECRET_KEY || '').trim();
  return key.startsWith('sk_test_') || key.startsWith('rk_test_');
};

export const stripeKeyUsable = (env: NodeJS.ProcessEnv = process.env) => {
  const key = (env.OURS_STRIPE_SECRET_KEY || '').trim();
  if (stripeTestKey(env)) {
    return true;
  }
  return (key.startsWith('sk_live_') || key.startsWith('rk_live_')) && env.OURS_STRIPE_ALLOW_LIVE === 'true';
};

export const billingMode = (env: NodeJS.ProcessEnv = process.env): BillingMode => {
  if (env.OURS_BILLING_MODE === 'test') {
    return 'test';
  }
  if (env.OURS_BILLING_MODE === 'stripe' && stripeKeyUsable(env) && !!env.OURS_STRIPE_WEBHOOK_SECRET) {
    return 'stripe';
  }
  return 'off';
};

// Opt-in switch (default off) independent from billingMode(): stops all new
// in-app upgrades and checkouts while keeping existing subscribers' management
// portal, cancellation and signed webhooks working.
export const trialOnlyMode = (env: NodeJS.ProcessEnv = process.env): boolean =>
  env.OURS_TRIAL_ONLY === 'true';

// A mistaken opt-in on a live or unconfigured server must close checkout,
// never offer a different catalogue. Autumn has its own fixed sandbox.
// OURS (2026-12-17): separate local Standard selection from the four-plan
// sandbox. Refuse ambiguous settings, including a key in the wrong mode.
// Trial-only stops sales independently so signed renewals still work.
// OURS (2026-12-18): a hosted sales switch also selects Standard, so a
// half-set hosted configuration closes checkout instead of changing catalogue.
export const standardRequested = () =>
  process.env.OURS_SCHEDULER_STANDARD_MODE !== undefined || process.env.OURS_STANDARD_LIVE_SALES !== undefined ||
  process.env.OURS_STANDARD_TEST_SALES !== undefined;
const schedulerTestRequested = () => process.env.OURS_SCHEDULER_TEST_ONLY === 'true';
export const schedulerRequested = () => schedulerTestRequested() || standardRequested();

const standardKeyMode = () =>
  process.env.OURS_SCHEDULER_STANDARD_MODE === (stripeTestKey() ? 'test' : 'live');

export const localStandardMode = () => {
  const env = process.env;
  return env.OURS_SCHEDULER_STANDARD_MODE !== undefined && env.OURS_STANDARD_LIVE_SALES === undefined &&
    env.OURS_STANDARD_TEST_SALES === undefined &&
    !schedulerTestRequested() &&
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    env.OURS_HOSTED_TRIAL_GUARD === undefined &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?\/?$/i.test(env.FRONTEND_URL ?? '') &&
    billingMode() === 'stripe' && !!env.OURS_STRIPE_WEBHOOK_SECRET?.trim() &&
    standardKeyMode() &&
    /^price_[a-zA-Z0-9_]+$/.test(env.OURS_STRIPE_STANDARD_PRICE_ID ?? '');
};

// OURS (2026-12-18): the hosted deployment. Its start script always sets the
// trial guard (ours/deploy/cloudflare/start.sh); a production build counts
// too, so a missing guard can't reopen the local catalogue.
export const hostedDeployment = (env: NodeJS.ProcessEnv = process.env) =>
  env.OURS_HOSTED_TRIAL_GUARD !== undefined || env.NODE_ENV === 'production';

// OURS (2026-12-18): Standard subscriptions on the hosted deployment are
// recognised (renewals, cancellations, refunds and disputes applied) whenever
// Stripe billing works and OURS_SCHEDULER_STANDARD_MODE names the mode of
// the key. Nothing about selling is asked here: closing sales, a pinned price
// id or another FRONTEND_URL must never stop an existing subscriber's
// payments being honoured.
export const hostedStandardMode = () => {
  const env = process.env;
  return hostedDeployment(env) && !autumnSandboxMode() &&
    env.OURS_SCHEDULER_STANDARD_MODE !== undefined && standardKeyMode() &&
    billingMode() === 'stripe' && !!env.OURS_STRIPE_WEBHOOK_SECRET?.trim();
};

// OURS (2026-12-18): whether the hosted deployment may open a new Standard
// payment page. Off by default. OURS_STANDARD_LIVE_SALES=true means live:
// it only counts with a live key (which also needs OURS_STRIPE_ALLOW_LIVE=true)
// and OURS_SCHEDULER_STANDARD_MODE=live. A supervised rehearsal on the hosted
// site uses OURS_STANDARD_TEST_SALES=true instead, which only counts with a
// test key and OURS_SCHEDULER_STANDARD_MODE=test. Both switches on closes
// checkout. Either also needs a public https address for the return links
// and no pinned price id (the price is found by its lookup key alone; a
// pinned id is a leftover local setting). OURS_TRIAL_ONLY=true still stops
// new sales by itself.
export const hostedStandardSales = () => {
  const env = process.env;
  const live = env.OURS_STANDARD_LIVE_SALES === 'true';
  const test = env.OURS_STANDARD_TEST_SALES === 'true';
  return hostedStandardMode() && live !== test && test === stripeTestKey() &&
    !schedulerTestRequested() &&
    /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:[0-9]+)?\/?$/i.test(env.FRONTEND_URL ?? '') &&
    env.OURS_STRIPE_STANDARD_PRICE_ID === undefined;
};

// Standard's rules apply to what the payment provider says.
export const standardMode = () => localStandardMode() || hostedStandardMode();
// A new Standard payment page may open.
export const standardSales = () => localStandardMode() || hostedStandardSales();

export const schedulerTestMode = () => {
  if (!schedulerTestRequested() || standardRequested()) return false;
  const mode = billingMode();
  return mode === 'test' || (mode === 'stripe' && stripeTestKey());
};

export const schedulerMode = () => schedulerTestMode() || standardMode();

// OURS (2026-12-18): Starter, Growth and Pro still carry placeholder prices,
// so the hosted deployment never opens a Stripe payment page for them.
// Existing subscriptions on them are still recognised (planForStripeLookupKey).
const legacyCheckoutClosed = () => hostedDeployment() && process.env.OURS_BILLING_MODE === 'stripe';

export const checkoutPlans = () => {
  if (autumnSandboxMode()) return PAID_PLANS;
  if (!schedulerRequested()) return legacyCheckoutClosed() ? [] : PAID_PLANS;
  if (standardSales()) return [SCHEDULER_STANDARD];
  return schedulerTestMode() ? SCHEDULER_PLANS : [];
};

// OURS (2026-12-18): the plans a subscription's price may be read as. Not
// what is on sale: an existing Standard subscriber stays recognised while
// sales are closed.
const recognisedPlans = () => {
  if (standardMode()) return [SCHEDULER_STANDARD];
  return schedulerMode() && billingMode() === 'stripe' ? checkoutPlans() : PAID_PLANS;
};
export const planRecognised = (planKey: string) => recognisedPlans().some((p) => p.key === planKey);

// Standard additionally pins the exact price ID found by lookup key.
export const stripeLookupKey = (planKey: string) => `ours_plan_${planKey}_monthly`;

export const planForStripeLookupKey = (lookupKey: string | null | undefined) =>
  recognisedPlans()
    .find((p) => stripeLookupKey(p.key) === lookupKey);
