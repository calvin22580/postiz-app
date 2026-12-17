// OURS (2026-12-17): begin with a consumed checkout reservation. Disposable
// PostgreSQL only, synthetic SDK signatures and in-memory provider reads.
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as capability from '../publishing/facebook.capability';
import { checkedDeletionOrgs, holdDeletionOrgs } from '../erasure/account.deletion';
import { customerFor, digest } from './owner.checkout';
import { OWNER_ACCOUNT, OWNER_PRICE, OWNER_SCOPE, withOwnerFixture } from './owner.fixture';
import { ownerPayment, refundOwnerPayment } from './owner.standard';
import { PlanRepository } from './plan.repository';
import { paidSubscription } from './plan.stripe.fixture';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const dir = url?.match(/^postgresql:\/\/localqa@localhost:55737\/postgres\?schema=hosted_gate_qa&connection_limit=4&host=(\/private\/tmp\/kn-db\.\w{8})$/)?.[1];
const socket = dir && statSync(dir + '/.s.PGSQL.55737', { throwIfNoEntry: false })?.isSocket();

describe.skipIf(!socket)('signed offline owner reconciliation', () => {
  const organizationId = randomUUID(), ownerId = randomUUID(), reservationId = randomUUID();
  const where = { organizationId };
  const ownerGrantId = randomUUID(), generation = randomUUID();
  const destination = { organizationId, ownerId, integrationId: randomUUID(), pageId: '81202' };
  const audit = { actor: 'fixture', reason: 'offline' };
  const grant = { ...destination, ...audit, generation, membershipId: randomUUID(), boot: 'test', active: 'PILOT' as const };
  const revoked: { active: null; revokedAt: Date } = { active: null, revokedAt: new Date() };
  const scope = { ...where, hostedScope: OWNER_SCOPE };
  const externalId = 'sub_fixture_test', customer = customerFor(reservationId);
  const metadata = { organizationId, ownerId, reservationId, plan: SCHEDULER_STANDARD.key, standardCustomer: customer };
  const secret = 'whsec_fixture_' + randomBytes(32).toString('hex');
  const month = 30 * 86400;
  let db: PrismaClient, plans: PlanRepository, start: number, sub: Stripe.Subscription;
  const owned = async () => [{ id: organizationId }];
  const close = (hold?: Awaited<ReturnType<typeof holdDeletionOrgs>>) =>
    checkedDeletionOrgs(ownerId, plans, owned, { checked: [organizationId], hold });
  const state = () => db.oursPlanSubscription.findUniqueOrThrow({ where });
  const payment = (id: string) => db.oursOwnerPayment.findUniqueOrThrow({ where: { paymentId: 'pi_fixture_' + id } });
  const subscription = vi.fn(async () => sub);
  const invoiceRead = vi.fn(async (_id: string): Promise<Stripe.Invoice> => { throw Error('unavailable'); });
  const refund = vi.fn(async () => { throw Error('accepted but response lost'); });
  function charge(id: string, returned = false, invoice = id) {
    const key = 'ch_fixture_' + id, pi = 'pi_fixture_' + id;
    return {
      id: key, payment_intent: pi, customer, object: 'charge', status: 'succeeded', paid: true,
      livemode: false, currency: 'usd', amount: 2900, disputed: false,
      metadata: { ...metadata, invoiceId: 'in_fixture_' + invoice, externalId },
      refunded: returned, amount_refunded: returned ? 2900 : 0,
      refunds: { has_more: false, data: returned ? [{
        id: 're_fixture_' + id, payment_intent: pi, charge: key, object: 'refund', status: 'succeeded',
        amount: 2900, currency: 'usd',
      }] : [] },
    } as unknown as Stripe.Charge;
  }
  const read = vi.fn(async (id: string) => charge(id.slice('pi_fixture_'.length)));
  const run = (fn: () => Promise<void>) => withOwnerFixture({
    db, subscription, invoice: invoiceRead, refund, charge: read, signingSecret: secret,
    lookupCheckout: async () => ({ account: OWNER_ACCOUNT, pages: [{
      id: 'cs_fixture_1', object: 'checkout.session', status: 'complete', subscription: externalId, metadata,
      mode: 'subscription', currency: 'usd', livemode: false, customer, client_reference_id: organizationId,
    } as unknown as Stripe.Checkout.Session] }),
    customer: async id => ({ id, livemode: false, metadata } as unknown as Stripe.Customer),
    checkout: async () => { throw Error('no replacement'); }, autumn: async () => { throw Error('no network'); },
  }, fn);
  function bill(id: string, from = start, cycle = false) {
    sub = paidSubscription({ id: externalId, metadata, customer }, SCHEDULER_STANDARD, 'usd');
    const item = sub.items.data[0], invoice = sub.latest_invoice as Stripe.Invoice;
    item.price.id = OWNER_PRICE;
    item.current_period_start = from;
    item.current_period_end = from + month;
    Object.assign(invoice, { object: 'invoice', customer, id: 'in_fixture_' + id,
      billing_reason: cycle ? 'subscription_cycle' : 'subscription_create' });
    const line = invoice.lines.data[0], allocation = invoice.payments.data[0];
    line.pricing.price_details.price = OWNER_PRICE;
    line.period = { start: from, end: from + month };
    line.invoice = allocation.invoice = invoice.id;
    allocation.payment.payment_intent = 'pi_fixture_' + id;
    return invoice;
  }
  function deliver(type: string, object: object, account = OWNER_ACCOUNT, id = 'evt_fixture_' + randomUUID()) {
    const payload = JSON.stringify({ object: 'event', id, account, livemode: false,
      type, data: { object } });
    return ownerPayment(Buffer.from(payload), Stripe.webhooks.generateTestHeaderString({ payload, secret }));
  }
  const paid = (invoice: Stripe.Invoice) => deliver('invoice.paid', invoice);
  function cancel(at = Math.floor(Date.now() / 1000)) {
    sub = { ...sub, status: 'canceled', ended_at: at };
    return deliver('customer.subscription.deleted', sub);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(capability, 'pilotBoot').mockReturnValue('test');
    read.mockReset();
    for (const [name, value] of Object.entries({
      OURS_OWNER_STANDARD_FIXTURE: OWNER_SCOPE, OURS_ADMISSION_FIXTURE: 'private', OURS_MANAGED_BOOT: 'test',
      FRONTEND_URL: 'https://app.example.invalid', OURS_HOSTED_TRIAL_GUARD: 'true',
      OURS_TRIAL_ONLY: 'true', DISABLE_REGISTRATION: 'true',
    })) vi.stubEnv(name, value);
    db = new PrismaClient({ datasourceUrl: url });
    const store = { model: db } as never;
    plans = new PlanRepository(store, store, store, store);
    await db.user.create({ data: { id: ownerId, email: ownerId + '@example.test', timezone: 0,
      activated: true, providerName: 'LOCAL' } });
    await db.organization.create({ data: { id: organizationId, name: 'Test',
      users: { create: { userId: ownerId, role: 'SUPERADMIN' } } } });
    start = Math.floor(Date.now() / 1000);
    const startedAt = new Date(start * 1000), trialEndsAt = new Date(+startedAt + 86400_000);
    const planId = randomUUID();
    await db.oursHostedPilot.create({ data: { ...scope, ownerId, planId, revision: 2, reservationId,
      trialStartedAt: startedAt, trialEndsAt } });
    await db.oursHostedChange.create({ data: { ...scope, revision: 2, action: 'reserve', reservationId,
      actor: ownerId, changedAt: startedAt, reason: metadata.plan } });
    await db.oursPlanSubscription.create({ data: { ...scope, id: planId, plan: 'trial', startedAt, trialEndsAt } });
    await db.oursFacebookScope.create({ data: { ...where, ownerId, ...audit, generation, customer: true } });
    await db.oursFacebookPilot.create({ data: destination });
    await db.oursFacebookGrant.create({ data: { ...grant, id: ownerGrantId, connectedAt: startedAt } });
    await db.oursCheckoutReservation.create({ data: { ...scope, id: reservationId, externalId, ownerGrantId,
      sessionDigest: digest('cs_fixture_1'), createdAt: startedAt, paymentProvider: 'stripe' } });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    try {
      await db.$transaction([
        db.oursFacebookGrant.deleteMany({ where }), db.oursFacebookScope.deleteMany({ where }),
        db.oursFacebookPilot.deleteMany({ where }), db.oursOwnerDispute.deleteMany({ where }),
        db.oursOwnerPayment.deleteMany({ where }), db.oursOwnerReceipt.deleteMany({ where }),
        db.oursBillingSubscription.deleteMany({ where }), db.oursCheckoutReservation.deleteMany({ where }),
        db.oursHostedChange.deleteMany({ where }), db.oursPlanSubscription.deleteMany({ where }),
        db.oursHostedPilot.deleteMany({ where }), db.userOrganization.deleteMany({ where }),
        db.organization.delete({ where: { id: organizationId } }), db.user.delete({ where: { id: ownerId } }),
      ]);
    } finally { await db.$disconnect(); }
  });

  it.each([false, true])('requires a complete read after the latest hold, prior hold = %s', prior => run(async () => {
    const first = bill('one'), active = structuredClone(sub);
    expect(await paid(first)).toBe(true);
    if (prior) {
      first.payments.has_more = true;
      expect(await cancel()).toBe(true);
      first.payments.has_more = false;
    }
    let release: () => void;
    const waiting = new Promise<void>(resolve => subscription.mockImplementationOnce(async () => {
      resolve();
      await new Promise<void>(resume => { release = resume; });
      return active;
    }));
    const replay = paid(first);
    await waiting;
    first.payments.has_more = true;
    try {
      expect(await cancel()).toBe(true);
      await expect(close()).rejects.toMatchObject({ status: 409 });
    } finally { release(); }
    await replay;
    expect(await state()).toMatchObject({ plan: 'trial' });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    first.payments.has_more = false;
    expect(await cancel()).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  const checkout = (invoice: string | Stripe.Invoice) => ({
    object: 'checkout.session', id: 'cs_fixture_1', metadata, mode: 'subscription', livemode: false,
    customer, subscription: externalId, client_reference_id: organizationId, currency: 'usd',
    status: 'complete', amount_total: 2900, payment_status: 'paid', invoice,
  });

  it('rejects unrelated paid sessions before storing evidence or reading the subscription', () => run(async () => {
    const first = bill('one'), page = checkout(first.id);
    const completed = 'checkout.session.completed';
    expect(await deliver(completed, page, 'acct_fixture_other')).toBe(false);
    for (const over of [
      { id: 'cs_fixture_other' }, { customer: 'cus_fixture_other' }, { subscription: 'sub_fixture_other' },
      { metadata: { ...metadata, ownerId: 'other' } }, { metadata: { ...metadata, reservationId: 'other' } },
      { client_reference_id: 'other' }, { invoice: 'not-an-invoice' }, { invoice: null },
      { invoice: { ...first, customer: 'cus_fixture_other' } }, { livemode: true }, { amount_total: 1 },
    ]) expect(await deliver(completed, { ...page, ...over })).toBe(false);
    expect(subscription).not.toHaveBeenCalled();
    expect(invoiceRead).not.toHaveBeenCalled();
    expect(await db.oursOwnerPayment.count({ where })).toBe(0);
  }));

  for (const revoke of [false, true]) {
    it.each([
      ['cancel', 'invoice', 'refund'], ['cancel', 'refund', 'invoice'],
      ['invoice', 'cancel', 'refund'], ['invoice', 'refund', 'cancel'],
      ['refund', 'invoice', 'cancel'], ['refund', 'cancel', 'invoice'],
    ] as const)('reconciles delayed Checkout A after void B, revoked=' + revoke + ', %s → %s → %s',
      (...order) => run(async () => {
        await db.oursCheckoutReservation.update({ where: { id: reservationId }, data: { externalId: null } });
        if (revoke) await db.oursFacebookGrant.update({ where: { id: ownerGrantId }, data: revoked });
        const first = bill('one'), active = structuredClone(sub);
        const event = 'evt_fixture_' + randomUUID();
        const complete = () => deliver('checkout.session.completed', checkout(first.id), OWNER_ACCOUNT, event);
        const hold = { ...scope, ownerId, reservationId, externalId, customerId: customer, invoiceId: first.id,
          paymentId: 'checkout/' + first.id, review: 'unallocated', eventId: event, holdVersion: 0 };
        sub.latest_invoice = first.id;
        subscription.mockRejectedValueOnce(Error('unavailable'));
        expect(await complete()).toBe(false);
        expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([hold]);
        expect(await db.oursCheckoutReservation.findUniqueOrThrow({ where: { id: reservationId } }))
          .toMatchObject({ externalId: null, settledAt: null });
        expect(await complete()).toBe(false);
        expect(await db.oursCheckoutReservation.findUniqueOrThrow({ where: { id: reservationId } }))
          .toMatchObject({ externalId, settledAt: null });
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime((start + month + 10) * 1000);
        const last = bill('last', start + month, true);
        Object.assign(last, { status: 'void', amount_paid: 0 });
        last.payments.data = [];
        expect(await complete()).toBe(false);
        expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([hold]);
        expect(await paid({ ...first, customer: 'cus_fixture_other' })).toBe(false);
        const returned = () => deliver('charge.refunded', charge('one', true));
        const steps = {
          cancel: async () => {
            expect(await cancel()).toBe(true);
            expect(await db.oursBillingSubscription.findFirstOrThrow({ where })).toMatchObject({ terminal: true });
          },
          invoice: async () => {
            subscription.mockRejectedValueOnce(Error('still unavailable'));
            expect(await paid(first)).toBe(false);
            expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
              invoiceId: first.id, paymentId: 'pi_fixture_one', revision: null, allocationEventId: expect.any(String),
              review: order.indexOf('refund') < order.indexOf('invoice') ? null : 'unallocated',
            }]);
          },
          refund: async () => {
            expect(await deliver('charge.refunded', charge('one', true), 'acct_fixture_other')).toBe(false);
            await expect(close()).rejects.toMatchObject({ status: 409 });
            expect(await returned()).toBe(true);
          },
        };
        for (const step of order) {
          await expect(close()).rejects.toMatchObject({ status: 409 });
          await steps[step]();
          expect(await complete()).toBe(false);
          expect(await state()).toMatchObject({ closedAt: null, plan: 'trial', standardPaidThrough: null });
        }
        expect(await close()).toEqual(await owned());
        sub = active;
        vi.setSystemTime(start * 1000);
        expect(await complete()).toBe(false);
        expect(await paid(first)).toBe(false);
        expect(await returned()).toBe(true);
        expect(await state()).toMatchObject({ closedAt: expect.any(Date), plan: 'trial', standardPaidThrough: null });
        expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
        expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
          ...scope, ownerId, reservationId, externalId, customerId: customer, invoiceId: first.id,
          paymentId: 'pi_fixture_one', revision: null, review: null, refundId: 're_fixture_one',
        }]);
      }));
  }

  it('commits the async paid hold before a stalled read and serializes cancellation with its stale reply', () => run(async () => {
    const first = bill('one'), active = structuredClone(sub);
    let release: () => void;
    const waiting = new Promise<void>(resolve => subscription.mockImplementationOnce(async () => {
      resolve();
      await new Promise<void>(resume => { release = resume; });
      return active;
    }));
    const early = deliver('checkout.session.async_payment_succeeded', checkout(first.id));
    await waiting;
    try {
      expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
        paymentId: 'checkout/' + first.id, review: 'unallocated', holdVersion: 0,
      }]);
      const last = bill('last');
      Object.assign(last, { status: 'void', amount_paid: 0 });
      last.payments.data = [];
      expect(await cancel()).toBe(true);
      await expect(close()).rejects.toMatchObject({ status: 409 });
    } finally { release(); }
    expect(await early).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'unallocated', revision: null });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await close()).toEqual(await owned());
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
  }));

  it('keeps an early refund of a different payment on A separate from the paid Checkout', () => run(async () => {
    const first = bill('one');
    sub.latest_invoice = first.id;
    expect(await deliver('charge.refunded', charge('extra', true, 'one'))).toBe(true);
    expect(await deliver('checkout.session.completed', checkout(first.id))).toBe(false);
    expect(await payment('extra')).toMatchObject({ refundId: 're_fixture_extra', allocationEventId: null });
    expect(await db.oursOwnerPayment.count({ where: { ...where, review: 'unallocated' } })).toBe(1);
    expect(await deliver('checkout.session.completed', checkout(first))).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'unallocated', revision: null });
    expect(await db.oursOwnerPayment.count({ where })).toBe(2);
  }));

  it('attributes A by ID without granting on the current paid bill B', () => run(async () => {
    const first = bill('one'), complete = () => deliver('checkout.session.completed', checkout(first.id));
    const last = bill('last', start + month, true);
    invoiceRead.mockResolvedValueOnce(last);
    expect(await complete()).toBe(false);
    expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{ paymentId: 'checkout/' + first.id }]);
    invoiceRead.mockResolvedValueOnce(first);
    expect(await complete()).toBe(false);
    expect(invoiceRead).toHaveBeenLastCalledWith(first.id);
    expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
      paymentId: 'pi_fixture_one', invoiceId: first.id, review: 'unallocated', revision: null,
    }]);
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
    expect(await state()).toMatchObject({ plan: 'trial', billingRevision: 0 });
  }));

  it('requires a fresh exact read of truncated A after B, even with complete signed redelivery', () => run(async () => {
    const first = bill('one'), complete = () => deliver('checkout.session.completed', checkout(first.id));
    const last = bill('last');
    Object.assign(last, { status: 'void', amount_paid: 0 });
    last.payments.data = [];
    invoiceRead.mockResolvedValueOnce({ ...first, customer: 'cus_fixture_other' });
    expect(await complete()).toBe(false);
    expect(invoiceRead).toHaveBeenCalledExactlyOnceWith(first.id);
    expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{ paymentId: 'checkout/' + first.id }]);
    expect(await paid({ ...first, payments: { ...first.payments, has_more: true } })).toBe(false);
    expect(await cancel()).toBe(true);
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await paid(first)).toBe(false);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    invoiceRead.mockResolvedValueOnce(last);
    expect(await complete()).toBe(false);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    invoiceRead.mockResolvedValueOnce(first);
    expect(await complete()).toBe(false);
    expect(invoiceRead).toHaveBeenLastCalledWith(first.id);
    expect(await db.oursOwnerPayment.count({ where: { ...where, review: { not: null } } })).toBe(0);
    expect(await close()).toEqual(await owned());
  }));

  it('recovers the exact Checkout after lookup failure once, including legacy receipt replay', () => run(async () => {
    const first = bill('one');
    const complete = () => deliver('checkout.session.completed', checkout(first.id));
    subscription.mockRejectedValueOnce(Error('unavailable'));
    expect(await complete()).toBe(false);
    expect(await complete()).toBe(true);
    const receipt = await db.oursOwnerReceipt.findUniqueOrThrow({ where });
    expect(await paid(first)).toBe(true);
    expect(await db.oursOwnerPayment.count({ where })).toBe(1);
    await db.oursOwnerPayment.deleteMany({ where });
    sub.latest_invoice = first.id;
    expect(await complete()).toBe(false);
    expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
      paymentId: receipt.paymentId, revision: 1, review: null, allocationEventId: null,
    }]);
    expect(await db.oursOwnerReceipt.findUniqueOrThrow({ where })).toEqual(receipt);
    expect(await state()).toMatchObject({ plan: metadata.plan, billingRevision: 1 });
    sub.latest_invoice = first;
    expect(await cancel()).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('retains a pre-binding debit across a lost checkout reply and a later void bill', () => run(async () => {
    await db.oursCheckoutReservation.update({ where: { id: reservationId }, data: { externalId: null, sessionDigest: null } });
    const first = bill('one');
    expect(await paid({ ...first, customer: 'cus_fixture_other' })).toBe(false);
    expect(await db.oursOwnerPayment.count({ where })).toBe(0);
    expect(await paid(first)).toBe(false);
    expect(await db.oursCheckoutReservation.findUniqueOrThrow({ where: { id: reservationId } }))
      .toMatchObject({ externalId: null, sessionDigest: null, settledAt: null });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime((start + month + 10) * 1000);
    const last = bill('last', start + month, true);
    Object.assign(last, { status: 'void', amount_paid: 0 });
    last.payments.data = [];
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await payment('one')).toMatchObject({ ...scope, ownerId, reservationId, externalId, customerId: customer,
      invoiceId: first.id, review: 'unallocated', revision: null });
    expect(await paid(first)).toBe(false);
    expect(await db.oursOwnerPayment.count({ where })).toBe(1);
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  const disputeFor = (id: string) => ({
    id: 'dp_fixture_' + id, object: 'dispute', charge: 'ch_fixture_' + id, payment_intent: 'pi_fixture_' + id,
    livemode: false, amount: 2900, currency: 'usd', status: 'needs_response',
  });

  it('holds a partial renewal dispute through lookup failure, redelivery and cancellation', () => run(async () => {
    expect(await paid(bill('one'))).toBe(true);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime((start + month) * 1000);
    const next = bill('two', start + month, true);
    expect(await paid(next)).toBe(true);
    const dispute = { ...disputeFor('two'), amount: 100 };
    for (const invalid of [{ currency: 'gbp' }, { amount: -1 }, { amount: 1.5 }, { amount: 0 }]) {
      expect(await deliver('charge.dispute.created', { ...dispute, ...invalid })).toBe(false);
    }
    expect(await db.oursOwnerDispute.count({ where })).toBe(0);
    read.mockRejectedValueOnce(Error('unavailable'));
    expect(await deliver('charge.dispute.created', dispute)).toBe(false);
    expect(read).toHaveBeenCalledExactlyOnceWith(dispute.payment_intent);
    expect(await db.oursOwnerDispute.findMany({ where })).toMatchObject([{
      ...scope, ownerId, reservationId, paymentId: dispute.payment_intent, amountCents: 100, closedEventId: null,
    }]);
    expect(await payment('one')).toMatchObject({ review: null });
    expect(await payment('two')).toMatchObject({ review: 'dispute-unverified', disputeId: dispute.id });
    expect(await state()).toMatchObject({ plan: 'trial', trialEndsAt: new Date() });
    expect(await paid(next)).toBe(false);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    const closed = { ...dispute, status: 'lost' };
    expect(await deliver('charge.dispute.closed', { ...closed, amount: 2900 })).toBe(false);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.dispute.closed', closed)).toBe(true);
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    expect(await payment('two')).toMatchObject({ review: null, disputeOutcome: 'lost' });
    expect(await close()).toEqual(await owned());
  }));

  it('holds an unsupported dispute amount even after a signed close', () => run(async () => {
    expect(await paid(bill('one'))).toBe(true);
    const dispute = { ...disputeFor('one'), amount: 3000, status: 'lost' };
    expect(await deliver('charge.dispute.closed', dispute)).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'dispute-unverified', disputeOutcome: null });
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
  }));

  it.each(['missing', 'reconnected', 'boot'])('rejects a stale or absent grant binding (%s)', fault => run(async () => {
    if (fault === 'missing') await db.oursCheckoutReservation.update({
      where: { id: reservationId }, data: { ownerGrantId: null },
    });
    if (fault === 'reconnected') await db.oursFacebookScope.update({ where, data: { generation: randomUUID() } });
    if (fault === 'boot') await db.oursFacebookGrant.update({ where: { id: ownerGrantId }, data: { boot: 'other' } });
    expect(await paid(bill('one'))).toBe(false);
    expect(await payment('one')).toMatchObject({ revision: null, review: 'cancel-refund-review' });
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
  }));

  it('keeps a partial loss on a revoked debit open for the remaining balance', () => run(async () => {
    const first = bill('one'), dispute = { ...disputeFor('one'), amount: 100 };
    await db.oursFacebookGrant.update({ where: { id: ownerGrantId }, data: revoked });
    read.mockRejectedValueOnce(Error('unavailable'));
    expect(await deliver('charge.dispute.created', dispute)).toBe(false);
    expect(await paid(first)).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'dispute-unverified', revision: null });
    expect(await deliver('charge.dispute.closed', { ...dispute, status: 'lost' })).toBe(true);
    expect(await cancel()).toBe(true);
    expect(await payment('one')).toMatchObject({ review: 'unallocated', disputeOutcome: 'lost' });
    expect(await refundOwnerPayment(organizationId, first.id, dispute.payment_intent)).toBe(false);
    await expect(close()).rejects.toMatchObject({ status: 409 });
  }));

  it.each([false, true])('holds a revoked shared checkout, invoice first = %s', invoiceFirst => run(async () => {
    await db.oursCheckoutReservation.update({ where: { id: reservationId }, data: { externalId: null } });
    await db.oursFacebookGrant.update({ where: { id: ownerGrantId }, data: revoked });
    // A replacement for the very same owner and Page must not authorise this URL.
    await db.oursFacebookGrant.create({ data: { ...grant, connectedAt: new Date() } });
    const first = bill('one');
    const complete = () => deliver('checkout.session.completed', checkout(first.id));
    if (invoiceFirst) expect(await paid(first)).toBe(false);
    expect(await complete()).toBe(false);
    expect(await Promise.all([paid(first), complete()])).toEqual([false, false]);
    expect(await state()).toMatchObject({ plan: 'trial', billingRevision: 0, standardPaidThrough: null });
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
    expect(await db.oursOwnerPayment.findMany({ where })).toMatchObject([{
      ...scope, ownerId, reservationId, externalId, paymentId: 'pi_fixture_one', invoiceId: first.id,
      revision: null, review: 'cancel-refund-review', refundRequestedAt: null,
    }]);
    const returned = () => deliver('charge.refunded', charge('one', true));
    await expect(refundOwnerPayment(organizationId, first.id, 'pi_fixture_one')).rejects.toThrow('response lost');
    expect(await refundOwnerPayment(organizationId, first.id, 'pi_fixture_one')).toBe(false);
    expect(refund).toHaveBeenCalledOnce();
    if (invoiceFirst) expect(await returned()).toBe(true);
    else expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    if (invoiceFirst) expect(await cancel()).toBe(true);
    else expect(await returned()).toBe(true);
    expect(await paid(first)).toBe(false);
    expect(await close()).toEqual(await owned());
  }));

  it.each([false, true])('waits for competing grant revocation, renewal = %s', renewal => run(async () => {
    if (renewal) {
      expect(await paid(bill('one'))).toBe(true);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime((start + month) * 1000);
    }
    const before = await state(), receipt = await db.oursOwnerReceipt.findUnique({ where });
    const next = bill('next', renewal ? start + month : start, renewal);
    let settlement: Promise<boolean>;
    await db.$transaction(async tx => {
      await tx.oursFacebookGrant.update({ where: { id: ownerGrantId }, data: revoked });
      const [writer] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      settlement = paid(next);
      // Observe a real row lock wait, then let the revocation commit.
      await vi.waitFor(async () => {
        const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS(SELECT FROM pg_stat_activity WHERE ${writer.pid} = ANY(pg_blocking_pids(pid))
            AND query LIKE '%ours_facebook_grant%') AS waiting`;
        expect(row.waiting).toBe(true);
      });
    });
    expect(await settlement).toBe(false);
    expect(await paid(next)).toBe(false);
    expect(await state()).toMatchObject({ plan: before.plan, billingRevision: before.billingRevision,
      standardPaidFrom: before.standardPaidFrom, standardPaidThrough: before.standardPaidThrough });
    expect(await db.oursOwnerReceipt.findUnique({ where })).toEqual(receipt);
    expect(await payment('next')).toMatchObject({ revision: null, review: 'cancel-refund-review' });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', charge('next', true))).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('matches a signed dispute before first allocation when charge lookup failed', () => run(async () => {
    const first = bill('one'), dispute = disputeFor('one');
    read.mockRejectedValueOnce(Error('unavailable'));
    expect(await deliver('charge.dispute.created', dispute)).toBe(false);
    expect(await paid(first)).toBe(false);
    expect(await state()).toMatchObject({ plan: 'trial', billingRevision: 0 });
    expect(await payment('one')).toMatchObject({ disputeId: dispute.id, review: 'dispute-unverified' });
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    expect(await paid(first)).toBe(false);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.dispute.closed', { ...dispute, status: 'lost' })).toBe(true);
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('scopes early notices to the signing account and payment even while the lookup waits', () => run(async () => {
    const first = bill('one');
    expect(await deliver('charge.dispute.created', disputeFor('one'), 'acct_fixture_other')).toBe(false);
    let release: () => void;
    const waiting = new Promise<void>(resolve => read.mockImplementationOnce(async () => {
      resolve();
      await new Promise<void>(resume => { release = resume; });
      throw Error('unavailable');
    }));
    const early = deliver('charge.dispute.created', disputeFor('other'));
    await waiting;
    try {
      expect(await paid(first)).toBe(true);
      expect(await paid(bill('other'))).toBe(false);
      expect(await payment('other')).toMatchObject({ review: 'dispute-unverified', disputeId: 'dp_fixture_other' });
      expect(await cancel()).toBe(true);
      await expect(close()).rejects.toMatchObject({ status: 409 });
    } finally { release(); }
    expect(await early).toBe(false);
    expect(await deliver('charge.dispute.closed', { ...disputeFor('other'), status: 'lost' })).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('allows one audited refund of a won duplicate only after a clean charge read', () => run(async () => {
    expect(await paid(bill('one'))).toBe(true);
    const extra = bill('extra'), dispute = disputeFor('extra');
    expect(await paid(extra)).toBe(false);
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    const request = () => refundOwnerPayment(organizationId, extra.id, dispute.payment_intent);
    expect(await request()).toBe(false);
    expect(await deliver('charge.dispute.closed', { ...dispute, status: 'won' })).toBe(true);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    for (const over of [{ disputed: true }, { amount_refunded: 1 }, { id: 'ch_fixture_wrong' }]) {
      read.mockResolvedValueOnce({ ...charge('extra'), ...over });
      expect(await request()).toBe(false);
    }
    const results = await Promise.allSettled([request(), request()]);
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
    expect(await request()).toBe(false);
    expect(refund).toHaveBeenCalledExactlyOnceWith(dispute.payment_intent, OWNER_SCOPE + '/refund/' + dispute.payment_intent);
    expect(await payment('extra')).toMatchObject({ disputeId: dispute.id, disputeOutcome: 'won',
      review: 'refund-pending', refundRequestedAt: expect.any(Date) });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    const audit = await db.oursOwnerDispute.findFirstOrThrow({ where: {
      ...scope, reservationId, ownerId, paymentId: dispute.payment_intent, chargeId: dispute.charge, disputeId: dispute.id,
    } });
    expect(audit.closedEventId).toMatch(/^evt_fixture_/);
    expect(audit.closedEventId).not.toBe(audit.eventId);
    const wrong = charge('extra', true);
    wrong.id = wrong.refunds.data[0].charge = 'ch_fixture_wrong';
    expect(await deliver('charge.refunded', wrong)).toBe(false);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', charge('extra', true))).toBe(true);
    expect(await payment('extra')).toMatchObject({ disputeId: dispute.id, disputeOutcome: 'won',
      refundId: 're_fixture_extra', review: null });
    expect(await close()).toEqual(await owned());
  }));

  it('extends only the next verified cycle once and never rewrites the first receipt', () => run(async () => {
    const first = bill('one');
    expect(await paid(first)).toBe(true);
    const receipt = await db.oursOwnerReceipt.findUniqueOrThrow({ where });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime((start + month + 10) * 1000);
    expect(await paid(bill('overlap', start + month - 1, true))).toBe(false);
    expect(await paid(bill('gap', start + month + 1, true))).toBe(false);
    const next = bill('two', start + month, true);
    const original = sub.items.data[0].price.unit_amount;
    sub.items.data[0].price.unit_amount = 1;
    expect(await paid(next)).toBe(false);
    sub.items.data[0].price.unit_amount = original;
    expect(await Promise.all([paid(next), paid(next)])).toEqual([true, true]);
    expect(await paid(first)).toBe(false);
    expect(await state()).toMatchObject({ billingRevision: 2, standardPaidFrom: receipt.paidThrough,
      standardPaidThrough: new Date((start + 2 * month) * 1000) });
    expect(await payment('two')).toMatchObject({ revision: 2, review: null });
    expect(await db.oursOwnerReceipt.findUniqueOrThrow({ where })).toEqual(receipt);
    expect(await db.oursOwnerPayment.count({ where: { ...where, review: 'unallocated' } })).toBe(2);
  }));

  it('blocks closure over a distinct charge and dispatches at most one refund despite lost acknowledgement', () => run(async () => {
    expect(await paid(bill('one'))).toBe(true);
    const extra = bill('extra');
    subscription.mockRejectedValueOnce(Error('unavailable'));
    expect(await paid(extra)).toBe(false);
    expect(await payment('extra')).toMatchObject({ review: 'unallocated', revision: null });
    expect(await paid(extra)).toBe(false);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    const request = () => refundOwnerPayment(organizationId, extra.id, 'pi_fixture_extra');
    read.mockResolvedValueOnce({ ...charge('extra'), customer: 'other' });
    expect(await request()).toBe(false);
    const attempts = await Promise.allSettled([request(), request()]);
    expect(attempts.filter(a => a.status === 'rejected')).toHaveLength(1);
    expect(await request()).toBe(false);
    expect(refund).toHaveBeenCalledExactlyOnceWith('pi_fixture_extra', OWNER_SCOPE + '/refund/pi_fixture_extra');
    expect(await payment('extra')).toMatchObject({ review: 'refund-pending' });
    const returned = charge('extra', true);
    expect(await deliver('charge.refunded', returned, 'acct_fixture_other')).toBe(false);
    expect(await deliver('charge.refunded', charge('extra', true, 'one'))).toBe(false);
    expect(await deliver('charge.refunded', { ...returned, amount_refunded: 100 })).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', returned)).toBe(true);
    expect(await deliver('charge.refunded', returned)).toBe(true);
    expect(await close()).toEqual(await owned());
    expect(await request()).toBe(false);
    expect(refund).toHaveBeenCalledOnce();
  }));

  it('records a second allocation on the same invoice and checks review again under a closure hold', () => run(async () => {
    const first = bill('one');
    expect(await paid(first)).toBe(true);
    expect(await cancel()).toBe(true);
    const hold = await holdDeletionOrgs(ownerId, plans, owned, [organizationId]);
    const p = first.payments.data[0];
    first.payments.data.push({ ...p, payment: { ...p.payment, payment_intent: 'pi_fixture_other' } });
    expect(await paid(first)).toBe(false);
    await expect(close(hold)).rejects.toMatchObject({ status: 409 });
    expect(await payment('other')).toMatchObject({ invoiceId: first.id, review: 'unallocated' });
    expect(await deliver('charge.refunded', charge('other', true, 'one'))).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('stops access on effective cancellation but holds closure until the final bill is known', () => run(async () => {
    const invoice = bill('one');
    expect(await paid(invoice)).toBe(true);
    sub.latest_invoice = invoice.id;
    expect(await cancel()).toBe(false);
    expect(await state()).toMatchObject({ plan: 'trial' });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    sub.latest_invoice = invoice;
    expect(await cancel()).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('keeps a paid cancellation ahead of first delivery in review until refunded', () => run(async () => {
    const first = bill('one'), active = sub;
    await db.oursCheckoutReservation.update({ where: { id: reservationId }, data: { externalId: null, sessionDigest: null } });
    expect(await cancel()).toBe(true);
    sub = active;
    expect(await paid(first)).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'unallocated', revision: null });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('rejects early cancellation, then serializes actual cancellation with stale paid reads', () => run(async () => {
    const first = bill('one'), active = sub;
    expect(await paid(first)).toBe(true);
    expect(await cancel(start + month)).toBe(false);
    expect(await state()).toMatchObject({ plan: metadata.plan });
    await expect(close()).rejects.toMatchObject({ status: 409 });
    let release: () => void;
    const waiting = new Promise<void>(resolve => subscription.mockImplementationOnce(async () => {
      resolve();
      await new Promise<void>(resume => { release = resume; });
      return active;
    }));
    const late = paid(first);
    await waiting;
    expect(await cancel(start)).toBe(true);
    release();
    await late;
    expect(await state()).toMatchObject({ plan: 'trial', trialEndsAt: new Date(start * 1000) });
    expect(await close()).toEqual(await owned());
    sub = active;
    await paid(first);
    expect(await state()).toMatchObject({ plan: 'trial', closedAt: expect.any(Date) });
  }));

  it('keeps a dispute through cancellation and refuses stale paid and dispute events after resolution', () => run(async () => {
    const first = bill('one');
    expect(await paid(first)).toBe(true);
    const dispute = { id: 'dp_fixture_one', object: 'dispute', charge: 'ch_fixture_one', payment_intent: 'pi_fixture_one',
      livemode: false, amount: 2900, currency: 'usd', status: 'needs_response' };
    read.mockRejectedValueOnce(Error('unavailable'));
    expect(await deliver('charge.dispute.created', dispute)).toBe(false);
    expect(await payment('one')).toMatchObject({ review: 'dispute-unverified' });
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    expect(await paid(first)).toBe(false);
    expect(await state()).toMatchObject({ plan: 'trial' });
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await refundOwnerPayment(organizationId, first.id, 'pi_fixture_one')).toBe(false);
    expect(await deliver('charge.dispute.closed', { ...dispute, status: 'lost' })).toBe(true);
    expect(await deliver('charge.dispute.created', dispute)).toBe(true);
    expect(await payment('one')).toMatchObject({ review: null, disputeOutcome: 'lost' });
    expect(await close()).toEqual(await owned());
  }));

  it('remembers a refund delivered before checkout binding without granting or settling', () => run(async () => {
    const first = bill('one');
    const page = { id: reservationId };
    await db.oursCheckoutReservation.update({ where: page, data: { externalId: null, sessionDigest: null } });
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await db.oursCheckoutReservation.findUniqueOrThrow({ where: page })).toMatchObject({
      settledAt: null, externalId: null, sessionDigest: null,
    });
    await db.oursCheckoutReservation.update({ where: page, data: { sessionDigest: digest('cs_fixture_1') } });
    expect(await deliver('checkout.session.completed', {
      object: 'checkout.session', id: 'cs_fixture_1', metadata, mode: 'subscription', livemode: false,
      customer, subscription: externalId, client_reference_id: organizationId, currency: 'usd',
      status: 'complete', amount_total: 2900, payment_status: 'paid', invoice: first.id,
    })).toBe(false);
    expect(await paid(first)).toBe(false);
    expect(await db.oursOwnerReceipt.count({ where })).toBe(0);
    expect(await cancel()).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it('resolving a dispute cannot also resolve an incomplete refund', () => run(async () => {
    expect(await paid(bill('one'))).toBe(true);
    expect(await deliver('charge.refunded', { ...charge('one', true), amount_refunded: 100 })).toBe(true);
    const dispute = { id: 'dp_fixture_one', object: 'dispute', charge: 'ch_fixture_one', payment_intent: 'pi_fixture_one',
      livemode: false, amount: 2900, currency: 'usd', status: 'won' };
    expect(await deliver('charge.dispute.closed', dispute)).toBe(true);
    expect(await cancel()).toBe(true);
    await expect(close()).rejects.toMatchObject({ status: 409 });
    expect(await deliver('charge.refunded', charge('one', true))).toBe(true);
    expect(await close()).toEqual(await owned());
  }));

  it.each([true, false])('prevents activation after refund, paid delivery first = %s', before => run(async () => {
    const first = bill('one');
    if (before) expect(await paid(first)).toBe(true);
    const reverse = () => deliver('charge.refunded', charge('one', true));
    expect(await reverse()).toBe(true);
    await Promise.all([paid(first), reverse(), expect(close()).rejects.toMatchObject({ status: 409 })]);
    expect((await state()).plan).toBe('trial');
    expect(await db.oursOwnerReceipt.count({ where })).toBe(before ? 1 : 0);
    expect(await cancel()).toBe(true);
    expect(await close()).toEqual(await owned());
  }));
});
