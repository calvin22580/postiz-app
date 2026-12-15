// OURS: paying for a plan with Stripe. Live keys never switch payments on by
// accident, the owner is never charged a price we don't show, and the plan
// only changes when a signed Stripe event says so.
import { monthlyPrice, paidSubscription } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe.fixture';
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
import { PlanService, WEBHOOK_READS } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import type { CurrentBilling } from '@gitroom/nestjs-libraries/ours/plans/plan.payment';

const WEBHOOK_SECRET = 'whsec_test_secret';
const starter = PAID_PLANS[0];
const growth = PAID_PLANS[1];

const price = (plan = growth, over: Partial<Stripe.Price> = {}) =>
  ({ ...monthlyPrice(plan), ...over });

const subscription = (over: Record<string, unknown> = {}, plan = growth) => paidSubscription(over, plan);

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
  const config = {
    id: 'bpc_manage', active: true, is_default: true, livemode: false,
    features: { subscription_update: { enabled: false }, subscription_cancel: { enabled: true } },
  };
  const calls = {
    configurations: vi.fn(async () => ({ data: [config] })),
    invoice: vi.fn(async (_id: string, _params: Stripe.InvoiceRetrieveParams): Promise<Stripe.Invoice> => {
      throw new Error('No previous invoice');
    }),
    checkout: vi.fn(async (_p: Stripe.Checkout.SessionCreateParams) => ({ url: 'https://checkout.stripe.test/c' })),
    portal: vi.fn(async (_p: Stripe.BillingPortal.SessionCreateParams) => ({ url: 'https://billing.stripe.test/p' })),
    prices: vi.fn(async (_p: Stripe.PriceListParams) => ({ data: opts.prices ?? [price()] })),
    retrieve: vi.fn(async (_id: string) => {
      if (opts.sub === 'missing') throw Object.assign(new Error('No such subscription'), { code: 'resource_missing' });
      return opts.sub ?? opts.subs?.[0] ?? subscription();
    }),
    list: vi.fn(async (_p: Stripe.SubscriptionListParams) => ({ data: opts.subs ?? [], has_more: false })),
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
      return { email: null, livemode: false, metadata: { organizationId: 'org-1' }, ...customer };
    }),
  };
  const stripe = {
    checkout: { sessions: { create: calls.checkout } },
    billingPortal: { sessions: { create: calls.portal }, configurations: { list: calls.configurations } },
    invoices: { retrieve: calls.invoice },
    prices: { list: calls.prices },
    subscriptions: { retrieve: calls.retrieve, list: calls.list },
    customers: {
      search: calls.search,
      create: calls.createCustomer,
      update: calls.updateCustomer,
      ...(opts.noRetrieve ? {} : { retrieve: calls.retrieveCustomer }),
    },
  } as unknown as Stripe;
  return { stripe, calls, store, config };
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
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_x');
    process.env.FRONTEND_URL = 'https://app.example.test/';
  });
  afterEach(() => {
    vi.unstubAllEnvs();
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
      [monthlyPrice(starter)],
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

  // OURS (2026-12-14): the exact same malformed price cannot be sold
  // (first purchase or switch) or granted, even with a paid invoice.
  it.each([
    'two months', 'no count', 'metered', 'tiered', 'transformed', 'custom', 'one time',
    'mode', 'no mode', 'lookup', 'wrong plan', 'amount', 'fraction', 'currency', 'no id',
  ])('refuses %s before a payment page and on a paid read', async (fault) => {
    const sub = paidSubscription();
    const target = sub.items.data[0].price;
    switch (fault) {
      case 'two months': target.recurring!.interval_count = 2; break;
      case 'no count': Reflect.deleteProperty(target.recurring!, 'interval_count'); break;
      case 'metered': target.recurring!.usage_type = 'metered'; break;
      case 'tiered': target.billing_scheme = 'tiered'; break;
      case 'transformed': target.transform_quantity = { divide_by: 2, round: 'up' }; break;
      case 'custom': target.custom_unit_amount = { minimum: 1, maximum: null, preset: null }; break;
      case 'one time': target.type = 'one_time'; break;
      case 'mode': target.livemode = true; break;
      case 'no mode': Reflect.deleteProperty(target, 'livemode'); break;
      case 'lookup': target.lookup_key = null; break;
      case 'wrong plan': target.lookup_key = stripeLookupKey(growth.key); break;
      case 'amount': target.unit_amount = 7901; break;
      case 'fraction': target.unit_amount_decimal = '7900.000000000001'; break;
      case 'currency': target.currency = 'usd'; break;
      case 'no id': target.id = ''; break;
    }
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
    for (const subs of [[], [subscription()]]) {
      const { stripe, calls } = fakeStripe({ prices: [target], subs, customers: [{ id: 'cus_1' }] });
      const reserve = vi.fn();
      await expect(new StripePaymentProvider(stripe).changePlan('org-1', starter, null, undefined, reserve))
        .rejects.toMatchObject({ status: 502 });
      expect(reserve).not.toHaveBeenCalled();
      expect(calls.checkout).not.toHaveBeenCalled();
      expect(calls.portal).not.toHaveBeenCalled();
      expect(calls.search).not.toHaveBeenCalled();
    }
  });

  it('uses the configured currency and only offers active prices for new purchases', async () => {
    vi.stubEnv('OURS_CURRENCY', 'EUR');
    const sub = paidSubscription({}, starter, 'eur');
    const target = sub.items.data[0].price;
    target.unit_amount_decimal = '7900.00';
    const { stripe, calls } = fakeStripe({ prices: [target] });
    const provider = new StripePaymentProvider(stripe);
    await provider.changePlan('org-1', starter, null);
    expect(calls.checkout.mock.calls[0][0]).toMatchObject({
      currency: 'eur', line_items: [{ price: target.id, quantity: 1 }],
    });
    target.active = false;
    await expect(provider.changePlan('org-1', starter, null)).rejects.toMatchObject({ status: 502 });
    expect(calls.checkout).toHaveBeenCalledTimes(1);
    expect(billingUpdateFor(sub)).toMatchObject({ state: 'live', planKey: 'starter' });
  });

  it.each(['quantity', 'price', 'multiple items', 'truncated', 'product'])(
    'keeps management and cancellation available when the current %s prevents a switch', async (fault) => {
      const sub = paidSubscription();
      const item = sub.items.data[0];
      switch (fault) {
        case 'quantity': item.quantity = 2; break;
        case 'price': item.price.recurring!.interval_count = 2; break;
        case 'multiple items': sub.items.data.push(item); break;
        case 'truncated': sub.items.has_more = true; break;
        case 'product': item.price.product = monthlyPrice(growth).product; break;
      }
      const { stripe, calls } = fakeStripe({ sub, subs: [sub], customers: [{ id: 'cus_1' }] });
      const provider = new StripePaymentProvider(stripe);
      const row = { paymentProvider: 'stripe', externalId: sub.id };
      await expect(provider.changePlan('org-1', growth, row)).rejects.toMatchObject({ status: 502 });
      expect(calls.checkout).not.toHaveBeenCalled();
      expect(calls.portal).not.toHaveBeenCalled();
      expect(await provider.manageUrl('org-1', row)).toBe('https://billing.stripe.test/p');
      expect(calls.portal.mock.calls[0][0].flow_data).toBeUndefined();
      expect(calls.prices).toHaveBeenCalledTimes(1);
    }
  );

  it.each(['open', 'missing payments', 'prior unpaid', 'prior missing', 'prior line', 'paid'])(
    'rechecks Growth and its credited Starter bill before Pro (%s)', async fault => {
      const prior = paidSubscription().latest_invoice as Stripe.Invoice;
      const source = paidSubscription({}, growth, 'gbp', prior);
      const listed = structuredClone(source);
      const bill = source.latest_invoice as Stripe.Invoice;
      if (fault === 'open') Object.assign(bill, { status: 'open', amount_paid: 0, amount_remaining: 7000 });
      if (fault === 'missing payments') bill.payments = undefined;
      if (fault === 'prior unpaid') prior.amount_paid = 0;
      if (fault === 'prior line') prior.lines.data[0].id = 'unrelated';
      const pro = PAID_PLANS[2];
      const { stripe, calls } = fakeStripe({
        prices: [price(pro)], customers: [{ id: 'cus_1' }], subs: [listed], sub: source,
      });
      if (fault !== 'prior missing') calls.invoice.mockResolvedValue(prior);
      const reserve = vi.fn();
      const result = await new StripePaymentProvider(stripe).changePlan('org-1', pro, null, undefined, reserve);
      expect(result).toEqual({ status: 'redirect', url: 'https://billing.stripe.test/p' });
      expect(calls.retrieve).toHaveBeenCalledWith(source.id, { expand: ['latest_invoice.payments'] });
      if (fault.startsWith('prior') || fault === 'paid') {
        expect(calls.invoice).toHaveBeenCalledWith(prior.id, { expand: ['payments'] });
      }
      expect(reserve).not.toHaveBeenCalled();
      expect(calls.checkout).not.toHaveBeenCalled();
      const request = calls.portal.mock.calls[0][0];
      if (fault === 'paid') {
        expect(request.flow_data?.type).toBe('subscription_update_confirm');
      } else {
        expect(request.flow_data).toBeUndefined();
        expect(request.configuration).toBe('bpc_manage');
      }
    }
  );

  it.each(['unpaid', 'incomplete', 'past_due', 'paused', 'trialing', 'missing from list', 'multiple'])(
    'offers only management for an unresolved linked subscription (%s)', async fault => {
      const sub = paidSubscription();
      const subs = [sub];
      if (fault === 'missing from list') subs.pop();
      else if (fault === 'multiple') subs.push(paidSubscription({ id: 'sub_2' }));
      else sub.status = fault as Stripe.Subscription.Status;
      const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_1' }], sub, subs });
      await new StripePaymentProvider(stripe).changePlan('org-1', growth, { paymentProvider: 'stripe', externalId: sub.id });
      expect(calls.checkout).not.toHaveBeenCalled();
      expect(calls.portal.mock.calls[0][0].flow_data).toBeUndefined();
    }
  );

  it.each(['provider', 'subscription', 'owner', 'mode', 'customer', 'customer owner', 'customer mode', 'deleted'])(
    'does not open billing for a mismatched %s, even with a searchable customer', async fault => {
      const sub = paidSubscription();
      const row = { paymentProvider: 'stripe', externalId: sub.id };
      const { stripe, calls, store } = fakeStripe({ customers: [{ id: 'cus_1' }], sub, subs: [sub] });
      const owner = store.get('cus_1')!;
      switch (fault) {
        case 'provider': row.paymentProvider = 'other'; break;
        case 'subscription': sub.id = 'sub_other'; break;
        case 'owner': sub.metadata.organizationId = 'other'; break;
        case 'mode': sub.livemode = true; break;
        case 'customer': owner.id = 'cus_other'; break;
        case 'customer owner': Object.assign(owner, { metadata: { organizationId: 'other' } }); break;
        case 'customer mode': Object.assign(owner, { livemode: true }); break;
        case 'deleted': owner.deleted = true; break;
      }
      const provider = new StripePaymentProvider(stripe);
      expect(await provider.manageUrl('org-1', row)).toBeNull();
      await expect(provider.changePlan('org-1', growth, row)).rejects.toMatchObject({ status: 502 });
      expect(calls.portal).not.toHaveBeenCalled();
      expect(calls.checkout).not.toHaveBeenCalled();
      expect(calls.search).not.toHaveBeenCalled();
    }
  );

  it.each(['switches enabled', 'no cancellation', 'wrong mode', 'inactive'])(
    'rejects an unsafe management portal (%s)', async fault => {
      const { stripe, calls, config } = fakeStripe({ customers: [{ id: 'cus_1' }] });
      if (fault === 'switches enabled') config.features.subscription_update.enabled = true;
      if (fault === 'no cancellation') config.features.subscription_cancel.enabled = false;
      if (fault === 'wrong mode') config.livemode = true;
      if (fault === 'inactive') config.active = false;
      const provider = new StripePaymentProvider(stripe);
      await expect(provider.manageUrl('org-1', { paymentProvider: 'stripe', externalId: 'sub_1' }))
        .rejects.toMatchObject({ status: 502 });
      expect(calls.portal).not.toHaveBeenCalled();
    }
  );

  it('confirms a switch on Stripe’s portal when already paying', async () => {
    const paying = subscription({}, starter);
    const { stripe, calls } = fakeStripe({ prices: [price(growth)], sub: paying, subs: [paying], customers: [{ id: 'cus_1' }] });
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
    expect(calls.portal.mock.calls[0][0].flow_data?.type).toBe('subscription_update_confirm');
  });

  it('reuses the customer after a plan ended, so invoices stay together', async () => {
    const ended = subscription({ status: 'canceled' });
    const { stripe, calls } = fakeStripe({ sub: ended, subs: [ended] });
    await new StripePaymentProvider(stripe).changePlan('org-1', growth, { paymentProvider: 'stripe', externalId: 'sub_1' });
    expect(calls.portal).not.toHaveBeenCalled();
    expect(calls.checkout.mock.calls[0][0].customer).toBe('cus_1');
  });

  it('cannot start a second purchase when the recorded subscription cannot be found', async () => {
    const { stripe, calls } = fakeStripe({ sub: 'missing' });
    await expect(new StripePaymentProvider(stripe).changePlan('org-1', growth, {
      paymentProvider: 'stripe',
      externalId: 'sub_gone',
    })).rejects.toMatchObject({ status: 502 });
    expect(calls.checkout).not.toHaveBeenCalled();
    expect(calls.search).not.toHaveBeenCalled();
  });

  it('only opens the billing page for an organisation with a Stripe customer', async () => {
    const none = fakeStripe();
    expect(await new StripePaymentProvider(none.stripe).manageUrl('org-1', null)).toBeNull();
    expect(none.calls.createCustomer).not.toHaveBeenCalled();
    const { stripe, calls } = fakeStripe({ customers: [{ id: 'cus_1' }] });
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
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_x');
    process.env.FRONTEND_URL = 'https://app.example.test/';
  });
  afterEach(() => {
    vi.unstubAllEnvs();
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
      // An abandoned Checkout and a remembered customer confer no billing rights.
      await provider.changePlan('org-1', growth, none);
      expect(await provider.manageUrl('org-1', none)).toBeNull();
      expect(calls.portal).not.toHaveBeenCalled();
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
      expect(warn).toHaveBeenCalledWith('Stripe customer email update failed');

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
    expect(billingUpdateFor(subscription({ status: 'past_due' }))).toEqual({ state: 'ignore' });
    const endedAt = Date.UTC(2026, 10, 2, 10) / 1000;
    // cancelled and expired ones are over for good; unpaid and paused ones
    // come back when paid or resumed
    for (const [status, terminal] of [
      ['canceled', true],
      ['unpaid', false],
      ['incomplete_expired', true],
      ['paused', false],
    ] as const) {
      expect(billingUpdateFor(subscription({ status, ended_at: endedAt }))).toEqual({
        state: 'ended',
        orgId: 'org-1',
        externalId: 'sub_1',
        endedAt: new Date('2026-11-02T10:00:00Z'),
        terminal,
      });
    }
    expect(billingUpdateFor(subscription({ status: 'incomplete' }))).toEqual({ state: 'ignore' });
    expect(billingUpdateFor(subscription({ metadata: {} }))).toEqual({ state: 'ignore' });
    const unknown = subscription({ items: { data: [{ id: 'si_1', price: price(growth, { lookup_key: 'other' }) }] } });
    expect(billingUpdateFor(unknown)).toEqual({ state: 'ignore' });
  });

  it('accepts a paid cycle with VAT and the configured currency, including a direct charge', () => {
    const sub = paidSubscription({}, starter, 'eur');
    const bill = sub.latest_invoice as Stripe.Invoice;
    bill.billing_reason = 'subscription_cycle';
    const payment = bill.payments!.data[0];
    payment.payment = { type: 'charge', charge: 'ch_fixture' };
    payment.amount_paid = bill.amount_due = bill.amount_paid = 9480;
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
    vi.stubEnv('OURS_CURRENCY', 'EUR');
    try {
      expect(billingUpdateFor(sub)).toMatchObject({ state: 'live', planKey: 'starter' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(['trialing', 'past_due', 'incomplete'] as const)('cannot grant on %s even with an old paid invoice', (status) => {
    expect(billingUpdateFor(subscription({ status }))).toEqual({ state: 'ignore' });
  });

  it.each([
    'no invoice', 'unexpanded invoice', 'pending update', 'paused collection', 'multiple items', 'truncated items',
    'two units', 'wrong amount', 'wrong interval', 'metered', 'another mode', 'wrong currency', 'wrong customer',
    'wrong subscription', 'open', 'zero', 'remaining balance', 'underpayment', 'manual invoice', 'missing payment',
    'wrong payment invoice', 'partial allocation', 'payment not settled', 'external payment', 'no intent',
    'unrelated line', 'other item', 'prior period', 'truncated lines', 'previous price',
  ])('withholds an active grant for %s', (reason) => {
    const sub = subscription();
    const item = sub.items.data[0];
    const bill = sub.latest_invoice as Stripe.Invoice;
    const payment = bill.payments!.data[0];
    const line = bill.lines.data[0];
    switch (reason) {
      case 'no invoice': sub.latest_invoice = null; break;
      case 'unexpanded invoice': sub.latest_invoice = bill.id; break;
      case 'pending update': sub.pending_update = {} as Stripe.Subscription.PendingUpdate; break;
      case 'paused collection': sub.pause_collection = { behavior: 'void', resumes_at: null }; break;
      case 'multiple items': sub.items.data.push({ ...item, id: 'si_other' }); break;
      case 'truncated items': sub.items.has_more = true; break;
      case 'two units': item.quantity = 2; break;
      case 'wrong amount': item.price.unit_amount = starter.monthlyPence; break;
      case 'wrong interval': item.price.recurring!.interval_count = 12; break;
      case 'metered': item.price.recurring!.usage_type = 'metered'; break;
      case 'another mode': payment.livemode = true; break;
      case 'wrong currency': bill.currency = 'usd'; break;
      case 'wrong customer': bill.customer = 'cus_other'; break;
      case 'wrong subscription': bill.parent!.subscription_details!.subscription = 'sub_other'; break;
      case 'open': bill.status = 'open'; break;
      case 'zero': payment.amount_paid = bill.amount_paid = bill.amount_due = 0; break;
      case 'remaining balance': bill.amount_remaining = 1; break;
      case 'underpayment': payment.amount_paid = bill.amount_paid = bill.amount_due = 1; break;
      case 'manual invoice': bill.billing_reason = 'manual'; break;
      case 'missing payment': bill.payments = undefined; break;
      case 'wrong payment invoice': payment.invoice = 'in_other'; break;
      case 'partial allocation': payment.amount_paid = 1; break;
      case 'payment not settled': payment.status = 'open'; break;
      case 'external payment': payment.payment = { type: 'payment_record', payment_record: 'pyr_other' }; break;
      case 'no intent': payment.payment = { type: 'payment_intent' }; break;
      case 'unrelated line': line.invoice = 'in_other'; break;
      case 'other item': line.parent!.subscription_item_details!.subscription_item = 'si_other'; break;
      case 'prior period': item.current_period_end += 86400; break;
      case 'truncated lines': bill.lines.has_more = true; break;
      case 'previous price': line.pricing!.price_details!.price = 'price_starter'; break;
    }
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
  });

  it('requires a linked paid debit behind a mid-month proration, in either line order', () => {
    const previous = paidSubscription().latest_invoice as Stripe.Invoice;
    const sub = paidSubscription({}, growth, 'gbp', previous);
    const bill = sub.latest_invoice as Stripe.Invoice;
    const [credit, debit] = bill.lines.data;
    for (const line of bill.lines.data) {
      line.amount /= 2;
      line.period = { ...line.period, start: line.period.start + 15 * 86400 };
    }
    bill.amount_due = bill.amount_paid = bill.payments!.data[0].amount_paid = 3500;
    const decide = () => billingUpdateFor(sub, new Date(), [previous]);
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
    expect(decide()).toMatchObject({ state: 'live', planKey: 'growth' });
    bill.lines.data.reverse();
    expect(decide()).toMatchObject({ state: 'live', planKey: 'growth' });
    previous.status = 'open';
    expect(decide()).toEqual({ state: 'ignore' });
    previous.status = 'paid';
    debit.pricing!.price_details!.price = 'price_other';
    expect(decide()).toEqual({ state: 'ignore' });
    debit.pricing!.price_details!.price = 'price_growth';
    credit.parent!.subscription_item_details!.proration_details!.credited_items!.invoice_line_items = ['il_other'];
    expect(decide()).toEqual({ state: 'ignore' });
  });

  it('dates an end with Stripe’s own date where it keeps one', () => {
    const now = new Date('2026-11-20T12:00:00Z');
    const day = (d: number) => Date.UTC(2026, 10, d, 9) / 1000;
    const endedAt = (over: Record<string, unknown>) =>
      (billingUpdateFor(subscription(over), now) as { endedAt: Date }).endedAt.toISOString();
    // a cancelled one: when it ended, or when it was cancelled without an end date
    expect(endedAt({ status: 'canceled', ended_at: day(10), canceled_at: day(5) })).toBe('2026-11-10T09:00:00.000Z');
    expect(endedAt({ status: 'canceled', ended_at: null, canceled_at: day(5) })).toBe('2026-11-05T09:00:00.000Z');
    // unpaid: Stripe keeps no date for it, and a cancellation asked for
    // earlier (cancel at period end) isn't when it stopped being paid
    expect(endedAt({ status: 'unpaid', ended_at: null, canceled_at: day(5) })).toBe(now.toISOString());
    // paused: when the trial it paused at ran out (never a date to come)
    expect(endedAt({ status: 'paused', ended_at: null, trial_end: day(15) })).toBe('2026-11-15T09:00:00.000Z');
    expect(endedAt({ status: 'paused', ended_at: null, trial_end: day(25) })).toBe(now.toISOString());
  });
});

// PlanService over a plan row; what a decision does to the row is in
// plan.billing.spec.ts
const makeService = (row: Record<string, unknown> | null) => {
  const repo = {
    getPlan: vi.fn(async () => row),
    billingRevision: vi.fn(async () => 7),
    applyBillingUpdate: vi.fn(async () => ({ result: 'started' })),
  };
  const service = new PlanService(repo as never, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
  return { service, repo };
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
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
  });

  const parent = (subscription: unknown) => ({ type: 'subscription_details', subscription_details: { subscription } });
  const paidEvent = (fields: Record<string, unknown>, livemode = false) => signed({
    type: 'invoice.paid', livemode,
    data: { object: { object: 'invoice', id: 'in_event', livemode: false, ...fields } },
  });

  it.each([
    ['legacy', { subscription: 'sub_1' }],
    ['expanded legacy', { subscription: { object: 'subscription', id: 'sub_1' } }],
    ['Clover', { parent: parent('sub_1') }],
    ['matching references', { parent: parent({ id: 'sub_1' }), subscription: 'sub_1' }],
  ] as const)('recovers delayed payment via %s using only fresh evidence on each delivery', async (_, fields) => {
    const { service, repo } = makeService(null);
    const previous = paidSubscription().latest_invoice as Stripe.Invoice;
    const sub = paidSubscription({}, growth, 'gbp', previous);
    const bill = sub.latest_invoice as Stripe.Invoice;
    const lookup = vi.spyOn(stripeClient().subscriptions, 'retrieve')
      .mockResolvedValue(sub as Stripe.Response<Stripe.Subscription>);
    const prior = vi.spyOn(stripeClient().invoices, 'retrieve')
      .mockResolvedValue(previous as Stripe.Response<Stripe.Invoice>);
    const { body, header } = paidEvent({ ...fields, metadata: { organizationId: 'org-wrong' }, amount_paid: 1 });
    const send = () => service.paymentWebhook('stripe', body, header);
    expect(await service.paymentWebhook('stripe', Buffer.concat([body, Buffer.from(' ')]), header))
      .toEqual({ ok: false, retry: false });
    expect(lookup).not.toHaveBeenCalled();
    bill.amount_paid = 0;
    bill.amount_remaining = 7000;
    await send();
    expect(prior).not.toHaveBeenCalled();
    bill.amount_paid = 7000;
    bill.amount_remaining = 0;
    const original = previous.lines.data[0].id;
    previous.lines.data[0].id = 'il_unrelated';
    await send();
    expect(prior).toHaveBeenCalledTimes(1);
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
    previous.lines.data[0].id = original;
    await send();
    expect(repo.applyBillingUpdate).toHaveBeenCalledWith('stripe',
      expect.objectContaining({ state: 'live', orgId: 'org-1', planKey: 'growth' }), expect.any(Date), 7);
    expect(repo.billingRevision).toHaveBeenCalledTimes(1);
    expect(repo.billingRevision).toHaveBeenCalledWith('org-1', expect.anything());
    previous.amount_paid = 0;
    await send();
    expect(repo.applyBillingUpdate).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('sub_1', { expand: ['latest_invoice.payments'] });
  });

  it('ignores signed malformed or conflicting invoice references and wrong modes before reading Stripe', async () => {
    const { service, repo } = makeService(null);
    const lookup = vi.spyOn(stripeClient().subscriptions, 'retrieve').mockRejectedValue(new Error('Unexpected read'));
    for (const fields of [
      {}, { subscription: 'cus_1' }, { subscription: ' sub_1' }, { subscription: 'sub_1/path' },
      { subscription: { id: 1 } }, { subscription: { object: 'customer', id: 'sub_1' } },
      { subscription: { id: 'sub_1', livemode: true } }, { subscription: 'sub_1', livemode: true },
      { subscription: 'sub_1', parent: parent('sub_2') }, { subscription: 'sub_1', parent: parent(null) },
      { subscription: 'sub_1', parent: { type: 'quote_details' } }, { subscription: '', parent: parent('sub_1') },
      { parent: parent('sub_1'), object: 'checkout.session', subscription: 'sub_1' },
    ]) {
      const { body, header } = paidEvent(fields);
      expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
    }
    const { body, header } = paidEvent({ subscription: 'sub_1', livemode: true }, true);
    await service.paymentWebhook('stripe', body, header);
    expect(lookup).not.toHaveBeenCalled();
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
  });

  it('rejects a fresh subscription in the other mode or with another id', async () => {
    const { service, repo } = makeService(null);
    const lookup = vi.spyOn(stripeClient().subscriptions, 'retrieve');
    const { body, header } = paidEvent({ subscription: 'sub_1' });
    for (const sub of [subscription({ livemode: true }), subscription({ id: 'sub_2' })]) {
      lookup.mockResolvedValue(sub as Stripe.Response<Stripe.Subscription>);
      expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
    }
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
  });

  it('uses invoice.paid only to re-read the subscription and linked payments, retrying a lookup failure', async () => {
    const { service, repo } = makeService(null);
    const previous = paidSubscription().latest_invoice as Stripe.Invoice;
    const sub = paidSubscription({}, growth, 'gbp', previous);
    const lookup = vi.spyOn(stripeClient().subscriptions, 'retrieve')
      .mockResolvedValue(sub as Stripe.Response<Stripe.Subscription>);
    const prior = vi.spyOn(stripeClient().invoices, 'retrieve')
      .mockRejectedValueOnce(new Error('Offline invoice read failed'))
      .mockResolvedValue(previous as Stripe.Response<Stripe.Invoice>);
    const { body, header } = paidEvent({ parent: parent(sub.id) });
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const send = () => service.paymentWebhook('stripe', body, header);
    expect(await send()).toEqual({ ok: false, retry: true });
    expect(error).toHaveBeenCalledWith('stripe webhook failed, requesting redelivery');
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
    expect(await send()).toEqual({ ok: true, retry: false });
    expect(lookup).toHaveBeenCalledWith(sub.id, { expand: ['latest_invoice.payments'] });
    expect(prior).toHaveBeenCalledWith(previous.id, { expand: ['payments'] });
    expect(repo.applyBillingUpdate).toHaveBeenCalledWith(
      'stripe', expect.objectContaining({ state: 'live', planKey: 'growth' }), expect.any(Date), 7
    );
    sub.latest_invoice = previous;
    expect(await send()).toEqual({ ok: true, retry: false });
    expect(repo.applyBillingUpdate).toHaveBeenCalledTimes(1);
  });

  it('starts the plan when checkout completes, reading the subscription fresh', async () => {
    const lookup = vi
      .spyOn(StripePaymentProvider.prototype, 'subscriptionFor')
      .mockResolvedValue(subscription({}, growth));
    const { service, repo } = makeService({ plan: 'trial', trialEndsAt: new Date(), paymentProvider: 'none', externalId: null });
    const { body, header } = signed({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { object: 'checkout.session', subscription: 'sub_1', metadata: { organizationId: 'org-1' } } },
    });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
    expect(lookup).toHaveBeenCalledTimes(1);
    // with where the organisation's billing stood before Stripe was read, so
    // it isn't applied if another decision was saved meanwhile, and no
    // earlier read of this delivery to keep
    expect(repo.billingRevision).toHaveBeenCalledWith('org-1', undefined);
    expect(repo.applyBillingUpdate).toHaveBeenCalledWith(
      'stripe',
      { state: 'live', orgId: 'org-1', externalId: 'sub_1', planKey: 'growth' },
      expect.any(Date),
      7
    );
    expect(repo.getPlan).not.toHaveBeenCalled();
  });

  // The event names no organisation, so the first read only says whose it
  // is. A paid-up read is kept once, when the next read notes where that
  // organisation's billing stands, before Stripe is read again; an end or a
  // price we don't know is never kept.
  it('keeps a paid-up read it couldn’t place once, before Stripe is read again', async () => {
    const reads = [
      subscription(),
      subscription({ status: 'canceled', ended_at: 1_700_000_000 }),
      subscription({ items: { data: [{ id: 'si_1', price: price(growth, { lookup_key: 'not_ours' }) }] } }),
    ];
    for (const [n, read] of reads.entries()) {
      const lookup = vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(read);
      const { service, repo } = makeService({ plan: 'trial', trialEndsAt: new Date(), paymentProvider: 'none', externalId: null });
      const { body, header } = signed({
        id: 'evt_1',
        type: 'checkout.session.completed',
        data: { object: { object: 'checkout.session', subscription: 'sub_1' } },
      });
      expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
      if (n === 2) {
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(repo.billingRevision).not.toHaveBeenCalled();
        expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
        lookup.mockRestore();
        continue;
      }
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(repo.billingRevision.mock.calls).toEqual([
        [
          'org-1',
          n === 0
            ? {
                paymentProvider: 'stripe',
                update: expect.objectContaining({ state: 'live', orgId: 'org-1', externalId: 'sub_1', planKey: growth.key }),
                observedAt: expect.any(Date),
              }
            : undefined,
        ],
      ]);
      // only the read made after it can be applied
      expect(repo.applyBillingUpdate).toHaveBeenCalledTimes(1);
      lookup.mockRestore();
    }
  });

  it('reads Stripe again when a decision was saved while it read, up to a limit', async () => {
    const lookup = vi.spyOn(StripePaymentProvider.prototype, 'subscriptionFor').mockResolvedValue(subscription());
    const { service, repo } = makeService({ plan: 'starter', trialEndsAt: null, paymentProvider: 'stripe', externalId: 'sub_1' });
    repo.applyBillingUpdate.mockResolvedValue({ result: 'stale' });
    const { body, header } = signed({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: subscription() } });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: false, retry: true });
    expect(lookup).toHaveBeenCalledTimes(WEBHOOK_READS);
    expect(repo.applyBillingUpdate).toHaveBeenCalledTimes(WEBHOOK_READS);
    repo.applyBillingUpdate.mockResolvedValueOnce({ result: 'stale' }).mockResolvedValueOnce({ result: 'unchanged' });
    expect(await service.paymentWebhook('stripe', body, header)).toEqual({ ok: true, retry: false });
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
    repo.applyBillingUpdate.mockRejectedValueOnce(new Error('db down'));
    const { body, header } = signed({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: subscription() } });
    await expect(service.paymentWebhook('stripe', body, header)).resolves.toEqual({ ok: false, retry: true });
  });
});
