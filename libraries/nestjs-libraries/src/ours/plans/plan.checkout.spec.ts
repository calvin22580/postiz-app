// OURS: each payment page settles only its own record (pre-launch,
// 12/12/2026). Our Stripe provider records a page before Checkout makes it,
// and ties the record to that page's own id before the link is given out. A
// signed checkout.session.completed or checkout.session.expired event names
// that page and nothing else; a subscription appearing names none. Nothing
// here leaves the test: the Stripe client is a stand-in, and webhook
// signatures are made and checked offline by Stripe's own library. The ids
// are made up, in Stripe's shape. A completed page's record is tied to the
// subscription its signed event names, once, before Stripe is read, and
// settles with a decision about that subscription applied for the same
// business, whichever is saved first (PlanRepository). account.deletion.spec.ts
// runs the whole flow with account closure, and plan.closure.db.spec.ts on
// PostgreSQL.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { HttpException, Logger } from '@nestjs/common';
import { PAID_PLANS, stripeLookupKey } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { checkoutOutcomeFor, StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';

const WEBHOOK_SECRET = 'whsec_checkout_records_test';
const growth = PAID_PLANS[1];
const PAGE = 'cs_test_a1Lk3Vx8Qe2Rz7Nm4Pb9Tw6Yc1Hd5Gf0Ju3Sa8Xo2Ki7Mv4Bn9Eq6Cr1Wl5Zt0Fy3Dg8';
const LINK = 'https://checkout.stripe.test/c';
const OK = { ok: true, retry: false };

// a Stripe client with only the calls a first Checkout makes
const fakeStripe = () => {
  const calls = {
    checkout: vi.fn(async (_params: Stripe.Checkout.SessionCreateParams) => ({ id: PAGE, url: LINK })),
  };
  const stripe = {
    prices: {
      list: async () => ({
        data: [
          {
            id: 'price_growth',
            unit_amount: growth.monthlyPence,
            currency: 'gbp',
            recurring: { interval: 'month' },
            lookup_key: stripeLookupKey(growth.key),
          },
        ],
      }),
    },
    customers: { search: async () => ({ data: [] }), create: async () => ({ id: 'cus_new' }) },
    subscriptions: { list: async () => ({ data: [] }) },
    checkout: { sessions: { create: calls.checkout } },
  } as unknown as Stripe;
  return { stripe, calls };
};

const logged = () => ({
  log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
  warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
  error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
});
const everything = (logs: ReturnType<typeof logged>) =>
  JSON.stringify([logs.log.mock.calls, logs.warn.mock.calls, logs.error.mock.calls]);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('StripePaymentProvider and the record of a payment page', () => {
  it('records the page before Checkout makes it, and ties the record to its id before giving out the link', async () => {
    const { stripe, calls } = fakeStripe();
    const order: string[] = [];
    calls.checkout.mockImplementationOnce(async () => {
      order.push('page made');
      return { id: PAGE, url: LINK };
    });
    const bind = vi.fn(async (_id: string) => {
      order.push('record tied');
    });
    const openCheckout = vi.fn(async () => {
      order.push('page recorded');
      return bind;
    });
    const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, null, undefined, openCheckout);
    expect(result).toEqual({ status: 'redirect', url: LINK });
    expect(order).toEqual(['page recorded', 'page made', 'record tied']);
    expect(bind).toHaveBeenCalledWith(PAGE);
    // Checkout is asked for what it always was: nothing about the record goes to Stripe
    expect(calls.checkout.mock.calls[0]).toHaveLength(1);
    expect(Object.keys(calls.checkout.mock.calls[0][0]).sort()).toEqual([
      'billing_address_collection',
      'cancel_url',
      'client_reference_id',
      'customer',
      'line_items',
      'locale',
      'metadata',
      'mode',
      'subscription_data',
      'success_url',
    ]);
    expect(calls.checkout.mock.calls[0][0]).toMatchObject({
      client_reference_id: 'org-1',
      metadata: { organizationId: 'org-1', plan: growth.key },
      subscription_data: { metadata: { organizationId: 'org-1', plan: growth.key } },
    });
  });

  it('gives out no link when the record can’t be tied to the page, and logs nothing of its id', async () => {
    const logs = logged();
    const { stripe, calls } = fakeStripe();
    const openCheckout = async () => async () => {
      throw new Error('The payment page record could not be tied to the page');
    };
    const failed = await new StripePaymentProvider(stripe)
      .changePlan('org-1', growth, null, undefined, openCheckout)
      .catch((e) => e);
    expect(calls.checkout).toHaveBeenCalledTimes(1);
    expect(failed).toBeInstanceOf(HttpException);
    expect(failed).toMatchObject({ status: 502 });
    expect(JSON.stringify(failed)).not.toContain(LINK);
    expect(everything(logs)).not.toContain(PAGE);
  });

  it('opens no page when the record is refused, and ties nothing when Checkout fails', async () => {
    logged();
    const { stripe, calls } = fakeStripe();
    const closing = new HttpException('This business is being closed', 409);
    await expect(
      new StripePaymentProvider(stripe).changePlan('org-1', growth, null, undefined, async () => {
        throw closing;
      })
    ).rejects.toBe(closing);
    expect(calls.checkout).not.toHaveBeenCalled();

    calls.checkout.mockRejectedValueOnce(new Error('timed out'));
    const bind = vi.fn(async (_id: string) => undefined);
    await expect(
      new StripePaymentProvider(stripe).changePlan('org-1', growth, null, undefined, async () => bind)
    ).rejects.toMatchObject({ status: 502 });
    expect(bind).not.toHaveBeenCalled();
  });
});

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', object: 'event', type, data: { object } }) as unknown as Stripe.Event;
const session = (over: Record<string, unknown>) => ({
  object: 'checkout.session',
  id: PAGE,
  mode: 'subscription',
  client_reference_id: 'org-1',
  metadata: { organizationId: 'org-1', plan: growth.key },
  ...over,
});

