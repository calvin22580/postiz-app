// OURS: paying for a plan with Stripe. Live keys never switch payments on by
// accident, the owner is never charged a price we don't show, and the plan
// only changes when a signed Stripe event says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import {
  billingMode,
  planForStripeLookupKey,
  PAID_PLANS,
  stripeLookupKey,
} from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import {
  billingUpdateFor,
  normalizeEmail,
  stripeClient,
  StripePaymentProvider,
  withOrgLock,
} from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';
import { formatDay, planStatus, PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import type { CurrentBilling } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

const WEBHOOK_SECRET = 'whsec_test_secret';
const starter = PAID_PLANS[0];
const growth = PAID_PLANS[1];

const price = (plan = growth, over: Partial<Stripe.Price> = {}) =>
  ({
    id: `price_${plan.key}`,
    unit_amount: plan.monthlyPence,
    currency: 'gbp',
    recurring: { interval: 'month' },
    lookup_key: stripeLookupKey(plan.key),
    ...over,
  }) as Stripe.Price;

const subscription = (over: Record<string, unknown> = {}, plan = growth) =>
  ({
    id: 'sub_1',
    object: 'subscription',
    status: 'active',
    customer: 'cus_1',
    metadata: { organizationId: 'org-1', plan: plan.key },
    items: { data: [{ id: 'si_1', price: price(plan) }] },
    ...over,
  }) as unknown as Stripe.Subscription;

// a Stripe client with only the calls we make, all recorded. Customers live
// in a store that retrieve reads fresh; search returns what it was given,
// like Stripe's search lagging behind new customers and emails.
const fakeStripe = (
  opts: {
    prices?: Stripe.Price[];
    sub?: Stripe.Subscription | 'missing';
    customers?: { id: string; email?: string | null; deleted?: boolean }[];
    subs?: Stripe.Subscription[];
    // leave out customers.retrieve, like older test doubles
    noRetrieve?: boolean;
  } = {}
) => {
  const store = new Map((opts.customers ?? []).map((c) => [c.id, { ...c }]));
  const calls = {
    checkout: vi.fn(async (_p: Stripe.Checkout.SessionCreateParams) => ({ url: 'https://checkout.stripe.test/c' })),
    portal: vi.fn(async (_p: Stripe.BillingPortal.SessionCreateParams) => ({ url: 'https://billing.stripe.test/p' })),
    prices: vi.fn(async (_p: Stripe.PriceListParams) => ({ data: opts.prices ?? [price()] })),
    retrieve: vi.fn(async (_id: string) => {
      if (opts.sub === 'missing') throw Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
      return opts.sub ?? subscription();
    }),
    list: vi.fn(async (_p: Stripe.SubscriptionListParams) => ({ data: opts.subs ?? [] })),
    search: vi.fn(async (_p: Stripe.CustomerSearchParams) => ({ data: opts.customers ?? [] })),
    createCustomer: vi.fn(async (p: Stripe.CustomerCreateParams, _o?: Stripe.RequestOptions) => {
      store.set('cus_new', { id: 'cus_new', email: p.email ?? null });
      return { id: 'cus_new' };
    }),
    updateCustomer: vi.fn(async (id: string, p: Stripe.CustomerUpdateParams) => {
      store.set(id, { ...store.get(id), id, email: p.email ?? null });
      return { id };
    }),
    retrieveCustomer: vi.fn(async (id: string) => {
      const customer = store.get(id);
      if (!customer) throw Object.assign(new Error('No such customer'), { code: 'resource_missing' });
      return { email: null, ...customer };
    }),
  };
  const stripe = {
    checkout: { sessions: { create: calls.checkout } },
    billingPortal: { sessions: { create: calls.portal } },
    prices: { list: calls.prices },
    subscriptions: { retrieve: calls.retrieve, list: calls.list },
    customers: {
      search: calls.search,
      create: calls.createCustomer,
      update: calls.updateCustomer,
      ...(opts.noRetrieve ? {} : { retrieve: calls.retrieveCustomer }),
    },
  } as unknown as Stripe;
  return { stripe, calls, store };
};

// a fresh idempotency key for each attempt to create the organisation's customer
const createKeyFor = (orgId: string) => new RegExp(`^ours-customer-create-${orgId}-[0-9a-f-]{36}$`);
const createOptionsFor = (orgId: string) => ({ idempotencyKey: expect.stringMatching(createKeyFor(orgId)) });
const CREATE_OPTIONS = createOptionsFor('org-1');
const createKeys = (calls: ReturnType<typeof fakeStripe>['calls']) =>
  calls.createCustomer.mock.calls.map((c) => c[1]?.idempotencyKey);

describe('Stripe billing mode', () => {
  it('only takes payments with a test key, unless live is allowed on purpose', () => {
    const base = { OURS_BILLING_MODE: 'stripe', OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET };
    expect(billingMode({ ...base, OURS_STRIPE_SECRET_KEY: 'sk_test_abc' })).toBe('stripe');
    expect(billingMode({ ...base, OURS_STRIPE_SECRET_KEY: 'rk_test_abc' })).toBe('stripe');
    expect(billingMode({ ...base, OURS_STRIPE_SECRET_KEY: 'sk_live_abc' })).toBe('off');
    expect(billingMode({ ...base, OURS_STRIPE_SECRET_KEY: 'sk_live_abc', OURS_STRIPE_ALLOW_LIVE: 'yes' })).toBe('off');
    expect(billingMode({ ...base, OURS_STRIPE_SECRET_KEY: 'sk_live_abc', OURS_STRIPE_ALLOW_LIVE: 'true' })).toBe('stripe');
    // no webhook secret: we'd never hear the payment went through
    expect(billingMode({ OURS_BILLING_MODE: 'stripe', OURS_STRIPE_SECRET_KEY: 'sk_test_abc' })).toBe('off');
    expect(billingMode({ ...base })).toBe('off');
  });

  it('maps each plan to one lookup key and back', () => {
    for (const plan of PAID_PLANS) {
      expect(planForStripeLookupKey(stripeLookupKey(plan.key))).toBe(plan);
    }
    expect(stripeLookupKey('trial')).toBe('ours_plan_trial_monthly');
    expect(planForStripeLookupKey('ours_plan_trial_monthly')).toBeUndefined();
    expect(planForStripeLookupKey(null)).toBeUndefined();
  });
});

describe('StripePaymentProvider', () => {
  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.example.test/';
  });
  afterEach(() => {
    delete process.env.FRONTEND_URL;
    delete process.env.OURS_VAT_REGISTERED;
  });

  it('sends a first plan to Checkout, with one customer tagged with the organisation', async () => {
    const { stripe, calls } = fakeStripe();
    const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, {
      paymentProvider: 'none',
      externalId: null,
    });
    expect(result).toEqual({ status: 'redirect', url: 'https://checkout.stripe.test/c' });
    expect(calls.prices).toHaveBeenCalledWith({ lookup_keys: ['ours_plan_growth_monthly'], active: true, limit: 1 });
    expect(calls.search.mock.calls[0][0].query).toBe("metadata['organizationId']:'org-1'");
    expect(calls.createCustomer).toHaveBeenCalledWith({ metadata: { organizationId: 'org-1' } }, CREATE_OPTIONS);
    const params = calls.checkout.mock.calls[0][0];
    expect(params).toMatchObject({
      mode: 'subscription',
      customer: 'cus_new',
      line_items: [{ price: 'price_growth', quantity: 1 }],
      client_reference_id: 'org-1',
      subscription_data: { metadata: { organizationId: 'org-1', plan: 'growth' } },
      locale: 'en-GB',
      success_url: 'https://app.example.test/plan?checkout=success',
      cancel_url: 'https://app.example.test/plan?checkout=cancelled',
    });
    expect(params.automatic_tax).toBeUndefined();
  });

  it('puts the signed-in admin’s email on a new customer, so receipts go to the account', async () => {
    const { stripe, calls } = fakeStripe();
    await new StripePaymentProvider(stripe).changePlan('org-1', growth, null, 'owner@bakery.test');
    expect(calls.createCustomer).toHaveBeenCalledWith(
      { metadata: { organizationId: 'org-1' }, email: 'owner@bakery.test' },
      CREATE_OPTIONS
    );
    expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_new');
  });

  it('gives an existing customer with no email the admin’s email, and leaves one that has an email alone', async () => {
    const bare = fakeStripe({ customers: [{ id: 'cus_old', email: null }] });
    await new StripePaymentProvider(bare.stripe).changePlan('org-1', growth, null, 'owner@bakery.test');
    expect(bare.calls.updateCustomer).toHaveBeenCalledWith('cus_old', { email: 'owner@bakery.test' });
    expect(bare.calls.createCustomer).not.toHaveBeenCalled();

    const kept = fakeStripe({ customers: [{ id: 'cus_old', email: 'billing@bakery.test' }] });
    await new StripePaymentProvider(kept.stripe).changePlan('org-1', growth, null, 'owner@bakery.test');
    expect(kept.calls.updateCustomer).not.toHaveBeenCalled();
  });

  it('adds VAT at checkout when the plan cards say "+ VAT"', async () => {
    process.env.OURS_VAT_REGISTERED = 'true';
    const { stripe, calls } = fakeStripe();
    await new StripePaymentProvider(stripe).changePlan('org-1', growth, null);
    expect(calls.checkout.mock.calls[0][0].automatic_tax).toEqual({ enabled: true });
  });

  it('refuses when Stripe’s price doesn’t match the price we show', async () => {
    for (const wrong of [
      [],
      [price(growth, { unit_amount: 15900 })],
      [price(growth, { currency: 'usd' })],
      [price(growth, { recurring: { interval: 'year' } as Stripe.Price.Recurring })],
    ]) {
      const { stripe, calls } = fakeStripe({ prices: wrong as Stripe.Price[] });
      const error = await new StripePaymentProvider(stripe).changePlan('org-1', growth, null).catch((e) => e);
      expect(error.getStatus()).toBe(502);
      expect(error.message).toContain('couldn’t open the payment page');
      expect(calls.checkout).not.toHaveBeenCalled();
    }
  });

  it('confirms a switch on Stripe’s portal when already paying', async () => {
    const paying = subscription({}, starter);
    const { stripe, calls } = fakeStripe({ prices: [price(growth)], sub: paying, subs: [paying] });
    const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, {
      paymentProvider: 'stripe',
      externalId: 'sub_1',
    });
    expect(result).toEqual({ status: 'redirect', url: 'https://billing.stripe.test/p' });
    expect(calls.checkout).not.toHaveBeenCalled();
    expect(calls.portal.mock.calls[0][0]).toMatchObject({
      customer: 'cus_1',
      flow_data: {
        type: 'subscription_update_confirm',
        subscription_update_confirm: { subscription: 'sub_1', items: [{ id: 'si_1', price: 'price_growth', quantity: 1 }] },
      },
    });
  });

  it('finds an earlier payment that isn’t on record yet, instead of charging twice', async () => {
    const paying = subscription({}, starter);
    const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_1' }], subs: [paying] });
    await new StripePaymentProvider(stripe).changePlan('org-1', growth, { paymentProvider: 'none', externalId: null });
    expect(calls.createCustomer).not.toHaveBeenCalled();
    expect(calls.checkout).not.toHaveBeenCalled();
    expect(calls.portal).toHaveBeenCalled();
  });

  it('reuses the customer after a plan ended, so invoices stay together', async () => {
    const ended = subscription({ status: 'canceled' });
    const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended] });
    await new StripePaymentProvider(stripe).changePlan('org-1', growth, { paymentProvider: 'stripe', externalId: 'sub_1' });
    expect(calls.portal).not.toHaveBeenCalled();
    expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_1');
  });

  it('doesn’t lock the owner out when the subscription on record no longer exists', async () => {
    const { stripe, calls } = fakeStripe({ sub: 'missing' });
    const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, {
      paymentProvider: 'stripe',
      externalId: 'sub_gone',
    });
    expect(result.status).toBe('redirect');
    expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_new');
  });

  it('only opens the billing page for an organisation with a Stripe customer', async () => {
    const none = fakeStripe();
    expect(await new StripePaymentProvider(none.stripe).manageUrl('org-1', null)).toBeNull();
    expect(none.calls.createCustomer).not.toHaveBeenCalled();
    const { stripe, calls } = fakeStripe();
    expect(
      await new StripePaymentProvider(stripe).manageUrl('org-1', { paymentProvider: 'stripe', externalId: 'sub_1' })
    ).toBe('https://billing.stripe.test/p');
    expect(calls.portal.mock.calls[0][0]).toMatchObject({ customer: 'cus_1' });
  });
});

