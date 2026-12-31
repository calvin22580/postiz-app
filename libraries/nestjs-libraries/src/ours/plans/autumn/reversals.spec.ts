// OURS (2026-12-21): refunds and disputes while Autumn bills (step 6b).
// Fake Stripe reads and Autumn replies; real Stripe signatures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { PlanRepository } from '../plan.repository';

const stripe = {
  webhooks: new Stripe('sk_test_fake').webhooks,
  charges: { retrieve: vi.fn() },
  customers: { retrieve: vi.fn() },
  invoicePayments: { list: vi.fn() },
  invoices: { retrieve: vi.fn() },
  subscriptions: { retrieve: vi.fn() },
  disputes: { retrieve: vi.fn() },
};
vi.mock('../plan.stripe', async (original) => ({
  ...(await original<typeof import('../plan.stripe')>()), stripeClient: () => stripe,
}));
const { AutumnReversals } = await import('./reversals');
const { PlanService } = await import('../plan.service');

const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const now = Date.UTC(2026, 11, 21, 12);
const day = 86_400_000;
const periodEnd = now + 20 * day;
const org = 'org-1';
const secret = 'whsec_test_secret';

const charge = (overrides: Record<string, unknown> = {}) => ({
  object: 'charge', id: 'ch_1', livemode: false, customer: 'cus_1', payment_intent: 'pi_1',
  amount: 2900, amount_refunded: 2900, refunded: true, currency: 'gbp', ...overrides,
});
const stripeInvoice = (end = periodEnd) => ({
  id: 'in_1', lines: { data: [{
    amount: 2900, period: { start: (end - 30 * day) / 1000, end: end / 1000 },
    parent: { type: 'subscription_item_details', subscription_item_details: { subscription: 'sub_1', proration: false } },
  }] },
});
const billingCustomer = (status: Record<string, unknown> = {}, invoices = [{ stripe_id: 'in_1', plan_ids: ['standard'] }]) => ({
  id: org, env: 'sandbox', currency: 'gbp',
  subscriptions: [{
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null, started_at: now,
    trial_ends_at: null, current_period_end: periodEnd, ...status,
  }],
  balances: {}, trials_used: [], payment_methods: [],
  invoices: invoices.map((i) => ({ status: 'paid', total: 29, currency: 'gbp', created_at: now, hosted_invoice_url: null, ...i })),
});
const lostDispute = (overrides: Record<string, unknown> = {}) =>
  ({ object: 'dispute', id: 'dp_1', livemode: false, charge: 'ch_1', status: 'lost', amount: 2900, currency: 'gbp', ...overrides });

const signed = (type: string, object: unknown, livemode = false) => {
  const body = JSON.stringify({ id: 'evt_1', object: 'event', type, livemode, data: { object } });
  return { body: Buffer.from(body), signature: stripe.webhooks.generateTestHeaderString({ payload: body, secret }) };
};

