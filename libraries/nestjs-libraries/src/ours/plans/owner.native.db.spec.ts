// OURS (2026-12-17): native-shaped direct events, disposable PostgreSQL only.
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkedDeletionOrgs } from '../erasure/account.deletion';
import { digest } from './owner.checkout';
import { OWNER_SCOPE, withOwnerFixture } from './owner.fixture';
import { directRefund, hostedDigest } from './owner.native.test';
import { ownerPayment } from './owner.standard';
import { PlanRepository } from './plan.repository';
import { PlanService } from './plan.service';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const dir = url?.match(/^postgresql:\/\/localqa@localhost:55737\/postgres\?schema=hosted_gate_qa&connection_limit=4&host=(\/private\/tmp\/kn-db\.\w{8})$/)?.[1];
const socket = dir && statSync(dir + '/.s.PGSQL.55737', { throwIfNoEntry: false })?.isSocket();

describe.skipIf(!socket)('direct owner refunds on a stored first purchase', () => {
  const organizationId = randomUUID(), ownerId = randomUUID(), reservationId = randomUUID(), planId = randomUUID();
  const where = { organizationId }, target = { organizationId, ownerId, reservationId };
  const scope = { ...where, hostedScope: OWNER_SCOPE };
  const externalId = 'sub_Test01', customerId = 'cus_Test01', paymentId = 'pi_Test01', invoiceId = 'in_Test01';
  const priceId = 'price_TestMonthly01', id = 'cs_test_Test01', sessionDigest = digest(id);
  const link = { ...scope, paymentProvider: 'stripe', externalId };
  const secret = 'whsec_' + randomBytes(32).toString('hex');
  const page: Partial<Stripe.Checkout.Session> = { id, object: 'checkout.session', livemode: false, mode: 'subscription', status: 'open',
    payment_status: 'unpaid', invoice: null, subscription: null, url: 'https://checkout.stripe.com/c/pay/' + id + '#test' };
  const charge = { id: 'ch_Test01', object: 'charge', customer: customerId, payment_intent: paymentId,
    livemode: false, currency: 'usd', paid: true, amount: 2900, status: 'succeeded', disputed: false,
    refunded: true, amount_refunded: 2900, metadata: {} };
  const refund = { id: 're_Test01', object: 'refund', charge: charge.id, payment_intent: paymentId,
    amount: 2900, currency: 'usd', status: 'succeeded' };
  const list = (...data: object[]) => ({ object: 'list', has_more: false, data });
  const allocation = { id: 'inpay_Test01', object: 'invoice_payment', invoice: invoiceId, livemode: false,
    payment: { type: 'payment_intent', payment_intent: paymentId }, currency: 'usd', amount_paid: 2900, status: 'paid' };
  const start = Math.floor(Date.now() / 1000), end = start + 30 * 86400;
  const period = { paidFrom: new Date(start * 1000), paidThrough: new Date(end * 1000) };
  const item = { id: 'si_Test01', subscription: externalId, quantity: 1, price: { id: priceId, livemode: false,
    currency: 'usd', unit_amount: 2900, type: 'recurring', recurring: { interval: 'month', interval_count: 1 } } };
  const metadata = { ...target, standardCustomer: customerId, plan: SCHEDULER_STANDARD.key };
  const line = { object: 'line_item', invoice: invoiceId, currency: 'usd', amount: 2900, quantity: 1, livemode: false,
    period: { start, end }, pricing: { type: 'price_details', price_details: { price: priceId } },
    parent: { type: 'subscription_item_details', subscription_item_details: {
      subscription: externalId, subscription_item: item.id, proration: false,
    } } };
  const invoice = { object: 'invoice', id: invoiceId, status: 'paid', livemode: false, customer: customerId,
    currency: 'usd', amount_paid: 2900, amount_due: 2900, amount_remaining: 0, billing_reason: 'subscription_create',
    parent: { type: 'subscription_details', subscription_details: { subscription: externalId } },
    lines: list(line), payments: list(allocation) };
  const sub = { object: 'subscription', id: externalId, livemode: false, customer: customerId,
    currency: 'usd', metadata, items: list(item) };
  const intent = { object: 'payment_intent', id: paymentId, customer: customerId, livemode: false,
    amount: 2900, amount_received: 2900, currency: 'usd', status: 'succeeded', latest_charge: charge.id };
  const routes: Record<string, object> = {
    '/v1/account': { object: 'account', id: 'acct_TestOwner01' },
    ['/v1/payment_intents/' + paymentId]: intent,
    '/v1/invoice_payments': list(allocation),
    ['/v1/invoices/' + invoiceId]: invoice,
    ['/v1/subscriptions/' + externalId]: sub,
    '/v1/refunds': list(refund),
  };
  let db: PrismaClient, plans: PlanRepository, billing: PlanService, responses: Record<string, object>;
  const read = vi.fn(async (u: URL) => responses[u.pathname]);
  const unused = vi.fn(async (): Promise<never> => { throw Error('Unexpected fixture call'); });
  const run = (test: (deliver: ReturnType<typeof directRefund>) => Promise<void>) => withOwnerFixture({
    db, signingSecret: 'whsec_fixture_' + randomBytes(32).toString('hex'),
    checkout: unused, customer: unused, subscription: unused, autumn: unused,
  }, () => test(directRefund(target, secret, read)));
  const plan = () => db.oursPlanSubscription.findUniqueOrThrow({ where });
  const payment = () => db.oursOwnerPayment.findUniqueOrThrow({ where: { ...where, paymentId } });
  const org = { id: organizationId };
  const close = () => checkedDeletionOrgs(ownerId, plans, async () => [org], { checked: [organizationId] });
  const terminal = () => db.oursBillingSubscription.updateMany({ where: link, data: {
    state: 'ended', terminal: true, endedAt: new Date(),
  } });

  function signed(over = {}, envelope = {}, offset = 0): [Buffer, string] {
    const payload = JSON.stringify({ id: 'evt_' + randomBytes(12).toString('hex'), object: 'event',
      type: 'charge.refunded', api_version: '2026-02-25.clover', livemode: false,
      data: { object: { ...charge, ...over } }, ...envelope }, null, 2);
    return [Buffer.from(payload), Stripe.webhooks.generateTestHeaderString({
      payload, secret, timestamp: Math.floor(Date.now() / 1000) + offset,
    })];
  }

  beforeEach(async () => {
    for (const [name, value] of Object.entries({
      OURS_OWNER_STANDARD_FIXTURE: OWNER_SCOPE, OURS_ADMISSION_FIXTURE: 'private', OURS_MANAGED_BOOT: 'test',
      FRONTEND_URL: 'https://app.example.invalid', OURS_HOSTED_TRIAL_GUARD: 'true',
      OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
    })) vi.stubEnv(name, value);
    responses = { ...routes };
    db = new PrismaClient({ datasourceUrl: url });
    const store = { model: db } as never;
    plans = new PlanRepository(store, store, store, store);
    billing = new PlanService(plans, undefined);
    await db.user.create({ data: { id: ownerId, email: ownerId + '@example.test', activated: true,
      timezone: 0, providerName: 'LOCAL' } });
    await db.organization.create({ data: { id: organizationId, name: 'Offline',
      users: { create: { userId: ownerId, role: 'SUPERADMIN' } } } });
    await db.oursHostedPilot.create({ data: { ...scope, ...target, planId, revision: 2,
      trialStartedAt: period.paidFrom, trialEndsAt: period.paidThrough } });
    await db.oursHostedChange.create({ data: { ...scope, revision: 2, actor: ownerId, reservationId,
      action: 'reserve', changedAt: period.paidFrom, reason: metadata.plan } });
    await db.oursCheckoutReservation.create({ data: { ...link, id: reservationId, sessionDigest,
      createdAt: period.paidFrom, settledAt: period.paidFrom, outcome: 'completed', ownerGrantId: randomUUID() } });
    await db.oursPlanSubscription.create({ data: { ...link, id: planId, plan: metadata.plan, billingRevision: 1,
      standardPeriodRequired: true, standardPaidFrom: period.paidFrom, standardPaidThrough: period.paidThrough } });
    await db.oursBillingSubscription.create({ data: { ...link, state: 'live', decided: true,
      liveRevision: 1, observedAt: period.paidFrom } });
    const paid = { ...scope, ...target, externalId, customerId, invoiceId, paymentId, ...period, eventId: 'evt_Paid01' };
    await db.oursOwnerReceipt.create({ data: { ...paid, sessionDigest, priceId } });
    await db.oursOwnerPayment.create({ data: { ...paid, revision: 1, allocationEventId: paid.eventId,
      refundRequestedAt: new Date(), review: 'refund-pending' } });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    try {
      await db.$transaction([
        db.oursOwnerPayment.deleteMany({ where }), db.oursOwnerReceipt.deleteMany({ where }),
        db.oursBillingSubscription.deleteMany({ where }), db.oursCheckoutReservation.deleteMany({ where }),
        db.oursHostedChange.deleteMany({ where }), db.oursPlanSubscription.deleteMany({ where }),
        db.oursHostedPilot.deleteMany({ where }), db.userOrganization.deleteMany({ where }),
        db.organization.delete({ where: org }), db.user.delete({ where: { id: ownerId } }),
      ]);
      expect(unused).not.toHaveBeenCalled();
    } finally { await db.$disconnect(); vi.clearAllMocks(); }
  });

  it('checks a test hosted URL and pins the original direct bytes before any read', () => run(async deliver => {
    const check = (over = {}) => hostedDigest({ ...page, ...over } as Stripe.Checkout.Session);
    expect(check()).toBe(sessionDigest);
    for (const over of [{ url: 'https://checkout.stripe.com.evil.invalid/c/pay/' + id },
      { id: 'cs_test_Other' }, { url: 'https://checkout.stripe.com/c/pay/' + id + '?other' },
      { id: 'cs_live_Test01' }, { livemode: true }, { status: 'complete' }]) expect(check(over)).toBeNull();
    const [raw, header] = signed();
    expect(await ownerPayment(raw, header)).toBe(false);
    expect(await deliver(Buffer.concat([raw, Buffer.from(' ')]), header)).toBe(false);
    expect(await deliver(...signed({}, {}, -600))).toBe(false);
    for (const over of [{ account: 'acct_TestOwner01' }, { account: 'acct_Other' }, { context: 'ctx_1' },
      { livemode: true }, { id: 'evt_fixture_test' }, { api_version: 'wrong' }, { type: 'invoice.paid' }])
      expect(await deliver(...signed({}, over))).toBe(false);
    for (const over of [{ livemode: true }, { currency: 'gbp' }, { amount: 1 }, { payment_intent: null as null }])
      expect(await deliver(...signed(over))).toBe(false);
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', priceId);
    expect(await deliver(raw, header)).toBe(false);
    vi.stubEnv('OURS_STRIPE_STANDARD_PRICE_ID', undefined);
    vi.stubEnv('NODE_ENV', 'production');
    expect(await deliver(raw, header)).toBe(false);
    expect(read).not.toHaveBeenCalled();
  }));

  it('isolates account, owner, reservation, customer, charge, invoice, subscription and price mismatches', () => run(async deliver => {
    const original = await payment(), originalPlan = await plan();
    for (const over of [{ customer: 'cus_Other' }, { payment_intent: 'pi_Other' }, { id: 'ch_Other' }])
      expect(await deliver(...signed(over))).toBe(false);
    for (const [path, bad] of [
      ['/v1/account', { object: 'account', id: 'acct_Other' }],
      ['/v1/payment_intents/' + paymentId, { ...intent, customer: 'cus_Other' }],
      ['/v1/invoice_payments', list({ ...allocation, invoice: 'in_Other' })],
      ['/v1/invoice_payments', list({ ...allocation, payment: { type: 'charge', charge: charge.id } })],
      ['/v1/invoices/' + invoiceId, { ...invoice, customer: 'cus_Other' }],
      ['/v1/invoices/' + invoiceId, { ...invoice, lines: list({ ...line, amount: 1 }) }],
      ['/v1/subscriptions/' + externalId, { ...sub, id: 'sub_Other' }],
      ['/v1/subscriptions/' + externalId, { ...sub, items: list({ ...item, price: { ...item.price, id: 'price_Other' } }) }],
      ...['organizationId', 'ownerId', 'reservationId', 'standardCustomer'].map(field =>
        ['/v1/subscriptions/' + externalId, { ...sub, metadata: { ...metadata, [field]: 'other' } }] as const),
    ] as const) {
      responses = { ...routes, [path]: bad };
      expect(await deliver(...signed()), path).toBe(false);
    }
    responses = { ...routes };
    await db.oursOwnerReceipt.update({ where, data: { priceId: 'price_Other' } });
    expect(await deliver(...signed())).toBe(false);
    await db.oursOwnerReceipt.update({ where, data: { priceId } });
    await db.oursCheckoutReservation.updateMany({ where, data: { sessionDigest: digest('cs_test_Other') } });
    expect(await deliver(...signed())).toBe(false);
    expect(await payment()).toEqual(original);
    expect((await billing.current(organizationId)).status).toBe('active');
    expect(await plan()).toEqual(originalPlan);
  }));

  it('stops real access, resolves one metadata-free refund and never infers cancellation or revives on replay', () => run(async deliver => {
    const event = signed({}, { id: 'evt_Original' });
    expect((await billing.current(organizationId)).status).toBe('active');
    expect(await deliver(...event)).toBe(true);
    expect(read.mock.calls.map(([u]) => u.pathname)).toEqual(Object.keys(routes));
    const query = (path: string) => read.mock.calls.find(([u]) => u.pathname === path)[0].searchParams;
    expect(query('/v1/invoice_payments').get('payment[type]')).toBe('payment_intent');
    expect(query('/v1/invoice_payments').get('payment[payment_intent]')).toBe(paymentId);
    expect(query('/v1/invoices/' + invoiceId).get('expand[0]')).toBe('payments');
    expect(query('/v1/refunds').get('charge')).toBe(charge.id);
    expect(await payment()).toMatchObject({ refundId: refund.id, review: null, refundUnconfirmed: false });
    expect((await billing.current(organizationId)).status).toBe('ended');
    await expect(billing.claim(organizationId, 'postsScheduled')).rejects.toMatchObject({ status: 403 });
    await expect(close()).rejects.toMatchObject({ status: 409, response: { deletionBlocked: 'subscription' } });
    expect(await deliver(...event)).toBe(true);
    expect(await deliver(...signed({ metadata: { forged: 'value' } }, { id: 'evt_Original' }))).toBe(false);
    responses['/v1/refunds'] = list({ ...refund, id: 're_Other' });
    expect(await deliver(...event)).toBe(false);
    expect(await deliver(...signed({ refunded: false, amount_refunded: 1 }))).toBe(false);
    expect(await payment()).toMatchObject({ refundId: refund.id, review: null });
    expect(await plan()).toMatchObject({ billingRevision: 2, plan: 'trial' });
    await terminal();
    expect(await close()).toEqual([org]);
    expect(await deliver(...event)).toBe(false);
    expect(await plan()).toMatchObject({ closedAt: expect.any(Date), billingRevision: 2 });
  }));

  it.each([
    ['partial charge', { amount_refunded: 100, refunded: false }, {}],
    ['truncated signed list', { refunds: { ...list(refund), has_more: true } }, {}],
    ['conflicting signed ID', { refunds: list({ ...refund, id: 're_Other' }) }, {}],
    ['paginated refunds', {}, { '/v1/refunds': { ...list(refund), has_more: true } }],
    ['multiple refunds', {}, { '/v1/refunds': list(refund, { ...refund, id: 're_Other' }) }],
    ['missing refunds', {}, { '/v1/refunds': list() }],
    ['failed refund read', {}, { '/v1/refunds': undefined }],
    ['pending refund', {}, { '/v1/refunds': list({ ...refund, status: 'pending' }) }],
    ['wrong charge', {}, { '/v1/refunds': list({ ...refund, charge: 'ch_Other' }) }],
    ['wrong intent', {}, { '/v1/refunds': list({ ...refund, payment_intent: 'pi_Other' }) }],
    ['wrong amount', {}, { '/v1/refunds': list({ ...refund, amount: 1 }) }],
    ['missing mapping', {}, { '/v1/invoice_payments': list() }],
    ['failed mapping read', {}, { '/v1/invoice_payments': undefined }],
    ['failed invoice read', {}, { ['/v1/invoices/' + invoiceId]: undefined }],
    ['failed subscription read', {}, { ['/v1/subscriptions/' + externalId]: undefined }],
    ['paginated mapping', {}, { '/v1/invoice_payments': { ...list(allocation), has_more: true } }],
    ['multiple invoices', {}, { '/v1/invoice_payments': list(allocation, { ...allocation, invoice: 'in_Other' }) }],
    ['unexpanded invoice', {}, { ['/v1/invoices/' + invoiceId]: { ...invoice, payments: undefined } }],
  ] as const)('holds closure after a separate billing end for %s until exact proof', (name, over, bad) => run(async deliver => {
    responses = { ...routes, ...bad };
    expect(await deliver(...signed(over))).toBe(false);
    expect((await billing.current(organizationId)).status).toBe('ended');
    expect(await payment()).toMatchObject({ review: 'refund-unconfirmed', refundUnconfirmed: true, refundId: null });
    await terminal();
    await expect(close()).rejects.toMatchObject({ status: 409, response: { deletionBlocked: 'pending' } });
    responses = { ...routes };
    expect(await deliver(...signed({ refunds: list(refund) }))).toBe(true);
    expect(await close()).toEqual([org]);
  }));

  it('commits the stop before the refund lookup and rejects a stale result after a newer hold', () => run(async deliver => {
    await db.oursOwnerPayment.update({ where: { ...where, paymentId }, data: { review: null, refundRequestedAt: null } });
    let release: () => void;
    const waiting = new Promise<void>(resolve => {
      read.mockImplementation(async u => {
        if (u.pathname === '/v1/refunds') {
          resolve();
          await new Promise<void>(resume => { release = resume; });
        }
        return responses[u.pathname];
      });
    });
    const event = signed(), first = deliver(...event);
    await waiting;
    try {
      expect((await billing.current(organizationId)).status).toBe('ended');
      expect(await payment()).toMatchObject({ review: 'refund-unconfirmed', refundId: null });
      expect(await deliver(...signed({ refunded: false, amount_refunded: 1 }))).toBe(false);
      await terminal();
      await expect(close()).rejects.toMatchObject({ status: 409, response: { deletionBlocked: 'pending' } });
    } finally {
      read.mockImplementation(async u => responses[u.pathname]);
      release();
    }
    expect(await first).toBe(false);
    expect(await payment()).toMatchObject({ review: 'refund-unconfirmed', refundId: null });
    expect(await deliver(...event)).toBe(true);
    expect(await close()).toEqual([org]);
  }));

  it('keeps a newer paid period when the first charge is refunded', () => run(async deliver => {
    await db.oursPlanSubscription.update({ where, data: { billingRevision: 2,
      standardPaidFrom: period.paidThrough, standardPaidThrough: new Date((end + 30 * 86400) * 1000) } });
    expect(await deliver(...signed())).toBe(true);
    expect(await payment()).toMatchObject({ refundId: refund.id });
    expect(await plan()).toMatchObject({ billingRevision: 2, plan: metadata.plan, standardPaidFrom: period.paidThrough });
  }));
});