describe('StripePaymentProvider customer and email safety', () => {
  const none: CurrentBilling = { paymentProvider: 'none', externalId: null };
  const endedOnRecord: CurrentBilling = { paymentProvider: 'stripe', externalId: 'sub_1' };

  beforeEach(() => {
    process.env.FRONTEND_URL = 'https://app.example.test/';
  });
  afterEach(() => {
    delete process.env.FRONTEND_URL;
    vi.restoreAllMocks();
  });

  describe('two admins at once', () => {
    for (const noRetrieve of [false, true]) {
      const label = noRetrieve ? ' (without customers.retrieve)' : '';

      it(`writes only the first admin’s email on one provider${label}`, async () => {
        const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_old', email: null }], noRetrieve });
        const provider = new StripePaymentProvider(stripe);
        const results = await Promise.all([
          provider.changePlan('org-1', growth, null, 'owner@bakery.test'),
          provider.changePlan('org-1', growth, null, 'other@bakery.test'),
        ]);
        expect(results.map((r) => r.status)).toEqual(['redirect', 'redirect']);
        expect(calls.updateCustomer).toHaveBeenCalledTimes(1);
        expect(calls.updateCustomer).toHaveBeenCalledWith('cus_old', { email: 'owner@bakery.test' });
        expect(calls.updateCustomer).not.toHaveBeenCalledWith('cus_old', { email: 'other@bakery.test' });
        expect(calls.createCustomer).not.toHaveBeenCalled();
      });

      it(`writes only the first admin’s email across two providers${label}`, async () => {
        // paymentProviderFor makes a new provider per request
        const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_old', email: null }], noRetrieve });
        await Promise.all([
          new StripePaymentProvider(stripe).changePlan('org-1', growth, null, 'owner@bakery.test'),
          new StripePaymentProvider(stripe).changePlan('org-1', growth, null, 'other@bakery.test'),
        ]);
        expect(calls.updateCustomer).toHaveBeenCalledTimes(1);
        expect(calls.updateCustomer).toHaveBeenCalledWith('cus_old', { email: 'owner@bakery.test' });
      });
    }

    it('doesn’t overwrite an email Stripe’s lagging search hasn’t caught up with yet', async () => {
      // another server already gave it an email; search still says none
      const { stripe, calls, store } = fakeStripe({ customers: [{ id: 'cus_old', email: null }] });
      store.set('cus_old', { id: 'cus_old', email: 'owner@bakery.test' });
      await new StripePaymentProvider(stripe).changePlan('org-1', growth, null, 'other@bakery.test');
      expect(calls.retrieveCustomer).toHaveBeenCalledWith('cus_old');
      expect(calls.updateCustomer).not.toHaveBeenCalled();
    });
  });

  describe('one customer per organisation', () => {
    it('makes one customer for two first checkouts at once, across providers', async () => {
      const { stripe, calls } = fakeStripe();
      await Promise.all([
        new StripePaymentProvider(stripe).changePlan('org-1', growth, none, 'owner@bakery.test'),
        new StripePaymentProvider(stripe).changePlan('org-1', growth, none, 'owner@bakery.test'),
      ]);
      expect(calls.createCustomer).toHaveBeenCalledTimes(1);
      expect(calls.createCustomer.mock.calls[0][1]).toEqual(CREATE_OPTIONS);
      expect(calls.checkout.mock.calls.map((c) => c[0].customer)).toEqual(['cus_new', 'cus_new']);
    });

    for (const noRetrieve of [false, true]) {
      it(`makes one customer for quick retries one after another${noRetrieve ? ' (without customers.retrieve)' : ''}`, async () => {
        // search keeps returning nothing, as it does just after a create
        const { stripe, calls } = fakeStripe({ noRetrieve });
        const provider = new StripePaymentProvider(stripe);
        await provider.changePlan('org-1', growth, none);
        await provider.changePlan('org-1', growth, none);
        await new StripePaymentProvider(stripe).changePlan('org-1', growth, none);
        expect(calls.createCustomer).toHaveBeenCalledTimes(1);
        expect(calls.createCustomer).toHaveBeenCalledWith({ metadata: { organizationId: 'org-1' } }, CREATE_OPTIONS);
        expect(calls.checkout.mock.calls.map((c) => c[0].customer)).toEqual(['cus_new', 'cus_new', 'cus_new']);
      });
    }

    it('keeps organisations apart', async () => {
      const { stripe, calls } = fakeStripe();
      calls.createCustomer.mockImplementation(async (p) => ({
        id: `cus_${typeof p.metadata === 'object' ? p.metadata.organizationId : ''}`,
      }));
      const provider = new StripePaymentProvider(stripe);
      await Promise.all([provider.changePlan('org-1', growth, none), provider.changePlan('org-2', growth, none)]);
      expect(calls.createCustomer.mock.calls.map((c) => c[1])).toEqual([CREATE_OPTIONS, createOptionsFor('org-2')]);
      expect(calls.checkout.mock.calls.map((c) => c[0].customer).sort()).toEqual(['cus_org-1', 'cus_org-2']);
    });

    it('looks again when a remembered customer has been deleted', async () => {
      const { stripe, calls, store } = fakeStripe();
      const provider = new StripePaymentProvider(stripe);
      await provider.changePlan('org-1', growth, none);
      store.set('cus_new', { id: 'cus_new', deleted: true });
      calls.search.mockResolvedValueOnce({ data: [{ id: 'cus_other', email: 'owner@bakery.test' }] } as never);
      await provider.changePlan('org-1', growth, none);
      expect(calls.checkout.mock.calls[1][0].customer).toBe('cus_other');

      store.clear();
      calls.search.mockResolvedValueOnce({ data: [{ id: 'cus_third' }] } as never);
      await provider.changePlan('org-1', growth, none);
      expect(calls.checkout.mock.calls[2][0].customer).toBe('cus_third');
    });

    it('forgets a remembered customer after a few minutes and searches again', async () => {
      const { stripe, calls } = fakeStripe();
      const provider = new StripePaymentProvider(stripe);
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      await provider.changePlan('org-1', growth, none);
      expect(calls.search).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(now + 6 * 60 * 1000);
      calls.search.mockResolvedValueOnce({ data: [{ id: 'cus_new' }] } as never);
      await provider.changePlan('org-1', growth, none);
      expect(calls.search).toHaveBeenCalledTimes(2);
      expect(calls.createCustomer).toHaveBeenCalledTimes(1);
    });

    it('makes a new customer with a new key when the one it made has been deleted', async () => {
      // a fixed key would hand back the deleted customer for 24 hours
      const { stripe, calls, store } = fakeStripe();
      let made = 0;
      calls.createCustomer.mockImplementation(async (p) => {
        const id = `cus_${++made}`;
        store.set(id, { id, email: p.email ?? null });
        return { id };
      });
      const provider = new StripePaymentProvider(stripe);
      await provider.changePlan('org-1', growth, none);
      expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_1');

      store.set('cus_1', { id: 'cus_1', deleted: true });
      const result = await provider.changePlan('org-1', growth, none);
      expect(result).toEqual({ status: 'redirect', url: 'https://checkout.stripe.test/c' });
      expect(calls.retrieveCustomer).toHaveBeenCalledWith('cus_1');
      expect(calls.createCustomer).toHaveBeenCalledTimes(2);
      const [first, second] = createKeys(calls);
      expect(first).toMatch(createKeyFor('org-1'));
      expect(second).toMatch(createKeyFor('org-1'));
      expect(second).not.toBe(first);
      expect(calls.checkout.mock.calls[1][0].customer).toBe('cus_2');
    });

    it('tries again with a new key after Stripe fails to create the customer', async () => {
      // a fixed key would replay Stripe's 500 for 24 hours
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const { stripe, calls } = fakeStripe();
      calls.createCustomer.mockRejectedValueOnce(
        Object.assign(new Error('An unknown error occurred'), { type: 'StripeAPIError', statusCode: 500 })
      );
      const provider = new StripePaymentProvider(stripe);
      const error = await provider.changePlan('org-1', growth, none).catch((e) => e);
      expect(error.getStatus()).toBe(502);
      expect(calls.checkout).not.toHaveBeenCalled();

      const result = await provider.changePlan('org-1', growth, none);
      expect(result).toEqual({ status: 'redirect', url: 'https://checkout.stripe.test/c' });
      expect(calls.createCustomer).toHaveBeenCalledTimes(2);
      const [first, second] = createKeys(calls);
      expect(first).toMatch(createKeyFor('org-1'));
      expect(second).toMatch(createKeyFor('org-1'));
      expect(second).not.toBe(first);
      expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_new');
    });

    it('never creates a customer from the billing page, even after one was remembered as gone', async () => {
      const { stripe, calls } = fakeStripe();
      const provider = new StripePaymentProvider(stripe);
      expect(await provider.manageUrl('org-1', null)).toBeNull();
      expect(await provider.manageUrl('org-1', none)).toBeNull();
      expect(calls.createCustomer).not.toHaveBeenCalled();
      expect(calls.updateCustomer).not.toHaveBeenCalled();
      // a customer made by checkout is then found by the billing page
      await provider.changePlan('org-1', growth, none);
      expect(await provider.manageUrl('org-1', none)).toBe('https://billing.stripe.test/p');
      expect(calls.portal.mock.calls[0][0]).toMatchObject({ customer: 'cus_new' });
    });
  });

  describe('blank and padded emails', () => {
    for (const blank of [undefined, '', '   ', '\t\n']) {
      it(`treats ${JSON.stringify(blank)} as no email`, async () => {
        const fresh = fakeStripe();
        await new StripePaymentProvider(fresh.stripe).changePlan('org-1', growth, null, blank);
        expect(fresh.calls.createCustomer).toHaveBeenCalledWith({ metadata: { organizationId: 'org-1' } }, CREATE_OPTIONS);

        const bare = fakeStripe({ customers: [{ id: 'cus_old', email: null }] });
        await new StripePaymentProvider(bare.stripe).changePlan('org-1', growth, null, blank);
        expect(bare.calls.updateCustomer).not.toHaveBeenCalled();
        expect(bare.calls.retrieveCustomer).not.toHaveBeenCalled();

        const returning = fakeStripe({ customers: [{ id: 'cus_1', email: null }], sub: subscription({ status: 'canceled' }) });
        await new StripePaymentProvider(returning.stripe).changePlan('org-1', growth, endedOnRecord, blank);
        expect(returning.calls.updateCustomer).not.toHaveBeenCalled();
      });
    }

    it('trims a padded email on a new customer and on an existing one', async () => {
      const fresh = fakeStripe();
      await new StripePaymentProvider(fresh.stripe).changePlan('org-1', growth, null, '  owner@bakery.test  ');
      expect(fresh.calls.createCustomer).toHaveBeenCalledWith(
        { metadata: { organizationId: 'org-1' }, email: 'owner@bakery.test' },
        CREATE_OPTIONS
      );

      const bare = fakeStripe({ customers: [{ id: 'cus_old', email: null }] });
      await new StripePaymentProvider(bare.stripe).changePlan('org-1', growth, null, '  owner@bakery.test  ');
      expect(bare.calls.updateCustomer).toHaveBeenCalledWith('cus_old', { email: 'owner@bakery.test' });
    });
  });

  describe('when adding the email fails', () => {
    it('still opens Checkout, logs a warning, and tries again next time', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_old', email: null }] });
      calls.updateCustomer.mockRejectedValueOnce(new Error('Stripe timed out'));
      const provider = new StripePaymentProvider(stripe);

      const result = await provider.changePlan('org-1', growth, null, 'owner@bakery.test');
      expect(result).toEqual({ status: 'redirect', url: 'https://checkout.stripe.test/c' });
      expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_old');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('cus_old'));

      await provider.changePlan('org-1', growth, null, 'owner@bakery.test');
      expect(calls.updateCustomer).toHaveBeenCalledTimes(2);
      await provider.changePlan('org-1', growth, null, 'owner@bakery.test');
      expect(calls.updateCustomer).toHaveBeenCalledTimes(2);
    });

    it('also tries again next time without customers.retrieve', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_old', email: null }], noRetrieve: true });
      calls.updateCustomer.mockRejectedValueOnce(new Error('Stripe timed out'));
      const provider = new StripePaymentProvider(stripe);
      expect((await provider.changePlan('org-1', growth, null, 'owner@bakery.test')).status).toBe('redirect');
      await provider.changePlan('org-1', growth, null, 'owner@bakery.test');
      expect(calls.updateCustomer).toHaveBeenCalledTimes(2);
    });

    it('still opens the portal for a paying owner', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const paying = subscription({}, starter);
      const { stripe, calls } = fakeStripe({
        prices: [price(growth)],
        sub: paying,
        subs: [paying],
        customers: [{ id: 'cus_1', email: null }],
      });
      calls.updateCustomer.mockRejectedValueOnce(new Error('Stripe timed out'));
      const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(result).toEqual({ status: 'redirect', url: 'https://billing.stripe.test/p' });
    });
  });

  describe('returning subscribers', () => {
    it('gives the customer of an ended subscription the admin’s email when it has none', async () => {
      const ended = subscription({ status: 'canceled' });
      const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended], customers: [{ id: 'cus_1', email: null }] });
      await new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, '  owner@bakery.test ');
      expect(calls.retrieveCustomer).toHaveBeenCalledWith('cus_1');
      expect(calls.updateCustomer).toHaveBeenCalledWith('cus_1', { email: 'owner@bakery.test' });
      expect(calls.search).not.toHaveBeenCalled();
      expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_1');
    });

    it('leaves a returning customer’s email alone', async () => {
      const ended = subscription({ status: 'canceled' });
      const { stripe, calls } = fakeStripe({
        sub: ended,
        subs: [ended],
        customers: [{ id: 'cus_1', email: 'billing@bakery.test' }],
      });
      await new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(calls.updateCustomer).not.toHaveBeenCalled();
    });

    it('uses the customer on an expanded subscription without asking Stripe again', async () => {
      const withEmail = subscription({ status: 'canceled', customer: { id: 'cus_1', email: 'billing@bakery.test' } });
      const kept = fakeStripe({ sub: withEmail, subs: [] });
      await new StripePaymentProvider(kept.stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(kept.calls.retrieveCustomer).not.toHaveBeenCalled();
      expect(kept.calls.updateCustomer).not.toHaveBeenCalled();
      expect(kept.calls.checkout.mock.calls[0][0].customer).toBe('cus_1');

      const blank = subscription({ status: 'canceled', customer: { id: 'cus_1', email: null } });
      const bare = fakeStripe({ sub: blank, subs: [], noRetrieve: true });
      await new StripePaymentProvider(bare.stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(bare.calls.updateCustomer).toHaveBeenCalledWith('cus_1', { email: 'owner@bakery.test' });
    });

    it('doesn’t guess when it can’t see the customer (no customers.retrieve)', async () => {
      const ended = subscription({ status: 'canceled' });
      const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended], noRetrieve: true });
      const result = await new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(result.status).toBe('redirect');
      expect(calls.updateCustomer).not.toHaveBeenCalled();
    });

    it('doesn’t write to a deleted customer', async () => {
      const ended = subscription({ status: 'canceled' });
      const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended], customers: [{ id: 'cus_1', deleted: true }] });
      await new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test');
      expect(calls.updateCustomer).not.toHaveBeenCalled();
    });

    it('writes only one email when two admins come back at once', async () => {
      const ended = subscription({ status: 'canceled' });
      const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended], customers: [{ id: 'cus_1', email: null }] });
      await Promise.all([
        new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'owner@bakery.test'),
        new StripePaymentProvider(stripe).changePlan('org-1', growth, endedOnRecord, 'other@bakery.test'),
      ]);
      expect(calls.updateCustomer).toHaveBeenCalledTimes(1);
      expect(calls.updateCustomer).toHaveBeenCalledWith('cus_1', { email: 'owner@bakery.test' });
    });
  });
});