function setup(row: unknown = { state: 'ready' }) {
  const plans = {
    noteAutumnReversal: vi.fn().mockResolvedValue(undefined),
    noteReview: vi.fn().mockResolvedValue(true),
    resolveReview: vi.fn().mockResolvedValue(undefined),
  };
  const repository = { find: vi.fn().mockResolvedValue(row) };
  const customers = { sync: vi.fn().mockResolvedValue({}) };
  const notices = { refunded: vi.fn().mockResolvedValue(undefined) };
  const reversals = new AutumnReversals(plans as never, repository as never, customers as never, notices as never);
  const deliver = (type: string, object: unknown, livemode = false) => {
    const { body, signature } = signed(type, object, livemode);
    return reversals.receive(body, signature);
  };
  return { plans, repository, customers, notices, deliver, reversals };
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_test_fake');
  vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', secret);
  vi.useFakeTimers({ now, toFake: ['Date'] });
  stripe.charges.retrieve.mockReset().mockResolvedValue(charge());
  stripe.customers.retrieve.mockReset().mockResolvedValue({ id: 'cus_1', livemode: false, metadata: { autumn_id: org } });
  stripe.invoicePayments.list.mockReset().mockResolvedValue({ has_more: false, data: [{ invoice: 'in_1', livemode: false }] });
  stripe.invoices.retrieve.mockReset().mockResolvedValue(stripeInvoice());
  stripe.subscriptions.retrieve.mockReset().mockResolvedValue({ id: 'sub_1', status: 'active' });
  stripe.disputes.retrieve.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('AutumnReversals', () => {
  // OURS (2026-12-23)
  it('after a refund of a second Standard a person ended, leaves the one the customer keeps alone', async () => {
    const { deliver, plans } = setup();
    // paid for the same dates as the one that's left
    stripe.subscriptions.retrieve.mockResolvedValue({ id: 'sub_1', status: 'canceled' });
    request.mockImplementation(async () => reply(billingCustomer()));
    // however often Stripe sends it
    for (let i = 0; i < 2; i++) expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1');
    expect(plans.noteAutumnReversal).toHaveBeenCalledWith('autumn', expect.not.objectContaining({ subscriptionId: 'sub_1' }), 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get']);
    expect(plans.noteReview).not.toHaveBeenCalled();
  });

  it('asks a person, and Stripe again, when it can’t tell which plan was refunded', async () => {
    const { deliver, plans } = setup();
    stripe.subscriptions.retrieve.mockRejectedValue(new Error('no permission'));
    request.mockImplementation(async () => reply(billingCustomer()));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    expect(plans.noteReview).toHaveBeenCalledWith('autumn', expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'cancel-failed' }), 'evt_1');
  });

  it('after a full refund of this period’s Standard payment, records it and stops Standard renewing, moving no money', async () => {
    const { deliver, plans, customers } = setup();
    request.mockResolvedValueOnce(reply(billingCustomer())).mockResolvedValueOnce(reply({ customer_id: org }));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).toHaveBeenCalledWith('autumn', {
      orgId: org, externalId: 'cus_1', invoiceId: 'in_1', currency: 'gbp', kind: 'refund', reference: 'ch_1',
      reason: 'full-refund', amount: 2900,
    }, 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });
    expect(plans.resolveReview).toHaveBeenCalledWith('autumn', org, 'renewal-not-stopped', 'ch_1', 'cancel-failed', 'stopped-on-retry');
    expect(plans.noteReview).not.toHaveBeenCalled();
    expect(customers.sync).toHaveBeenCalledWith(org);
  });

  // OURS (2026-12-28)
  it('tells the owner each time more money goes back, and never about a dispute', async () => {
    const { deliver, plans, notices } = setup();
    request.mockImplementation(async () => reply(billingCustomer({ canceled_at: now })));
    plans.noteAutumnReversal.mockResolvedValueOnce(1000).mockResolvedValueOnce(500).mockResolvedValueOnce(1400).mockResolvedValueOnce(0).mockResolvedValueOnce(2900);
    stripe.charges.retrieve.mockResolvedValueOnce(charge({ amount_refunded: 1000, refunded: false }))
      .mockResolvedValueOnce(charge({ amount_refunded: 1500, refunded: false }));
    await deliver('charge.refunded', charge());
    expect(notices.refunded).toHaveBeenLastCalledWith(org, { minor: 1000, of: 2900, currency: 'GBP' });
    // how much more, not the total so far
    await deliver('charge.refunded', charge());
    expect(notices.refunded).toHaveBeenLastCalledWith(org, { minor: 500, of: 2900, currency: 'GBP' });
    // the rest of it
    await deliver('charge.refunded', charge());
    expect(notices.refunded).toHaveBeenLastCalledWith(org, { minor: 1400, of: 2900, currency: 'GBP' });
    // sent again by Stripe, then a dispute
    await deliver('charge.refunded', charge());
    stripe.disputes.retrieve.mockResolvedValueOnce(lostDispute());
    await deliver('charge.dispute.closed', { object: 'dispute', id: 'dp_1', charge: 'ch_1' });
    expect(notices.refunded).toHaveBeenCalledTimes(3);
  });

  // OURS (2026-12-28)
  it('notes two refunds of one payment in turn, so neither counts the other’s money', async () => {
    const { deliver, plans } = setup();
    stripe.charges.retrieve.mockResolvedValue(charge({ amount_refunded: 1000, refunded: false }));
    let noting = 0;
    let most = 0;
    plans.noteAutumnReversal.mockImplementation(async () => {
      most = Math.max(most, ++noting);
      await new Promise((resolve) => setImmediate(resolve));
      noting--;
      return 0;
    });
    await Promise.all([deliver('charge.refunded', charge()), deliver('charge.refunded', charge())]);
    expect([plans.noteAutumnReversal.mock.calls.length, most]).toEqual([2, 1]);
  });

  // OURS (2026-12-30)
  it('never notes an older reading of a payment after a newer one', async () => {
    const { deliver, plans } = setup();
    // Stripe answers the first delivery late, once more has gone back
    stripe.charges.retrieve.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return charge({ amount_refunded: 1000, refunded: false });
    }).mockResolvedValueOnce(charge({ amount_refunded: 1500, refunded: false }));
    await Promise.all([deliver('charge.refunded', charge()), deliver('charge.refunded', charge())]);
    expect(plans.noteAutumnReversal.mock.calls.map(([, note]) => note.amount)).toEqual([1000, 1500]);
  });

  it('only records a partial refund, an inquiry (with advice to head it off) and a won dispute', async () => {
    const { deliver, plans } = setup();
    stripe.charges.retrieve.mockResolvedValueOnce(charge({ amount_refunded: 1000, refunded: false }));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind: 'partial-refund', amount: 1000 }), 'evt_1');
    for (const [status, kind, advice] of [
      ['warning_needs_response', 'dispute-inquiry', 'head-off-dispute'], ['warning_under_review', 'dispute-inquiry', undefined],
      ['warning_closed', 'dispute-inquiry', undefined], ['won', 'dispute-won', undefined],
    ]) {
      stripe.disputes.retrieve.mockResolvedValueOnce(lostDispute({ status, currency: 'eur', reason: 'fraudulent' }));
      expect(await deliver('charge.dispute.created', { object: 'dispute', id: 'dp_1', charge: 'ch_1' })).toEqual({ ok: true, retry: false });
      const note = plans.noteAutumnReversal.mock.lastCall?.[1];
      expect(note).toMatchObject({ kind, reference: 'dp_1', reason: status, currency: 'eur' });
      expect(note.advice).toBe(advice);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('stops renewal as soon as a real dispute opens, whatever it was for, and says to end access today if it’s fraud', async () => {
    const { deliver, plans } = setup();
    const event = { object: 'dispute', id: 'dp_1', charge: 'ch_1' };
    // for an earlier period, of an invoice Autumn doesn't list for Standard
    stripe.invoices.retrieve.mockResolvedValue(stripeInvoice(periodEnd - 60 * day));
    stripe.disputes.retrieve.mockResolvedValueOnce(lostDispute({ status: 'needs_response', reason: 'fraudulent' }));
    request.mockResolvedValueOnce(reply(billingCustomer({}, []))).mockResolvedValueOnce(reply({ customer_id: org }));
    expect(await deliver('charge.dispute.created', event)).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).toHaveBeenLastCalledWith('autumn',
      expect.objectContaining({ kind: 'dispute', reason: 'needs_response', advice: 'end-access-today' }), 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });
    expect(plans.noteReview).not.toHaveBeenCalled();
    // not fraud: no advice; also during a trial
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer({ trial_ends_at: periodEnd }))).mockResolvedValueOnce(reply({ customer_id: org }));
    stripe.disputes.retrieve.mockResolvedValueOnce(lostDispute({ status: 'needs_response', reason: 'product_not_received' }));
    expect(await deliver('charge.dispute.funds_withdrawn', event)).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal.mock.lastCall?.[1].advice).toBeUndefined();
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
  });

  it('stops renewal after a lost dispute, unless Standard already ends (also while unpaid)', async () => {
    const { deliver } = setup();
    stripe.disputes.retrieve.mockResolvedValue(lostDispute());
    const event = { object: 'dispute', id: 'dp_1', charge: 'ch_1' };
    request.mockResolvedValueOnce(reply(billingCustomer({ past_due: true }))).mockResolvedValueOnce(reply({ customer_id: org }));
    expect(await deliver('charge.dispute.closed', event)).toEqual({ ok: true, retry: false });
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'billing.update']);
    // sent again after a try that set it to end but timed out: close what that try asked
    const { plans, customers } = setup();
    const again = new (await import('./reversals')).AutumnReversals(plans as never, { find: async () => ({ state: 'ready' }) } as never, customers as never, {} as never);
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer({ past_due: true, canceled_at: now })));
    const { body, signature } = signed('charge.dispute.closed', event);
    expect(await again.receive(body, signature)).toEqual({ ok: true, retry: false });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    expect(plans.resolveReview).toHaveBeenCalledWith('autumn', org, 'renewal-not-stopped', 'dp_1', 'cancel-failed', 'stopped-on-retry');
    expect(customers.sync).toHaveBeenCalledWith(org);
  });

  it('stops the renewal once when a dispute’s two notices arrive together, and asks nobody', async () => {
    const { deliver, plans } = setup();
    let ending = false;
    let running = false;
    request.mockImplementation(async (url: string) => {
      if (!String(url).endsWith('billing.update')) return reply(billingCustomer(ending ? { canceled_at: Date.now() } : {}));
      // Autumn refuses a second change while one is running
      if (running) return reply({}, 409);
      running = true;
      await new Promise((resolve) => setImmediate(resolve));
      running = false;
      ending = true;
      return reply({ customer_id: org });
    });
    stripe.disputes.retrieve.mockResolvedValue(lostDispute({ status: 'needs_response' }));
    const dispute = { object: 'dispute', id: 'dp_1', charge: 'ch_1' };
    expect(await Promise.all([
      deliver('charge.dispute.created', dispute), deliver('charge.dispute.funds_withdrawn', dispute),
    ])).toEqual([{ ok: true, retry: false }, { ok: true, retry: false }]);
    expect(calls().filter((c) => c.method === 'billing.update')).toHaveLength(1);
    expect(plans.noteReview).not.toHaveBeenCalled();
  });

  it('leaves a later period alone when the money was for an earlier one, and asks a person', async () => {
    const { deliver, plans } = setup();
    stripe.invoices.retrieve.mockResolvedValueOnce(stripeInvoice(periodEnd - 30 * day));
    request.mockResolvedValueOnce(reply(billingCustomer()));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'earlier-period' }), 'evt_1');
    // still in its trial: no payment of this period to take back
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer({ trial_ends_at: periodEnd })));
    stripe.invoices.retrieve.mockResolvedValueOnce(stripeInvoice());
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(calls().map((c) => c.method)).toEqual(['customers.get']);
    // no period on the invoice
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer()));
    stripe.invoices.retrieve.mockResolvedValueOnce({ id: 'in_1', lines: { data: [] } });
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ reason: 'period-unknown' }), 'evt_1');
    // or no period on the plan
    request.mockResolvedValueOnce(reply(billingCustomer({ current_period_end: null })));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', expect.objectContaining({ reason: 'period-unknown' }), 'evt_1');
    expect(calls().map((c) => c.method)).toEqual(['customers.get', 'customers.get']);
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
    expect(plans.resolveReview).not.toHaveBeenCalled();
    // Autumn can't be read at all
    request.mockReset().mockResolvedValueOnce(reply({}, 500));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    // a database failure asks Stripe again too, never throws
    plans.noteAutumnReversal.mockRejectedValueOnce(new Error('database away'));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    request.mockReset().mockResolvedValueOnce(reply(billingCustomer({}, [])));
    plans.noteReview.mockRejectedValueOnce(new Error('database away'));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
  });

  it('logs a charge of a deleted Stripe customer for a person, and ignores ones that aren’t ours', async () => {
    const { deliver, plans, repository, reversals } = setup();
    const logged = vi.spyOn((reversals as unknown as { logger: { error: () => void } }).logger, 'error').mockImplementation(() => undefined);
    stripe.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', deleted: true });
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('Billing review needed'));
    stripe.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', livemode: false, metadata: {} });
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    repository.find.mockResolvedValueOnce(null);
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(await deliver('invoice.paid', { object: 'invoice', id: 'in_1' })).toEqual({ ok: true, retry: false });
    // a live event while Autumn is on its test side
    expect(await deliver('charge.refunded', charge(), true)).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('works on the live side when both keys are live', async () => {
    vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_live_fake');
    vi.stubEnv('OURS_AUTUMN_ALLOW_LIVE', 'true');
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_live_fake');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
    const { deliver, plans } = setup();
    stripe.charges.retrieve.mockResolvedValueOnce(charge({ livemode: true, amount_refunded: 500, refunded: false }));
    stripe.customers.retrieve.mockResolvedValueOnce({ id: 'cus_1', livemode: true, metadata: { autumn_id: org } });
    stripe.invoicePayments.list.mockResolvedValueOnce({ has_more: false, data: [{ invoice: 'in_1', livemode: true }] });
    expect(await deliver('charge.refunded', charge(), true)).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).toHaveBeenCalledWith('autumn', expect.objectContaining({ kind: 'partial-refund' }), 'evt_1');
    // a test event on the live side is ignored
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: true, retry: false });
    expect(plans.noteAutumnReversal).toHaveBeenCalledTimes(1);
  });

  it('refuses unsigned events, and asks again later when it isn’t set up or keys don’t match', async () => {
    const { deliver, reversals, plans } = setup();
    expect(await reversals.receive(Buffer.from('{}'), 't=1,v1=bad')).toEqual({ ok: false, retry: false });
    stripe.charges.retrieve.mockRejectedValueOnce(new Error('Stripe away'));
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    const { body, signature } = signed('charge.refunded', charge());
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', '');
    expect(await reversals.receive(body, signature)).toEqual({ ok: false, retry: true });
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', secret);
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'sk_live_fake');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: true });
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(await deliver('charge.refunded', charge())).toEqual({ ok: false, retry: false });
    expect(plans.noteAutumnReversal).not.toHaveBeenCalled();
  });
});

