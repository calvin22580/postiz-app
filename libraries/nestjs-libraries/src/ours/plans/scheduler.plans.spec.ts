// OURS (2026-12-16): no network, keys or production account required.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type Stripe from 'stripe';
import { pricing } from '../../database/prisma/subscriptions/pricing';
import { ChangePlanDto } from './dtos/plan.dto';
import { planStatus, PlanService } from './plan.service';
import { billingUpdateFor, StripePaymentProvider } from './plan.stripe';
import { monthlyPrice, paidSubscription } from './plan.stripe.fixture';
import { AI_METRICS, checkoutPlans, PAID_PLANS, TRIAL_PLAN } from './plans.config';
import { SCHEDULER_PLANS } from './scheduler.plans';
import { STANDARD_RENEWAL_GRACE_MS } from './standard.period';

const standard = SCHEDULER_PLANS[0];
const enable = () => vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'true');
const stripe = () => {
  enable();
  vi.stubEnv('OURS_BILLING_MODE', 'stripe');
  vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'rk_test_fixture');
  vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', 'whsec_fixture');
};

const service = (channels = 0) => {
  let row = { plan: 'trial', startedAt: new Date(), trialEndsAt: new Date(Date.now() + 86400000), paymentProvider: 'none' };
  const repo = {
    getPlan: vi.fn(async () => row),
    setPlan: vi.fn(async (_org: string, plan: string, paymentProvider: string) =>
      row = { ...row, plan, paymentProvider, trialEndsAt: null }),
    getUsage: async () => ({}),
    aiSpendUsd: async () => 0,
    billingForManagement: async () => null as null,
  };
  return { repo, plans: new PlanService(repo as never, { getIntegrationsList: async () => Array(channels) } as never) };
};

