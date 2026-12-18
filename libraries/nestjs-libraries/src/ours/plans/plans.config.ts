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

// "test": the owner can switch plans in the app and no payment is taken (for
// trying the product, labelled on screen). "stripe": the owner pays through
// Stripe Checkout and the plan changes when Stripe tells us the payment went
// through (plan.stripe.ts). "off" (the default): plans and usage are shown,
// and changing plan means getting in touch.
export type BillingMode = 'test' | 'stripe' | 'off';

// This isolated local mode must never select a payment provider.
export const autumnSandboxMode = () => process.env.OURS_BILLING_MODE === 'autumn-sandbox';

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
export const standardRequested = () => process.env.OURS_SCHEDULER_STANDARD_MODE !== undefined;
const schedulerTestRequested = () => process.env.OURS_SCHEDULER_TEST_ONLY === 'true';
export const schedulerRequested = () => schedulerTestRequested() || standardRequested();

export const standardMode = () => {
  const env = process.env;
  return standardRequested() && !schedulerTestRequested() &&
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    env.OURS_HOSTED_TRIAL_GUARD === undefined &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?\/?$/i.test(env.FRONTEND_URL ?? '') &&
    billingMode() === 'stripe' && !!env.OURS_STRIPE_WEBHOOK_SECRET?.trim() &&
    env.OURS_SCHEDULER_STANDARD_MODE === (stripeTestKey() ? 'test' : 'live') &&
    /^price_[a-zA-Z0-9_]+$/.test(env.OURS_STRIPE_STANDARD_PRICE_ID ?? '');
};

export const schedulerTestMode = () => {
  if (!schedulerTestRequested() || standardRequested()) return false;
  const mode = billingMode();
  return mode === 'test' || (mode === 'stripe' && stripeTestKey());
};

export const schedulerMode = () => schedulerTestMode() || standardMode();

export const checkoutPlans = () => {
  if (autumnSandboxMode() || !schedulerRequested()) return PAID_PLANS;
  if (standardMode()) return [SCHEDULER_STANDARD];
  return schedulerTestMode() ? SCHEDULER_PLANS : [];
};

// Standard additionally pins the exact price ID found by lookup key.
export const stripeLookupKey = (planKey: string) => `ours_plan_${planKey}_monthly`;

export const planForStripeLookupKey = (lookupKey: string | null | undefined) =>
  (schedulerMode() && billingMode() === 'stripe' ? checkoutPlans() : PAID_PLANS)
    .find((p) => stripeLookupKey(p.key) === lookupKey);
