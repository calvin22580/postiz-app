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
import { monthlyPrice, paidSubscription } from './plan.stripe.fixture';
import {
  checkoutPlans, hostedStandardMode, hostedStandardSales, PAID_PLANS, planRecognised, standardMode, stripeTestKey,
} from './plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const plan = SCHEDULER_STANDARD;
const SECRET = 'whsec_hosted_standard';

// the hosted deployment with test-mode sales switched on (the supervised
// rehearsal), against a test-mode key
const hosted = (over: Record<string, string | undefined> = {}) => {
  const env: Record<string, string | undefined> = {
    NODE_ENV: 'production', OURS_HOSTED_TRIAL_GUARD: 'true', FRONTEND_URL: 'https://app.example.invalid',
    OURS_BILLING_MODE: 'stripe', OURS_STRIPE_SECRET_KEY: 'rk_test_fictional', OURS_STRIPE_ALLOW_LIVE: undefined,
    OURS_STRIPE_WEBHOOK_SECRET: SECRET, OURS_STANDARD_LIVE_SALES: undefined, OURS_STANDARD_TEST_SALES: 'true',
    OURS_SCHEDULER_STANDARD_MODE: 'test', OURS_TRIAL_ONLY: 'false', OURS_STRIPE_STANDARD_PRICE_ID: undefined,
    OURS_SCHEDULER_TEST_ONLY: undefined, OURS_AUTUMN_SANDBOX: undefined, OURS_BILLING_REVIEW_EMAIL: undefined, ...over,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
};
// live sales: a live key, explicitly allowed, and the live switch
const live = {
  OURS_STRIPE_SECRET_KEY: 'rk_live_fictional', OURS_STRIPE_ALLOW_LIVE: 'true', OURS_SCHEDULER_STANDARD_MODE: 'live',
  OURS_STANDARD_LIVE_SALES: 'true', OURS_STANDARD_TEST_SALES: undefined,
};
// sales closed, the way a switch is turned off
const closed = { OURS_STANDARD_LIVE_SALES: undefined, OURS_STANDARD_TEST_SALES: undefined };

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
// the same subscription in the mode of the configured key
const inKeyMode = (sub: Stripe.Subscription) => {
  const invoice = invoiceOf(sub);
  const livemode = !stripeTestKey();
  for (const part of [sub, sub.items.data[0].price, invoice, ...invoice.lines.data, ...invoice.payments!.data]) {
    Object.assign(part, { livemode });
  }
  return sub;
};

describe('the sales switches', () => {
  it('sells live Standard only with the live switch, a live key and live mode', () => {
    hosted(live);
    expect(hostedStandardSales()).toBe(true);
    expect(checkoutPlans()).toEqual([plan]);
    expect(new StripePaymentProvider().isTest()).toBe(false);
  });

  it('sells test-mode Standard only with the test switch, a test key and test mode, and says so', async () => {
    expect(hostedStandardSales()).toBe(true);
    expect(checkoutPlans()).toEqual([plan]);
    const repo = {
      getPlan: async () => ({ plan: 'trial', paymentProvider: 'none', externalId: null, trialEndsAt: new Date(Date.now() + 86400_000),
        startedAt: new Date(), hostedScope: null }),
      getUsage: async (_org: string, period?: string) =>
        period === 'lifetime' ? { publicTrialSignups: 1, schedulerTrialSignups: 1 } : {},
      aiSpendUsd: async () => 0,
      billingForManagement: async (): Promise<null> => null,
      schedulerCheckoutState: async () => 'ready',
    };
    const plans = new PlanService(repo as never, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
    expect(await plans.overview('org-1', true)).toMatchObject({
      plans: [{ key: plan.key }], billing: { mode: 'stripe', canChange: true, testPayments: true },
    });
  });

  it.each([
    ['the live switch meets a test key', { OURS_STANDARD_LIVE_SALES: 'true', OURS_STANDARD_TEST_SALES: undefined }],
    ['the test switch meets a live key', { ...live, OURS_STANDARD_LIVE_SALES: undefined, OURS_STANDARD_TEST_SALES: 'true' }],
    ['both switches are on, test key', { OURS_STANDARD_LIVE_SALES: 'true' }],
    ['both switches are on, live key', { ...live, OURS_STANDARD_TEST_SALES: 'true' }],
    ['no switch is on', closed],
    ['the switch is anything but true', { OURS_STANDARD_TEST_SALES: '1' }],
    ['the switch is empty', { OURS_STANDARD_TEST_SALES: '' }],
    ['the live switch is anything but true', { ...live, OURS_STANDARD_LIVE_SALES: 'yes' }],
    ['the app address isn’t https', { FRONTEND_URL: 'http://app.example.invalid' }],
    ['the app address is this machine', { FRONTEND_URL: 'https://localhost:4200' }],
    ['a price id is pinned', { OURS_STRIPE_STANDARD_PRICE_ID: 'price_pinned' }],
    ['the scheduler test catalogue is on', { OURS_SCHEDULER_TEST_ONLY: 'true' }],
  ])('sells nothing, and still honours existing subscribers, when %s', (_name, over) => {
    hosted(over);
    expect(hostedStandardSales()).toBe(false);
    expect(checkoutPlans()).toEqual([]);
    // what Stripe says about subscriptions the app already has still counts
    expect(hostedStandardMode()).toBe(true);
    expect(standardMode()).toBe(true);
    expect(planRecognised(plan.key)).toBe(true);
    expect(billingUpdateFor(inKeyMode(subscription()))).toMatchObject({
      state: 'live', planKey: plan.key, invoiceId: invoiceOf(subscription()).id,
    });
  });

  it('keeps OURS_TRIAL_ONLY as an independent stop', async () => {
    hosted({ ...live, OURS_TRIAL_ONLY: 'true' });
    await expect(new StripePaymentProvider().changePlan('org-1', plan, null)).rejects.toMatchObject({ status: 403 });
  });

  it('leaves hosted as it is today without the settings, and never sells the placeholder plans there', () => {
    hosted({ ...live, ...closed, OURS_SCHEDULER_STANDARD_MODE: undefined, OURS_TRIAL_ONLY: 'true' });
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
    ['no mode is configured', { OURS_SCHEDULER_STANDARD_MODE: undefined }],
    ['a test key meets live mode', { OURS_SCHEDULER_STANDARD_MODE: 'live' }],
    ['a live key meets test mode', { ...live, OURS_SCHEDULER_STANDARD_MODE: 'test' }],
    ['a live key isn’t explicitly allowed', { ...live, OURS_STRIPE_ALLOW_LIVE: undefined }],
    ['there is no key', { OURS_STRIPE_SECRET_KEY: undefined }],
    ['the webhook secret is blank', { OURS_STRIPE_WEBHOOK_SECRET: ' ' }],
    ['billing is in test mode', { OURS_BILLING_MODE: 'test' }],
    ['it isn’t the hosted deployment', { NODE_ENV: 'development', OURS_HOSTED_TRIAL_GUARD: undefined }],
  ])('neither sells nor reads Standard when %s', (_name, over) => {
    hosted(over);
    expect(hostedStandardMode()).toBe(false);
    expect(standardMode()).toBe(false);
    expect(checkoutPlans()).toEqual([]);
  });

  it('keeps a paid Standard renewal for a person when the hosted app can’t read Standard at all', () => {
    hosted({ OURS_SCHEDULER_STANDARD_MODE: undefined });
    const sub = subscription();
    expect(billingUpdateFor(sub)).toEqual({
      state: 'ignore',
      review: {
        orgId: 'org-1', externalId: 'sub_std', kind: 'invoice', reference: invoiceOf(sub).id, invoiceId: invoiceOf(sub).id,
        reason: 'standard-not-recognised', currency: 'usd', amount: 2900,
      },
    });
    // an older plan's subscription is not ours to flag
    expect(billingUpdateFor(paidSubscription({ id: 'sub_old' }))).toMatchObject({ state: 'live' });
  });

  it.each([
    ['its price is no longer the plan’s', (sub: Stripe.Subscription) => { sub.items.data[0].price.unit_amount = 3900; }, 'price-not-recognised'],
    ['a change is pending', (sub: Stripe.Subscription) => { sub.pending_update = {} as never; }, 'pending-update'],
    ['collection is paused', (sub: Stripe.Subscription) => { sub.pause_collection = { behavior: 'void' } as never; }, 'collection-paused'],
  ])('keeps a paid Standard subscription for a person when %s', (_name, change, reason) => {
    hosted(closed);
    const sub = subscription();
    change(sub);
    expect(billingUpdateFor(sub)).toEqual({
      state: 'ignore', review: expect.objectContaining({ kind: 'invoice', reference: invoiceOf(sub).id, reason }),
    });
    // nothing to keep when Stripe doesn't call its invoice paid
    invoiceOf(sub).status = 'open';
    expect(billingUpdateFor(sub)).toEqual({ state: 'ignore' });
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

  it('reads refunds and disputes while sales are closed, and nothing while Standard isn’t read at all', async () => {
    const { reads, read, refunded, disputed, charge } = stripe();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    hosted({ ...closed, OURS_SCHEDULER_STANDARD_MODE: undefined });
    expect(await read(refunded())).toEqual({ state: 'ignore' });
    expect(await read(disputed())).toEqual({ state: 'ignore' });
    for (const spy of Object.values(reads)) expect(spy).not.toHaveBeenCalled();
    hosted(closed);
    expect(await read(refunded())).toMatchObject({ state: 'reversal', kind: 'refund', reverses: true });
  });

  // PlanService over a fake repository, and the operator's mail
  const service = (result: string, over: Record<string, unknown> = {}) => {
    const repo = {
      recordReversal: vi.fn(async () => ({ result, added: true })),
      noteBillingReview: vi.fn(async () => true),
      ...over,
    };
    const email = { sendEmail: vi.fn(async () => ({ workflowId: 'wf_fixture' })) };
    return { repo, email, plans: new PlanService(repo as never, {} as never, email as never) };
  };
  const cancelled = (client: Stripe) => vi.spyOn(client.subscriptions, 'cancel')
    .mockImplementation((async (id: string) => ({ id, object: 'subscription', status: 'canceled' })) as never);
  const stopEntry = (reason: string) => expect.objectContaining({
    orgId: 'org-1', externalId: 'sub_std', kind: 'renewal-not-stopped', reference: 'ch_1', reason,
  });

  it('records through the webhook without ever throwing, and asks again when it couldn’t', async () => {
    const { client, charge, reads, refunded, about } = stripe();
    cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const { repo, plans } = service('ended');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(repo.recordReversal).toHaveBeenCalledWith('stripe', expect.objectContaining({ ...about, kind: 'refund', reverses: true }), 'evt_1');

    repo.recordReversal.mockRejectedValueOnce(new Error('database away'));
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: false, retry: true });
    reads.charge.mockRejectedValueOnce(new Error('timeout'));
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: false, retry: true });
    expect(await plans.paymentWebhook('stripe', refunded()[0], 't=1,v1=forged')).toEqual({ ok: false, retry: false });
    expect(repo.recordReversal).toHaveBeenCalledTimes(2);
  });

  it('cancels the subscription at once, with no credit or final invoice, after a full refund of the period it is in', async () => {
    const { client, charge, refunded, sub } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    for (const result of ['ended', 'ended-already']) {
      const { repo, plans } = service(result);
      expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
      expect(repo.noteBillingReview).not.toHaveBeenCalled();
    }
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledWith('sub_std', { prorate: false, invoice_now: false }, { idempotencyKey: 'ours-stop-renewal-sub_std' });
    // already over: nothing to cancel, and nothing for a person
    vi.mocked(client.subscriptions.retrieve).mockResolvedValue({ ...sub, status: 'canceled' } as never);
    const { repo, plans } = service('ended');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(repo.noteBillingReview).not.toHaveBeenCalled();
  });

  it.each([
    ['lost', true], ['needs_response', false], ['under_review', false], ['won', false], ['warning_needs_response', false],
  ])('cancels after a dispute only once it is lost (%s)', async (status, cancels) => {
    const { client, dispute, disputed } = stripe();
    const cancel = cancelled(client);
    dispute.status = status;
    const { plans } = service(status === 'won' ? 'released' : cancels || status === 'needs_response' ? 'ended' : 'recorded');
    expect(await plans.paymentWebhook('stripe', ...disputed('charge.dispute.closed'))).toEqual({ ok: true, retry: false });
    expect(cancel).toHaveBeenCalledTimes(cancels ? 1 : 0);
  });

  it('keeps a partial refund without cancelling anything', async () => {
    const { client, charge, refunded } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 1000 });
    const { repo, plans } = service('recorded');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(cancel).not.toHaveBeenCalled();
    expect(repo.noteBillingReview).not.toHaveBeenCalled();
  });

  it('cancels a subscription refunded before its payment was applied, while it is still in that period', async () => {
    const { client, charge, refunded } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const { repo, plans } = service('recorded');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(repo.noteBillingReview).not.toHaveBeenCalled();
  });

  it('leaves a subscription that has moved on to a later period alone, and asks a person', async () => {
    const { client, charge, refunded, sub } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const item = sub.items.data[0];
    const later = { ...sub, items: { ...sub.items, data: [{ ...item, current_period_start: item.current_period_end,
      current_period_end: item.current_period_end + 30 * 86400 }] } };
    vi.mocked(client.subscriptions.retrieve).mockResolvedValueOnce(sub as never).mockResolvedValueOnce(later as never);
    const { repo, plans } = service('recorded');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(cancel).not.toHaveBeenCalled();
    expect(repo.noteBillingReview).toHaveBeenCalledWith('stripe', stopEntry('earlier-period'), 'evt_1');
  });

  it('asks a person to cancel by hand when Stripe refuses, or the fresh read isn’t this business’s Standard subscription', async () => {
    const { client, charge, refunded, sub } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    cancel.mockRejectedValueOnce(new Error('Stripe is away'));
    let { repo, plans } = service('ended');
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(repo.noteBillingReview).toHaveBeenCalledWith('stripe', stopEntry('cancel-failed'), 'evt_1');
    for (const other of [
      { metadata: { ...sub.metadata, organizationId: 'org-2' } }, { metadata: { ...sub.metadata, standardCustomer: 'cus_2' } },
      { metadata: { ...sub.metadata, plan: PAID_PLANS[0].key } }, { livemode: true },
    ]) {
      vi.mocked(client.subscriptions.retrieve).mockResolvedValueOnce(sub as never).mockResolvedValueOnce({ ...sub, ...other } as never);
      ({ repo, plans } = service('ended'));
      expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
      expect(repo.noteBillingReview).toHaveBeenCalledWith('stripe', stopEntry('cancel-failed'), 'evt_1');
    }
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps a refund for a subscription that isn’t on record for the business', async () => {
    const { client, charge, refunded } = stripe();
    const cancel = cancelled(client);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    const { repo, plans } = service('refused');
    repo.recordReversal.mockResolvedValue({ result: 'refused', added: false });
    expect(await plans.paymentWebhook('stripe', ...refunded())).toEqual({ ok: true, retry: false });
    expect(cancel).not.toHaveBeenCalled();
    expect(repo.noteBillingReview).toHaveBeenCalledWith('stripe', expect.objectContaining({
      kind: 'unapplied', reason: 'reversal-not-on-record', reference: 'ch_1', amount: 2900, currency: 'usd',
    }), 'evt_1');
  });
});