describe('shared Stripe client and per-organisation lock', () => {
  afterEach(() => {
    delete process.env.OURS_STRIPE_SECRET_KEY;
  });

  it('shares one client per secret key and swaps it when the key changes', () => {
    process.env.OURS_STRIPE_SECRET_KEY = ' sk_test_one ';
    const first = stripeClient();
    process.env.OURS_STRIPE_SECRET_KEY = 'sk_test_one';
    expect(stripeClient()).toBe(first);
    process.env.OURS_STRIPE_SECRET_KEY = 'sk_test_two';
    const second = stripeClient();
    expect(second).not.toBe(first);
    expect(stripeClient()).toBe(second);
  });

  it('runs work for one organisation in order, keeps going after a failure, and lets others run alongside', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const a = withOrgLock('org-1', async () => {
      order.push('a start');
      await gate;
      order.push('a end');
      throw new Error('a failed');
    });
    const b = withOrgLock('org-1', async () => {
      order.push('b');
      return 'b';
    });
    const other = withOrgLock('org-2', async () => {
      order.push('other');
      return 'other';
    });
    expect(await other).toBe('other');
    release();
    await expect(a).rejects.toThrow('a failed');
    expect(await b).toBe('b');
    expect(order).toEqual(['a start', 'other', 'a end', 'b']);
  });

  it('normalises emails', () => {
    expect(normalizeEmail(undefined)).toBeUndefined();
    expect(normalizeEmail('')).toBeUndefined();
    expect(normalizeEmail(' \t\n ')).toBeUndefined();
    expect(normalizeEmail('  owner@bakery.test  ')).toBe('owner@bakery.test');
  });
});