describe('PlanRepository.recordAutumnReversal', () => {
  function setupRepository(created = 1, moved = 0) {
    const reviews = {
      findFirst: vi.fn().mockResolvedValue(null as { amount: number } | null),
      createMany: vi.fn().mockResolvedValue({ count: created }),
      updateMany: vi.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: moved }).mockResolvedValue({ count: 1 }),
    };
    const customers = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    const tx = { organization: { count: vi.fn().mockResolvedValue(1) }, oursAutumnCustomer: customers, oursBillingReview: reviews };
    const model = { $transaction: vi.fn((work: (t: typeof tx) => unknown) => work(tx)) };
    const repository = new PlanRepository({} as never, {} as never, {} as never, { model } as never);
    return { repository, reviews, customers, tx };
  }
  const note = { orgId: org, externalId: 'cus_1', kind: 'dispute', reference: 'dp_1', reason: 'lost', amount: 2900, currency: 'gbp' } as const;

  it('never stores the email advice', async () => {
    const { repository, reviews } = setupRepository();
    await repository.recordAutumnReversal('autumn', { ...note, advice: 'end-access-today' }, 'evt_5');
    expect(reviews.createMany.mock.calls[0][0].data[0]).not.toHaveProperty('advice');
  });

  it('keeps an entry once and brings it up to date as the dispute moves on', async () => {
    const { repository, reviews } = setupRepository(0, 1);
    const open = { ...note, reason: 'needs_response' };
    expect(await repository.recordAutumnReversal('autumn', open, 'evt_2')).toEqual({ added: false, moved: true, more: 0 });
    expect(reviews.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    const about = { organizationId: org, paymentProvider: 'autumn', externalId: 'cus_1' };
    expect(reviews.updateMany).toHaveBeenNthCalledWith(1, {
      where: { ...about, kind: 'dispute', reference: 'dp_1', resolvedAt: null, NOT: { amount: 2900 } }, data: { amount: 2900 },
    });
    expect(reviews.updateMany).toHaveBeenNthCalledWith(2, {
      where: { ...about, kind: 'dispute', reference: 'dp_1', resolvedAt: null, NOT: { reason: 'needs_response' } },
      data: { reason: 'needs_response' },
    });
  });

  // OURS (2026-12-28): [what we knew of, what Stripe says now, new entry, changed entry, how much more]
  it.each([[null, 1000, 1, 0, 1000], [1000, 1500, 0, 1, 500], [1500, 1500, 0, 0, 0], [2000, 1000, 0, 1, 0], [2900, 1000, 1, 0, 0]])(
    'says how much more went back: from %s to %s', async (known, amount, created, changed, more) => {
      const { repository, reviews } = setupRepository(created);
      reviews.findFirst.mockResolvedValue(known && { amount: known } as never);
      reviews.updateMany.mockReset().mockResolvedValueOnce({ count: changed }).mockResolvedValue({ count: 0 });
      expect(await repository.recordAutumnReversal('autumn', { ...note, kind: 'partial-refund', reference: 'ch_1', reason: 'partial-refund', amount })).toMatchObject({ more });
      // a whole refund of the same payment counts too: then less now means one has failed
      expect(reviews.findFirst.mock.lastCall?.[0].where).toMatchObject({ reference: 'ch_1', kind: { in: ['refund', 'partial-refund'] } });
    });

  // OURS (2026-12-30): an entry a person has closed still says what went back so far
  it('keeps a refund’s amount up to date once its entry is closed, and leaves it closed', async () => {
    const { repository, reviews } = setupRepository(0);
    await repository.recordAutumnReversal('autumn', { ...note, kind: 'partial-refund', reference: 'ch_1', reason: 'partial-refund', amount: 1500 });
    const [{ where, data }] = reviews.updateMany.mock.calls[0];
    expect(where).not.toHaveProperty('resolvedAt');
    expect(data).toEqual({ amount: 1500 });
  });

  // OURS (2026-12-30)
  it('goes by the latest total once a whole refund has failed, on both entries for the payment', async () => {
    const { repository, reviews } = setupRepository();
    // [kind, total]: part, whole, the whole one failed, part again, the same again, whole again
    const rows = new Map<string, number>();
    const more: number[] = [];
    for (const [kind, amount] of [['partial-refund', 1000], ['refund', 2900], ['partial-refund', 1000], ['partial-refund', 1500], ['partial-refund', 1500], ['refund', 2900]] as const) {
      const known = Math.max(...rows.values());
      reviews.findFirst.mockResolvedValue(rows.size ? { amount: known } : null);
      reviews.createMany.mockResolvedValue({ count: rows.has(kind) ? 0 : 1 });
      reviews.updateMany.mockReset().mockImplementation(async ({ where, data }: { where: { kind: unknown; amount?: { gt: number } }; data: { amount?: number } }) => {
        const hit = [...rows].filter(([k, v]) => (typeof where.kind === 'string' ? k === where.kind : true) && data.amount != null && (where.amount ? v > where.amount.gt : v !== data.amount));
        hit.forEach(([k]) => rows.set(k, data.amount!));
        return { count: hit.length };
      });
      if (!rows.has(kind)) rows.set(kind, amount);
      more.push((await repository.recordAutumnReversal('autumn', { ...note, kind, reference: 'ch_1', reason: kind, amount })).more);
    }
    expect(more).toEqual([1000, 1900, 0, 500, 0, 1400]);
    // and a whole refund that failed no longer counts as money back (closeRefunded)
    await repository.recordAutumnReversal('autumn', { ...note, kind: 'partial-refund', reference: 'ch_1', reason: 'partial-refund', amount: 1000 });
    expect(rows).toEqual(new Map([['partial-refund', 1000], ['refund', 1000]]));
    // only this payment's
    expect(reviews.updateMany).toHaveBeenCalledWith({
      where: { organizationId: org, paymentProvider: 'autumn', externalId: 'cus_1', reference: 'ch_1', kind: { in: ['refund', 'partial-refund'] }, amount: { gt: 1000 } },
      data: { amount: 1000 },
    });
  });

  // OURS (2026-12-30)
  it('waits its turn before it reads what we knew of', async () => {
    const { repository, reviews, customers } = setupRepository();
    await repository.recordAutumnReversal('autumn', { ...note, kind: 'partial-refund', reference: 'ch_1', reason: 'partial-refund', amount: 1000 });
    expect(customers.updateMany).toHaveBeenCalledWith({ where: { organizationId: org }, data: { updatedAt: expect.any(Date) } });
    expect(customers.updateMany.mock.invocationCallOrder[0]).toBeLessThan(reviews.findFirst.mock.invocationCallOrder[0]);
  });

  it('says how much more a whole refund is than the part that had gone back', async () => {
    const { repository, reviews } = setupRepository(1);
    reviews.findFirst.mockResolvedValue({ amount: 1000 });
    expect(await repository.recordAutumnReversal('autumn', { ...note, kind: 'refund', reference: 'ch_1', reason: 'full-refund' })).toMatchObject({ more: 1900 });
  });

  it('opens a closed dispute entry again when the dispute is lost', async () => {
    const { repository, reviews } = setupRepository(0);
    // amount unchanged, the closed entry opened again, nothing open to move
    reviews.updateMany.mockReset().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    expect(await repository.recordAutumnReversal('autumn', note, 'evt_4')).toEqual({ added: false, moved: true, more: 0 });
    expect(reviews.updateMany).toHaveBeenCalledTimes(3);
    expect(reviews.updateMany).toHaveBeenNthCalledWith(2, {
      where: { organizationId: org, paymentProvider: 'autumn', externalId: 'cus_1', kind: 'dispute', reference: 'dp_1', NOT: { reason: 'lost' } },
      data: { reason: 'lost', resolvedAt: null, resolution: null },
    });
  });

  it('closes the open dispute entry when the dispute is won, and records nothing for an unknown workspace', async () => {
    const { repository, reviews, tx } = setupRepository();
    const when = new Date(now);
    expect(await repository.recordAutumnReversal('autumn', { ...note, kind: 'dispute-won', reason: 'won' }, 'evt_3', when))
      .toEqual({ added: true, moved: false, more: 0 });
    expect(reviews.updateMany).toHaveBeenLastCalledWith({
      where: { organizationId: org, paymentProvider: 'autumn', externalId: 'cus_1', kind: 'dispute', reference: 'dp_1', resolvedAt: null },
      data: { resolvedAt: when, resolution: 'dispute-won' },
    });
    tx.organization.count.mockResolvedValueOnce(0);
    reviews.createMany.mockClear();
    expect(await repository.recordAutumnReversal('autumn', note)).toEqual({ added: false, moved: false, more: 0 });
    expect(reviews.createMany).not.toHaveBeenCalled();
  });
});

