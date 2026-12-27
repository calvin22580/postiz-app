// OURS (2026-12-20): the pricing pushed to Autumn must match what the app
// enforces and sells today, and must keep every plan the old sandbox code uses.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEDULER_STANDARD } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { standard as mirrorStandard, trial as mirrorTrial } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler.api';
import { MOVED_PLANS, grants } from '@gitroom/nestjs-libraries/ours/plans/autumn/validation';
import { STANDARD_PLAN_ID, STANDARD_TRIAL_DAYS } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { OFFERS, STANDARD_OFFER } from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { CREDIT_PACKS } from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { PAID_PLANS, TRIAL_PLAN, trialDays } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import {
  biggerPlans,
  STANDARD_CHANNELS,
  EXTRA_CURRENCIES,
  STANDARD_MONTHLY,
  extraCurrencies,
  pushContents,
  standardPlan,
  STANDARD_POSTS_PER_MONTH,
  TRIAL_DAYS,
  features,
  standard,
  topUps,
} from './catalogue';
import { legacyFeatures, legacyPlans } from './legacy';

const plans = [standard, ...biggerPlans(), ...topUps(), ...legacyPlans];
const featureIds = [...features, ...legacyFeatures].map((f) => f.featureId);

describe('Autumn pricing', () => {
  it('sells Standard at the price and limits the app uses', () => {
    expect(STANDARD_MONTHLY * 100).toBe(SCHEDULER_STANDARD.monthlyPence);
    expect(STANDARD_CHANNELS).toBe(SCHEDULER_STANDARD.limits.channels);
    expect(STANDARD_POSTS_PER_MONTH).toBe(SCHEDULER_STANDARD.limits.postsScheduled);
    expect(standard.price).toEqual({ amount: 29, interval: 'month' });
    // the old path's currencies (wrangler.jsonc) are the ones Autumn can add
    const wrangler = readFileSync(new URL('../deploy/cloudflare/wrangler.jsonc', import.meta.url), 'utf8');
    const offered = /"OURS_STANDARD_CURRENCIES":\s*"([^"]*)"/.exec(wrangler)?.[1].split(',');
    expect(['gbp', ...EXTRA_CURRENCIES].sort()).toEqual(offered?.sort());
    expect(standard.items).toEqual([
      { featureId: 'channels', included: 5 },
      { featureId: 'posts_scheduled', included: 1_000_000, reset: { interval: 'month' } },
    ]);
  });

  // OURS (2026-12-21): launch in GBP only; EUR and USD only with the switch.
  it('pushes GBP alone unless OURS_AUTUMN_CURRENCIES adds euros or dollars', () => {
    expect(extraCurrencies({})).toEqual([]);
    expect(extraCurrencies({ OURS_AUTUMN_CURRENCIES: 'gbp' })).toEqual([]);
    expect(extraCurrencies({ OURS_AUTUMN_CURRENCIES: 'gbp,eur,usd' })).toEqual(['eur', 'usd']);
    expect(extraCurrencies({ OURS_AUTUMN_CURRENCIES: ' USD , gbp ' })).toEqual(['usd']);
    for (const bad of ['', 'eur', 'gbp,jpy', 'gbp,eur,', 'gbp;eur']) {
      expect(() => extraCurrencies({ OURS_AUTUMN_CURRENCIES: bad })).toThrow(/OURS_AUTUMN_CURRENCIES/);
    }
    expect(standardPlan(['eur', 'usd']).price).toEqual({
      amount: 29, interval: 'month',
      additionalCurrencies: [{ currency: 'eur', amount: 29 }, { currency: 'usd', amount: 29 }],
    });
    expect({ ...standardPlan(['eur']), price: undefined }).toEqual({ ...standard, price: undefined });
  });

  it('pushes multi-currency and the old sandbox plans only when asked', () => {
    const gbp = pushContents(false, []);
    expect(gbp.plans).toEqual([standard, ...biggerPlans(), ...topUps()]);
    expect(gbp.features).toEqual(features);
    // left out, so a push never turns Autumn's setting off
    expect(gbp.settings).toEqual({ blockOverdueEntitlements: true, invoiceSettings: { voidOnSubscriptionDeletion: false } });
    const multi = pushContents(false, ['eur', 'usd']);
    expect(multi.settings).toEqual({ multiCurrency: true, blockOverdueEntitlements: true, invoiceSettings: { voidOnSubscriptionDeletion: false } });
    expect(multi.plans).toEqual([standardPlan(['eur', 'usd']), ...biggerPlans(['eur', 'usd']), ...topUps(['eur', 'usd'])]);
    const test = pushContents(true, []);
    expect(test.plans).toEqual([standard, ...biggerPlans(), ...topUps(), ...legacyPlans]);
    expect(test.features).toEqual([...features, ...legacyFeatures]);
    // the config file builds the push from these, not by hand
    const config = readFileSync(new URL('./autumn.config.ts', import.meta.url), 'utf8');
    expect(config).toContain('pushContents(testSide, extraCurrencies())');
    expect(config).not.toMatch(/multiCurrency|additionalCurrencies|EXTRA_CURRENCIES/);
    // asked for by name: the CLI's process that reads it never sees -p
    expect(config).toContain("process.env.OURS_AUTUMN_OLD_PLANS === 'true' && (process.env.AUTUMN_SECRET_KEY ?? '').startsWith('am_sk_test_')");
    expect(config).not.toContain('process.argv');
    // the test side's commands ask for them, and drop anything added, like -p
    const { scripts } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    expect(scripts.preview).toBe('OURS_AUTUMN_OLD_PLANS=true atmn push #');
    expect(scripts.push).toBe('OURS_AUTUMN_OLD_PLANS=true atmn push --yes #');
  });

  it('gives a 14-day free trial that starts with a card and pays for Standard when it ends', () => {
    expect(TRIAL_DAYS).toBe(trialDays({}));
    expect(STANDARD_TRIAL_DAYS).toBe(TRIAL_DAYS);
    expect(standard.freeTrial).toEqual({ durationLength: 14, durationType: 'day', cardRequired: true, onEnd: 'bill' });
    expect(standard.autoEnable).toBe(false);
  });

  it('keeps every plan the old sandbox code still uses, so a push deletes nothing', () => {
    const ids = plans.map((p) => p.planId);
    for (const id of [mirrorTrial, mirrorStandard, 'trial', 'starter', 'growth', 'pro']) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(featureIds).size).toBe(featureIds.length);
  });

  it('lists the old test tiers exactly as the old sandbox mode checks them', () => {
    for (const def of [TRIAL_PLAN, ...PAID_PLANS]) {
      const row = legacyPlans.find((p) => p.planId === def.key);
      expect(row?.price?.amount ?? null).toBe(def.monthlyPence === null ? null : def.monthlyPence / 100);
      expect(new Map(row?.items?.map((i) => [i.featureId, i.included]))).toEqual(grants(def));
    }
  });

  it('uses the plan id the app\'s Autumn client asks for', () => {
    expect(standard.planId).toBe(STANDARD_PLAN_ID);
    // the price the Autumn plan screen shows
    expect(STANDARD_OFFER.minor).toBe(STANDARD_MONTHLY * 100);
  });

  // OURS (2026-12-24)
  it('has every plan the app sells, at the same price, limits and interval', () => {
    const sold = [standard, ...biggerPlans()];
    expect(sold.map((p) => p.planId).sort()).toEqual(OFFERS.map((o) => o.id).sort());
    for (const { id, plan, interval, minor } of OFFERS) {
      const row = sold.find((p) => p.planId === id)!;
      expect(row.price).toEqual({ amount: minor / 100, interval });
      expect(row.items?.map((i) => i.included)).toEqual([plan.limits.channels, plan.limits.postsScheduled]);
      expect(row.group).toBe(standard.group);
      // a trial in the catalogue would start again on every move
      expect('freeTrial' in row).toBe(id === 'standard');
      expect(MOVED_PLANS.has(id)).toBe(true);
    }
    expect(sold.map((p) => p.price!.amount)).toEqual([29, 278, 39, 374, 49, 470, 99, 950]);
    expect(biggerPlans(['usd'])[1].price).toEqual({ amount: 39, interval: 'month', additionalCurrencies: [{ currency: 'usd', amount: 39 }] });
  });

  // OURS (2026-12-27)
  it('has every top-up the app sells: paid once on top of a plan, a penny a credit, and nothing in it for Autumn to count', () => {
    expect(topUps().map((p) => p.planId)).toEqual(CREDIT_PACKS.map((pack) => pack.id));
    topUps().forEach((row, i) => {
      const { id, credits, minor } = CREDIT_PACKS[i];
      expect(minor).toBe(credits);
      expect(row).toMatchObject({ price: { amount: minor / 100, interval: 'one_off' }, addOn: true, autoEnable: false, items: [] });
      expect(row.group).not.toBe(standard.group);
      expect('freeTrial' in row).toBe(false);
      expect(MOVED_PLANS.has(id)).toBe(true);
    });
    expect(topUps(['usd'])[0].price).toEqual({ amount: 5, interval: 'one_off', additionalCurrencies: [{ currency: 'usd', amount: 5 }] });
  });

  it('lets the old sandbox mode run beside Standard: listed as moved, never attached by itself', () => {
    expect(MOVED_PLANS.has(standard.planId)).toBe(true);
    for (const p of plans) expect(p.autoEnable).toBe(false);
  });

  it('counts channels as held at once and posts as used up', () => {
    const byId = new Map([...features, ...legacyFeatures].map((f) => [f.featureId, f]));
    expect(byId.get('channels')?.consumable).toBe(false);
    expect(byId.get('posts_scheduled')?.consumable).toBe(true);
    // the launch catalogue (all a live push sends) defines every feature Standard uses
    expect(features.map((f) => f.featureId).sort()).toEqual(standard.items?.map((i) => i.featureId).sort());
    for (const f of legacyFeatures) {
      for (const part of f.creditSchema ?? []) expect(featureIds).toContain(part.meteredFeatureId);
    }
  });

  it('only uses features it defines, each plan with a version', () => {
    for (const p of plans) {
      expect(p.versionSlug).toBeTruthy();
      for (const item of p.items ?? []) expect(featureIds).toContain(item.featureId);
    }
  });
});
