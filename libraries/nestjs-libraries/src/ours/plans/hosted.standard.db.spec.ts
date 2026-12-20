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
import { STANDARD_RENEWAL_GRACE_MS } from './standard.period';
import { PlanService } from './plan.service';
import { stripeClient } from './plan.stripe';
import { monthlyPrice, paidSubscription } from './plan.stripe.fixture';
import { checkoutPlans, standardMode } from './plans.config';
import { SCHEDULER_STANDARD } from './scheduler.plans';
import { TrialChannelRepository } from '../trial-channels/trial.channel.repository';
import { enableScheduler } from './autumn/scheduler.fixture';
import { followed } from './autumn/scheduler';
import { standardSchedule } from './standard.write';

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
  let signups: TrialChannelRepository;
  let errorLog: ReturnType<typeof vi.spyOn>;
  // the operator's mail (upstream's queued sender), faked
  let email: { sendEmail: ReturnType<typeof vi.fn> };
  const orgs: string[] = [];
  // OURS (2026-12-20): the mode of every fictional Stripe object below.
  // The hosted Autumn mirror runs beside test-mode Stripe only.
  let livemode = true;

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
    signups = new TrialChannelRepository(model, transaction);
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
    vi.stubEnv('OURS_STANDARD_TEST_SALES', undefined);
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'live');
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', undefined);
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', undefined);
    vi.stubEnv('OURS_SCHEDULER_TEST_ONLY', undefined);
  };

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    email = { sendEmail: vi.fn(async () => ({ workflowId: 'wf_fixture' })) };
    plans = new PlanService(repo, { getIntegrationsList: async (): Promise<unknown[]> => [] } as never, email as never);
    // nothing reaches Stripe, even through a call this file forgot to fake
    vi.spyOn(https, 'request').mockImplementation(() => {
      throw new Error('No network in tests');
    });
    hosted();
  });
  afterEach(() => {
    livemode = true;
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
      id: 'evt_' + randomUUID().replace(/-/g, ''), object: 'event', created: seconds(Date.now()), livemode, type,
      data: { object },
    });
    return () => plans.paymentWebhook('stripe', Buffer.from(payload),
      stripeClient().webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }));
  };

  // One pilot business, its Stripe customer and what Stripe would answer.
  // OURS (2026-12-19): `signup` makes it through the trial sign-up's own
  // write instead, as a Standard trial (true) or an ordinary one (false).
  // currency: the one its subscription is billed in. The price is one USD
  // price with GBP and EUR options, as the owner set it up in Stripe.
  const business = async (signup?: boolean, currency = 'usd') => {
    const org = randomUUID();
    orgs.push(org);
    const id = 'sub_' + randomUUID().replace(/-/g, '');
    const customer = 'cus_1';
    const metadata = { organizationId: org, plan: plan.key, standardCustomer: customer };
    const owner = { id: customer, object: 'customer', metadata: { organizationId: org }, livemode };
    const option = (amount: number) => ({ unit_amount: amount, unit_amount_decimal: String(amount), tax_behavior: null,
      custom_unit_amount: null });
    const price = { ...monthlyPrice(plan, 'usd'), livemode,
      currency_options: { usd: option(2900), gbp: option(2900), eur: option(2900) } } as Stripe.Price;
    const paid = paidSubscription({ id, metadata, livemode }, plan, currency);
    const invoice = paid.latest_invoice as Stripe.Invoice;
    const item = paid.items.data[0];
    // a subscription item carries its price without the options
    if (currency !== price.currency) item.price = { ...price, currency_options: undefined };
    // an invoice id of its own, as Stripe's are
    invoice.id = invoice.lines.data[0].invoice = invoice.payments!.data[0].invoice = 'in_' + randomUUID().replace(/-/g, '');
    for (const part of [item.price, invoice, invoice.lines.data[0], invoice.payments!.data[0]]) part.livemode = livemode;
    if (signup === undefined) {
      await db.organization.create({ data: { id: org, name: 'Hosted Standard fixture' }, select: { id: true } });
      await db.oursUsageCounter.createMany({
        data: ['publicTrialSignups', 'schedulerTrialSignups'].map((metric) =>
          ({ organizationId: org, metric, period: 'lifetime', used: 1 })),
      });
    } else {
      await signups.createWorkspace(async (tx) => {
        await tx.organization.create({ data: { id: org, name: 'Hosted Standard fixture' }, select: { id: true } });
        return { id: org, users: [] };
      }, undefined, signup);
    }

    const client = stripeClient();
    const pages: Stripe.Checkout.Session[] = [];
    vi.spyOn(client.prices, 'list').mockResolvedValue({ data: [price] } as never);
    vi.spyOn(client.prices, 'retrieve').mockImplementation((async () => structuredClone(price)) as never);
    vi.spyOn(client.customers, 'search').mockResolvedValue({ data: [owner], has_more: false } as never);
    vi.spyOn(client.customers, 'retrieve').mockResolvedValue(owner as never);
    vi.spyOn(client.subscriptions, 'list').mockResolvedValue({ data: [], has_more: false } as never);
    const read = vi.spyOn(client.subscriptions, 'retrieve').mockResolvedValue(paid as never);
    const make = (params: Stripe.Checkout.SessionCreateParams) => {
      const pageId = 'cs_live_' + randomUUID().replace(/-/g, '');
      const page = {
        id: pageId, object: 'checkout.session', mode: 'subscription', livemode, customer, status: 'open',
        client_reference_id: org, metadata: params.metadata, url: 'https://checkout.fixture.invalid/' + pageId,
        expires_at: seconds(Date.now()) + 86400, subscription: null, currency: params.currency,
        amount_subtotal: params.currency === price.currency ? price.unit_amount
          : price.currency_options?.[params.currency!]?.unit_amount,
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
      id: 'ch_' + randomUUID().replace(/-/g, ''), object: 'charge', livemode, customer, currency,
      payment_intent: 'pi_' + plan.key, amount: 2900, amount_refunded: 0, refunded: false,
    };
    const dispute = { id: 'dp_' + randomUUID().replace(/-/g, ''), object: 'dispute', livemode,
      charge: charge.id, amount: 2900, status: 'needs_response' };
    vi.spyOn(client.charges, 'retrieve').mockImplementation((async () => ({ ...charge })) as never);
    vi.spyOn(client.disputes, 'retrieve').mockImplementation((async () => ({ ...dispute })) as never);
    vi.spyOn(client.invoicePayments, 'list').mockImplementation((async () => ({
      data: [{ invoice: invoice.id, livemode, status: 'paid' }], has_more: false,
    })) as never);
    vi.spyOn(client.invoices, 'retrieve').mockImplementation((async () => invoice) as never);
    // cancelling in Stripe: the subscription it reads from then on is over
    const cancel = vi.spyOn(client.subscriptions, 'cancel').mockImplementation((async (sid: string) => {
      Object.assign(paid, { status: 'canceled', ended_at: seconds(Date.now()), canceled_at: seconds(Date.now()) });
      return { ...paid, id: sid };
    }) as never);

    const buy = () => plans.changePlan(org, plan.key, true, 'owner@example.invalid');
    const overview = () => plans.overview(org, true);
    const status = async (now?: Date) => (await plans.current(org, now)).status;
    // Stripe's signed completion of the newest page, already paid
    const complete = () => signed('checkout.session.completed', {
      ...pages[0], status: 'complete', subscription: id, payment_status: 'paid', url: null,
    })();
    const payment = (over: object = {}) => signed('invoice.paid', {
      object: 'invoice', id: invoice.id, subscription: id, customer, livemode,
      billing_reason: invoice.billing_reason, ...over,
    })();
    const refund = () => signed('charge.refunded', { object: 'charge', id: charge.id, livemode })();
    const disputed = (type = 'charge.dispute.created') =>
      signed(type, { object: 'dispute', id: dispute.id, charge: charge.id, livemode })();
    const changed = (type = 'customer.subscription.updated') =>
      signed(type, { object: 'subscription', id, customer, metadata, livemode })();
    // Stripe moves the subscription on to the month after `from`, paid
    const renew = (from: Date) => {
      const until = new Date(+from + 30 * 86400_000);
      const [line] = invoice.lines.data;
      item.current_period_start = line.period.start = seconds(from);
      item.current_period_end = line.period.end = seconds(until);
      invoice.id = line.invoice = invoice.payments!.data[0].invoice = 'in_renewal_' + randomUUID().replace(/-/g, '');
      invoice.billing_reason = 'subscription_cycle';
      return until;
    };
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
      charge, dispute, buy, overview, status, complete, payment, refund, disputed, changed, renew, cancel, reviews, records,
      row, activate };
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

  it('sells Standard to a business that signed up for the Standard trial, and not to an ordinary trial', async () => {
    const pilot = await business(true);
    expect(await repo.getUsage(pilot.org, 'lifetime')).toEqual({ publicTrialSignups: 1, schedulerTrialSignups: 1 });
    expect(await pilot.overview()).toMatchObject({
      scheduler: true, plan: { status: 'trial' }, plans: [{ key: plan.key, monthlyPence: 2900 }],
      billing: { canChange: true, trialOnly: false },
    });
    // the Standard trial: 14 days from the first read (the row's start is the database's clock)
    const trial = await pilot.row();
    expect(Math.abs(+trial!.trialEndsAt! - +trial!.startedAt - 14 * 86400_000)).toBeLessThan(5_000);
    await pilot.activate();

    const ordinary = await business(false);
    expect(await repo.getUsage(ordinary.org, 'lifetime')).toEqual({ publicTrialSignups: 1 });
    expect(await ordinary.overview()).toMatchObject({ plans: [], billing: { canChange: false } });
    await expect(ordinary.buy()).rejects.toMatchObject({ status: 403 });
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
    // Stripe holds the renewal invoice as a draft for about an hour: access waits for it
    vi.setSystemTime(+through + 3600_000);
    expect(await status()).toBe('active');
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

  // OURS (2026-12-19): review-round2 finding 1. The plan is still on the month
  // that ran out while Stripe has already charged the next one (its payment
  // not yet applied here). A full refund of the old month must not cancel the
  // month the customer has just paid for: a person is asked instead.
  it('leaves a renewal Stripe has already moved on to alone when the month that ran out is refunded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, charge, refund, reviews, cancel, item, invoice, renew, row, client } = await business();
    await activate();
    const from = new Date(item.current_period_start * 1000);
    const through = new Date(item.current_period_end * 1000);
    const firstMonth = structuredClone(invoice);
    vi.mocked(client.invoices.retrieve).mockImplementation((async () => firstMonth) as never);
    vi.mocked(client.invoicePayments.list).mockImplementation((async () => ({
      data: [{ invoice: firstMonth.id, livemode: true, status: 'paid' }], has_more: false,
    })) as never);
    // Stripe renews and charges the next month; its payment hasn't reached the app
    vi.setSystemTime(+through + 3600_000);
    renew(through);
    vi.setSystemTime(+through + 10 * 3600_000);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await refund()).toEqual(OK);
    expect(cancel).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ standardPaidFrom: from });
    expect(await reviews()).toEqual([
      expect.objectContaining({ kind: 'refund', invoiceId: firstMonth.id, reversesAccess: true }),
      expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'earlier-period', invoiceId: firstMonth.id }),
    ]);
  });

  it('ends access on a full refund whichever is saved first, cancels the subscription so it can’t renew, and lets the business buy again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, charge, refund, payment, complete, status, overview, reviews, row, item, invoice, cancel, changed, buy,
      create, id, paid, org } = await business();
    await activate();
    const from = new Date(item.current_period_start * 1000);
    const refundedAt = new Date('2030-02-03T09:00:00Z');
    vi.setSystemTime(refundedAt);
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    // Stripe hasn't cancelled it yet when the refund is read
    cancel.mockImplementationOnce((async () => ({ id, object: 'subscription', status: 'canceled' })) as never);
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await row()).toMatchObject({ plan: plan.key, standardPaidFrom: from, standardPaidThrough: refundedAt });
    expect(await overview()).toMatchObject({ plan: { key: plan.key, status: 'ended' }, plans: [], billing: { canManage: true } });
    await expect(plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    expect(cancel).toHaveBeenCalledWith(id, { prorate: false, invoice_now: false }, { idempotencyKey: `ours-stop-renewal-${id}` });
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

    // then the cancellation lands, and its signed end moves the plan off it
    Object.assign(paid, { status: 'canceled', ended_at: seconds(Date.now()), canceled_at: seconds(Date.now()) });
    expect(await changed('customer.subscription.deleted')).toEqual(OK);
    expect(await refund()).toEqual(OK);
    // asked again for the replay that came before Stripe showed it cancelled
    // (the same request key, so Stripe acts once); never once it shows it over
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(new Set(cancel.mock.calls.map((call) => JSON.stringify(call))).size).toBe(1);
    expect(await row()).toMatchObject({ plan: 'trial', externalId: id });
    // and the business can buy again: a new payment page opens
    vi.setSystemTime(+refundedAt + 120_000);
    expect(await overview()).toMatchObject({ plans: [{ key: plan.key }], billing: { canChange: true } });
    expect((await buy()).redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\/cs_live_/);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('asks a person to cancel by hand when Stripe won’t, and still honours the month the customer pays next', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const { activate, charge, refund, payment, status, reviews, row, item, cancel, renew, id } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    vi.setSystemTime(new Date('2030-02-03T09:00:00Z'));
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    cancel.mockRejectedValue(new Error('Stripe is away'));
    expect(await refund()).toEqual(OK);
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await reviews()).toEqual([
      expect.objectContaining({ kind: 'refund', reversesAccess: true }),
      expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'cancel-failed', reference: charge.id, amount: 2900 }),
    ]);
    // the person is told once about each entry
    expect(email.sendEmail.mock.calls.map(([to, subject]) => [to, subject])).toEqual([
      ['billing@example.invalid', 'Billing review needed: refund'],
      ['billing@example.invalid', 'Billing review needed: renewal-not-stopped'],
    ]);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(`Stripe cancellation failed for subscription=${id}`));

    // no wait for a renewal payment after a period that was taken back
    vi.setSystemTime(+through + 60_000);
    expect(await status()).toBe('ended');
    // Stripe charged the next month all the same: that month gives access
    vi.setSystemTime(+through + 3600_000);
    const next = renew(through);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next, standardNoGraceAt: null });
  });

  it('gives no access for a payment refunded before its confirmation was saved, and stops it renewing', async () => {
    const { buy, charge, refund, complete, payment, status, reviews, records, cancel, id } = await business();
    await buy();
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await refund()).toEqual(OK);
    expect(await reviews()).toMatchObject([{ kind: 'refund', reversesAccess: true }]);
    // the refunded money paid the month the subscription is in
    expect(cancel).toHaveBeenCalledWith(id, { prorate: false, invoice_now: false }, expect.anything());
    expect(await complete()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('trial');
    // the page is over all the same, so it doesn't hold the next purchase
    expect(await records()).toMatchObject([{ outcome: 'completed' }]);
  });

  it('keeps access after a partial refund and records the running total', async () => {
    const { activate, charge, refund, status, reviews, row, item, cancel } = await business();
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
    expect(cancel).not.toHaveBeenCalled();
  });

  it('ends access when a dispute opens, and lets a verified payment restore it once the dispute is won', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, dispute, disputed, payment, status, reviews, row, item, cancel } = await business();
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
    // an open dispute doesn't cancel anything
    expect(cancel).not.toHaveBeenCalled();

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
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cancels the subscription once a dispute of the month it is in is lost', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, dispute, disputed, status, reviews, cancel, id } = await business();
    await activate();
    vi.setSystemTime(new Date('2030-02-05T10:00:00Z'));
    expect(await disputed()).toEqual(OK);
    expect(cancel).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2030-02-20T10:00:00Z'));
    dispute.status = 'lost';
    expect(await disputed('charge.dispute.closed')).toEqual(OK);
    expect(await disputed('charge.dispute.closed')).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(id, { prorate: false, invoice_now: false }, { idempotencyKey: `ours-stop-renewal-${id}` });
    expect(await reviews()).toEqual([expect.objectContaining({ kind: 'dispute', reason: 'lost', reversesAccess: true })]);
  });

  it.each(['dispute', 'refund'])('asks a person about a %s of an earlier month, and leaves the month being paid for alone', async (kind) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const { activate, dispute, disputed, charge, refund, payment, status, reviews, cancel, item, invoice, renew, row, client } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    // the money going back paid the first month: Stripe's invoice for it stays as it was
    const firstMonth = structuredClone(invoice);
    vi.mocked(client.invoices.retrieve).mockImplementation((async () => firstMonth) as never);
    vi.mocked(client.invoicePayments.list).mockImplementation((async () => ({
      data: [{ invoice: firstMonth.id, livemode: true, status: 'paid' }], has_more: false,
    })) as never);
    vi.setSystemTime(+through + 3600_000);
    const next = renew(through);
    expect(await payment()).toEqual(OK);
    vi.setSystemTime(+through + 10 * 86400_000);
    if (kind === 'dispute') {
      expect(await disputed()).toEqual(OK);
      dispute.status = 'lost';
      expect(await disputed('charge.dispute.closed')).toEqual(OK);
    } else {
      Object.assign(charge, { amount_refunded: 2900, refunded: true });
      expect(await refund()).toEqual(OK);
    }
    expect(await refund()).toEqual(OK);
    // this month was paid for separately: access stays, and nothing is cancelled
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next });
    expect(cancel).not.toHaveBeenCalled();
    expect(await reviews()).toEqual([
      expect.objectContaining({ kind, invoiceId: firstMonth.id, reversesAccess: true }),
      expect.objectContaining({ kind: 'renewal-not-stopped', reason: 'earlier-period', invoiceId: firstMonth.id }),
    ]);
    expect(email.sendEmail.mock.calls.map(([, subject]) => subject)).toEqual([
      `Billing review needed: ${kind}`, 'Billing review needed: renewal-not-stopped',
    ]);
  });

  it('only records an inquiry, and keeps for a person money that isn’t on record for this business', async () => {
    const { activate, dispute, disputed, refund, charge, status, reviews, client, owner, org, cancel } = await business();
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
    // the subscription already on record for another business: refused, and kept for a person
    const other = randomUUID();
    orgs.push(other);
    await db.oursBillingSubscription.updateMany({ where: { organizationId: org }, data: { organizationId: other } });
    expect(await refund()).toEqual(OK);
    expect(await refund()).toEqual(OK);
    await db.oursBillingSubscription.updateMany({ where: { organizationId: other }, data: { organizationId: org } });
    expect(await status()).toBe('active');
    expect(await reviews()).toMatchObject([
      { kind: 'dispute-inquiry' },
      { kind: 'unapplied', reason: 'reversal-not-on-record', reference: charge.id, amount: 2900 },
    ]);
    expect(cancel).not.toHaveBeenCalled();
    // Stripe failing mid-read asks for the event again instead of dropping it
    vi.mocked(client.charges.retrieve).mockRejectedValueOnce(new Error('timeout'));
    expect(await refund()).toEqual({ ok: false, retry: true });
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('waits a few hours past paid-through for the renewal payment, and no longer once Stripe says it failed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, payment, status, read, paid, item, invoice, org, changed, row } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    vi.setSystemTime(+through - 1);
    expect(await status()).toBe('active');
    // the renewal invoice is still a draft: the paid-through instant passes without a word from Stripe
    vi.setSystemTime(through);
    expect(await status()).toBe('active');
    await plans.claim(org, 'postsScheduled');
    vi.setSystemTime(+through + STANDARD_RENEWAL_GRACE_MS - 1);
    expect(await status()).toBe('active');
    // the wait is bounded, whatever Stripe does or doesn't say
    vi.setSystemTime(+through + STANDARD_RENEWAL_GRACE_MS);
    expect(await status()).toBe('ended');
    await expect(plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    // nothing was written for the wait
    expect(await row()).toMatchObject({ standardPaidThrough: through, standardNoGraceAt: null });

    // the first attempt failed: past_due, and access stops at once
    vi.setSystemTime(+through + 3600_000);
    const unpaid = {
      ...paid, status: 'past_due',
      items: { ...paid.items, data: [{ ...item, current_period_start: seconds(through), current_period_end: seconds(through) + 30 * 86400 }] },
      latest_invoice: { ...invoice, id: 'in_unpaid', billing_reason: 'subscription_cycle', status: 'open', amount_paid: 0,
        amount_remaining: 2900, payments: { data: [], has_more: false } },
    };
    read.mockResolvedValue(unpaid as never);
    expect(await changed()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(await row()).toMatchObject({ standardPaidThrough: through, standardNoGraceAt: expect.any(Date) });
    // Stripe keeps it past_due for weeks of retries: access stays stopped
    for (const days of [1, 7, 21]) {
      vi.setSystemTime(+through + days * 86400_000);
      expect(await changed()).toEqual(OK);
      expect(await payment({ id: 'in_unpaid', billing_reason: 'subscription_cycle' })).toMatchObject({ ok: expect.any(Boolean) });
      expect(await status()).toBe('ended');
      await expect(plans.claim(org, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    }
  });

  it('notes a failed renewal that arrives during the wait, and a late payment brings the next month back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, payment, status, read, paid, item, invoice, changed, row, renew } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    vi.setSystemTime(+through + 1800_000);
    const failed = {
      ...paid, status: 'past_due',
      items: { ...paid.items, data: [{ ...item, current_period_start: seconds(through), current_period_end: seconds(through) + 30 * 86400 }] },
      latest_invoice: { ...invoice, id: 'in_retry', billing_reason: 'subscription_cycle', status: 'open', amount_paid: 0,
        amount_remaining: 2900, payments: { data: [], has_more: false } },
    };
    read.mockResolvedValueOnce(failed as never);
    expect(await changed()).toEqual(OK);
    expect(await status()).toBe('ended');
    // a stale past_due read of the month before changes nothing
    read.mockResolvedValueOnce({ ...paid, status: 'past_due' } as never);
    expect(await changed()).toEqual(OK);
    // Stripe's retry works: paid, and the new month clears the stop
    vi.setSystemTime(+through + 2 * 86400_000);
    read.mockResolvedValue(paid as never);
    const next = renew(through);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next, standardNoGraceAt: null });
    // and the following renewal gets its wait again
    vi.setSystemTime(+next + 60_000);
    expect(await status()).toBe('active');
  });

  it('keeps honouring a subscriber after sales close, a price id is pinned or the app address changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    const { activate, payment, status, item, renew, row, charge, refund, cancel, buy, create, reviews } = await business();
    await activate();
    let through = new Date(item.current_period_end * 1000);
    for (const [name, value] of [
      ['OURS_STANDARD_LIVE_SALES', undefined], ['OURS_STANDARD_LIVE_SALES', 'false'],
      ['OURS_STRIPE_STANDARD_PRICE_ID', 'price_left_over'], ['FRONTEND_URL', 'http://app.example.invalid/elsewhere'],
    ] as const) {
      vi.stubEnv(name, value);
      expect(checkoutPlans()).toEqual([]);
      expect(standardMode()).toBe(true);
      // the renewal Stripe collects is applied as before
      vi.setSystemTime(+through + 3600_000);
      const next = renew(through);
      expect(await payment()).toEqual(OK);
      expect(await status()).toBe('active');
      expect(await row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next });
      through = next;
    }
    expect(await reviews()).toEqual([]);
    // and money going back is still honoured, with the subscription stopped
    Object.assign(charge, { amount_refunded: 2900, refunded: true });
    expect(await refund()).toEqual(OK);
    expect(await status()).toBe('ended');
    expect(cancel).toHaveBeenCalledTimes(1);
    // while nothing new can be bought
    await expect(buy()).rejects.toMatchObject({ status: expect.any(Number) });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps a paid renewal for a person when Standard isn’t read on this deployment at all', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const { activate, payment, item, renew, reviews, invoice } = await business();
    await activate();
    const through = new Date(item.current_period_end * 1000);
    vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', undefined);
    expect(standardMode()).toBe(false);
    vi.setSystemTime(+through + 3600_000);
    renew(through);
    expect(await payment()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await reviews()).toEqual([expect.objectContaining({
      kind: 'invoice', reason: 'standard-not-recognised', reference: invoice.id, invoiceId: invoice.id, amount: 2900,
    })]);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps a paid subscription with no payment page on record for a person, once, and says so', async () => {
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const { payment, status, reviews, invoice, org, id } = await business();
    // paid in Stripe, but never through a page this app opened
    expect(await payment()).toEqual(OK);
    expect(await payment()).toEqual(OK);
    expect(await status()).toBe('trial');
    expect(await reviews()).toEqual([expect.objectContaining({
      kind: 'unapplied', reason: 'checkout-link-unknown', reference: invoice.id, invoiceId: invoice.id, resolution: null,
    })]);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail).toHaveBeenCalledWith('billing@example.invalid', 'Billing review needed: unapplied',
      expect.stringContaining(id), 'top');
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(`Billing review needed for org=${org} stripe ${id}: unapplied`));
  });

  it('keeps a payment whose redelivery ran out, tells the operator, and closes the entry when it is applied', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const sentAt = new Date('2030-01-31T13:00:00Z');
    vi.setSystemTime(sentAt);
    vi.stubEnv('OURS_BILLING_REVIEW_EMAIL', 'billing@example.invalid');
    const { buy, status, invoice, reviews, complete, id } = await business();
    await buy();
    // the paid invoice arrives before the page's completion, and keeps arriving
    const early = signed('invoice.paid', { object: 'invoice', id: invoice.id, subscription: id, customer: 'cus_1',
      livemode: true, billing_reason: invoice.billing_reason });
    expect(await early()).toEqual({ ok: false, retry: true });
    vi.setSystemTime(+sentAt + 86400_000);
    expect(await early()).toEqual(OK);
    expect(await early()).toEqual(OK);
    expect(await reviews()).toEqual([expect.objectContaining({
      kind: 'payment-unconfirmed', reason: 'purchase-unconfirmed', reference: invoice.id, invoiceId: invoice.id, resolution: null,
    })]);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    expect(email.sendEmail).toHaveBeenCalledWith('billing@example.invalid', 'Billing review needed: payment-unconfirmed',
      expect.any(String), 'top');
    // the completion did arrive in the end: applied, and the entry closed
    vi.setSystemTime(+sentAt + 86400_000 + 60_000);
    expect(await complete()).toEqual(OK);
    expect(await status()).toBe('active');
    expect(await reviews()).toMatchObject([{ kind: 'payment-unconfirmed', resolution: 'paid' }]);
  });

  it('lets go of the record at once when Stripe refuses to make the page, so the owner can try again', async () => {
    const { buy, create, records, overview } = await business();
    create.mockRejectedValueOnce(new Stripe.errors.StripeInvalidRequestError({ message: 'No such price', type: 'invalid_request_error' }));
    await expect(buy()).rejects.toMatchObject({ status: 502 });
    expect(await records()).toMatchObject([{ sessionDigest: null, outcome: 'unopened', settledAt: expect.any(Date) }]);
    // the screen doesn't say a page is open, and buying works straight away
    const view = await overview();
    expect(view.billing).not.toHaveProperty('resumePlan');
    expect(view.billing).toMatchObject({ canChange: true, checkoutPending: false });
    create.mockRejectedValueOnce(new Stripe.errors.StripeRateLimitError({ message: 'Too many requests', type: 'rate_limit_error' }));
    await expect(buy()).rejects.toMatchObject({ status: 502 });
    expect((await buy()).redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\/cs_live_/);
    expect(create).toHaveBeenCalledTimes(3);
    expect(await records()).toMatchObject([{ outcome: 'unopened' }, { outcome: 'unopened' }, { outcome: null, settledAt: null }]);
  });

  // OURS (2026-12-19): Standard in the organisation's own currency.
  describe('in the organisation’s currency', () => {
    // a key of its own for each test, so each starts without remembered prices
    let keys = 0;
    beforeEach(() => {
      vi.stubEnv('OURS_STANDARD_CURRENCIES', 'gbp,eur,usd');
      vi.stubEnv('OURS_STRIPE_SECRET_KEY', `rk_live_currency_${++keys}`);
    });
    const view = (b: { org: string }, country?: string) => plans.overview(b.org, true, country);
    const checkout = (b: { org: string }, country: string | undefined, currency: string, monthlyPence = 2900) =>
      plans.changePlan(b.org, plan.key, true, 'owner@example.invalid', { country, currency, monthlyPence });
    const reviewed = (org: string) => db.oursBillingReview.findMany({
      where: { organizationId: org }, orderBy: { createdAt: 'asc' }, select: { kind: true, reason: true, amount: true, currency: true },
    });

    it('offers a visitor from the UK pounds, charges exactly that, and keeps the business in pounds', async () => {
      const b = await business(undefined, 'gbp');
      expect(await view(b, 'GB')).toMatchObject({
        scheduler: true, pricing: { currency: 'GBP' }, plans: [{ key: plan.key, monthlyPence: 2900 }],
      });
      expect(b.client.prices.list).toHaveBeenCalledWith(expect.objectContaining({ expand: ['data.currency_options'] }));
      expect((await checkout(b, 'GB', 'gbp')).redirect).toMatch(/^https:\/\/checkout\.fixture\.invalid\/cs_live_/);
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({
        mode: 'subscription', currency: 'gbp', line_items: [{ price: b.price.id, quantity: 1 }],
      }));
      expect(await b.row()).toMatchObject({ billingCurrency: 'gbp' });
      expect(await b.complete()).toEqual(OK);
      expect(await b.status()).toBe('active');
      // the GBP subscription was read with its price's currency options
      expect(b.client.prices.retrieve).toHaveBeenCalledWith(b.price.id, { expand: ['currency_options'] });
      // whoever looks, and from wherever, the plan is shown in pounds
      expect(await view(b, 'US')).toMatchObject({
        pricing: { currency: 'GBP' }, plan: { key: plan.key, status: 'active', monthlyPence: 2900 },
      });
    });

    it('offers a visitor from the euro area euros', async () => {
      const b = await business(undefined, 'eur');
      expect(await view(b, 'FR')).toMatchObject({ pricing: { currency: 'EUR' }, plans: [{ monthlyPence: 2900 }] });
      await checkout(b, 'FR', 'eur');
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'eur' }));
      expect(await b.row()).toMatchObject({ billingCurrency: 'eur' });
      expect(await b.complete()).toEqual(OK);
      expect(await b.status()).toBe('active');
      // anywhere else gets the price's own currency
      const other = await business();
      expect(await view(other, 'US')).toMatchObject({ pricing: { currency: 'USD' }, plans: [{ monthlyPence: 2900 }] });
      expect(await view(other)).toMatchObject({ pricing: { currency: 'USD' } });
    });

    it('keeps the currency the first checkout used, and opens nothing for a price the owner wasn’t shown', async () => {
      const b = await business(undefined, 'gbp');
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'GBP' } });
      // the same owner, now on a French connection, still sending the pounds they saw
      await expect(checkout(b, 'FR', 'gbp')).rejects.toMatchObject({ status: 409 });
      await expect(checkout(b, 'GB', 'eur')).rejects.toMatchObject({ status: 409 });
      await expect(checkout(b, 'GB', 'gbp', 2500)).rejects.toMatchObject({ status: 409 });
      expect(b.create).not.toHaveBeenCalled();
      expect(await b.row()).toMatchObject({ billingCurrency: null });
      await checkout(b, 'GB', 'gbp');
      expect(b.create).toHaveBeenCalledTimes(1);
      // from now on the country no longer matters
      expect(await view(b, 'FR')).toMatchObject({ pricing: { currency: 'GBP' } });
      expect(await view(b, 'US')).toMatchObject({ pricing: { currency: 'GBP' } });
    });

    it('opens nothing when the price changed in Stripe since the page was shown, and then shows the new one', async () => {
      const b = await business(undefined, 'gbp');
      expect(await view(b, 'GB')).toMatchObject({ plans: [{ monthlyPence: 2900 }] });
      b.price.currency_options!.gbp.unit_amount = 3100;
      b.price.currency_options!.gbp.unit_amount_decimal = '3100';
      await expect(checkout(b, 'GB', 'gbp')).rejects.toMatchObject({ status: 409 });
      expect(b.create).not.toHaveBeenCalled();
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'GBP' }, plans: [{ monthlyPence: 3100 }] });
      await checkout(b, 'GB', 'gbp', 3100);
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'gbp' }));
    });

    it('renews, recovers an unpaid renewal and refunds in pounds, and fails closed on a wrong amount', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
      const b = await business(undefined, 'gbp');
      await checkout(b, 'GB', 'gbp');
      expect(await b.complete()).toEqual(OK);
      expect(await b.status()).toBe('active');
      const through = new Date(b.item.current_period_end * 1000);

      // the renewal fails first: past_due, and access stops
      vi.setSystemTime(+through + 1800_000);
      b.read.mockResolvedValueOnce({
        ...b.paid, status: 'past_due',
        items: { ...b.paid.items, data: [{ ...b.item, current_period_start: seconds(through), current_period_end: seconds(through) + 30 * 86400 }] },
        latest_invoice: { ...b.invoice, id: 'in_retry_gbp', billing_reason: 'subscription_cycle', status: 'open', amount_paid: 0,
          amount_remaining: 2900, payments: { data: [], has_more: false } },
      } as never);
      expect(await b.changed()).toEqual(OK);
      expect(await b.status()).toBe('ended');
      // Stripe's retry works, in pounds: the next month comes back
      vi.setSystemTime(+through + 2 * 86400_000);
      const next = b.renew(through);
      expect(await b.payment()).toEqual(OK);
      expect(await b.status()).toBe('active');
      expect(await b.row()).toMatchObject({ standardPaidFrom: through, standardPaidThrough: next, billingCurrency: 'gbp' });

      // a renewal whose period line isn't the GBP price is never applied, and is kept for a person
      vi.setSystemTime(+next + 3600_000);
      const after = b.renew(next);
      const [line] = b.invoice.lines.data;
      line.amount = 2500;
      Object.assign(b.invoice, { amount_due: 2500, amount_paid: 2500 });
      b.invoice.payments!.data[0].amount_paid = 2500;
      const wrong = signed('invoice.paid', {
        object: 'invoice', id: b.invoice.id, subscription: b.id, customer: b.customer, livemode: true,
        billing_reason: 'subscription_cycle',
      });
      // Stripe is asked to send it again while it could still change, then it is kept for a person
      expect(await wrong()).toEqual({ ok: false, retry: true });
      expect(await b.row()).toMatchObject({ standardPaidThrough: next });
      vi.setSystemTime(+next + 3600_000 + 86400_000);
      expect(await wrong()).toEqual(OK);
      expect(await b.row()).toMatchObject({ standardPaidThrough: next });
      expect(await reviewed(b.org)).toEqual([expect.objectContaining({ kind: 'invoice', reason: 'period-line', currency: 'gbp' })]);
      // Stripe corrects it: the GBP amount is applied
      line.amount = 2900;
      Object.assign(b.invoice, { amount_due: 2900, amount_paid: 2900 });
      b.invoice.payments!.data[0].amount_paid = 2900;
      expect(await b.payment()).toEqual(OK);
      expect(await b.row()).toMatchObject({ standardPaidThrough: after });

      // a full refund of the month it is in ends access and stops it renewing
      vi.setSystemTime(+next + 2 * 86400_000);
      Object.assign(b.charge, { amount_refunded: 2900, refunded: true });
      expect(await b.refund()).toEqual(OK);
      expect(await b.status()).toBe('ended');
      expect(b.cancel).toHaveBeenCalledWith(b.id, { prorate: false, invoice_now: false }, { idempotencyKey: `ours-stop-renewal-${b.id}` });
      expect(await reviewed(b.org)).toEqual([
        expect.objectContaining({ kind: 'invoice', reason: 'period-line' }),
        { kind: 'refund', reason: 'full-refund', amount: 2900, currency: 'gbp' },
      ]);
    });

    it('takes access back when a GBP payment is disputed, and cancels once the dispute is lost', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-01-31T13:00:00Z'));
      const b = await business(undefined, 'gbp');
      await checkout(b, 'GB', 'gbp');
      expect(await b.complete()).toEqual(OK);
      vi.setSystemTime(new Date('2030-02-05T10:00:00Z'));
      expect(await b.disputed()).toEqual(OK);
      expect(await b.status()).toBe('ended');
      b.dispute.status = 'lost';
      expect(await b.disputed('charge.dispute.closed')).toEqual(OK);
      expect(b.cancel).toHaveBeenCalledTimes(1);
      expect(await reviewed(b.org)).toEqual([{ kind: 'dispute', reason: 'lost', amount: 2900, currency: 'gbp' }]);
    });

    it('never reads a subscription billed in a currency its price has no option for', async () => {
      const b = await business(undefined, 'jpy');
      vi.stubEnv('OURS_STANDARD_CURRENCIES', 'gbp,eur,usd,jpy');
      // Standard can't be bought in yen at all: the price's own currency is offered
      expect(await view(b, 'JP')).toMatchObject({ pricing: { currency: 'USD' } });
      await checkout(b, 'JP', 'usd');
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }));
      // a subscription Stripe somehow billed in yen gives nothing, and is kept for a person
      expect(await b.complete()).toEqual(OK);
      expect(await b.status()).toBe('trial');
      expect(await reviewed(b.org)).toEqual([expect.objectContaining({ kind: 'invoice', reason: 'price-not-recognised' })]);
    });

    it('keeps a business that already paid in dollars in dollars', async () => {
      // it bought before currencies were configured
      vi.stubEnv('OURS_STANDARD_CURRENCIES', undefined);
      const b = await business();
      await b.buy();
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }));
      expect(await b.row()).toMatchObject({ billingCurrency: null });
      vi.stubEnv('OURS_STANDARD_CURRENCIES', 'gbp,eur,usd');
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'USD' } });
      expect(await b.complete()).toEqual(OK);
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'USD' }, plan: { status: 'active', monthlyPence: 2900 } });
    });

    it('follows a Stripe customer already billed in dollars, without opening a page in pounds', async () => {
      const b = await business();
      Object.assign(b.owner, { currency: 'usd' });
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'GBP' } });
      await expect(checkout(b, 'GB', 'gbp')).rejects.toMatchObject({ status: 409 });
      expect(b.create).not.toHaveBeenCalled();
      expect(await b.records()).toEqual([]);
      expect(await b.row()).toMatchObject({ billingCurrency: 'usd' });
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'USD' }, plans: [{ monthlyPence: 2900 }] });
      await checkout(b, 'GB', 'usd');
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }));
    });

    it('offers the price’s own currency, and says why, when the visitor’s has no option in Stripe', async () => {
      const b = await business();
      delete b.price.currency_options!.gbp;
      const warn = vi.mocked(Logger.prototype.warn);
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'USD' }, plans: [{ monthlyPence: 2900 }] });
      expect(warn.mock.calls.flat().join('\n')).toMatch(/no usable gbp price/);
      await checkout(b, 'GB', 'usd');
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }));
    });

    it('changes nothing without OURS_STANDARD_CURRENCIES: dollars, nothing extra read or kept', async () => {
      vi.stubEnv('OURS_STANDARD_CURRENCIES', undefined);
      const b = await business();
      expect(await view(b, 'GB')).toMatchObject({ pricing: { currency: 'USD' }, plans: [{ monthlyPence: 2900 }] });
      expect(b.client.prices.list).not.toHaveBeenCalled();
      await checkout(b, 'GB', 'usd');
      expect(b.client.prices.list).toHaveBeenCalledWith({ lookup_keys: [b.price.lookup_key], active: true, limit: 1 });
      expect(b.create).toHaveBeenCalledWith(expect.objectContaining({ currency: 'usd' }));
      expect(await b.row()).toMatchObject({ billingCurrency: null });
    });
  });

  // OURS (2026-12-20): the hosted Autumn mirror beside test-mode Stripe
  // (ours/docs/autumn-hosted.md). Autumn is faked by the scheduler fixture.
  describe('hosted Autumn mirror', () => {
    const testMode = {
      OURS_STRIPE_SECRET_KEY: 'rk_test_fictional', OURS_STRIPE_ALLOW_LIVE: undefined, OURS_STANDARD_LIVE_SALES: undefined,
      OURS_STANDARD_TEST_SALES: 'true', OURS_SCHEDULER_STANDARD_MODE: 'test',
    };
    let mirrorLog: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      livemode = false;
      for (const [key, value] of Object.entries(testMode)) vi.stubEnv(key, value);
      mirrorLog = vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    });
    // no copy from one test outlives it
    afterEach(followed);
    // a post saved on its own (no calendar transaction), after its claim
    const schedule = async (org: string) => {
      await plans.claim(org, 'postsScheduled');
      return standardSchedule(db, undefined, org, { id: randomUUID() }, async () => 'saved');
    };
    const warned = () => mirrorLog.mock.calls.filter(([message]) => /mirror is behind/.test(String(message)));
    const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
    const within = { timeout: 5000 };

    it('copies the trial, the paid period and each post to Autumn, and posting never waits for it', async () => {
      const b = await business(true);
      const { customers, calls, control } = enableScheduler(b.org, false, true);
      await b.overview();
      await vi.waitFor(() => expect([...customers.values()].map((c) => c.grants.map((g) => g.included_grant)))
        .toEqual([[3, 15]]), within);
      const [trial] = customers.values();
      // a real test-mode business: an opaque id and its dates, nothing else
      expect(trial.metadata).toEqual({ ks_scheduler: 'ks_scheduler_trial_v1', from: expect.any(String), through: expect.any(String) });
      expect(await schedule(b.org)).toBe('saved');
      await vi.waitFor(() => expect(trial.grants[1]).toMatchObject({ usage: 1, remaining: 14 }), within);

      await b.activate();
      await vi.waitFor(() => expect(customers.size).toBe(2), within);
      const { standardPaidThrough } = await b.row();
      const paid = [...customers.values()][1];
      await vi.waitFor(() => expect(paid.grants.map((g) => [g.included_grant, g.usage, g.expires_at]))
        .toEqual([[5, 0, +standardPaidThrough!], [1_000_000, 0, +standardPaidThrough!]]), within);

      // Autumn unreachable: the post still saves, and the next change catches up
      control.offline = true;
      expect(await schedule(b.org)).toBe('saved');
      await vi.waitFor(() => expect(warned()).toHaveLength(1), within);
      control.offline = false;
      expect(await schedule(b.org)).toBe('saved');
      await vi.waitFor(() => expect(paid.grants[1]).toMatchObject({ usage: 2, remaining: 999_998 }), within);
      // reads and balance writes only: no plan, checkout or billing call
      expect(new Set(calls)).toEqual(new Set(['organization.get', 'plans.list', 'features.list', 'customers.get',
        'customers.get_or_create', 'balances.list', 'balances.create', 'balances.update']));
      expect(errorLog).not.toHaveBeenCalled();
    }, 30_000);

    it('follows a claim given back, so Autumn shows the lower count', async () => {
      const b = await business(true);
      const { customers } = enableScheduler(b.org, false, true);
      await b.overview();
      await vi.waitFor(() => expect(customers.size).toBe(1), within);
      // the first copy finishes before the claims, so neither races it
      await followed();
      const [trial] = customers.values();
      await plans.claim(b.org, 'postsScheduled');
      const spare = await plans.claim(b.org, 'postsScheduled');
      // the save copies both claims, then the second post is never saved
      expect(await standardSchedule(db, undefined, b.org, { id: randomUUID() }, async () => 'saved')).toBe('saved');
      await vi.waitFor(() => expect(trial.grants[1]).toMatchObject({ usage: 2, remaining: 13 }), within);
      await plans.giveBack(b.org, spare);
      await vi.waitFor(() => expect(trial.grants[1]).toMatchObject({ usage: 1, remaining: 14 }), within);
      expect(warned()).toEqual([]);
    }, 30_000);

    it('copies one workspace at a time, so copies never crowd the database', async () => {
      const businesses = [await business(true), await business(true), await business(true)];
      const { customers } = enableScheduler(businesses[0].org, false, true);
      const request = globalThis.fetch;
      let open = 0;
      let most = 0;
      vi.stubGlobal('fetch', (async (...args: Parameters<typeof fetch>) => {
        most = Math.max(most, ++open);
        try {
          return await request(...args);
        } finally {
          open--;
        }
      }) as typeof fetch);
      await Promise.all(businesses.map((b) => b.overview()));
      await Promise.all(businesses.map((b) => schedule(b.org)));
      await followed();
      expect(most).toBe(1);
      expect([...customers.values()].map((c) => c.grants[1].usage)).toEqual([1, 1, 1]);
      expect(warned()).toEqual([]);
    }, 30_000);

    it('leaves other workspaces alone, sends nothing while off, and refuses beside a live key', async () => {
      const ordinary = await business(false);
      const { calls } = enableScheduler(ordinary.org, false, true);
      await ordinary.overview();
      await standardSchedule(db, undefined, ordinary.org, { id: randomUUID() }, async () => 'saved');
      // an older paid plan is never looked at
      await db.oursPlanSubscription.update({ where: { organizationId: ordinary.org }, data: { plan: 'pro' } });
      await standardSchedule(db, undefined, ordinary.org, { id: randomUUID() }, async () => 'saved');
      await settle();
      expect(calls).toEqual([]);
      expect(warned()).toEqual([]);

      // switched off: not even the local lock is taken
      vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS', undefined);
      vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY', undefined);
      const off = await business(true);
      await off.overview();
      expect(await schedule(off.org)).toBe('saved');
      await settle();
      expect(calls).toEqual([]);
      expect(await db.oursUsageCounter.count({ where: { organizationId: off.org, period: 'ks_scheduler_sync' } })).toBe(0);

      // a live Stripe key: nothing is sent, the post still saves
      vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS', 'sandbox');
      vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY', 'am_sk_test_fixture');
      vi.stubEnv('OURS_STRIPE_SECRET_KEY', 'rk_live_fictional');
      vi.stubEnv('OURS_STRIPE_ALLOW_LIVE', 'true');
      vi.stubEnv('OURS_SCHEDULER_STANDARD_MODE', 'live');
      vi.stubEnv('OURS_STANDARD_TEST_SALES', undefined);
      vi.stubEnv('OURS_STANDARD_LIVE_SALES', 'true');
      livemode = true;
      const liveKey = await business(true);
      await liveKey.overview();
      expect(await schedule(liveKey.org)).toBe('saved');
      await vi.waitFor(() => expect(warned().length).toBeGreaterThan(0), within);
      expect(calls).toEqual([]);
    }, 30_000);
  });
});