describe('telling the operator about a review entry', () => {
  const OPERATOR = 'billing@example.invalid';
  const refund = () => {
    const client = stripeClient();
    const sub = subscription();
    const invoice = invoiceOf(sub);
    vi.spyOn(client.charges, 'retrieve').mockResolvedValue({
      id: 'ch_1', object: 'charge', livemode: false, customer: 'cus_1', currency: 'usd', payment_intent: 'pi_1',
      amount: 2900, amount_refunded: 1000, refunded: false, billing_details: { email: 'customer@example.invalid' },
    } as never);
    vi.spyOn(client.invoicePayments, 'list').mockResolvedValue({ data: [{ invoice: invoice.id, livemode: false }], has_more: false } as never);
    vi.spyOn(client.invoices, 'retrieve').mockResolvedValue(invoice as never);
    vi.spyOn(client.subscriptions, 'retrieve').mockResolvedValue(sub as never);
    vi.spyOn(client.customers, 'retrieve').mockResolvedValue({
      id: 'cus_1', object: 'customer', livemode: false, metadata: { organizationId: 'org-1' }, email: 'customer@example.invalid',
    } as never);
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', created: Math.floor(Date.now() / 1000), livemode: false,
      type: 'charge.refunded', data: { object: { object: 'charge', id: 'ch_1' } } });
    return [Buffer.from(payload), client.webhooks.generateTestHeaderString({ payload, secret: SECRET })] as const;
  };
  const setup = (added = true) => {
    const repo = { recordReversal: vi.fn(async () => ({ result: 'recorded', added })) };
    const email = { sendEmail: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ workflowId: 'wf_fixture' })) };
    return { repo, email, plans: new PlanService(repo as never, {} as never, email as never) };
  };

  it('emails the configured address once for each new entry, with identifiers only', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', ` ${OPERATOR} `);
    const { email, plans } = setup();
    expect(await plans.paymentWebhook('stripe', ...refund())).toEqual({ ok: true, retry: false });
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, where] = email.sendEmail.mock.calls[0] as string[];
    expect([to, subject, where]).toEqual([OPERATOR, 'Billing review needed: partial-refund', 'top']);
    for (const part of ['org-1', 'sub_std', 'ch_1', invoiceOf(subscription()).id, '10.00 USD', 'ours_billing_review', 'Billing review entries']) {
      expect(html).toContain(part);
    }
    expect(html).not.toContain('customer@example.invalid');
  });

  it('sends nothing for an entry already kept, or without an address', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', OPERATOR);
    const repeat = setup(false);
    expect(await repeat.plans.paymentWebhook('stripe', ...refund())).toEqual({ ok: true, retry: false });
    expect(repeat.email.sendEmail).not.toHaveBeenCalled();
    for (const blank of [undefined, '', '  ']) {
      vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', blank);
      const { email, plans } = setup();
      expect(await plans.paymentWebhook('stripe', ...refund())).toEqual({ ok: true, retry: false });
      expect(email.sendEmail).not.toHaveBeenCalled();
    }
  });

  it('never fails the webhook when the email can’t be sent, isn’t queued, or doesn’t answer', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', OPERATOR);
    const errors = vi.mocked(Logger.prototype.error);
    const failing = setup();
    failing.email.sendEmail.mockRejectedValueOnce(new Error('mail is down'));
    expect(await failing.plans.paymentWebhook('stripe', ...refund())).toEqual({ ok: true, retry: false });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Billing review email could not be sent for org=org-1'));
    const unqueued = setup();
    unqueued.email.sendEmail.mockResolvedValueOnce(undefined);
    expect(await unqueued.plans.paymentWebhook('stripe', ...refund())).toEqual({ ok: true, retry: false });
    expect(errors).toHaveBeenCalledWith(expect.stringContaining('Billing review email was not queued for org=org-1'));

    const stuck = setup();
    stuck.email.sendEmail.mockImplementationOnce(() => new Promise(() => undefined));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const answer = stuck.plans.paymentWebhook('stripe', ...refund());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await answer).toEqual({ ok: true, retry: false });
    } finally {
      vi.useRealTimers();
    }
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