describe('PlanService.noteAutumnReversal', () => {
  const setupService = (result: { added: boolean; moved: boolean; more?: number } = { added: true, moved: false }) => {
    const repo = { recordAutumnReversal: vi.fn(async () => result) };
    const email = { sendEmail: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ workflowId: 'wf_fixture' })) };
    return { repo, email, plans: new PlanService(repo as never, {} as never, email as never) };
  };
  const dispute = { orgId: org, externalId: 'cus_1', kind: 'dispute', reference: 'dp_1', reason: 'needs_response', amount: 2900, currency: 'gbp' } as const;

  it('emails new entries and moved ones, with the advice for fraud and inquiries', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.test');
    const fraud = setupService();
    await fraud.plans.noteAutumnReversal('autumn', { ...dispute, advice: 'end-access-today' }, 'evt_1');
    expect(fraud.repo.recordAutumnReversal).toHaveBeenCalledWith('autumn', expect.objectContaining({ reference: 'dp_1' }), 'evt_1');
    expect(fraud.email.sendEmail.mock.calls[0][2]).toContain('End this workspace’s access today');
    const inquiry = setupService({ added: false, moved: true });
    await inquiry.plans.noteAutumnReversal('autumn', { ...dispute, kind: 'dispute-inquiry', advice: 'head-off-dispute' });
    expect(inquiry.email.sendEmail.mock.calls[0][2]).toContain('refunding the payment in full, can stop it becoming one');
    const plain = setupService();
    await plain.plans.noteAutumnReversal('autumn', dispute);
    expect(plain.email.sendEmail.mock.calls[0][2]).not.toContain('<strong>');
    const repeat = setupService({ added: false, moved: false, more: 0 });
    expect(await repeat.plans.noteAutumnReversal('autumn', dispute)).toBe(0);
    expect(repeat.email.sendEmail).not.toHaveBeenCalled();
    // a second partial refund: support has its entry, and the owner is told
    const more = setupService({ added: false, moved: false, more: 500 });
    expect(await more.plans.noteAutumnReversal('autumn', { ...dispute, kind: 'partial-refund' })).toBe(500);
    expect(more.email.sendEmail).not.toHaveBeenCalled();
  });
});