describe('what a Stripe subscription means for the plan', () => {
  it('maps live, ended, paused and pending subscriptions', () => {
    expect(billingUpdateFor(subscription({}, growth))).toEqual({
      state: 'live',
      orgId: 'org-1',
      externalId: 'sub_1',
      planKey: 'growth',
    });
    expect(billingUpdateFor(subscription({ status: 'past_due' }))).toMatchObject({ state: 'live' });
    const endedAt = Date.UTC(2026, 10, 2, 10) / 1000;
    for (const status of ['canceled', 'unpaid', 'incomplete_expired', 'paused']) {
      expect(billingUpdateFor(subscription({ status, ended_at: endedAt }))).toEqual({
        state: 'ended',
        orgId: 'org-1',
        externalId: 'sub_1',
        endedAt: new Date('2026-11-02T10:00:00Z'),
      });
    }
    expect(billingUpdateFor(subscription({ status: 'incomplete' }))).toEqual({ state: 'ignore' });
    expect(billingUpdateFor(subscription({ metadata: {} }))).toEqual({ state: 'ignore' });
    const unknown = subscription({ items: { data: [{ id: 'si_1', price: price(growth, { lookup_key: 'other' }) }] } });
    expect(billingUpdateFor(unknown)).toMatchObject({ state: 'live', planKey: 'stripe price other' });
  });
});