beforeEach(() => {
  vi.stubEnv('OURS_BILLING_MODE', 'test');
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
  vi.stubEnv('OURS_TRIAL_ONLY', undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('uses distinct monthly keys and checks the four amounts and finite caps against upstream', () => {
  expect(SCHEDULER_PLANS.map(p => [p.name, p.monthlyPence, p.limits.channels])).toEqual([
    ['Standard', 2900, 5], ['Team', 3900, 10], ['Pro', 4900, 30], ['Ultimate', 9900, 100],
  ]);
  for (const plan of SCHEDULER_PLANS) {
    const reference = pricing[plan.name.toUpperCase()];
    expect(plan.key).toBe('scheduler_' + plan.name.toLowerCase());
    expect(validateSync(plainToInstance(ChangePlanDto, { plan: plan.key }))).toEqual([]);
    expect(plan.monthlyPence).toBe(reference.month_price * 100);
    expect(plan.limits.channels).toBe(reference.channel);
    expect(plan.limits.postsScheduled).toBe(reference.posts_per_month);
  }
});

it('keeps the old catalogue by default, closes on misconfiguration and rejects stale or unauthorised requests', async () => {
  const { plans, repo } = service();
  expect(checkoutPlans()).toBe(PAID_PLANS);
  await expect(plans.changePlan('org', standard.key, true)).rejects.toMatchObject({ status: 400 });
  enable();
  await expect(plans.changePlan('org', 'pro', true)).rejects.toMatchObject({ status: 400 });
  await expect(plans.changePlan('org', standard.key, false)).rejects.toMatchObject({ status: 403 });
  vi.stubEnv('OURS_TRIAL_ONLY', 'true');
  await expect(plans.changePlan('org', standard.key, true)).rejects.toMatchObject({ status: 403 });
  vi.stubEnv('OURS_TRIAL_ONLY', 'false');
  vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
  expect(checkoutPlans()).toBe(PAID_PLANS);
  vi.stubEnv('OURS_BILLING_MODE', 'off');
  expect(checkoutPlans()).toEqual([]);
  stripe();
  vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_live_fictional');
  vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
  expect(checkoutPlans()).toEqual([]);
  await expect(plans.changePlan('org', standard.key, true)).rejects.toMatchObject({ status: 400 });
  expect(repo.getPlan).not.toHaveBeenCalled();
  expect(billingUpdateFor(paidSubscription({}, standard, 'usd'))).toEqual({ state: 'ignore' });
});

it.each(SCHEDULER_PLANS)('applies $name only in the test catalogue and survives rollback without AI access', async plan => {
  enable();
  const { plans } = service(plan.limits.channels);
  const trial = await plans.overview('org', true);
  expect(trial).toMatchObject({ scheduler: true, pricing: { currency: 'USD' }, channels: { limit: 3 },
    usage: [{ key: 'postsScheduled', limit: 15 }], fairUseReached: false });
  expect(trial.plans.map(p => p.key)).toEqual(SCHEDULER_PLANS.map(p => p.key));
  expect(TRIAL_PLAN.limits.captionWeeks).toBeGreaterThan(0);
  await expect(plans.claim('org', 'captionWeeks')).rejects.toMatchObject({ status: 403 });
  const active = await plans.changePlan('org', plan.key, true);
  expect(active.plan).toMatchObject({ key: plan.key, monthlyPence: plan.monthlyPence, status: 'active' });
  await expect(plans.assertCanAddChannel('org')).rejects.toMatchObject({ status: 403 });
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', 'false');
  expect(await plans.overview('org', true)).toMatchObject({
    plan: { key: plan.key }, plans: [], pricing: { currency: 'USD' }, billing: { canChange: false },
  });
  await expect(plans.changePlan('org', 'starter', true)).rejects.toMatchObject({ status: 403 });
  for (const metric of AI_METRICS) await expect(plans.claim('org', metric)).rejects.toMatchObject({ status: 403 });
  await expect(plans.assertCanSpendOnSearchData('org')).rejects.toMatchObject({ status: 403 });
  // a hands-off month is part of Standard, which has no AI limit to reach
  await expect(plans.assertCanWriteMonth('org')).resolves.toBeUndefined();
});

it.each(SCHEDULER_PLANS)('opens only the matching $name USD monthly price and verifies its invoice', async plan => {
  stripe();
  const price = monthlyPrice(plan, 'usd');
  const list = vi.fn(async () => ({ data: [price] }));
  const create = vi.fn(async () => ({ id: 'cs_fixture', url: 'https://fixture.invalid' }));
  const provider = new StripePaymentProvider({
    prices: { list }, customers: { search: async () => ({ data: [{ id: 'cus_1' }] }) },
    subscriptions: { list: async () => ({ data: [] as Stripe.Subscription[], has_more: false }) }, checkout: { sessions: { create } },
  } as unknown as Stripe);
  const checkout = () => provider.changePlan('org-1', plan, null);
  await checkout();
  expect(list).toHaveBeenCalledWith({ lookup_keys: ['ours_plan_' + plan.key + '_monthly'], active: true, limit: 1 });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({
    mode: 'subscription', currency: 'usd', line_items: [{ price: price.id, quantity: 1 }],
    subscription_data: { metadata: { organizationId: 'org-1', plan: plan.key } },
  }));
  expect(billingUpdateFor(paidSubscription({}, plan, 'usd'))).toMatchObject({ state: 'live', planKey: plan.key });
  for (const change of [{ currency: 'gbp' }, { unit_amount: 1 }, { livemode: true },
    { recurring: { ...price.recurring, interval: 'year' } }]) {
    const sub = paidSubscription({}, plan, 'usd');
    Object.assign(sub.items.data[0].price, change);
    list.mockResolvedValueOnce({ data: [sub.items.data[0].price] });
    await expect(checkout()).rejects.toMatchObject({ status: 502 });
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
  }
  expect(create).toHaveBeenCalledTimes(1);
});

it('checks payment status and ownership before using a delayed payment notification', async () => {
  stripe();
  const sub = paidSubscription({}, standard, 'usd');
  const retrieve = vi.fn(async () => sub);
  const provider = new StripePaymentProvider({ subscriptions: { retrieve } } as unknown as Stripe);
  const event = (type: string, payment_status: string, orgId = 'org-1') => ({
    type, livemode: false, data: { object: {
      object: 'checkout.session', mode: 'subscription', id: 'cs_1', status: 'complete', subscription: sub.id,
      payment_status, client_reference_id: orgId, metadata: { organizationId: orgId, plan: standard.key },
    } },
  }) as unknown as Stripe.Event;
  expect(await provider.subscriptionFor(event('checkout.session.completed', 'unpaid'))).toBeNull();
  expect(await provider.subscriptionFor(event('checkout.session.async_payment_failed', 'unpaid'))).toBeNull();
  expect(retrieve).not.toHaveBeenCalled();
  expect(await provider.subscriptionFor(event('checkout.session.completed', 'paid', 'org-2'))).toBeNull();
  expect(await provider.subscriptionFor(event('checkout.session.async_payment_succeeded', 'paid'))).toBe(sub);
});

// OURS (2026-12-17): verify the previous subscription and customer
// before putting an admin's email on a returning Checkout.
it('refuses a legacy subscription, mismatched customer or incomplete Stripe list on return', async () => {
  stripe();
  const old = paidSubscription({ status: 'canceled' }, standard, 'usd');
  const owner = { id: old.customer, livemode: false, metadata: { organizationId: 'org-1' } };
  const retrieve = vi.fn(async () => old);
  const customer = vi.fn(async () => owner);
  const update = vi.fn();
  const create = vi.fn();
  const provider = new StripePaymentProvider({
    prices: { list: async () => ({ data: [monthlyPrice(standard, 'usd')] }) },
    customers: { retrieve: customer, update },
    subscriptions: { retrieve, list: async () => ({ data: [] as Stripe.Subscription[] }) },
    checkout: { sessions: { create } },
  } as unknown as Stripe);
  const buy = () => provider.changePlan('org-1', standard, { paymentProvider: 'stripe', externalId: old.id },
    'admin@example.invalid');
  retrieve.mockResolvedValueOnce(paidSubscription({ status: 'canceled' }));
  await expect(buy()).rejects.toMatchObject({ status: 502 });
  customer.mockResolvedValueOnce({ ...owner, metadata: { organizationId: 'org-2' } });
  await expect(buy()).rejects.toMatchObject({ status: 502 });
  expect(update).not.toHaveBeenCalled();
  await expect(buy()).rejects.toMatchObject({ status: 502 });
  expect(create).not.toHaveBeenCalled();
});

// OURS (2026-12-17): explicit local mode and a pinned Standard price are
// both required. All keys and SDK results here are fictional.
const localStandard = () => {
  stripe();
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
  vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'test');
  vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', monthlyPrice(standard).id);
  vi.stubEnv('FRONTEND_URL', 'http://localhost:4200');
  vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', undefined);
};

it.each([
  ['NODE_ENV', 'production'], ['NODE_ENV', undefined], ['FRONTEND_URL', 'https://localhost.invalid'],
  ['OURS_HOSTED_TRIAL_GUARD', 'true'], ['OURS_SCHEDULER_TEST_ONLY', 'true'], ['OURS_BILLING_MODE', 'test'],
  ['OURS_SCHEDULER_STANDARD_MODE', 'live'], ['OURS_SCHEDULER_STANDARD_MODE', ''],
  ['OURS_STRIPE_STANDARD_PRICE_ID', undefined], ['OURS_STRIPE_WEBHOOK_SECRET', '  '],
  ['OURS_STRIPE_SECRET_KEY', 'rk_live_fictional'],
])('closes Standard checkout with %s=%s', (flag, value) => {
  localStandard();
  vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
  expect(checkoutPlans()).toEqual([standard]);
  vi.stubEnv(flag!, value);
  expect(checkoutPlans()).toEqual([]);
});

it('rejects a substituted price or customer before updating email or reserving checkout', async () => {
  localStandard();
  const price = monthlyPrice(standard, 'usd');
  const list = vi.fn(async () => ({ data: [price] }));
  const update = vi.fn();
  const reserve = vi.fn();
  const provider = new StripePaymentProvider({
    prices: { list },
    customers: {
      search: async () => ({ has_more: false, data: [{ id: 'cus_1' }] }),
      retrieve: async () => ({ id: 'cus_1', livemode: false, metadata: { organizationId: 'elsewhere' } }),
      update,
    },
  } as unknown as Stripe);
  const buy = () => provider.changePlan('org-1', standard, null, 'admin@example.invalid', reserve);
  list.mockResolvedValueOnce({ data: [{ ...price, id: 'price_substitute' }] });
  await expect(buy()).rejects.toMatchObject({ status: 502 });
  await expect(buy()).rejects.toMatchObject({ status: 502 });
  expect(update).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});

it('requires an exact current monthly item and paid line on initial payment and renewal', () => {
  localStandard();
  for (const reason of ['subscription_create', 'subscription_cycle'] as const) {
    const paid = paidSubscription({}, standard, 'usd');
    paid.metadata.standardCustomer = 'cus_1';
    const invoice = paid.latest_invoice as Stripe.Invoice;
    invoice.billing_reason = reason;
    const item = paid.items.data[0];
    const read = () => billingUpdateFor(paid);
    expect(read()).toMatchObject({ state: 'live', planKey: standard.key });
    expect(billingUpdateFor(paid, new Date(item.current_period_end * 1000))).toEqual({ state: 'ignore' });
    for (const change of [{ id: 'price_other' }, { unit_amount: 2901 }, { unit_amount_decimal: '2900.1' },
      { currency: 'gbp' }, { livemode: true }, { recurring: { ...item.price.recurring, interval_count: 2 } }]) {
      const original = item.price;
      item.price = { ...original, ...change } as Stripe.Price;
      // OURS (2026-12-18): a paid Standard subscription at a price that isn't
      // the plan's is kept for a person, never dropped
      expect(read()).toEqual({ state: 'ignore', review: expect.objectContaining({
        kind: 'invoice', reference: invoice.id, reason: 'price-not-recognised', externalId: paid.id,
      }) });
      item.price = original;
    }
    invoice.lines.data[0].amount = 2899;
    // OURS (2026-12-18): Stripe calls it paid, so it is kept for a person.
    expect(read()).toEqual({ state: 'ignore', review: expect.objectContaining({
      kind: 'invoice', reference: invoice.id, reason: 'period-line', orgId: 'org-1', externalId: paid.id,
    }) });
    invoice.lines.data[0].amount = 2900;
    paid.metadata.standardCustomer = 'cus_other';
    expect(read()).toEqual({ state: 'ignore' });
  }
});

// OURS (2026-12-17): closing admission does not change any workspace's plan.
it('restricts the scheduler pilot alone, including when the reviewer has a channel marker', async () => {
  const { plans, repo } = service(3);
  repo.getUsage = async (org?: string, period?: string) => period === 'lifetime'
    ? { publicTrialSignups: 1, ...(org === 'pilot' && { schedulerTrialSignups: 1 }) } : {};
  vi.stubEnv('OURS_TRIAL_ONLY', 'true');
  for (const admission of ['true', 'false']) {
    vi.stubEnv('OURS_PUBLIC_TRIALS', admission);
    expect(await plans.overview('pilot', true)).toMatchObject({
      scheduler: true, channels: { limit: 3 }, usage: [{ key: 'postsScheduled', limit: 15 }],
      plans: [], billing: { canChange: false },
    });
    for (const metric of AI_METRICS) await expect(plans.claim('pilot', metric)).rejects.toMatchObject({ status: 403 });
    await expect(plans.assertCanSpendOnSearchData('pilot')).rejects.toMatchObject({ status: 403 });
    await expect(plans.assertCanTrackSearches('pilot')).resolves.toMatchObject({ limit: 0 });
    await expect(plans.assertCanAddChannel('pilot')).rejects.toMatchObject({ status: 403 });
    expect((await plans.current('reviewer')).plan).toBe(TRIAL_PLAN);
    expect((await plans.overview('reviewer', true)).scheduler).toBeUndefined();
    await expect(plans.assertCanSpendOnSearchData('reviewer')).resolves.toBeUndefined();
  }
  vi.stubEnv('OURS_TRIAL_ONLY', 'false');
  await expect(plans.changePlan('pilot', 'starter', true)).rejects.toMatchObject({ status: 403 });
});

// OURS (2026-12-17): missing, partial or future evidence cannot grant access.
// The separate four-plan sandbox and manual review plans have no dates.
it('requires the verified interval before enabling local Stripe Standard', () => {
  localStandard();
  const row = { plan: standard.key, paymentProvider: 'stripe', externalId: 'sub_fixture', trialEndsAt: null as Date };
  const standardPaidFrom = new Date('2030-01-31T12:00:00Z');
  const standardPaidThrough = new Date('2030-02-28T12:00:00Z');
  const paid = { ...row, standardPaidFrom, standardPaidThrough };
  expect(planStatus(row, standardPaidFrom)).toBe('ended');
  expect(planStatus({ ...row, standardPaidThrough }, standardPaidFrom)).toBe('ended');
  expect(planStatus({ ...row, standardPaidFrom }, standardPaidFrom)).toBe('ended');
  expect(planStatus(paid, new Date(+standardPaidFrom - 1))).toBe('ended');
  expect(planStatus(paid, standardPaidFrom)).toBe('active');
  expect(planStatus({ ...row, paymentProvider: 'manual' }, standardPaidThrough)).toBe('active');
  // OURS (2026-12-18): a renewal payment on its way keeps access for a
  // bounded wait past paid-through, unless it is known not to be coming
  const afterWait = new Date(+standardPaidThrough + STANDARD_RENEWAL_GRACE_MS);
  expect(planStatus(paid, standardPaidThrough)).toBe('active');
  expect(planStatus(paid, new Date(+afterWait - 1))).toBe('active');
  expect(planStatus(paid, afterWait)).toBe('ended');
  expect(planStatus({ ...paid, standardNoGraceAt: standardPaidFrom }, standardPaidThrough)).toBe('ended');
  vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
  expect(planStatus(paid, afterWait)).toBe('ended');
  enable();
  expect(planStatus(row, standardPaidThrough)).toBe('ended');
  expect(planStatus({ ...row, standardPeriodRequired: false }, standardPaidThrough)).toBe('active');
  expect(planStatus(paid, afterWait)).toBe('ended');
});

// OURS (2026-12-23): what the menu and our screens may offer
it('says which plans cover weekly posts and website reads, without starting a trial or moving a workspace', async () => {
  const both = { weeklyPosts: true, websiteReads: true };
  const neither = { weeklyPosts: false, websiteReads: false };
  const at = (plan: string | null, { signups = {}, copy = null as object | null, importable = false } = {}) => {
    // only reads: anything else current() may call would throw here
    const repo = { getPlan: async () => plan && { plan }, getUsage: async () => signups };
    return new PlanService(repo as never, {} as never, undefined, { find: async () => copy, importable: async () => importable } as never).features('org');
  };
  for (const plan of [null, 'trial', ...PAID_PLANS.map((p) => p.key)]) expect(await at(plan)).toEqual(both);
  expect(await at('trial', { signups: { schedulerTrialSignups: 1, publicTrialSignups: 1 } })).toEqual(neither);
  expect(await at(standard.key)).toEqual(neither);
  enable();
  expect(await at('trial')).toEqual(neither);
  vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);

  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  // in Autumn, or brought over at its next plan check
  for (const plan of [null, 'trial']) expect(await at(plan, { importable: true })).toEqual(neither);
  expect(await at('growth', { copy: {} })).toEqual(neither);
  // a failed payment, until its plan ends or is being refunded (the calendar's notice)
  const unpaid = { state: 'ready', status: 'past_due', ending: false, planId: null, periodEnd: null, createdAt: new Date(0) };
  expect(await at('growth', { copy: unpaid })).toEqual({ ...neither, paymentFailed: true });
  expect(await at('growth', { copy: { ...unpaid, status: 'active' } })).toEqual(neither);
  expect(await at('growth', { copy: { ...unpaid, ending: true, periodEnd: new Date(0) } })).toEqual(neither);
  expect(await at('growth', { copy: { ...unpaid, refundAskedAt: new Date(0) } })).toEqual(neither);
  // left where it is for a person to decide
  for (const plan of ['trial', 'growth']) expect(await at(plan)).toEqual(both);

  // the scheduler's test workspace, whatever its plan
  vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', 'org');
  expect(await at('growth')).toEqual(neither);
  vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', 'another');
  expect(await at('growth')).toEqual(both);
});

it('uses the plan bought while the free trial was being started', async () => {
  const bought = { plan: 'growth', status: 'active' };
  const repo = { getPlan: async () => null, getUsage: async () => ({}), startTrial: async () => bought };
  const now = await new PlanService(repo as never, {} as never).current('org');
  expect(now.plan.key).toBe('growth');
});
