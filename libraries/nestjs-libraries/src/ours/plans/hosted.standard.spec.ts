// OURS (2026-12-18): hosted Standard sales without a database: the switch,
// what counts as a paid invoice, unpaid renewals, refunds and disputes, and
// the one payment page. Stripe is faked on the shared client and the network
// is closed. Every key, id and address is fictional.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import https from 'node:https';
import type Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { PlanService } from './plan.service';
import { billingUpdateFor, standardPayment, stripeClient, StripePaymentProvider } from './plan.stripe';
import { paidSubscription } from './plan.stripe.fixture';
import { checkoutPlans, hostedStandardMode, PAID_PLANS, standardMode } from './plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const plan = SCHEDULER_STANDARD;
const SECRET = 'whsec_hosted_standard';

// the hosted deployment with sales switched on, against a test-mode key
const hosted = (over: Record<string, string | undefined> = {}) => {
  const env: Record<string, string | undefined> = {
    NODE_ENV: 'production', OURS_HOSTED_TRIAL_GUARD: 'true', FRONTEND_URL: 'https://app.example.invalid',
    OURS_BILLING_MODE: 'stripe', OURS_STRIPE_SECRET_KEY: 'rk_test_fictional', OURS_STRIPE_ALLOW_LIVE: undefined,
    OURS_STRIPE_WEBHOOK_SECRET: SECRET, OURS_STANDARD_LIVE_SALES: 'true', OURS_SCHEDULER_STANDARD_MODE: 'test',
    OURS_TRIAL_ONLY: 'false', OURS_STRIPE_STANDARD_PRICE_ID: undefined, OURS_SCHEDULER_TEST_ONLY: undefined,
    OURS_AUTUMN_SANDBOX: undefined, ...over,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
};
const live = { OURS_STRIPE_SECRET_KEY: 'rk_live_fictional', OURS_STRIPE_ALLOW_LIVE: 'true', OURS_SCHEDULER_STANDARD_MODE: 'live' };

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  vi.spyOn(https, 'request').mockImplementation(() => {
    throw new Error('No network in tests');
  });
  hosted();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const subscription = (over: Record<string, unknown> = {}) => paidSubscription({
  id: 'sub_std', metadata: { organizationId: 'org-1', plan: plan.key, standardCustomer: 'cus_1' }, ...over,
}, plan, 'usd');
const invoiceOf = (sub: Stripe.Subscription) => sub.latest_invoice as Stripe.Invoice;

describe('the live-sales switch', () => {
  it('sells Standard on hosted with the switch on, in the mode of the key', () => {
    expect(hostedStandardMode()).toBe(true);
    expect(checkoutPlans()).toEqual([plan]);
    hosted(live);
    expect(hostedStandardMode()).toBe(true);
    expect(checkoutPlans()).toEqual([plan]);
  });

  it('leaves hosted as it is today without the switch, and never sells the placeholder plans there', () => {
    hosted({ ...live, OURS_STANDARD_LIVE_SALES: undefined, OURS_SCHEDULER_STANDARD_MODE: undefined, OURS_TRIAL_ONLY: 'true' });
    expect(standardMode()).toBe(false);
    expect(checkoutPlans()).toEqual([]);
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expect(checkoutPlans()).toEqual([]);
    // a developer's machine keeps the old catalogue
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', undefined);
    vi.stubEnv('OURS_BILLING_MODE', 'test');
    expect(checkoutPlans()).toEqual(PAID_PLANS);
  });

  it.each([
    ['the switch is anything but true', { OURS_STANDARD_LIVE_SALES: '1' }],
    ['the switch is empty', { OURS_STANDARD_LIVE_SALES: '' }],
    ['no mode is configured', { OURS_SCHEDULER_STANDARD_MODE: undefined }],
    ['a test key meets live mode', { OURS_SCHEDULER_STANDARD_MODE: 'live' }],
    ['a live key meets test mode', { ...live, OURS_SCHEDULER_STANDARD_MODE: 'test' }],
    ['a live key isn’t explicitly allowed', { ...live, OURS_STRIPE_ALLOW_LIVE: undefined }],
    ['there is no key', { OURS_STRIPE_SECRET_KEY: undefined }],
    ['the webhook secret is blank', { OURS_STRIPE_WEBHOOK_SECRET: ' ' }],
    ['billing is in test mode', { OURS_BILLING_MODE: 'test' }],
    ['the app address isn’t https', { FRONTEND_URL: 'http://app.example.invalid' }],
    ['the app address is this machine', { FRONTEND_URL: 'https://localhost:4200' }],
    ['a price id is pinned', { OURS_STRIPE_STANDARD_PRICE_ID: 'price_pinned' }],
    ['the scheduler test catalogue is on', { OURS_SCHEDULER_TEST_ONLY: 'true' }],
    ['it isn’t the hosted deployment', { NODE_ENV: 'development', OURS_HOSTED_TRIAL_GUARD: undefined }],
  ])('sells nothing when %s', (_name, over) => {
    hosted(over);
    expect(hostedStandardMode()).toBe(false);
    expect(standardMode()).toBe(false);
    expect(checkoutPlans()).toEqual([]);
  });
});

describe('a paid Standard invoice', () => {
  const adjust = (change: (invoice: Stripe.Invoice, sub: Stripe.Subscription) => void) => {
    const sub = subscription();
    change(invoiceOf(sub), sub);
    return sub;
  };
  const payments = (invoice: Stripe.Invoice, ...amounts: number[]) => {
    const [template] = invoice.payments!.data;
    invoice.payments!.data = amounts.map((amount_paid, n) => ({
      ...template, amount_paid, payment: { type: 'payment_intent', payment_intent: 'pi_' + n },
    })) as never;
  };
  const adjustment = (invoice: Stripe.Invoice, amount: number) => {
    const [line] = invoice.lines.data;
    invoice.lines.data.unshift({
      ...line, id: 'il_adjustment', amount,
      parent: { ...line.parent, subscription_item_details: { ...line.parent!.subscription_item_details, proration: true } },
    } as never);
  };

  it.each<[string, (invoice: Stripe.Invoice) => void]>([
    ['in full by card', () => undefined],
    ['with a coupon', (i) => { i.amount_due = i.amount_paid = 1450; payments(i, 1450); }],
    ['partly from the customer’s credit balance', (i) => { i.amount_due = i.amount_paid = 1900; payments(i, 1900); }],
    ['in two payments', (i) => payments(i, 900, 2000)],
    ['with an adjustment line', (i) => { adjustment(i, 500); i.amount_due = i.amount_paid = 3400; payments(i, 3400); }],
    ['with a failed attempt before the one that worked', (i) => {
      i.payments!.data.unshift({ ...i.payments!.data[0], status: 'canceled' } as never);
    }],
  ])('gives the plan when paid %s', (_name, change) => {
    const sub = adjust(change);
    const item = sub.items.data[0];
    expect(standardPayment(sub, invoiceOf(sub))).toEqual({ paid: true, start: item.current_period_start, end: item.current_period_end });
    expect(billingUpdateFor(sub)).toMatchObject({
      state: 'live', orgId: 'org-1', externalId: 'sub_std', planKey: plan.key, invoiceId: invoiceOf(sub).id,
      standardPeriod: {
        standardPaidFrom: new Date(item.current_period_start * 1000), standardPaidThrough: new Date(item.current_period_end * 1000),
      },
    });
  });

  it.each<[string, string, (invoice: Stripe.Invoice, sub: Stripe.Subscription) => void]>([
    ['nothing was collected', 'nothing-charged', (i) => { i.amount_due = i.amount_paid = 0; i.payments!.data = []; }],
    ['Stripe lists no payment for it', 'payment-unconfirmed', (i) => { i.payments!.data = []; }],
    ['the payments don’t add up', 'payment-unconfirmed', (i) => payments(i, 1000)],
    ['the payment list is cut short', 'payment-unconfirmed', (i) => { i.payments!.has_more = true; }],
    ['the totals disagree', 'totals', (i) => { i.amount_paid = 2000; }],
    ['a line isn’t this subscription’s', 'unexpected-line', (i) => {
      i.lines.data.push({ ...i.lines.data[0], id: 'il_other', parent: { type: 'invoice_item_details' } } as never);
    }],
    ['the line list is cut short', 'lines-incomplete', (i) => { i.lines.has_more = true; }],
    ['the line is for another period', 'period-line', (i) => { i.lines.data[0].period.end += 86400; }],
    ['the line isn’t the plan’s price', 'period-line', (i) => { i.lines.data[0].amount = 2800; }],
    ['there are two whole-period lines', 'period-line', (i) => { i.lines.data.push({ ...i.lines.data[0], id: 'il_twice' }); }],
    ['the invoice is another customer’s', 'invoice-identity', (i) => { i.customer = 'cus_other'; }],
    ['the invoice is another subscription’s', 'invoice-identity', (i) => {
      (i.parent as { subscription_details: { subscription: string } }).subscription_details.subscription = 'sub_other';
    }],
  ])('keeps it for a person, without the plan, when %s', (_name, reason, change) => {
    const sub = adjust(change);
    const invoice = invoiceOf(sub);
    expect(standardPayment(sub, invoice)).toEqual({ paid: false, reason });
    expect(billingUpdateFor(sub)).toEqual({
      state: 'ignore',
      review: {
        orgId: 'org-1', externalId: 'sub_std', kind: 'invoice', reference: invoice.id, invoiceId: invoice.id, reason,
        currency: 'usd', amount: invoice.amount_paid,
      },
    });
  });

  it('has nothing to keep for an invoice that simply isn’t paid yet', () => {
    const sub = adjust((i) => { i.status = 'open'; });
    expect(standardPayment(sub, invoiceOf(sub))).toEqual({ paid: false });
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
  });

  it('gives nothing outside the period the invoice paid for', () => {
    const sub = subscription();
    const item = sub.items.data[0];
    expect(billingUpdateFor(sub, new Date(item.current_period_end * 1000))).toEqual({ state: 'ignore' });
    expect(billingUpdateFor(sub, new Date(item.current_period_start * 1000 - 1))).toEqual({ state: 'ignore' });
  });
});

describe('a renewal that wasn’t paid', () => {
  const unpaid = (sub: Stripe.Subscription, reason = 'subscription_cycle') => {
    Object.assign(sub, { status: 'past_due' });
    Object.assign(invoiceOf(sub), { status: 'open', billing_reason: reason, amount_paid: 0, amount_remaining: invoiceOf(sub).amount_due });
    return sub;
  };

  it('never extends Standard, which stops at its paid-through date', () => {
    expect(billingUpdateFor(unpaid(subscription()))).toEqual({ state: 'ignore' });
  });

  it('ends an older plan when the unpaid period began, and not for good', () => {
    hosted({ OURS_STANDARD_LIVE_SALES: undefined, OURS_SCHEDULER_STANDARD_MODE: undefined });
    const sub = unpaid(paidSubscription({ id: 'sub_old' }));
    expect(billingUpdateFor(sub)).toEqual({
      state: 'ended', orgId: 'org-1', externalId: 'sub_old', terminal: false,
      endedAt: new Date(sub.items.data[0].current_period_start * 1000),
    });
    // a first payment still on its way isn't a failed renewal
    expect(billingUpdateFor(unpaid(paidSubscription({ id: 'sub_old' }), 'subscription_create'))).toEqual({ state: 'ignore' });
    // nor is a period that hasn't begun
    const early = unpaid(paidSubscription({ id: 'sub_old' }));
    expect(billingUpdateFor(early, new Date(early.items.data[0].current_period_start * 1000 - 1))).toEqual({ state: 'ignore' });
  });
});

describe('refunds and disputes', () => {
  const stripe = () => {
    const client = stripeClient();
    const sub = subscription();
    const invoice = invoiceOf(sub);
    const item = sub.items.data[0];
    const owner = { id: 'cus_1', object: 'customer', livemode: false, metadata: { organizationId: 'org-1' } };
    const charge = {
      id: 'ch_1', object: 'charge', livemode: false, customer: 'cus_1', currency: 'usd', payment_intent: 'pi_1',
      amount: 2900, amount_refunded: 0, refunded: false,
    };
    const dispute = { id: 'dp_1', object: 'dispute', livemode: false, charge: 'ch_1', amount: 2900, status: 'needs_response' };
    const reads = {
      charge: vi.spyOn(client.charges, 'retrieve').mockImplementation((async () => ({ ...charge })) as never),
      dispute: vi.spyOn(client.disputes, 'retrieve').mockImplementation((async () => ({ ...dispute })) as never),
      allocations: vi.spyOn(client.invoicePayments, 'list').mockResolvedValue({
        data: [{ invoice: invoice.id, livemode: false, status: 'paid' }], has_more: false,
      } as never),
      invoice: vi.spyOn(client.invoices, 'retrieve').mockResolvedValue(invoice as never),
      subscription: vi.spyOn(client.subscriptions, 'retrieve').mockResolvedValue(sub as never),
      customer: vi.spyOn(client.customers, 'retrieve').mockResolvedValue(owner as never),
    };
    const event = (type: string, object: object) => {
      const payload = JSON.stringify({ id: 'evt_1', object: 'event', created: Math.floor(Date.now() / 1000), livemode: false, type, data: { object } });
      return [Buffer.from(payload), client.webhooks.generateTestHeaderString({ payload, secret: SECRET })] as const;
    };
    const refunded = () => event('charge.refunded', { object: 'charge', id: 'ch_1' });
    const disputed = (type = 'charge.dispute.created') => event(type, { object: 'dispute', id: 'dp_1', charge: 'ch_1' });
    const read = (signed: readonly [Buffer, string]) => new StripePaymentProvider().openWebhook(...signed)!.read();
    const about = {
      state: 'reversal', orgId: 'org-1', externalId: 'sub_std', invoiceId: invoice.id, currency: 'usd',
      period: { paidFrom: new Date(item.current_period_start * 1000), paidThrough: new Date(item.current_period_end * 1000) },
    };
    return { client, sub, invoice, owner, charge, dispute, reads, refunded, disputed, read, about };
  };

  it('ends access for a full refund and only records a partial one', async () => {
    const { charge, read, refunded, about } = stripe();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await read(refunded())).toEqual({
      ...about, kind: 'refund', reference: 'ch_1', reason: 'full-refund', amount: 2900, reverses: true,
    });
    Object.assign(charge, { amount_refunded: 1000, refunded: false });
    expect(await read(refunded())).toEqual({
      ...about, kind: 'partial-refund', reference: 'ch_1', reason: 'partial-refund', amount: 1000, reverses: false,
    });
    // the event's own figures are never used: Stripe says nothing was refunded
    charge.amount_refunded = 0;
    expect(await read(refunded())).toEqual({ state: 'ignore' });
  });

  it.each([
    ['needs_response', 'dispute', true],
    ['under_review', 'dispute', true],
    ['lost', 'dispute', true],
    ['won', 'dispute-won', false],
    ['warning_needs_response', 'dispute-inquiry', false],
    ['warning_closed', 'dispute-inquiry', false],
  ])('reads a dispute that is %s as %s', async (status, kind, reverses) => {
    const { dispute, read, disputed, about } = stripe();
    dispute.status = status;
    for (const type of ['charge.dispute.created', 'charge.dispute.funds_withdrawn', 'charge.dispute.closed']) {
      expect(await read(disputed(type))).toEqual({ ...about, kind, reference: 'dp_1', reason: status, amount: 2900, reverses });
    }
  });

  it('ignores money that isn’t a Standard payment of the business it names', async () => {
    const { charge, reads, read, refunded, sub, owner, invoice } = stripe();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const ignored = { state: 'ignore' };
    reads.allocations.mockResolvedValueOnce({ data: [], has_more: false } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.allocations.mockResolvedValueOnce({ data: [{ invoice: invoice.id, livemode: false }], has_more: true } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.invoice.mockResolvedValueOnce({ ...invoice, customer: 'cus_other' } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.subscription.mockResolvedValueOnce({ ...sub, metadata: { ...sub.metadata, plan: PAID_PLANS[0].key } } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.subscription.mockResolvedValueOnce({ ...sub, metadata: { ...sub.metadata, standardCustomer: 'cus_other' } } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.customer.mockResolvedValueOnce({ ...owner, metadata: { organizationId: 'org-2' } } as never);
    expect(await read(refunded())).toEqual(ignored);
    reads.charge.mockResolvedValueOnce({ ...charge, livemode: true } as never);
    expect(await read(refunded())).toEqual(ignored);
    // and with nothing wrong, it is read
    expect(await read(refunded())).toMatchObject({ state: 'reversal', kind: 'refund' });
  });

  it('reads nothing from Stripe while Standard isn’t on sale', async () => {
    const { reads, read, refunded, disputed } = stripe();
    hosted({ OURS_STANDARD_LIVE_SALES: undefined, OURS_SCHEDULER_STANDARD_MODE: undefined });
    expect(await read(refunded())).toEqual({ state: 'ignore' });
    expect(await read(disputed())).toEqual({ state: 'ignore' });
    for (const spy of Object.values(reads)) expect(spy).not.toHaveBeenCalled();
  });

  it('records through the webhook without ever throwing, and asks again when it couldn’t', async () => {
    const { charge, reads, refunded, about } = stripe();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const repo = { recordReversal: vi.fn(async () => 'ended') };
    const plans = new PlanService(repo as never, {} as never);
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(repo.recordReversal).toHaveBeenCalledWith('stripe', expect.objectContaining({ ...about, kind: 'refund', reverses: true }), 'evt_1');

    repo.recordReversal.mockRejectedValueOnce(new Error('database away'));
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: false, retry: true });
    reads.charge.mockRejectedValueOnce(new Error('timeout'));
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: false, retry: true });
    expect(await plans.paymentWebhook('stripe', refunded()[0], 't=1,v1=forged')).toEqual({ ok: false, retry: false });
    expect(repo.recordReversal).toHaveBeenCalledTimes(2);
  });
});

describe('one payment page', () => {
  const pagesFor = (pages: object[], has_more = false) => {
    const client = stripeClient();
    const owner = { id: 'cus_1', object: 'customer', livemode: false, metadata: { organizationId: 'org-1' } };
    vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [owner], has_more: false } as never);
    vi.spyOn(client.customers, 'retrieve').mockResolvedValue(owner as never);
    vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const list = vi.spyOn(client.checkout.sessions, 'list').mockResolvedValue({ data: pages, has_more } as never);
    const create = vi.spyOn(client.checkout.sessions, 'create');
    const owns = vi.fn(async () => true);
    const look = () => new StripePaymentProvider().openCheckouts('org-1', plan, null, owns);
    return { client, list, create, owns, look };
  };
  const page = (id: string, over: Record<string, unknown> = {}) => ({
    id, object: 'checkout.session', mode: 'subscription', livemode: false, customer: 'cus_1', status: 'open',
    client_reference_id: 'org-1', subscription: null, url: 'https://checkout.fixture.invalid/' + id,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    metadata: { organizationId: 'org-1', plan: plan.key, standardCustomer: 'cus_1', reservation: 'res_' + id },
    ...over,
  });

  it('finds the page still open and the ones that ran out, and never opens one', async () => {
    const { look, owns, create, list } = pagesFor([
      page('cs_new'), page('cs_second'), page('cs_old', { status: 'expired', url: null }),
      page('cs_paid', { status: 'complete', subscription: 'sub_std', url: null }),
      page('cs_closing', { expires_at: Math.floor(Date.now() / 1000) + 30 }),
    ]);
    expect(await look()).toEqual({
      url: 'https://checkout.fixture.invalid/cs_new', expired: ['cs_old'], complete: true,
      seen: ['res_cs_new', 'res_cs_second', 'res_cs_old', 'res_cs_paid', 'res_cs_closing'],
    });
    expect(list).toHaveBeenCalledWith({ customer: 'cus_1', limit: 100 });
    expect(owns).toHaveBeenCalledWith('cs_new', 'res_cs_new');
    expect(create).not.toHaveBeenCalled();
  });

  it('skips pages that aren’t this business’s Standard pages, or that our records don’t own', async () => {
    const { look, owns } = pagesFor([
      page('cs_other_org', { client_reference_id: 'org-2' }),
      page('cs_other_tag', { metadata: { organizationId: 'org-2', plan: plan.key, standardCustomer: 'cus_1' } }),
      page('cs_other_plan', { metadata: { organizationId: 'org-1', plan: 'starter', standardCustomer: 'cus_1' } }),
      page('cs_other_customer', { customer: 'cus_2' }),
      page('cs_live', { livemode: true }),
      page('cs_payment', { mode: 'payment' }),
      page('cs_unowned'),
    ], true);
    owns.mockResolvedValue(false);
    expect(await look()).toEqual({ expired: [], seen: ['res_cs_unowned'], complete: false });
    expect(owns).toHaveBeenCalledTimes(1);
  });

  it('says it doesn’t know when Stripe can’t be read, and answers nothing for another plan', async () => {
    const { look, list, client } = pagesFor([page('cs_new')]);
    list.mockRejectedValueOnce(new Error('timeout'));
    expect(await look()).toEqual({ expired: [], seen: [], complete: false });
    expect(await new StripePaymentProvider().openCheckouts('org-1', PAID_PLANS[0], null, async () => true))
      .toEqual({ expired: [], seen: [], complete: false });
    // no customer at all: there can be no page, and that is certain
    vi.mocked(client.customers.search).mockResolvedValue({ data: [], has_more: false } as never);
    expect(await look()).toEqual({ expired: [], seen: [], complete: true });
  });
});