// PlanService with an in-memory plan row
const makeService = (row: Record<string, unknown> | null) => {
  let plan = row;
  const repo = {
    getPlan: vi.fn(async () => plan),
    setPlan: vi.fn(async (_org: string, key: string, paymentProvider: string, externalId?: string) => {
      plan = { plan: key, trialEndsAt: null, paymentProvider, externalId, startedAt: new Date() };
      return plan;
    }),
    endPlan: vi.fn(async (_org: string, externalId: string, endedAt: Date) => {
      if (plan?.externalId !== externalId || plan?.plan === 'trial') return false;
      plan = { ...plan, plan: 'trial', trialEndsAt: endedAt };
      return true;
    }),
    startTrial: vi.fn(),
    aiSpendUsd: vi.fn(async () => 0),
    contactsUsed: vi.fn(async () => 0),
    claim: vi.fn(async () => true),
    getUsage: vi.fn(async () => ({})),
  };
  const service = new PlanService(repo as never, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
  return { service, repo, row: () => plan };
};

const signed = (event: Record<string, unknown>) => {
  const payload = JSON.stringify(event);
  const header = new Stripe('sk_test_x').webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return { body: Buffer.from(payload), header };
};

const stripeOn = () =>
  Object.assign(process.env, {
    OURS_BILLING_MODE: 'stripe',
    OURS_STRIPE_SECRET_KEY: 'sk_test_x',
    OURS_STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  });
const stripeOff = () => {
  delete process.env.OURS_BILLING_MODE;
  delete process.env.OURS_STRIPE_SECRET_KEY;
  delete process.env.OURS_STRIPE_WEBHOOK_SECRET;
};

describe('Stripe webhook', () => {
  beforeEach(stripeOn);
  afterEach(() => {
    stripeOff();
    vi.restoreAllMocks();
  });

  it('is switched off unless Stripe billing is on', async () => {
    process.env.OURS_BILLING_MODE = 'test';
    const { service } = makeService(null);
    const { body, header } = signed({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: {} } });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: false, retry: false });
  });

  it('rejects events that Stripe didn’t sign, and changes nothing', async () => {
    const { service, repo } = makeService(null);
    const { body } = signed({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: subscription() } });
    for (const [raw, sig] of [
      [body, 't=1,v1=forged'],
      [body, undefined],
      [undefined, 'x'],
    ] as const) {
      expect(await service.paymentWebhook('stripe', raw, sig)).toEqual({ ok: false, retry: false });
    }
    expect(repo.setPlan).not.toHaveBeenCalled();
  });

  it('starts the plan when checkout completes, reading the subscription fresh', async () => {
    const lookup = vi
      .spyOn(StripePaymentProvider.prototype, 'subscriptionFor')
      .mockResolvedValue(subscription({}, growth));
    const { service, repo } = makeService({ plan: 'trial', trialEndsAt: new Date(), paymentProvider: 'none', externalId: null });
    const { body, header } = signed({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { object: 'checkout.session', subscription: 'sub_1' } },
    });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
    expect(lookup).toHaveBeenCalled();
    // the first paid month starts now
    expect(repo.setPlan).toHaveBeenCalledWith('org-1', 'growth', 'stripe', 'sub_1', expect.any(Date));
  });

  it('ignores events it doesn’t need', async () => {
    const lookup = vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor');
    const { service } = makeService(null);
    const { body, header } = signed({ id: 'evt_1', type: 'customer.created', data: { object: {} } });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('never throws: a failure asks Stripe to send the event again', async () => {
    vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription());
    const { service, repo } = makeService(null);
    repo.getPlan.mockRejectedValueOnce(new Error('db down'));
    const { body, header } = signed({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: subscription() } });
    await expect(service.paymentWebhook('stripe', body, header)).resolves.toEqual({ ok: false, retry: true });
  });
});