describe('which payment page a Checkout event is about', () => {
  it('names the page, its business and, when it completed, the subscription it started', () => {
    expect(
      checkoutOutcomeFor(event('checkout.session.completed', session({ status: 'complete', subscription: 'sub_1' })))
    ).toEqual({ orgId: 'org-1', checkoutId: PAGE, subscription: 'sub_1' });
    expect(
      checkoutOutcomeFor(event('checkout.session.completed', session({ status: 'complete', subscription: { id: 'sub_1' } })))
    ).toEqual({ orgId: 'org-1', checkoutId: PAGE, subscription: 'sub_1' });
    expect(checkoutOutcomeFor(event('checkout.session.expired', session({ status: 'expired', subscription: null })))).toEqual({
      orgId: 'org-1',
      checkoutId: PAGE,
    });
  });

  it.each([
    ['a subscription event', event('customer.subscription.created', { object: 'subscription', id: 'sub_1' })],
    ['a completed page with no subscription', event('checkout.session.completed', session({ status: 'complete', subscription: null }))],
    ['a completed event for a page still open', event('checkout.session.completed', session({ status: 'open', subscription: 'sub_1' }))],
    ['an expired page with a subscription', event('checkout.session.expired', session({ status: 'expired', subscription: 'sub_1' }))],
    ['an expired event for a page still open', event('checkout.session.expired', session({ status: 'open', subscription: null }))],
    ['a page with no business', event('checkout.session.expired', session({ status: 'expired', client_reference_id: null }))],
    ['a page with no id', event('checkout.session.expired', session({ status: 'expired', id: undefined }))],
    ['something that isn’t a Checkout Session', event('checkout.session.expired', session({ status: 'expired', object: 'payment_intent' }))],
  ])('names no page for %s', (_, e) => {
    expect(checkoutOutcomeFor(e)).toBeNull();
  });
});

