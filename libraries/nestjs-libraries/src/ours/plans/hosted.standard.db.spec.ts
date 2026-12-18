// OURS (2026-12-18): hosted Standard sales on a real PostgreSQL, through the
// real PlanService and PlanRepository: one payment page per business,
// invoices that aren't the plain shape, refunds, disputes and unpaid
// renewals. Stripe is faked on the shared client and the network is closed,
// so no request leaves the test. Every key, id and address is fictional.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import https from 'node:https';
import Stripe from 'stripe';
import { Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PlanRepository, UNOPENED_CHECKOUT_MS } from './plan.repository';
import { PlanService } from './plan.service';
import { stripeClient } from './plan.stripe';
import { monthlyPrice, paidSubscription } from './plan.stripe.fixture';
import { checkoutPlans, standardMode } from './plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const WEBHOOK_SECRET = 'whsec_hosted_standard_db';
const OK = { ok: true, retry: false };
const plan = SCHEDULER_STANDARD;
const seconds = (date: Date | number) => Math.floor(+date / 1000);

describe.skipIf(!onThisMachine(url))('hosted Standard on PostgreSQL', () => {
  let db: PrismaClient;
  let plans: PlanService;
  let repo: PlanRepository;
  let errorLog: ReturnType<typeof vi.spyOn>;
  const orgs: string[] = [];

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    const model = { model: db } as never;
    const transaction = {
      model: {
        $transaction: (run: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) =>
          db.$transaction(run, { maxWait: 30_000, timeout: 30_000, ...options }),
      },
    } as never;
    repo = new PlanRepository(model, model, model, transaction);
    plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never);
  });

  // The hosted deployment as it would be with live sales switched on.
  const hosted = () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('OURS_HOSTED_TRIAL_GUARD', 'true');
    vi.stubEnv('FRONTEND_URL', 'https://app.example.invalid');
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'rk_live_fictional');
    vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
    vi.stubEnv('OURS_STRIPE_WEBHOOK_SECRET', WEBHOOK_SECRET);
    vi.stubEnv('OURS_STANDARD_LIVE_SALES', 'true');
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'live');
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', undefined);
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    // nothing reaches Stripe, even through a call this file forgot to fake
    vi.spyOn(https, 'request').mockImplementation(() => {
      throw new Error('No network in tests');
    });
    hosted();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    if (!db) return;
    const where = { organizationId: { in: orgs } };
    await db.oursBillingReview.deleteMany({ where });
    await db.oursUsageCounter.deleteMany({ where });
    await db.oursCheckoutReservation.deleteMany({ where });
    await db.oursBillingSubscription.deleteMany({ where });
    await db.oursPlanSubscription.deleteMany({ where });
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.$disconnect();
  });

  const signed = (type: string, object: object) => {
    const payload = JSON.stringify({
      id: 'evt_' + randomUUID().replace(/-/g, ''), object: 'event', created: seconds(Date.now()), livemode: true, type,
      data: { object },
    });
    return () => plans.paymentWebhook('stripe', Buffer.from(payload),
      stripeClient().webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }));
  };

  // One pilot business, its Stripe customer and what Stripe would answer.
  const business = async () => {
    const org = randomUUID();
    orgs.push(org);
    const id = 'sub_' + randomUUID().replace(/-/g, '');
    const customer = 'cus_1';
    const metadata = { organizationId: org, plan: plan.key, standardCustomer: customer };
    const owner = { id: customer, object: 'customer', metadata: { organizationId: org }, livemode: true };
    const price = { ...monthlyPrice(plan, 'usd'), livemode: true };
    const paid = paidSubscription({ id, metadata, livemode: true }, plan, 'usd');
    const invoice = paid.latest_invoice as Stripe.Invoice;
    const item = paid.items.data[0];
    // an invoice id of its own, as Stripe's are
    invoice.id = invoice.lines.data[0].invoice = invoice.payments!.data[0].invoice = 'in_' + randomUUID().replace(/-/g, '');
    for (const part of [item.price, invoice, invoice.lines.data[0], invoice.payments!.data[0]]) part.livemode = true;
    await db.organization.create({ data: { id: org, name: 'Hosted Standard fixture' }, select: { id: true } });
    await db.oursUsageCounter.createMany({
      data: ['publicTrialSignups', 'schedulerTrialSignups'].map((metric) =>
        ({ organizationId: org, metric, period: 'lifetime', used: 1 })),
    });

    const client = stripeClient();
    const pages: Stripe.Checkout.Session[] = [];
    vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [price] } as never);
    vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [owner], has_more: false } as never);
    vi.spyOn(client.customers, 'retrieve').mockResolvedValue(owner as never);
    vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const read = vi.spyOn(client.subscriptions, 'retrieve').mockResolvedValue(paid as never);
    const make = (params: Stripe.Checkout.SessionCreateParams) => {
      const pageId = 'cs_live_' + randomUUID().replace(/-/g, '');
      const page = {
        id: pageId, object: 'checkout.session', mode: 'subscription', livemode: true, customer, status: 'open',
        client_reference_id: org, metadata: params.metadata, url: 'https://checkout.fixture.invalid/' + pageId,
        expires_at: seconds(Date.now()) + 86400, subscription: null,
      } as unknown as Stripe.Checkout.Session;
      pages.unshift(page);
      return page;
    };
    const create = vi.spyOn(client.checkout.sessions, 'create').mockImplementation((async (
      params: Stripe.Checkout.SessionCreateParams
    ) => make(params)) as never);
    const list = vi.spyOn(client.checkout.sessions, 'list')
      .mockImplementation((async () => ({ data: pages, has_more: false })) as never);

    // money going back: the charge behind the paid invoice
    const charge = {
      id: 'ch_' + randomUUID().replace(/-/g, ''), object: 'charge', livemode: true, customer, currency: 'usd',
      payment_intent: 'pi_' + plan.key, amount: 2900, amount_refunded: 0, refunded: false,
    };
    const dispute = { id: 'dp_' + randomUUID().replace(/-/g, ''), object: 'dispute', livemode: true,
      charge: charge.id, amount: 2900, status: 'needs_response' };
    vi.spyOn(client.charges, 'retrieve').mockImplementation((async () => ({ ...charge })) as never);
    vi.spyOn(client.disputes, 'retrieve').mockImplementation((async () => ({ ...dispute })) as never);
    vi.spyOn(client.invoicePayments, 'list').mockImplementation((async () => ({
      data: [{ invoice: invoice.id, livemode: true, status: 'paid' }], has_more: false,
    })) as never);
    vi.spyOn(client.invoices, 'retrieve').mockImplementation((async () => invoice) as never);

    const buy = () => plans.changePlan(org, plan.key, true, 'owner@example.invalid');
    const overview = () => plans.overview(org, true);
    const status = async (now?: Date) => (await plans.current(org, now)).status;
    // Stripe's signed completion of the newest page, already paid
    const complete = () => signed('checkout.session.completed', {
      ...pages[0], status: 'complete', subscription: id, payment_status: 'paid', url: null,
    })();
    const payment = (over: object = {}) => signed('invoice.paid', {
      object: 'invoice', id: invoice.id, subscription: id, customer, livemode: true,
      billing_reason: invoice.billing_reason, ...over,
    })();
    const refund = () => signed('charge.refunded', { object: 'charge', id: charge.id, livemode: true })();
    const disputed = (type = 'charge.dispute.created') =>
      signed(type, { object: 'dispute', id: dispute.id, charge: charge.id, livemode: true })();
    const reviews = () => db.oursBillingReview.findMany({
      where: { organizationId: org }, orderBy: { createdAt: 'asc' },
      select: { kind: true, reason: true, reference: true, amount: true, reversesAccess: true, resolution: true, invoiceId: true },
    });
    const records = () => db.oursCheckoutReservation.findMany({
      where: { organizationId: org }, orderBy: { createdAt: 'asc' },
      select: { id: true, sessionDigest: true, outcome: true, settledAt: true, externalId: true },
    });
    const row = () => db.oursPlanSubscription.findUnique({ where: { organizationId: org } });
    const activate = async () => {
      await buy();
      expect(await complete()).toEqual(OK);
      expect(await status()).toBe('active');
    };
    return { org, id, customer, metadata, owner, price, paid, invoice, item, client, pages, read, create, list, make,
      charge, dispute, buy, overview, status, complete, payment, refund, disputed, reviews, records, row, activate };
  };

  it('sells Standard only while the switch is on, and never the placeholder plans', async () => {
    const { org, buy, create, overview, refund, client } = await business();
    expect(standardMode()).toBe(true);
    expect(checkoutPlans()).toEqual([plan]);
    await expect(plans.changePlan(org, 'starter', true)).rejects.toMatchObject({ status: 400 });

    // as production is today: no switch, sales closed
    vi.stubEnv('OURS_STANDARD_LIVE_SALES', undefined);
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expect(standardMode()).toBe(false);
    expect(checkoutPlans()).toEqual([]);
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(await overview()).toMatchObject({ plans: [], billing: { canChange: false, trialOnly: true } });
    // even with sales no longer closed by OURS_TRIAL_ONLY, nothing is for sale
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    for (const key of ['starter', 'growth', 'pro', plan.key]) {
      await expect(plans.changePlan(org, key, true)).rejects.toMatchObject({ status: expect.any(Number) });
    }
    expect((await overview()).plans).toEqual([]);
    // and a refund notice is not read at all
    expect(await refund()).toEqual(OK);
    expect(client.charges.retrieve).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();

    // the switch on, but closed again by the independent stop
    hosted();
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(create).not.toHaveBeenCalled();
  });

  it('opens one payment page, goes back to it instead of opening a second, and starts the plan once', async () => {
    const { buy, create, overview, complete, payment, status, records, price, metadata, org } = await business();
    expect(await overview()).toMatchObject({
      plans: [{ key: plan.key, monthlyPence: 2900 }], billing: { canChange: true, testPayments: false },
    });
    const first = await buy();
    expect(first.redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\/cs_live_/);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'subscription', currency: 'usd', line_items: [{ price: price.id, quantity: 1 }],
      client_reference_id: org, metadata: { ...metadata, reservation: expect.any(String) },
      success_url: 'https://app.example.invalid/plan?checkout=success',
    }));
    expect(first.billing).toMatchObject({ checkoutPending: true, resumePlan: plan.key, canChange: false });
    expect(first.plans).toEqual([]);

    // a second tab, a double click and a later visit all get the same page
    const again = await Promise.all([buy(), buy(), buy()]);
    expect(again.map((a) => a.redirect)).toEqual([first.redirect, first.redirect, first.redirect]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(await records()).toHaveLength(1);

    expect(await complete()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await overview()).toMatchObject({
      plan: { key: plan.key, status: 'active' }, plans: [], billing: { canManage: true, checkoutPending: false },
    });
    expect((await overview()).billing).not.toHaveProperty('resumePlan');
    expect(await records()).toMatchObject([{ outcome: 'completed' }]);
    await expect(buy()).rejects.toMatchObject({ status: 403 });
    expect(await status()).toBe('active');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('gives two requests at the same instant one page between them', async () => {
    const { buy, create, records } = await business();
    const both = await Promise.allSettled([buy(), buy()]);
    const opened = both.filter((r) => r.status === 'fulfilled');
    expect(opened.length).toBeGreaterThanOrEqual(1);
    expect(new Set(opened.map((r) => (r as PromiseFulfilledResult<{ redirect?: string }>).value.redirect)).size).toBe(1);
    for (const r of both) if (r.status === 'rejected') expect(r.reason).toMatchObject({ status: 409 });
    expect(create).toHaveBeenCalledTimes(1);
    expect((await records()).filter((r) => !r.settledAt)).toHaveLength(1);
  });

  it('finds a page whose reply was lost instead of opening another', async () => {
    const { buy, create, make, records } = await business();
    // Stripe made the page, but the reply never arrived
    create.mockImplementationOnce((async (params: Stripe.Checkout.SessionCreateParams) => {
      make(params);
      throw new Error('socket hang up');
    }) as never);
    await expect(buy()).rejects.toMatchObject({ status: 502 });
    expect(await records()).toMatchObject([{ sessionDigest: null, settledAt: null }]);
    const found = await buy();
    expect(found.redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\/cs_live_/);
    expect(create).toHaveBeenCalledTimes(1);
    expect(await records()).toMatchObject([{ sessionDigest: expect.any(String), settledAt: null }]);
  });

  it('gives up a record that never became a page, after an hour', async () => {
    // Stripe refused: no page exists. It blocks for an hour, then lets go.
    const { buy: retry, create: refused, records: left, org: second, pages } = await business();
    refused.mockRejectedValueOnce(new Error('rate limited'));
    await expect(retry()).rejects.toMatchObject({ status: 502 });
    expect(pages).toHaveLength(0);
    await expect(retry()).rejects.toMatchObject({ status: 409 });
    expect(await left()).toMatchObject([{ sessionDigest: null, settledAt: null }]);
    await db.oursCheckoutReservation.updateMany({
      where: { organizationId: second }, data: { createdAt: new Date(Date.now() - UNOPENED_CHECKOUT_MS - 1000) },
    });
    expect((await retry()).redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\//);
    expect(await left()).toMatchObject([{ outcome: 'unopened' }, { outcome: null, settledAt: null }]);
    expect(refused).toHaveBeenCalledTimes(2);
  });

  it('opens a new page once Stripe says the old one ran out, without waiting for its event', async () => {
    const { buy, create, pages, records, list } = await business();
    const first = await buy();
    Object.assign(pages[0], { status: 'expired', url: null });
    const second = await buy();
    expect(second.redirect).not.toBe(first.redirect);
    expect(create).toHaveBeenCalledTimes(2);
    expect(await records()).toMatchObject([{ outcome: 'expired' }, { outcome: null, settledAt: null }]);
    // a list Stripe couldn't finish proves nothing: no new page, nothing settled
    Object.assign(pages[0], { status: 'expired', url: null });
    list.mockRejectedValueOnce(new Error('timeout'));
    await expect(buy()).rejects.toMatchObject({ status: 409 });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a coupon', { amount_due: 1450, amount_paid: 1450 }, [1450]],
    ['credit from the customer’s balance and a card payment', { amount_due: 1900, amount_paid: 1900, starting_balance: -1000 }, [1900]],
    ['two payments', { amount_due: 2900, amount_paid: 2900 }, [900, 2000]],
  ])('starts the plan for an invoice paid with %s', async (_name, totals, payments) => {
    const { buy, complete, status, invoice, reviews } = await business();
    Object.assign(invoice, totals);
    const [template] = invoice.payments!.data;
    invoice.payments!.data = payments.map((amount_paid, n) => ({
      ...template, amount_paid, payment: { type: 'payment_intent', payment_intent: 'pi_part' + n },
    })) as never;
    await buy();
    expect(await complete()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await reviews()).toEqual([]);
  });

  it('starts the next month for a renewal that carries an adjustment line', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, payment, status, invoice, item, row } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    const next = new Date(+through + 30 * 86400_000);
    vi.setSystemTime(+through + 3600_000);
    expect(await status()).toBe('ended');
    const [line] = invoice.lines.data;
    item.current_period_start = line.period.start = seconds(through);
    item.current_period_end = line.period.end = seconds(next);
    invoice.id = line.invoice = invoice.payments!.data[0].invoice = 'in_renewal_' + randomUUID().replace(/-/g, '');
    invoice.billing_reason = 'subscription_cycle';
    const adjustment = {
      ...line, id: 'il_adjustment', amount: 500, period: { start: seconds(through) - 86400, end: seconds(through) },
      parent: { ...line.parent, subscription_item_details: { ...line.parent!.subscription_item_details, proration: true } },
    };
    invoice.lines.data = [adjustment as never, line];
    invoice.amount_due = invoice.amount_paid = invoice.payments!.data[0].amount_paid = 3400;
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next });
  });

  it('keeps an invoice Stripe calls paid but nothing was collected for, and closes the entry once it is really paid', async () => {
    const { buy, complete, payment, status, invoice, reviews, org, id } = await business();
    const collected = invoice.payments!.data;
    Object.assign(invoice, { amount_due: 0, amount_paid: 0 });
    invoice.payments!.data = [];
    await buy();
    expect(await complete()).toEqual(OK);
    expect(await complete()).toEqual(OK);
    expect(await status()).toBe('trial');
    expect(await reviews()).toEqual([{
      kind: 'invoice', reason: 'nothing-charged', reference: invoice.id, invoiceId: invoice.id, amount: 0,
      reversesAccess: false, resolution: null,
    }]);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(`Billing review needed for org=${org} stripe ${id}`));
    expect(errorLog.mock.calls.filter(([line]) => String(line).startsWith('Billing review needed'))).toHaveLength(1);

    Object.assign(invoice, { amount_due: 2900, amount_paid: 2900 });
    invoice.payments!.data = collected;
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await reviews()).toMatchObject([{ kind: 'invoice', resolution: 'paid' }]);
  });

  it('keeps an invoice with a line that isn’t this subscription’s, without giving the plan', async () => {
    const { buy, status, invoice, reviews, pages, id, org } = await business();
    const [line] = invoice.lines.data;
    invoice.lines.data = [line, { ...line, id: 'il_other', amount: 100, parent: { type: 'invoice_item_details' } } as never];
    invoice.amount_due = invoice.amount_paid = invoice.payments!.data[0].amount_paid = 3000;
    vi.useFakeTimers({ toFake: ['Date'] });
    const sentAt = new Date('2030-01-31T13:00:00Z');
    vi.setSystemTime(sentAt);
    await buy();
    // one signed event, delivered again and again as Stripe does
    const delivery = signed('checkout.session.completed', {
      ...pages[0], status: 'complete', subscription: id, payment_status: 'paid', url: null,
    });
    // while the read could still change, Stripe is asked to send it again
    expect(await delivery()).toEqual({ ok: false, retry: true });
    vi.setSystemTime(+sentAt + 86400_000 - 1000);
    expect(await delivery()).toEqual({ ok: false, retry: true });
    expect(await reviews()).toEqual([]);
    // once that has run out it is kept, not dropped
    vi.setSystemTime(+sentAt + 86400_000);
    expect(await delivery()).toEqual(OK);
    expect(await delivery()).toEqual(OK);
    expect(await status(sentAt)).toBe('trial');
    expect(await reviews()).toMatchObject([{ kind: 'invoice', reason: 'unexpected-line', amount: 3000, reversesAccess: false }]);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(`Reconcile pending Standard Stripe payment for org=${org}`));
  });

  it('ends access on a full refund, whichever of the refund and the payment is saved first, and takes the next paid month', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, charge, refund, payment, complete, status, overview, reviews, row, item, invoice, read, paid } = await business();
    await activate();
    const from = new Date(item.current_period_start * 1000);
    const through = new Date(item.current_period_end * 1000);
    const refundedAt = new Date('2030-02-03T09:00:00Z');
    vi.setSystemTime(refundedAt);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await row()).toMatchObject({ plan: plan.key, standardPaidFrom: from, standardPaidThrough: refundedAt });
    expect(await overview()).toMatchObject({ plan: { key: plan.key, status: 'ended' }, plans: [], billing: { canManage: true } });
    await expect(plans.claim((await row())!.organizationId, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    expect(await reviews()).toEqual([{
      kind: 'refund', reason: 'full-refund', reference: charge.id, invoiceId: invoice.id, amount: 2900,
      reversesAccess: true, resolution: null,
    }]);

    // Stripe still shows the subscription active with that invoice paid
    vi.setSystemTime(+refundedAt + 60_000);
    expect(await payment()).toEqual(OK);
    expect(await complete()).toEqual(OK);
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await row()).toMatchObject({ standardPaidThrough: refundedAt });
    expect(await reviews()).toHaveLength(1);
    // and a past_due read changes nothing either
    read.mockResolvedValueOnce({ ...paid, status: 'past_due' } as never);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('ended');

    // the next month, paid and not refunded, gives access again
    const next = new Date(+through + 30 * 86400_000);
    vi.setSystemTime(+through + 3600_000);
    const [line] = invoice.lines.data;
    item.current_period_start = line.period.start = seconds(through);
    item.current_period_end = line.period.end = seconds(next);
    invoice.id = line.invoice = invoice.payments!.data[0].invoice = 'in_next_' + randomUUID().replace(/-/g, '');
    invoice.billing_reason = 'subscription_cycle';
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next });
  });

  it('gives no access for a payment refunded before its confirmation was saved', async () => {
    const { buy, charge, refund, complete, payment, status, reviews, records } = await business();
    await buy();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await refund()).toEqual(OK);
    expect(await reviews()).toMatchObject([{ kind: 'refund', reversesAccess: true }]);
    expect(await complete()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('trial');
    // the page is over all the same, so it doesn't hold the next purchase
    expect(await records()).toMatchObject([{ outcome: 'completed' }]);
  });

  it('keeps access after a partial refund and records the running total', async () => {
    const { activate, charge, refund, status, reviews, row, item } = await business();
    await activate();
    charge.amount_refunded = 1000;
    expect(await refund()).toEqual(OK);
    charge.amount_refunded = 2000;
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidThrough: new Date(item.current_period_end * 1000) });
    expect(await reviews()).toEqual([expect.objectContaining({
      kind: 'partial-refund', reason: 'partial-refund', reference: charge.id, amount: 2000, reversesAccess: false,
    })]);
  });

  it('ends access when a dispute opens, and lets a verified payment restore it once the dispute is won', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, dispute, disputed, payment, status, reviews, row, item } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    const openedAt = new Date('2030-02-05T10:00:00Z');
    vi.setSystemTime(openedAt);
    expect(await disputed()).toEqual(OK);
    expect(await disputed('charge.dispute.funds_withdrawn')).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await row()).toMatchObject({ standardPaidThrough: openedAt });
    expect(await reviews()).toEqual([expect.objectContaining({
      kind: 'dispute', reason: 'needs_response', reference: dispute.id, amount: 2900, reversesAccess: true,
    })]);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('ended');

    // lost: still ended, and the late replay of "created" changes nothing
    dispute.status = 'lost';
    expect(await disputed('charge.dispute.closed')).toEqual(OK);
    expect(await status()).toBe('ended');

    dispute.status = 'won';
    vi.setSystemTime(+openedAt + 86400_000);
    expect(await disputed('charge.dispute.closed')).toEqual(OK);
    expect(await disputed()).toEqual(OK);
    expect(await reviews()).toEqual([
      expect.objectContaining({ kind: 'dispute', reversesAccess: false, resolution: 'dispute-won' }),
      expect.objectContaining({ kind: 'dispute-won', reversesAccess: false }),
    ]);
    expect(await status()).toBe('ended');
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidThrough: through });
  });

  it('only records an inquiry, and ignores money that isn’t a Standard payment of this business', async () => {
    const { activate, dispute, disputed, refund, charge, status, reviews, client, owner, org } = await business();
    await activate();
    dispute.status = 'warning_needs_response';
    expect(await disputed()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await reviews()).toMatchObject([{ kind: 'dispute-inquiry', reversesAccess: false }]);

    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    // a one-off charge with no invoice
    vi.mocked(client.invoicePayments.list).mockResolvedValueOnce({ data: [], has_more: false } as never);
    expect(await refund()).toEqual(OK);
    // a customer tagged for another business
    vi.mocked(client.customers.retrieve).mockResolvedValueOnce({ ...owner, metadata: { organizationId: 'elsewhere' } } as never);
    expect(await refund()).toEqual(OK);
    // the subscription already on record for another business
    const other = randomUUID();
    orgs.push(other);
    await db.oursBillingSubscription.updateMany({ where: { organizationId: org }, data: { organizationId: other } });
    expect(await refund()).toEqual(OK);
    await db.oursBillingSubscription.updateMany({ where: { organizationId: other }, data: { organizationId: org } });
    expect(await status()).toBe('active');
    expect(await reviews()).toHaveLength(1);
    // Stripe failing mid-read asks for the event again instead of dropping it
    vi.mocked(client.charges.retrieve).mockRejectedValueOnce(new Error('timeout'));
    expect(await refund()).toEqual({ ok: false, retry: true });
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
  });

  it('stops at the paid-through date while a renewal is unpaid, whatever Stripe’s retries do', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, payment, status, read, paid, item, invoice, org, customer, metadata, id } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    vi.setSystemTime(+through - 1);
    expect(await status()).toBe('active');
    vi.setSystemTime(through);
    expect(await status()).toBe('ended');
    // Stripe keeps the subscription past_due for weeks of retries
    const unpaid = {
      ...paid, status: 'past_due',
      items: { ...paid.items, data: [{ ...item, current_period_start: seconds(through), current_period_end: seconds(through) + 30 * 86400 }] },
      latest_invoice: { ...invoice, id: 'in_unpaid', billing_reason: 'subscription_cycle', status: 'open', amount_paid: 0,
        amount_remaining: 2900, payments: { data: [], has_more: false } },
    };
    read.mockResolvedValue(unpaid as never);
    for (const days of [1, 7, 21]) {
      vi.setSystemTime(+through + days * 86400_000);
      await signed('customer.subscription.updated', { object: 'subscription', id, customer, metadata, livemode: true })();
      expect(await payment({ id: 'in_unpaid', billing_reason: 'subscription_cycle' })).toMatchObject({ ok: expect.any(Boolean) });
      expect(await status()).toBe('ended');
      await expect(plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    }
  });
});