// OURS (2026-12-23): a refund a person hasn't sent a week after it was asked for
describe('late refunds', () => {
  const asked = (id: string, createdAt = new Date(now - 8 * 86_400_000)) => ({
    organizationId: id, externalId: id, kind: 'refund-asked', reference: `asked_${id}`, reason: 'within-14-days',
    invoiceId: 'in_1', amount: 2900, currency: 'gbp', createdAt,
  });
  const setupReviews = (open: unknown[], since: unknown[]) => {
    const oursBillingReview = { findMany: vi.fn().mockResolvedValueOnce(open).mockResolvedValueOnce(since) };
    const model = { $transaction: vi.fn((work: (t: unknown) => unknown) => work({ oursBillingReview })) };
    return { oursBillingReview, repository: new PlanRepository({} as never, {} as never, {} as never, { model } as never) };
  };

  it('leaves out one refunded in full since, or reminded already, but not one with an older refund', async () => {
    const before = new Date(now - 7 * 86_400_000);
    const since = [
      { organizationId: 'refunded', kind: 'refund', reference: 'ch_1', createdAt: new Date(now) },
      { organizationId: 'reminded', kind: 'refund-late', reference: 'asked_reminded', createdAt: new Date(now) },
      { organizationId: 'again', kind: 'refund', reference: 'ch_0', createdAt: new Date(now - 90 * 86_400_000) },
      { organizationId: 'same', kind: 'refund', reference: 'ch_2', createdAt: new Date(now), invoiceId: 'in_1' },
      { organizationId: 'other', kind: 'refund', reference: 'ch_3', createdAt: new Date(now), invoiceId: 'in_0' },
      // part of the payment, and only part of it was asked for
      { organizationId: 'part', kind: 'partial-refund', reference: 'ch_4', createdAt: new Date(now), invoiceId: 'in_1', amount: 2900 },
      { organizationId: 'less', kind: 'partial-refund', reference: 'ch_5', createdAt: new Date(now), invoiceId: 'in_1', amount: 2000 },
      { organizationId: 'before', kind: 'partial-refund', reference: 'ch_6', createdAt: new Date(now - 90 * 86_400_000), invoiceId: 'in_1', amount: 2900 },
    ];
    const { repository, oursBillingReview } = setupReviews(['refunded', 'reminded', 'again', 'same', 'other', 'part', 'less', 'before', 'late'].map((id) => asked(id)), since);
    expect((await repository.lateRefunds('autumn', before)).map((r) => r.organizationId)).toEqual(['again', 'other', 'less', 'before', 'late']);
    expect(oursBillingReview.findMany.mock.calls[0][0].where).toEqual({
      paymentProvider: 'autumn', kind: 'refund-asked', resolvedAt: null, createdAt: { lte: before },
    });
    expect(oursBillingReview.findMany.mock.calls[1][0].where).toEqual({
      paymentProvider: 'autumn', kind: { in: ['refund', 'partial-refund', 'refund-late'] },
      organizationId: { in: ['refunded', 'reminded', 'again', 'same', 'other', 'part', 'less', 'before', 'late'] },
    });
    const none = setupReviews([], []);
    expect(await none.repository.lateRefunds('autumn', before)).toEqual([]);
    expect(none.oursBillingReview.findMany).toHaveBeenCalledTimes(1);
  });

  // OURS (2026-12-27)
  it('closes a refund they asked for once it was sent and they have a later plan, and leaves the rest to a person', async () => {
    const sent = (id: string, over: object = {}) => ({
      id: `r_${id}`, organizationId: id, kind: 'refund', reference: `ch_${id}`, createdAt: new Date(now), invoiceId: 'in_1', amount: 2900, ...over,
    });
    const later = new Date(now), first = new Date(now - 9 * 86_400_000);
    // the business, when the plan it has now started, what else is noted, and what is closed
    const cases: [string, Date | null, object[], string[]][] = [
      ['bought-again', later, [sent('bought-again')], ['a_bought-again', 'r_bought-again']],
      ['reminded', later, [sent('reminded'), sent('reminded', { id: 'l', kind: 'refund-late', reference: 'asked_reminded', invoiceId: null })], ['a_reminded', 'r_reminded', 'l']],
      ['part-of-a-year', later, [sent('part-of-a-year', { kind: 'partial-refund' })], ['a_part-of-a-year', 'r_part-of-a-year']],
      // two payments asked back, one sent so far (the second request is added below)
      ['two', later, [sent('two'), sent('two', { id: 'l2', kind: 'refund-late', reference: 'asked_two_2', invoiceId: null })], ['a_two', 'r_two']],
      ['still-running', first, [sent('still-running')], []],
      // no plan, or none listed for a moment: the old one may still have to be ended
      ['no-plan', null, [sent('no-plan')], []],
      ['not-sent', later, [], []],
      ['too-little', later, [sent('too-little', { kind: 'partial-refund', amount: 1000 })], []],
      ['another-payment', later, [sent('another-payment', { invoiceId: 'in_0' })], []],
      ['before-they-asked', later, [sent('before-they-asked', { createdAt: new Date(now - 90 * 86_400_000) })], []],
      ['disputed', later, [sent('disputed'), sent('disputed', { id: 'd', kind: 'dispute', invoiceId: 'in_0' })], []],
    ];
    const requests = [...cases.map(([id]) => ({ ...asked(id), id: `a_${id}` })), { ...asked('two'), id: 'a_two_2', reference: 'asked_two_2', invoiceId: 'in_2' }];
    const run = async (left: typeof cases) => {
      const oursBillingReview = {
        findMany: vi.fn(async ({ where }: { where: { kind: unknown } }): Promise<object[]> => (where.kind === 'refund-asked'
          ? requests.filter((r) => left.some(([id]) => id === r.organizationId)) : left.flatMap(([, , entries]) => entries))),
        updateMany: vi.fn().mockResolvedValue({ count: 9 }),
      };
      const oursAutumnCustomer = { findMany: vi.fn().mockResolvedValue(left.flatMap(([organizationId, planStartedAt]) => (planStartedAt ? [{ organizationId, planStartedAt }] : []))) };
      const model = { $transaction: vi.fn((work: (t: unknown) => unknown) => work({ oursBillingReview, oursAutumnCustomer })) };
      const closed = await new PlanRepository({} as never, {} as never, {} as never, { model } as never).closeRefunded('autumn', later);
      return { closed, oursBillingReview, oursAutumnCustomer };
    };
    const { closed, oursBillingReview, oursAutumnCustomer } = await run(cases);
    expect(closed).toBe(9);
    expect(oursBillingReview.updateMany.mock.calls).toEqual([[{
      where: { id: { in: cases.flatMap(([, , , ids]) => ids) }, resolvedAt: null }, data: { resolvedAt: later, resolution: 'refunded' },
    }]]);
    // only what is still open is read, or says it went back, and only for those with a later plan
    const all = cases.map(([id]) => id);
    expect(oursBillingReview.findMany.mock.calls.map(([{ where }]) => where)).toEqual([
      { paymentProvider: 'autumn', kind: 'refund-asked', resolvedAt: null, invoiceId: { not: null }, amount: { gt: 0 } },
      {
        paymentProvider: 'autumn', OR: [{ kind: { in: ['refund', 'partial-refund'] } }, { kind: { in: ['refund-late', 'dispute'] }, resolvedAt: null }],
        organizationId: { in: all.filter((id) => !['still-running', 'no-plan'].includes(id)) },
      },
    ]);
    expect(oursAutumnCustomer.findMany.mock.calls[0][0].where).toEqual({
      organizationId: { in: all }, status: { not: 'none' }, refundAskedAt: null,
    });
    // none finished, none with a later plan, and nothing asked for at all
    for (const [left, reads] of [[cases.filter(([, , , ids]) => !ids.length), 2], [cases.filter(([id]) => id === 'still-running'), 1], [[], 1]] as const) {
      const none = await run([...left]);
      expect(none.closed).toBe(0);
      expect(none.oursBillingReview.findMany).toHaveBeenCalledTimes(reads);
      expect(none.oursBillingReview.updateMany).not.toHaveBeenCalled();
    }
  });

  it('emails support once about Standard twice, with the steps, and doesn’t say nothing more happens', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const repo = { noteBillingReview: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false) };
    const emails = { sendEmail: vi.fn().mockResolvedValue(true) };
    const service = new PlanService(repo as never, {} as never, emails as never);
    vi.spyOn((service as unknown as { _logger: { error: () => void } })._logger, 'error').mockImplementation(() => undefined);
    const note = { orgId: org, externalId: org, kind: 'two-plans', reference: `two_${org}_1`, reason: 'standard-twice', advice: 'two-plans' } as const;
    await service.noteReview('autumn', note);
    await service.noteReview('autumn', note);
    expect(emails.sendEmail).toHaveBeenCalledTimes(1);
    const html = emails.sendEmail.mock.calls[0][2];
    expect(html).toContain('“Two plans on one customer”');
    expect(html).not.toContain('Nothing more happens');
    repo.noteBillingReview.mockResolvedValueOnce(true);
    await service.noteReview('autumn', { ...note, kind: 'closed-account', reference: `closed_${org}_1`, reason: 'paid-after-closing', advice: 'closed-account' });
    const closed = emails.sendEmail.mock.calls[1][2];
    expect(closed).toContain('end the plan (Immediately, No refund), then refund in full');
    expect(closed).toContain('“A plan on a deleted account”');
    expect(closed).not.toContain('Nothing more happens');
  });

  it('emails support once for each, with what to do', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const repo = { lateRefunds: vi.fn().mockResolvedValue([asked('late')]), noteBillingReview: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false) };
    const emails = { sendEmail: vi.fn().mockResolvedValue(true) };
    const service = new PlanService(repo as never, {} as never, emails as never);
    vi.spyOn((service as unknown as { _logger: { error: () => void } })._logger, 'error').mockImplementation(() => undefined);
    await service.remindLateRefunds('autumn', new Date(now));
    await service.remindLateRefunds('autumn', new Date(now));
    expect(repo.noteBillingReview).toHaveBeenCalledWith('autumn', expect.objectContaining({ kind: 'refund-late', reference: 'asked_late', orgId: 'late' }), undefined);
    expect(emails.sendEmail).toHaveBeenCalledTimes(1);
    expect(emails.sendEmail.mock.calls[0].slice(0, 2)).toEqual(['billing@example.invalid', 'Billing review needed: refund-late']);
    expect(emails.sendEmail.mock.calls[0][2]).toContain('no record of it being sent');
  });
});