describe('PlanService and a signed Checkout event', () => {
  beforeEach(() => {
    Object.assign(process.env, {
      OURS_BILLING_MODE: 'stripe',
      OURS_STRIPE_SECRET_KEY: 'sk_test_x',
      OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
  });
  afterEach(() => {
    delete process.env.OURS_BILLING_MODE;
    delete process.env.OURS_STRIPE_SECRET_KEY;
    delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
  });

  const subscription = {
    id: 'sub_1',
    object: 'subscription',
    status: 'active',
    customer: 'cus_1',
    metadata: { organizationId: 'org-1', plan: growth.key },
    items: { data: [{ id: 'si_1', price: { lookup_key: stripeLookupKey(growth.key) } }] },
  } as unknown as Stripe.Subscription;

  // PlanService over a repository that records what it is asked
  const makeService = () => {
    const order: string[] = [];
    const repo = {
      billingRevision: vi.fn(async () => 4),
      getPlan: vi.fn(async () => ({
        plan: 'trial',
        trialEndsAt: new Date(Date.now() + 86_400_000),
        paymentProvider: 'none',
        externalId: null,
        startedAt: new Date(),
      })),
      applyBillingUpdate: vi.fn(async (): Promise<Record<string, unknown>> => {
        order.push('decision');
        return { result: 'started' };
      }),
      settleCheckout: vi.fn(async (): Promise<Record<string, unknown>> => {
        order.push('page');
        return { result: 'settled', page: 'record-1' };
      }),
    };
    const service = new PlanService(repo as never, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    return { service, repo, order };
  };
  const signed = (type: string, object: Record<string, unknown>) => {
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
    const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    return [Buffer.from(payload), header] as const;
  };

  it('ties the page the completed event names to its subscription first, then applies the decision about it', async () => {
    logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription);
    const { service, repo, order } = makeService();
    const completed = signed('checkout.session.completed', session({ status: 'complete', subscription: 'sub_1' }));
    expect(await service.paymentWebhook('stripe', ...completed)).toEqual(OK);
    expect(order).toEqual(['page', 'decision']);
    expect(repo.applyBillingUpdate).toHaveBeenCalledWith(
      'stripe',
      expect.objectContaining({ state: 'live', orgId: 'org-1', externalId: 'sub_1', planKey: growth.key }),
      expect.any(Date),
      4
    );
    expect(repo.settleCheckout).toHaveBeenCalledWith('stripe', { orgId: 'org-1', checkoutId: PAGE, subscription: 'sub_1' });
  });

  it('ties the page once per delivery, however often its subscription is read again', async () => {
    logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription);
    const { service, repo, order } = makeService();
    repo.settleCheckout.mockImplementation(async () => (order.push('page'), { result: 'waiting', page: 'record-1' }));
    const completed = signed('checkout.session.completed', session({ status: 'complete', subscription: 'sub_1' }));
    // another decision was saved while each read was made: Stripe sends it again
    repo.applyBillingUpdate.mockResolvedValue({ result: 'stale' });
    expect(await service.paymentWebhook('stripe', ...completed)).toEqual({ ok: false, retry: true });
    expect(repo.settleCheckout).toHaveBeenCalledTimes(1);
    // read again, and applied the second time: that decision settles the page
    repo.applyBillingUpdate.mockReset();
    order.length = 0;
    repo.applyBillingUpdate
      .mockImplementationOnce(async () => (order.push('stale'), { result: 'stale' }))
      .mockImplementationOnce(async () => (order.push('decision'), { result: 'unchanged', pages: ['record-1'] }));
    expect(await service.paymentWebhook('stripe', ...completed)).toEqual(OK);
    expect(order).toEqual(['page', 'stale', 'decision']);
    expect(repo.settleCheckout).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['its subscription isn’t a plan yet', { ...subscription, status: 'incomplete' }],
    ['its subscription names another business', { ...subscription, metadata: { organizationId: 'org-2', plan: growth.key } }],
    ['its price isn’t one of ours', { ...subscription, items: { data: [{ id: 'si_1', price: { lookup_key: 'unknown' } }] } }],
  ])('leaves a completed page waiting for a decision when %s', async (_, read) => {
    const logs = logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(read as unknown as Stripe.Subscription);
    const { service, repo } = makeService();
    repo.settleCheckout.mockResolvedValue({ result: 'waiting', page: 'record-1' });
    const completed = signed('checkout.session.completed', session({ status: 'complete', subscription: 'sub_1' }));
    expect(await service.paymentWebhook('stripe', ...completed)).toEqual(OK);
    // tied for its own business only, before Stripe was read
    expect(repo.settleCheckout).toHaveBeenCalledTimes(1);
    expect(repo.settleCheckout).toHaveBeenCalledWith('stripe', { orgId: 'org-1', checkoutId: PAGE, subscription: 'sub_1' });
    expect(logs.log).toHaveBeenCalledWith(
      'org=org-1 payment page record-1 completed with stripe sub_1, waiting for a decision about it'
    );
    expect(repo.applyBillingUpdate).not.toHaveBeenCalledWith('stripe', expect.objectContaining({ orgId: 'org-1' }), expect.anything(), expect.anything());
    expect(everything(logs)).not.toContain(PAGE);
  });

  it('logs the pages a decision settled by our record of them only', async () => {
    const logs = logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription);
    const { service, repo } = makeService();
    repo.applyBillingUpdate.mockResolvedValueOnce({ result: 'started', pages: ['record-1', 'record-2'] });
    const updated = signed('customer.subscription.updated', { object: 'subscription', id: 'sub_1', metadata: { organizationId: 'org-1' } });
    expect(await service.paymentWebhook('stripe', ...updated)).toEqual(OK);
    expect(logs.log).toHaveBeenCalledWith('org=org-1 payment page record-1, record-2 completed with stripe sub_1, now decided');
    expect(repo.settleCheckout).not.toHaveBeenCalled();
  });

  it('settles an expired page without a decision about any plan', async () => {
    logged();
    // an expired page names no subscription, so Stripe isn't asked for one
    const lookup = vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor');
    const { service, repo } = makeService();
    const expired = signed('checkout.session.expired', session({ status: 'expired', subscription: null }));
    expect(await service.paymentWebhook('stripe', ...expired)).toEqual(OK);
    await expect(lookup.mock.results[0].value).resolves.toBeNull();
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
    expect(repo.settleCheckout).toHaveBeenCalledWith('stripe', { orgId: 'org-1', checkoutId: PAGE });
  });

  it('settles no page for a subscription event, however new the subscription is to us', async () => {
    logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription);
    const { service, repo } = makeService();
    for (const type of ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted']) {
      expect(await service.paymentWebhook('stripe', ...signed(type, { object: 'subscription', id: 'sub_1' }))).toEqual(OK);
    }
    expect(repo.applyBillingUpdate).toHaveBeenCalledTimes(3);
    expect(repo.settleCheckout).not.toHaveBeenCalled();
  });

  it('asks Stripe to retry when settling fails, and never logs the page’s id whatever the outcome', async () => {
    const logs = logged();
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription);
    const { service, repo } = makeService();
    const completed = signed('checkout.session.completed', session({ status: 'complete', subscription: 'sub_1' }));
    repo.settleCheckout.mockRejectedValueOnce(new Error('database gone'));
    expect(await service.paymentWebhook('stripe', ...completed)).toEqual({ ok: false, retry: true });
    // nothing was decided either: the retry ties the page first
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
    for (const outcome of [
      { result: 'settled', page: 'record-1' },
      { result: 'already', page: 'record-1' },
      { result: 'unknown' },
      { result: 'waiting', page: 'record-1' },
      { result: 'unconfirmed', page: 'record-1' },
    ]) {
      repo.settleCheckout.mockResolvedValueOnce(outcome);
      expect(await service.paymentWebhook('stripe', ...completed)).toEqual(OK);
    }
    expect(logs.log).toHaveBeenCalledWith('org=org-1 payment page record-1 completed with stripe sub_1');
    expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('none recorded for it has that id'));
    expect(logs.log).toHaveBeenCalledWith('org=org-1 payment page record-1 completed with stripe sub_1, waiting for a decision about it');
    expect(logs.warn).toHaveBeenCalledWith(
      'org=org-1 payment page record-1 completed with stripe sub_1, but its record says otherwise: left open'
    );
    expect(everything(logs)).not.toContain(PAGE);
  });
});
