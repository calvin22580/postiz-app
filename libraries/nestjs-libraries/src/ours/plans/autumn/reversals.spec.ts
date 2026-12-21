// OURS (2026-12-21): refunds and disputes while Autumn bills (step 6b).
// Fake Stripe reads and Autumn replies; real Stripe signatures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';

const stripe = {
  webhooks: new Stripe('sk_test_fake').webhooks,
  charges: { retrieve: vi.fn() },
  customers: { retrieve: vi.fn() },
  invoicePayments: { list: vi.fn() },
  disputes: { retrieve: vi.fn() },
};
vi.mock('../plan.stripe', async (original) => ({
  ...(await original<typeof import('../plan.stripe')>()), stripeClient: () => stripe,
}));
const { AutumnReversals } = await import('./reversals');

const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const now = Date.UTC(2026, 11, 21, 12);
const org = 'org-1';
const secret = 'whsec_test_secret';

const charge = (overrides: Record<string, unknown> = {}) => ({
  object: 'charge', id: 'ch_1', livemode: false, customer: 'cus_1', payment_intent: 'pi_1',
  amount: 2900, amount_refunded: 2900, refunded: true, currency: 'gbp', ...overrides,
});
const billingCustomer = (status: Record<string, unknown> = {}, invoices = [{ stripe_id: 'in_1', plan_ids: ['standard'] }]) => ({
  id: org, env: 'sandbox', currency: 'gbp',
  subscriptions: [{
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null,
    trial_ends_at: null, current_period_end: now + 20 * 86_400_000, ...status,
  }],
  balances: {}, trials_used: [], payment_methods: [],
  invoices: invoices.map((i) => ({ status: 'paid', total: 29, currency: 'gbp', created_at: now, hosted_invoice_url: null, ...i })),
});

const signed = (type: string, object: unknown) => {
  const body = JSON.stringify({ id: 'evt_1', object: 'event', type, livemode: false, data: { object } });
  return { body: Buffer.from(body), signature: stripe.webhooks.generateTestHeaderString({ payload: body, secret }) };
};

function setup(row: unknown = { state: 'ready' }) {
  const plans = { noteReview: vi.fn().mockResolvedValue(true) };
  const repository = { find: vi.fn().mockResolvedValue(row) };
  const customers = { sync: vi.fn().mockResolvedValue({}) };
  const reversals = new AutumnReversals(plans as never, repository as never, customers as never);
  const deliver = (type: string, object: unknown) => {
    const { body, signature } = signed(type, object);
    return reversals.receive(body, signature);
  };
  return { plans, repository, customers, deliver, reversals };
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_fake');
  vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', secret);
  stripe.charges.retrieve.mockReset().mockResolvedValue(charge());
  stripe.customers.retrieve.mockReset().mockResolvedValue({ id: 'cus_1', livemode: false, metadata: { autumn_id: org } });
  stripe.invoicePayments.list.mockReset().mockResolvedValue({ has_more: false, data: [{ invoice: 'in_1', livemode: false }] });
  stripe.disputes.retrieve.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('AutumnReversals', () => {
  it('after a full refund of a Standard payment, records it and stops Standard renewing, moving no money', async () => {
    const { deliver, plans, customers } = setup();
    request.mockResolvedValueOnce(reply(billingCustomer())).mockResolvedValueOnce(reply({ customer_id: org }));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenCalledWith('autumn', {
      orgId: org, externalId: 'cus_1', invoiceId: 'in_1', currency: 'gbp', kind: 'refund', reference: 'ch_1',
      reason: 'full-refund', amount: 2900,
    }, 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });
    expect(customers.sync).toHaveBeenCalledWith(org);
  });

  it('only records a partial refund, an inquiry, an open dispute and a won one', async () => {
    const { deliver, plans } = setup();
    stripe.charges.retrieve.mockResolvedValueOnce(charge({ amount_refunded: 1000, refunded: false }));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind: 'partial-refund', amount: 1000 }), 'evt_1');
    for (const [status, kind] of [['warning_needs_response', 'dispute-inquiry'], ['needs_response', 'dispute'], ['won', 'dispute-won']]) {
      stripe.disputes.retrieve.mockResolvedValueOnce({ object: 'dispute', id: 'dp_1', livemode: false, charge: 'ch_1', status, amount: 2900 });
      expect(await deliver('charge.dispute.created', { object: 'dispute', id: 'dp_1', charge: 'ch_1' })).toEqual({ ok: true, retry: false });
      expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind, reference: 'dp_1', reason: status }), 'evt_1');
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('stops renewal after a lost dispute, unless Standard already ends', async () => {
    const { deliver } = setup();
    const lost = { object: 'dispute', id: 'dp_1', livemode: false, charge: 'ch_1', status: 'lost', amount: 2900 };
    stripe.disputes.retrieve.mockResolvedValue(lost);
    request.mockResolvedValueOnce(reply(billingCustomer())).mockResolvedValueOnce(reply({ customer_id: org }));
    expect(await deliver('charge.dispute.closed', { object: 'dispute', id: 'dp_1', charge: 'ch_1' })).toEqual({ ok: true, retry: false });
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer({ canceled_at: now })));
    expect(await deliver('charge.dispute.closed', { object: 'dispute', id: 'dp_1', charge: 'ch_1' })).toEqual({ ok: true, retry: false });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
  });

  it('asks a person when the money wasn’t for a Standard invoice we can find', async () => {
    const { deliver, plans } = setup();
    request.mockResolvedValueOnce(reply(billingCustomer({}, [{ stripe_id: 'in_9', plan_ids: ['standard'] }])));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind: 'unapplied', reason: 'not-a-standard-invoice' }), 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
  });

  it('asks a person and Stripe to send it again when renewal can’t be stopped', async () => {
    const { deliver, plans } = setup();
    request.mockResolvedValueOnce(reply(billingCustomer())).mockResolvedValueOnce(reply({}, 500));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'cancel-failed' }), 'evt_1');
  });

  it('ignores charges that aren’t Autumn customers of ours, and other events', async () => {
    const { deliver, plans, repository } = setup();
    stripe.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', livemode: false, metadata: {} });
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    repository.find.mockResolvedValueOnce(null);
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    stripe.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', deleted: true });
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(await deliver('invoice.paid', { object: 'invoice', id: 'in_1' })).toEqual({ ok: true, retry: false });
    // a live event while Autumn is on its test side
    const body = JSON.stringify({ id: 'evt_2', object: 'event', type: 'charge.refunded', livemode: true, data: { object: charge() } });
    expect(await setup().reversals.receive(Buffer.from(body), stripe.webhooks.generateTestHeaderString({ payload: body, secret })))
      .toEqual({ ok: true, retry: false });
    expect(plans.noteReview).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses unsigned events, and asks again later when Stripe can’t be read or keys don’t match', async () => {
    const { deliver, reversals, plans } = setup();
    expect(await reversals.receive(Buffer.from('{}'), 't=1,v1=bad')).toEqual({ ok: false, retry: false });
    stripe.charges.retrieve.mockRejectedValueOnce(new Error('Stripe away'));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_live_fake');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: false });
    expect(plans.noteReview).not.toHaveBeenCalled();
  });
});