describe('applying a billing update', () => {
  const paying = (key = 'starter', externalId = 'sub_1') => ({
    plan: key,
    trialEndsAt: null as Date | null,
    paymentProvider: 'stripe',
    externalId,
    startedAt: new Date('2026-11-02'),
  });
  const apply = (service: PlanService, sub: Stripe.Subscription) => service.applyBillingUpdate('stripe', billingUpdateFor(sub));

  it('moves the plan when the subscription’s price changes, keeping the billing date', async () => {
    const { service, repo } = makeService(paying('starter'));
    await apply(service, subscription({}, growth));
    expect(repo.setPlan).toHaveBeenCalledWith('org-1', 'growth', 'stripe', 'sub_1', undefined);
  });

  it('starts a new billing month for a new subscription, on the day Stripe bills', async () => {
    const { service, repo } = makeService(paying('starter', 'sub_old'));
    // the event arrives a day late: the allowance still starts on the billing date
    const anchor = new Date('2026-11-19T15:00:00Z');
    await apply(service, subscription({ billing_cycle_anchor: anchor.getTime() / 1000 }, growth));
    expect(repo.setPlan).toHaveBeenCalledWith('org-1', 'growth', 'stripe', 'sub_1', anchor);
  });

  it('leaves a renewal alone, so the fair-use month isn’t restarted', async () => {
    const { service, repo } = makeService(paying('growth'));
    await apply(service, subscription({}, growth));
    await apply(service, subscription({ status: 'past_due' }, growth));
    expect(repo.setPlan).not.toHaveBeenCalled();
  });

  it('ignores subscriptions without an organisation, pending ones, and prices we don’t know', async () => {
    const { service, repo } = makeService(paying('growth'));
    await apply(service, subscription({ metadata: {} }));
    await apply(service, subscription({ items: { data: [{ id: 'si_1', price: price(growth, { lookup_key: 'x' }) }] } }));
    await apply(service, subscription({ status: 'incomplete' }));
    expect(repo.setPlan).not.toHaveBeenCalled();
    expect(repo.endPlan).not.toHaveBeenCalled();
  });

  it('ends the plan on the day Stripe ended it, and says so in plain words', async () => {
    const { service, row } = makeService(paying('growth'));
    const endedAt = new Date(Math.floor((Date.now() - 2 * 24 * 3600 * 1000) / 1000) * 1000);
    await apply(service, subscription({ status: 'canceled', ended_at: endedAt.getTime() / 1000 }));
    expect(row()).toMatchObject({ plan: 'trial', trialEndsAt: endedAt, paymentProvider: 'stripe' });
    expect(planStatus(row() as never)).toBe('ended');
    // the same event again doesn't move the date
    await apply(service, subscription({ status: 'canceled', ended_at: endedAt.getTime() / 1000 + 3600 }));
    expect(row()).toMatchObject({ trialEndsAt: endedAt });
    await expect(service.claim('org-1', 'postsScheduled')).rejects.toThrow(
      `Your plan ended on ${formatDay(endedAt)}. Choose a plan on Plan and usage to keep going.`
    );
    stripeOn();
    const view = await service.overview('org-1', true);
    stripeOff();
    expect(view.plan).toMatchObject({ status: 'ended', name: 'No plan' });
    expect(view.billing).toMatchObject({ mode: 'stripe', canChange: true, canManage: true, testPayments: true });
  });

  it('doesn’t let a late event about an older subscription end a newer one', async () => {
    const { service, repo } = makeService(paying('growth', 'sub_new'));
    await apply(service, subscription({ id: 'sub_old', status: 'canceled' }));
    expect(repo.endPlan).toHaveBeenCalledWith('org-1', 'sub_old', expect.any(Date));
    expect(repo.setPlan).not.toHaveBeenCalled();
    expect((await service.current('org-1')).status).toBe('active');
  });

  it('keeps an unpaid trial on the free-trial wording', () => {
    const ended = new Date('2026-11-01');
    expect(planStatus({ plan: 'trial', trialEndsAt: ended, paymentProvider: 'none' }, new Date())).toBe('trial-ended');
  });
});
