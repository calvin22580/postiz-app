// OURS (2026-12-17): begin with a consumed checkout reservation. Disposable
// PostgreSQL only, synthetic SDK signatures and in-memory provider reads.
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    db, subscription, refund, charge: read, signingSecret: secret,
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
  function deliver(type: string, object: object, account = OWNER_ACCOUNT) {
    const payload = JSON.stringify({ object: 'event', id: 'evt_fixture_' + randomUUID(), account, livemode: false,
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
    await db.oursCheckoutReservation.create({ data: { ...scope, id: reservationId, externalId,
      sessionDigest: digest('cs_fixture_1'), createdAt: startedAt, paymentProvider: 'stripe' } });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    try {
      await db.$transaction([
        db.oursOwnerPayment.deleteMany({ where }), db.oursOwnerReceipt.deleteMany({ where }),
        db.oursBillingSubscription.deleteMany({ where }), db.oursCheckoutReservation.deleteMany({ where }),
        db.oursHostedChange.deleteMany({ where }), db.oursPlanSubscription.deleteMany({ where }),
        db.oursHostedPilot.deleteMany({ where }), db.userOrganization.deleteMany({ where }),
        db.organization.delete({ where: { id: organizationId } }), db.user.delete({ where: { id: ownerId } }),
      ]);
    } finally { await db.$disconnect(); }
  });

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
