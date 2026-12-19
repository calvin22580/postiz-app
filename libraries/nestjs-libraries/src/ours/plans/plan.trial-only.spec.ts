// OURS: opt-in OURS_TRIAL_ONLY=true switch. Stops new in-app upgrades and
// test-payment checkouts across every billing mode before any provider call or
// DB side effect, keeps existing signed webhooks, billing portal management and
// cancellations working, and preserves the 14-day trial, limits, grants and
// expiry in plain British English. Offline only (no real network or database).
import { afterEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import {
  billingMode,
  PAID_PLANS,
  stripeLookupKey,
  TRIAL_PLAN,
  trialOnlyMode,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import {
  channelLimitMessage,
  fairUseMessage,
  limitMessage,
  pagesLimitMessage,
  PLAN_LIMIT_STATUS,
  PlanService,
  trackedSearchLimitMessage,
  TRIAL_ONLY_CHECKOUT_MESSAGE,
} from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { type BillingUpdate, TestModePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';
import { StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';

const WEBHOOK_SECRET = 'whsec_trial_only_test';
const starter = PAID_PLANS[0];
const growth = PAID_PLANS[1];

type PlanRow = {
  plan: string;
  trialEndsAt: Date | null;
  paymentProvider: string;
  externalId?: string | null;
  startedAt: Date;
};

const makeService = (opts: { plan?: PlanRow | null; spent?: number; channels?: { disabled: boolean }[] } = {}) => {
  let plan: PlanRow | null = opts.plan === undefined ? null : opts.plan;
  const counters = new Map<string, number>();
  const endPlan = vi.fn(async (_org: string, externalId: string, endedAt: Date) => {
    if (plan?.externalId !== externalId || plan?.plan === 'trial') return false;
    plan = { ...plan, plan: 'trial', trialEndsAt: endedAt };
    return true;
  });
  const repo = {
    getPlan: vi.fn(async () => plan),
    billingForManagement: vi.fn(async (): Promise<PlanRow | 'conflict' | null> => plan?.externalId ? plan : null),
    startTrial: vi.fn(async (_org: string, trialEndsAt: Date) => {
      plan = plan || { plan: 'trial', trialEndsAt, paymentProvider: 'none', externalId: null, startedAt: new Date() };
      return plan;
    }),
    setPlan: vi.fn(async (_org: string, key: string, paymentProvider: string, externalId?: string) => {
      plan = { plan: key, trialEndsAt: null, paymentProvider, externalId: externalId ?? null, startedAt: new Date() };
      return plan;
    }),
    endPlan,
    // The cancellation test also runs with the revisioned billing repository.
    // Both paths must end this exact subscription on the provider's date.
    billingRevision: vi.fn(async () => 1),
    applyBillingUpdate: vi.fn(async (provider: string, update: BillingUpdate, _at: Date, from: number) => {
      if (provider !== 'stripe' || from !== 1 || update.state !== 'ended') {
        throw new Error('Expected a confirmed Stripe cancellation');
      }
      const ended = await endPlan(update.orgId, update.externalId, update.endedAt);
      return { result: ended ? 'ended' : 'recorded' };
    }),
    getUsage: vi.fn(async (_org: string, period: string) =>
      Object.fromEntries([...counters].filter(([k]) => k.startsWith(`${period}:`)).map(([k, v]) => [k.split(':')[1], v]))
    ),
    claim: vi.fn(async (_org: string, period: string, metric: string, limit: number) => {
      const used = counters.get(`${period}:${metric}`) || 0;
      if (used >= limit) return false;
      counters.set(`${period}:${metric}`, used + 1);
      return true;
    }),
    giveBack: vi.fn(async (_org: string, period: string, metric: string) => {
      const used = counters.get(`${period}:${metric}`) || 0;
      if (used > 0) counters.set(`${period}:${metric}`, used - 1);
    }),
    aiSpendUsd: vi.fn(async () => opts.spent || 0),
  };
  const integrations = {
    getIntegrationsList: vi.fn(async () => opts.channels || []),
    getIntegrationByInternalId: vi.fn(async () => null),
    getIntegrationById: vi.fn(async () => null),
  };
  const service = new PlanService(repo as never, integrations as never);
  return { service, repo, row: () => plan };
};

const signedEvent = (event: Record<string, unknown>) => {
  const payload = JSON.stringify(event);
  const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { body: Buffer.from(payload), header };
};

const stripeSub = (over: Record<string, unknown> = {}, plan = growth) =>
  ({
    id: 'sub_existing_1',
    object: 'subscription',
    status: 'active',
    customer: 'cus_existing_1',
    metadata: { organizationId: 'org-1', plan: plan.key },
    items: {
      data: [
        {
          id: 'si_1',
          price: {
            id: `price_${plan.key}`,
            unit_amount: plan.monthlyPence,
            currency: 'gbp',
            recurring: { interval: 'month' },
            lookup_key: stripeLookupKey(plan.key),
          },
        },
      ],
    },
    ...over,
  }) as unknown as Stripe.Subscription;

afterEach(() => {
  delete process.env.OURS_TRIAL_ONLY;
  delete process.env.OURS_BILLING_MODE;
  delete process.env.OURS_STRIPE_SECRET_KEY;
  delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
  delete process.env.OURS_STRIPE_ALLOW_LIVE;
  vi.restoreAllMocks();
});

describe('OURS_TRIAL_ONLY config', () => {
  it('enables only on explicit "true", never on missing, false or other values', () => {
    expect(trialOnlyMode({})).toBe(false);
    for (const value of ['', 'false', '0', '1', 'yes', 'TRUE', ' true ', 'on']) {
      expect(trialOnlyMode({ OURS_TRIAL_ONLY: value }), value).toBe(false);
    }
    expect(trialOnlyMode({ OURS_TRIAL_ONLY: 'true' })).toBe(true);
  });

  it('stays independent from billingMode()', () => {
    expect(billingMode({ OURS_TRIAL_ONLY: 'true' })).toBe('off');
    expect(billingMode({ OURS_TRIAL_ONLY: 'true', OURS_BILLING_MODE: 'test' })).toBe('test');
    expect(
      billingMode({
        OURS_TRIAL_ONLY: 'true',
        OURS_BILLING_MODE: 'stripe',
        OURS_STRIPE_SECRET_KEY: 'sk_test_1',
        OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      })
    ).toBe('stripe');
    expect(
      billingMode({
        OURS_TRIAL_ONLY: 'true',
        OURS_BILLING_MODE: 'stripe',
        OURS_STRIPE_SECRET_KEY: 'sk_live_1',
        OURS_STRIPE_ALLOW_LIVE: 'true',
        OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      })
    ).toBe('stripe');
  });
});

describe('PlanService.changePlan under OURS_TRIAL_ONLY', () => {
  const modes: { label: string; env: Record<string, string> }[] = [
    { label: 'in-app test mode', env: { OURS_BILLING_MODE: 'test' } },
    {
      label: 'Stripe test-payment mode',
      env: {
        OURS_BILLING_MODE: 'stripe',
        OURS_STRIPE_SECRET_KEY: 'sk_test_1',
        OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      },
    },
    {
      label: 'Stripe live mode',
      env: {
        OURS_BILLING_MODE: 'stripe',
        OURS_STRIPE_SECRET_KEY: 'sk_live_1',
        OURS_STRIPE_ALLOW_LIVE: 'true',
        OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      },
    },
    { label: 'billing off', env: {} },
  ];

  it.each(modes)(
    'stops upgrades before any provider call or DB side effect in $label',
    async ({ env }) => {
      Object.assign(process.env, env, { OURS_TRIAL_ONLY: 'true' });
      const testSpy = vi.spyOn(TestModePaymentProvider.prototype, 'changePlan');
      const stripeSpy = vi.spyOn(StripePaymentProvider.prototype, 'changePlan');

      for (const existing of [
        null,
        { plan: 'starter', trialEndsAt: null as Date | null, paymentProvider: 'stripe', externalId: 'sub_1', startedAt: new Date('2026-11-01') },
      ]) {
        for (const canManage of [true, false]) {
          const { service, repo } = makeService({ plan: existing });
          const error = await service.changePlan('org-1', 'growth', canManage, 'owner@bakery.test').catch((e) => e);
          expect(error.getStatus()).toBe(PLAN_LIMIT_STATUS);
          expect(error.message).toBe(TRIAL_ONLY_CHECKOUT_MESSAGE);
          expect(error.message).not.toMatch(/get in touch|email/i);
          expect(repo.getPlan).not.toHaveBeenCalled();
          expect(repo.startTrial).not.toHaveBeenCalled();
          expect(repo.setPlan).not.toHaveBeenCalled();
        }
      }
      expect(testSpy).not.toHaveBeenCalled();
      expect(stripeSpy).not.toHaveBeenCalled();
    }
  );

  it('keeps default-off behaviour unchanged when missing or false', async () => {
    for (const flag of [undefined, 'false']) {
      if (flag === undefined) delete process.env.OURS_TRIAL_ONLY;
      else process.env.OURS_TRIAL_ONLY = flag;

      process.env.OURS_BILLING_MODE = 'test';
      const { service, repo } = makeService({
        plan: { plan: 'trial', trialEndsAt: new Date('2099-01-01'), paymentProvider: 'none', startedAt: new Date('2026-12-01') },
      });
      const switched = await service.changePlan('org-1', 'growth', true);
      expect(repo.setPlan).toHaveBeenCalledOnce();
      expect(switched.plan.key).toBe('growth');
      expect(switched.plans).toHaveLength(PAID_PLANS.length);
      expect(switched.billing).toEqual({
        mode: 'test',
        trialOnly: false,
        canChange: true,
        canManage: false,
        testPayments: false,
      });

      process.env.OURS_BILLING_MODE = 'stripe';
      process.env.OURS_STRIPE_SECRET_KEY = 'sk_test_1';
      process.env.OURS_STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
      const stripeSpy = vi
        .spyOn(StripePaymentProvider.prototype, 'changePlan')
        .mockResolvedValue({ status: 'redirect', url: 'https://checkout.stripe.test/c' });
      const checkout = await service.changePlan('org-1', 'pro', true, 'owner@bakery.test');
      expect(stripeSpy).toHaveBeenCalledOnce();
      expect(checkout.redirect).toBe('https://checkout.stripe.test/c');
      expect(checkout.billing).toMatchObject({ mode: 'stripe', trialOnly: false, canChange: true, testPayments: true });
      stripeSpy.mockRestore();
    }
  });
});

describe('PlanService overview, trial, limits and existing subscriber care under OURS_TRIAL_ONLY=true', () => {
  it('hides paid offers and test-payment flags in overview for active and expired trials', async () => {
    process.env.OURS_TRIAL_ONLY = 'true';

    // In-app test mode
    process.env.OURS_BILLING_MODE = 'test';
    const active = makeService({
      plan: { plan: 'trial', trialEndsAt: new Date('2099-01-01T12:00:00Z'), paymentProvider: 'none', startedAt: new Date('2026-12-12') },
    });
    const testView = await active.service.overview('org-1', true);
    expect(testView.plan).toMatchObject({ key: 'trial', name: 'Free trial', status: 'trial' });
    expect(testView.plan.summary).toContain('The number of drafts can vary.');
    expect(testView.plan.summary).not.toMatch(/full week|every platform/i);
    expect(testView.plans).toEqual([]);
    expect(testView.billing).toEqual({
      mode: 'test',
      trialOnly: true,
      canChange: false,
      canManage: false,
      testPayments: false,
    });

    // Stripe test-payment mode
    process.env.OURS_BILLING_MODE = 'stripe';
    process.env.OURS_STRIPE_SECRET_KEY = 'sk_test_1';
    process.env.OURS_STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const expired = makeService({
      plan: { plan: 'trial', trialEndsAt: new Date('2025-12-01T12:00:00Z'), paymentProvider: 'none', startedAt: new Date('2025-11-17') },
    });
    const stripeView = await expired.service.overview('org-1', true);
    expect(stripeView.plan).toMatchObject({ key: 'trial', status: 'trial-ended', trialEndsAt: '2025-12-01' });
    expect(stripeView.plan.summary).toBe('You can still review your saved posts.');
    expect(stripeView.plans).toEqual([]);
    expect(stripeView.billing).toEqual({
      mode: 'stripe',
      trialOnly: true,
      canChange: false,
      canManage: false,
      testPayments: false,
    });
  });

  it('preserves 14-day trial start, active limits, plan grants, expiry and plain British English copy', async () => {
    process.env.OURS_TRIAL_ONLY = 'true';
    const now = new Date('2026-12-12T12:00:00Z');

    // New organisation still gets a 14-day free trial
    const fresh = makeService();
    const started = await fresh.service.current('org-1', now);
    expect(started.plan.key).toBe('trial');
    expect(started.status).toBe('trial');
    expect(fresh.repo.startTrial).toHaveBeenCalledWith('org-1', new Date('2026-12-26T12:00:00Z'));

    // Active trial uses normal allowances and gives plain non-upgrade messages at limits
    for (let i = 0; i < TRIAL_PLAN.limits.captionWeeks; i++) {
      await fresh.service.claim('org-1', 'captionWeeks', now);
    }
    const trialLimitErr = await fresh.service.claim('org-1', 'captionWeeks', now).catch((e) => e);
    expect(trialLimitErr.getStatus()).toBe(PLAN_LIMIT_STATUS);
    expect(trialLimitErr.message).toBe('You’ve used all 2 weeks of posts written included in your free trial.');
    expect(trialLimitErr.message).not.toMatch(/Choose a plan|upgrade|get in touch/i);

    // Expired trial blocks new work with plain British English copy
    const expired = makeService({
      plan: { plan: 'trial', trialEndsAt: new Date('2026-12-01T12:00:00Z'), paymentProvider: 'none', startedAt: new Date('2026-11-17') },
    });
    const expiredErr = await expired.service.claim('org-1', 'postsScheduled', now).catch((e) => e);
    expect(expiredErr.getStatus()).toBe(PLAN_LIMIT_STATUS);
    expect(expiredErr.message).toBe('Your free trial ended on 01/12/2026. Paid plans aren’t available yet, so new work is paused.');
    expect(expiredErr.message).not.toMatch(/Choose a plan|upgrade|get in touch/i);
    await expect(expired.service.assertActive('org-1', now)).rejects.toThrow('Your free trial ended on 01/12/2026.');

    // Existing active paid plan grant keeps its limits without upgrade upsells
    const granted = makeService({
      plan: { plan: 'starter', trialEndsAt: null, paymentProvider: 'manual', startedAt: new Date('2026-12-01T00:00:00Z') },
      channels: [{ disabled: false }, { disabled: false }],
    });
    expect((await granted.service.current('org-1', now)).status).toBe('active');
    await expect(granted.service.claim('org-1', 'postsScheduled', now)).resolves.toMatchObject({ metric: 'postsScheduled' });
    const chanErr = await granted.service.assertCanAddChannel('org-1').catch((e) => e);
    expect(chanErr.message).toBe('Your Starter plan includes 2 connected channels, and you’re using 2. Remove one to connect another.');
    expect(chanErr.message).not.toMatch(/move to|Plan and usage|upgrade/i);

    // Direct helper checks for all remaining limit messages
    const reset = new Date('2027-01-01T00:00:00Z');
    expect(limitMessage(starter, 'rewrites', reset)).toBe(
      'You’ve used all 20 new versions of a post included in your Starter plan this month. It resets on 01/01/2027.'
    );
    expect(fairUseMessage(TRIAL_PLAN, reset)).toBe('You’ve reached the fair-use limit for AI writing in your free trial.');
    expect(fairUseMessage(starter, reset)).toBe('You’ve reached this month’s fair-use limit for AI writing. It resets on 01/01/2027.');
    expect(channelLimitMessage(TRIAL_PLAN, 3)).toBe(
      'Your free trial includes 3 connected channels, and you’re using 3. Remove one to connect another.'
    );
    expect(pagesLimitMessage(TRIAL_PLAN, 1)).toBe(
      'Your free trial includes 3 connected channels, and you’re using 1. Pick up to 2 pages.'
    );
    expect(trackedSearchLimitMessage(starter)).toBe(
      'Your Starter plan watches up to 10 searches. Remove one to add another.'
    );
  });

  it('keeps billing portal management and signed Stripe webhooks (including cancellation) working', async () => {
    process.env.OURS_TRIAL_ONLY = 'true';
    process.env.OURS_BILLING_MODE = 'stripe';
    process.env.OURS_STRIPE_SECRET_KEY = 'sk_test_1';
    process.env.OURS_STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

    const { service, repo, row } = makeService({
      plan: {
        plan: 'starter',
        trialEndsAt: null,
        paymentProvider: 'stripe',
        externalId: 'sub_existing_1',
        startedAt: new Date('2026-11-15T10:00:00Z'),
      },
    });

    // Overview keeps canManage=true while hiding plans and test-payment banners
    const activeView = await service.overview('org-1', true);
    expect(activeView.plans).toEqual([]);
    expect(activeView.billing).toEqual({
      mode: 'stripe',
      trialOnly: true,
      canChange: false,
      canManage: true,
      testPayments: false,
    });

    // Management URL (card details, invoices and cancelling) stays open
    const manageSpy = vi
      .spyOn(StripePaymentProvider.prototype, 'manageUrl')
      .mockResolvedValue('https://billing.stripe.test/portal');
    await expect(service.manageBilling('org-1', true)).resolves.toEqual({
      url: 'https://billing.stripe.test/portal',
    });
    expect(manageSpy).toHaveBeenCalledOnce();

    repo.billingForManagement.mockResolvedValueOnce('conflict');
    await expect(service.manageBilling('org-1', true)).rejects.toMatchObject({
      status: 409, message: 'We couldn’t confirm your subscription. Please get in touch.',
    });
    repo.billingForManagement.mockResolvedValueOnce(null);
    await expect(service.manageBilling('org-1', true)).rejects.toMatchObject({
      status: 400, message: 'There’s no billing to manage yet.',
    });
    expect(manageSpy).toHaveBeenCalledOnce();

    // Forged webhook still rejected
    const forged = signedEvent({ id: 'evt_bad', type: 'customer.subscription.deleted', data: { object: {} } });
    await expect(service.paymentWebhook('stripe', forged.body, 't=1,v1=forged')).resolves.toEqual({
      ok: false,
      retry: false,
    });

    expect(repo.endPlan).not.toHaveBeenCalled();
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();

    // Signed webhook cancellation still ends the subscription cleanly
    const endedAtSec = Math.floor(new Date('2025-12-10T09:00:00Z').getTime() / 1000);
    const subSpy = vi
      .spyOn(StripePaymentProvider.prototype, 'subscriptionFor')
      .mockResolvedValue(stripeSub({ status: 'canceled', ended_at: endedAtSec }, starter));
    const cancelled = signedEvent({
      id: 'evt_cancel',
      type: 'customer.subscription.deleted',
      data: {
        object: { object: 'subscription', id: 'sub_existing_1', metadata: { organizationId: 'org-1' } },
      },
    });
    await expect(service.paymentWebhook('stripe', cancelled.body, cancelled.header)).resolves.toEqual({
      ok: true,
      retry: false,
    });
    expect(subSpy).toHaveBeenCalledOnce();
    expect(repo.endPlan).toHaveBeenCalledOnce();
    expect(repo.endPlan).toHaveBeenCalledWith('org-1', 'sub_existing_1', new Date(endedAtSec * 1000));
    expect(row()).toMatchObject({ plan: 'trial', paymentProvider: 'stripe' });

    // Ended subscriber still has canManage=true (for invoices) and plain summary with no "Choose one below"
    const endedView = await service.overview('org-1', true);
    expect(endedView.plan).toMatchObject({ name: 'No plan', summary: 'Your plan has ended.', status: 'ended' });
    expect(endedView.plans).toEqual([]);
    expect(endedView.billing).toEqual({
      mode: 'stripe',
      trialOnly: true,
      canChange: false,
      canManage: true,
      testPayments: false,
    });

    // Ended subscriber is blocked from new work with plain non-upgrade copy
    await expect(service.claim('org-1', 'postsScheduled', new Date('2025-12-12T12:00:00Z'))).rejects.toThrow(
      'Your plan ended on 10/12/2025. New paid plans aren’t available right now, so new work is paused.'
    );
  });
});