// OURS (2026-12-19): one Standard price in US dollars with GBP and EUR
// options, and subscriptions billed in any of them.
describe('Standard in the organisation’s currency', () => {
  // a key of its own for each test, so each starts without remembered prices
  let keys = 0;
  beforeEach(() => {
    vi.stubEnv('OURS_STANDARD_CURRENCIES', 'gbp,eur,usd');
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', `rk_test_currency_${++keys}`);
  });
  const option = (amount: number, over: object = {}) => ({
    unit_amount: amount, unit_amount_decimal: String(amount), tax_behavior: null, custom_unit_amount: null, ...over,
  });
  const multi = (options: Record<string, unknown> = {}) => ({
    ...monthlyPrice(plan, 'usd'), currency_options: { usd: option(2900), gbp: option(2900), eur: option(2900), ...options },
  }) as Stripe.Price;
  const billedIn = (currency: string, price = multi()) => {
    const sub = subscription();
    const other = paidSubscription({ id: 'sub_std', metadata: sub.metadata }, plan, currency);
    other.items.data[0].price = price;
    return other;
  };

  it.each(['gbp', 'eur', 'usd'])('gives the plan for an invoice paid in %s at that currency’s amount', (currency) => {
    const sub = billedIn(currency);
    expect(billingUpdateFor(sub)).toMatchObject({ state: 'live', planKey: plan.key, invoiceId: invoiceOf(sub).id });
  });

  it.each<[string, string, () => Stripe.Subscription]>([
    ['the period line isn’t the GBP amount', 'period-line', () => {
      const sub = billedIn('gbp');
      invoiceOf(sub).lines.data[0].amount = 2800;
      return sub;
    }],
    ['the GBP option has another amount', 'period-line', () => billedIn('gbp', multi({ gbp: option(3100) }))],
    ['the invoice is in another currency than the subscription', 'invoice-identity', () => {
      const sub = billedIn('gbp');
      invoiceOf(sub).currency = 'eur';
      return sub;
    }],
    ['the price has no GBP option', 'price-not-recognised', () => billedIn('gbp', multi({ gbp: undefined }))],
    ['the subscription is in a currency the price has no option for', 'price-not-recognised', () => billedIn('jpy')],
    ['the GBP option lets the customer choose the amount', 'price-not-recognised',
      () => billedIn('gbp', multi({ gbp: option(2900, { custom_unit_amount: { minimum: 100, maximum: null, preset: null } }) }))],
    ['the GBP option is taxed differently from the price', 'price-not-recognised',
      () => billedIn('gbp', multi({ gbp: option(2900, { tax_behavior: 'inclusive' }) }))],
    ['the GBP option has a fraction of a penny', 'price-not-recognised',
      () => billedIn('gbp', multi({ gbp: option(2900, { unit_amount_decimal: '2900.5' }) }))],
    ['the options weren’t read', 'price-not-recognised', () => billedIn('gbp', { ...multi(), currency_options: undefined })],
  ])('keeps it for a person, without the plan, when %s', (_name, reason, make) => {
    const sub = make();
    const invoice = invoiceOf(sub);
    expect(billingUpdateFor(sub)).toEqual({
      state: 'ignore',
      review: expect.objectContaining({ kind: 'invoice', reason, reference: invoice.id, currency: invoice.currency }),
    });
  });

  describe('opening the payment page', () => {
    const owner = { id: 'cus_1', object: 'customer', livemode: false, metadata: { organizationId: 'org-1' } };
    const stripe = (price = multi(), customer: object = owner) => {
      const client = stripeClient();
      const list = vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [price] } as never);
      vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [customer], has_more: false } as never);
      vi.spyOn(client.customers, 'retrieve').mockResolvedValue(customer as never);
      vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
      const create = vi.spyOn(client.checkout.sessions, 'create').mockImplementation((async (
        params: Stripe.Checkout.SessionCreateParams
      ) => ({
        id: 'cs_test_1', object: 'checkout.session', livemode: false, mode: 'subscription', customer: 'cus_1',
        client_reference_id: 'org-1', url: 'https://checkout.fixture.invalid/cs_test_1', currency: params.currency,
        amount_subtotal: 2900,
      })) as never);
      const open = async () => Object.assign(async () => undefined, { reference: 'res_1' });
      const buy = (currency: string, monthlyPence = 2900) => new StripePaymentProvider()
        .changePlan('org-1', plan, null, undefined, open, { currency, monthlyPence });
      return { client, list, create, buy };
    };

    it.each(['gbp', 'eur'])('opens it in %s, the currency the owner was shown', async (currency) => {
      const { list, create, buy } = stripe();
      expect(await buy(currency)).toEqual({ status: 'redirect', url: 'https://checkout.fixture.invalid/cs_test_1' });
      expect(list).toHaveBeenCalledWith({
        lookup_keys: ['ours_plan_scheduler_standard_monthly'], active: true, limit: 1, expand: ['data.currency_options'],
      });
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ currency, line_items: [{ price: 'price_scheduler_standard', quantity: 1 }] }));
    });

    it('opens nothing when Stripe’s amount isn’t the one shown, or there is no option for the currency', async () => {
      const { create, buy } = stripe(multi({ gbp: option(3100), eur: undefined }));
      await expect(buy('gbp')).rejects.toMatchObject({ status: 409 });
      await expect(buy('eur')).rejects.toMatchObject({ status: 409 });
      expect(create).not.toHaveBeenCalled();
    });

    it('opens nothing in pounds for a customer already billed in dollars, and says which', async () => {
      const { create, buy } = stripe(multi(), { ...owner, currency: 'usd' });
      expect(await buy('gbp')).toEqual({ status: 'currency', currency: 'usd' });
      expect(create).not.toHaveBeenCalled();
      expect(await buy('usd')).toMatchObject({ status: 'redirect' });
    });

    it('doesn’t give out a page Stripe made in another currency or amount', async () => {
      const { create, buy } = stripe();
      create.mockResolvedValueOnce({
        id: 'cs_test_1', object: 'checkout.session', livemode: false, mode: 'subscription', customer: 'cus_1',
        client_reference_id: 'org-1', url: 'https://checkout.fixture.invalid/cs_test_1', currency: 'usd', amount_subtotal: 2900,
      } as never);
      await expect(buy('gbp')).rejects.toMatchObject({ status: 502 });
      create.mockResolvedValueOnce({
        id: 'cs_test_1', object: 'checkout.session', livemode: false, mode: 'subscription', customer: 'cus_1',
        client_reference_id: 'org-1', url: 'https://checkout.fixture.invalid/cs_test_1', currency: 'gbp', amount_subtotal: 3100,
      } as never);
      await expect(buy('gbp')).rejects.toMatchObject({ status: 502 });
    });

    it('reads the prices once for a few minutes, and fresh for every payment page', async () => {
      const { list, buy } = stripe();
      const provider = new StripePaymentProvider();
      expect(await provider.prices(plan)).toEqual({ currency: 'usd', amounts: { usd: 2900, gbp: 2900, eur: 2900 } });
      expect(await provider.prices(plan)).toEqual({ currency: 'usd', amounts: { usd: 2900, gbp: 2900, eur: 2900 } });
      expect(list).toHaveBeenCalledTimes(1);
      await buy('gbp');
      expect(list).toHaveBeenCalledTimes(2);
      list.mockRejectedValueOnce(new Error('timeout'));
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(Date.now() + 6 * 60_000);
        expect(await provider.prices(plan)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('the plan screen', () => {
    const service = (billing = { stored: null as string | null, history: false }) => {
      const repo = {
        getPlan: async () => ({ plan: 'trial', paymentProvider: 'none', externalId: null, trialEndsAt: new Date(Date.now() + 86400_000),
          startedAt: new Date(), hostedScope: null }),
        getUsage: async (_org: string, period?: string) =>
          period === 'lifetime' ? { publicTrialSignups: 1, schedulerTrialSignups: 1 } : {},
        aiSpendUsd: async () => 0,
        billingForManagement: async (): Promise<null> => null,
        schedulerCheckoutState: async () => 'ready',
        billingCurrency: vi.fn(async () => billing),
      };
      return { repo, plans: new PlanService(repo as never, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never) };
    };

    it.each([['GB', 'GBP'], ['IE', 'EUR'], ['US', 'USD'], [undefined, 'USD']])(
      'shows a visitor from %s Standard in %s, at Stripe’s amount', async (country, currency) => {
        vi.spyOn(stripeClient().prices, 'list').mockResolvedValue({ data: [multi({ gbp: option(2500) })] } as never);
        const { plans } = service();
        expect(await plans.overview('org-1', true, country)).toMatchObject({
          scheduler: true, pricing: { currency }, plans: [{ key: plan.key, monthlyPence: currency === 'GBP' ? 2500 : 2900 }],
          billing: { canChange: true, testPayments: true },
        });
      });

    it('shows the currency the business was kept in, and offers nothing when Stripe can’t be read', async () => {
      const list = vi.spyOn(stripeClient().prices, 'list').mockRejectedValue(new Error('timeout'));
      expect(await service().plans.overview('org-1', true, 'GB')).toMatchObject({
        plans: [], billing: { canChange: false },
      });
      list.mockResolvedValue({ data: [multi()] } as never);
      expect(await service({ stored: 'eur', history: true }).plans.overview('org-1', true, 'GB'))
        .toMatchObject({ pricing: { currency: 'EUR' }, plans: [{ monthlyPence: 2900 }] });
      expect(await service({ stored: null, history: true }).plans.overview('org-1', true, 'GB'))
        .toMatchObject({ pricing: { currency: 'USD' }, plans: [{ monthlyPence: 2900 }] });
    });

    it('shows dollars, reads nothing from Stripe and asks nothing of the database while no currencies are configured', async () => {
      vi.stubEnv('OURS_STANDARD_CURRENCIES', undefined);
      const list = vi.spyOn(stripeClient().prices, 'list');
      const { plans, repo } = service();
      expect(await plans.overview('org-1', true, 'GB')).toMatchObject({
        pricing: { currency: 'USD' }, plans: [{ key: plan.key, monthlyPence: 2900 }],
      });
      expect(list).not.toHaveBeenCalled();
      expect(repo.billingCurrency).not.toHaveBeenCalled();
    });
  });
});

// OURS (2026-12-20): the hosted Autumn mirror's settings. Sandbox only,
// beside a test-mode Stripe key, never beside the local sandboxes.
describe('hosted Autumn mirror settings', () => {
  const mirror = { OURS_AUTUMN_ENTITLEMENTS: 'sandbox', OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY: 'am_sk_test_fixture' };
  // every Autumn setting cleared first, whatever the shell running the tests has
  const unset = {
    OURS_AUTUMN_ENTITLEMENTS: undefined, OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY: undefined, AUTUMN_SECRET_KEY: undefined,
    OURS_AUTUMN_ORG_ID: undefined, OURS_SCHEDULER_AUTUMN: undefined, OURS_SCHEDULER_AUTUMN_ORG_ID: undefined,
    OURS_SCHEDULER_AUTUMN_SECRET_KEY: undefined,
  };
  it('is off unless asked for, and then takes only a test key beside test-mode Stripe', async () => {
    const { hostedKey, hostedMirror, schedulerKey, selected } = await import('./autumn/scheduler.api');
    hosted(unset);
    expect(hostedMirror()).toBe(false);
    expect(() => hostedKey()).toThrow();
    hosted({ ...unset, ...mirror });
    expect(hostedMirror()).toBe(true);
    expect(hostedKey()).toBe('am_sk_test_fixture');
    // every workspace uses it; none is nominated as the local sandbox
    expect(selected('org-1')).toBe(false);
    expect(schedulerKey('org-1')).toBe('am_sk_test_fixture');
    for (const over of [
      { OURS_AUTUMN_ENTITLEMENTS: 'live' }, { OURS_AUTUMN_ENTITLEMENTS: 'true' },
      { OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY: 'am_sk_live_fixture' }, { OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY: ' am_sk_test_x' },
      { OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY: undefined },
      live, { OURS_STRIPE_ALLOW_LIVE: 'true' },
      // the hosted deployment only
      { NODE_ENV: 'development', OURS_HOSTED_TRIAL_GUARD: undefined },
      // never beside either local sandbox
      { AUTUMN_SECRET_KEY: 'am_sk_test_other' }, { OURS_AUTUMN_ORG_ID: 'org-1' }, { OURS_BILLING_MODE: 'autumn-sandbox' },
      { OURS_SCHEDULER_AUTUMN: 'sandbox' }, { OURS_SCHEDULER_AUTUMN_ORG_ID: 'org-1' },
      { OURS_SCHEDULER_AUTUMN_SECRET_KEY: 'am_sk_test_other' },
    ]) {
      hosted({ ...unset, ...mirror, ...over });
      expect(() => schedulerKey('org-2'), JSON.stringify(over)).toThrow();
    }
  });

  it('switches off the nominated local sandbox while any mirror setting is present', async () => {
    const { sandboxKey } = await import('./autumn/scheduler.api');
    // the local Standard rehearsal with the nominated workspace (autumn-scheduler.md)
    const local = {
      NODE_ENV: 'test', OURS_HOSTED_TRIAL_GUARD: undefined, FRONTEND_URL: 'http://127.0.0.1:4200',
      OURS_STANDARD_TEST_SALES: undefined, OURS_STRIPE_STANDARD_PRICE_ID: 'price_fixture',
      OURS_SCHEDULER_AUTUMN: 'sandbox', OURS_SCHEDULER_AUTUMN_ORG_ID: 'org-1',
      OURS_SCHEDULER_AUTUMN_SECRET_KEY: 'am_sk_test_fixture',
    };
    hosted({ ...unset, ...local });
    expect(sandboxKey('org-1')).toBe('am_sk_test_fixture');
    for (const key of Object.keys(mirror)) {
      hosted({ ...unset, ...local, [key]: mirror[key as keyof typeof mirror] });
      expect(() => sandboxKey('org-1'), key).toThrow();
    }
  });
});
