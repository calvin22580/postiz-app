// OURS (2026-12-20): the pricing pushed to Autumn must match what the app
// enforces and sells today, and must keep every plan the old sandbox code uses.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEDULER_STANDARD } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { trialDays } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { standard as mirrorStandard, trial as mirrorTrial } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler.api';
import {
  STANDARD_CHANNELS,
  STANDARD_CURRENCIES,
  STANDARD_MONTHLY,
  STANDARD_POSTS_PER_MONTH,
  TRIAL_DAYS,
  features,
  standard,
} from './catalog';
import { legacyFeatures, legacyPlans } from './legacy';

const plans = [standard, ...legacyPlans];
const featureIds = [...features, ...legacyFeatures].map((f) => f.featureId);

describe('Autumn pricing', () => {
  it('sells Standard at the price and limits the app uses', () => {
    expect(STANDARD_MONTHLY * 100).toBe(SCHEDULER_STANDARD.monthlyPence);
    expect(STANDARD_CHANNELS).toBe(SCHEDULER_STANDARD.limits.channels);
    expect(STANDARD_POSTS_PER_MONTH).toBe(SCHEDULER_STANDARD.limits.postsScheduled);
    expect(standard.price).toMatchObject({ amount: 29, interval: 'month' });
    expect(standard.price?.additionalCurrencies).toEqual(
      STANDARD_CURRENCIES.map((currency) => ({ currency, amount: 29 }))
    );
    // the currencies the live site offers Standard in (wrangler.jsonc)
    const wrangler = readFileSync(new URL('../deploy/cloudflare/wrangler.jsonc', import.meta.url), 'utf8');
    const offered = /"OURS_STANDARD_CURRENCIES":\s*"([^"]*)"/.exec(wrangler)?.[1].split(',');
    expect(['gbp', ...STANDARD_CURRENCIES].sort()).toEqual(offered?.sort());
    expect(standard.items).toEqual([
      { featureId: 'channels', included: 5 },
      { featureId: 'posts_scheduled', included: 1_000_000, reset: { interval: 'month' } },
    ]);
  });

  it('gives the same free trial as today: no card, and access stops when it ends unpaid', () => {
    expect(TRIAL_DAYS).toBe(trialDays({}));
    expect(standard.freeTrial).toEqual({ durationLength: 14, durationType: 'day', cardRequired: false, onEnd: 'revert' });
    expect(standard.autoEnable).toBe(false);
  });

  it('keeps every plan the old sandbox code still uses, so a push deletes nothing', () => {
    const ids = plans.map((p) => p.planId);
    for (const id of [mirrorTrial, mirrorStandard, 'trial', 'starter', 'growth', 'pro']) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(featureIds).size).toBe(featureIds.length);
  });

  it('only uses features it defines, each plan with a version', () => {
    for (const p of plans) {
      expect(p.versionSlug).toBeTruthy();
      for (const item of p.items ?? []) expect(featureIds).toContain(item.featureId);
    }
  });
});
