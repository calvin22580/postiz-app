// OURS (2026-12-17): one offline direct-account Checkout, first debit and
// immediate cancellation. No provider credentials, controller or live mode.
import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { HostedPilot } from './hosted.pilot';
import { digest } from './owner.checkout';
import { OWNER_ACCOUNT, OWNER_SCOPE, ownerFixture, ownerSession, readyForSale } from './owner.fixture';
import { allocated, directEndpoint, type Exchange, hostedDigest, invoiceDetails, matchesItem, priceId, single } from './owner.native.test';
import { trackPayment } from './owner.reconciliation';
import { SCHEDULER_STANDARD } from './scheduler.plans';

type Owner = { organizationId: string; ownerId: string };
type Target = Owner & { reservationId: string };
type Endpoint = ReturnType<typeof directEndpoint>;
type Tx = Prisma.TransactionClient;
const plan = SCHEDULER_STANDARD.key, amount = SCHEDULER_STANDARD.monthlyPence;
const scope = ({ organizationId }: Owner) => ({ organizationId, hostedScope: OWNER_SCOPE });
const link = (target: Target) => ({ ...scope(target), paymentProvider: 'stripe' });

function customerMatches(customer: Stripe.Customer | Stripe.DeletedCustomer, t: Target) {
  return customer.object === 'customer' && customer.deleted !== true && 'livemode' in customer && customer.livemode === false &&
    /^cus_[a-zA-Z0-9]+$/.test(customer.id) && customer.metadata?.organizationId === t.organizationId &&
    customer.metadata.ownerId === t.ownerId && customer.metadata.reservationId === t.reservationId;
}

function pageMatches(page: Stripe.Checkout.Session, t: Target, customer: string) {
  return page.object === 'checkout.session' && page.mode === 'subscription' && page.livemode === false &&
    /^cs_test_[a-zA-Z0-9]+$/.test(page.id) && page.customer === customer && page.currency === 'usd' &&
    page.amount_total === amount && page.client_reference_id === t.organizationId &&
    page.metadata?.organizationId === t.organizationId && page.metadata.ownerId === t.ownerId &&
    page.metadata.reservationId === t.reservationId && page.metadata.plan === plan &&
    page.metadata.standardCustomer === customer;
}

// Serialize every decision with closure. The pilot and audit bind the exact
// approved trial and grant to this reservation, including after a lost POST.
async function lock(tx: Tx, t: Target) {
  const where = scope(t);
  const row = await tx.oursPlanSubscription.update({
    where: { ...where, closedAt: null, closingBy: null, closingUntil: null }, data: { updatedAt: new Date() },
  });
  const pilot = await tx.oursHostedPilot.findUniqueOrThrow({ where: {
    ...where, ...t, slot: 'STANDARD', planId: row.id, approvedUntil: null,
  } });
  await tx.oursHostedChange.findFirstOrThrow({ where: {
    ...where, action: 'reserve', actor: t.ownerId, revision: pilot.revision, reservationId: t.reservationId, reason: plan,
  } });
  const bound = await tx.oursCheckoutReservation.findUniqueOrThrow({ where: { ...link(t), id: t.reservationId } });
  const trial = row.plan === 'trial' && row.paymentProvider === 'none' && !row.externalId && row.billingRevision === 0 &&
    row.standardPeriodRequired === null && !row.standardPaidFrom && !row.standardPaidThrough &&
    +row.startedAt === +pilot.trialStartedAt && +row.trialEndsAt === +pilot.trialEndsAt &&
    !bound.externalId && !bound.outcome && !bound.settledAt;
  return { row, bound, trial };
}

async function bind(endpoint: Endpoint, t: Target, auth: string, page: Stripe.Checkout.Session, customer: string) {
  const sessionDigest = hostedDigest(page);
  if (!sessionDigest || !pageMatches(page, t, customer) || ownerFixture() !== endpoint.offline) return null;
  return endpoint.offline.db.$transaction(async tx => {
    const { trial, bound } = await lock(tx, t);
    if (!trial || (bound.sessionDigest && bound.sessionDigest !== sessionDigest) ||
        !await ownerSession(tx, t, auth)) return null;
    await tx.oursCheckoutReservation.update({ where: { ...link(t), id: t.reservationId }, data: { sessionDigest } });
    const approval = await readyForSale(tx, t);
    return approval && approval.ownerGrantId === bound.ownerGrantId ? page.url : null;
  });
}

// The only path to a POST consumes the existing approval. Never recreate a
// session after an ambiguous response, even if the customer search is empty.
export async function directCheckout(owner: Owner, revision: number, auth: string, secret: string, exchange: Exchange) {
  const endpoint = directEndpoint(secret, exchange);
  const { sdk, offline } = endpoint;
  if (!offline || !await endpoint.pinned()) return null;
  const reservationId = await new HostedPilot(offline.db, digest).reserve({
    ...owner, environment: 'owner-fixture', account: OWNER_ACCOUNT, planKey: plan, revision, auth,
  });
  if (!reservationId || ownerFixture() !== offline) return null;
  const target = { ...owner, reservationId };
  const customer = await sdk.customers.create({ metadata: target }, { idempotencyKey: 'customer/' + reservationId });
  if (!customerMatches(customer, target)) return null;
  const metadata = { ...target, plan, standardCustomer: customer.id };
  const page = await sdk.checkout.sessions.create({
    mode: 'subscription', currency: 'usd', customer: customer.id, client_reference_id: owner.organizationId,
    metadata, subscription_data: { metadata }, line_items: [{ price: priceId, quantity: 1 }],
    success_url: 'https://app.example.invalid/plan?checkout=success',
    cancel_url: 'https://app.example.invalid/plan?checkout=cancelled',
  }, { idempotencyKey: reservationId });
  return bind(endpoint, target, auth, page, customer.id);
}

async function debit(sdk: Stripe, paymentId: string, customerId: string) {
  const intent = await sdk.paymentIntents.retrieve(paymentId);
  if (intent.object !== 'payment_intent' || intent.id !== paymentId || intent.livemode !== false ||
      intent.customer !== customerId || intent.currency !== 'usd' || intent.status !== 'succeeded' ||
      intent.amount !== amount || intent.amount_received !== amount ||
      typeof intent.latest_charge !== 'string' || !/^ch_[a-zA-Z0-9]+$/.test(intent.latest_charge)) return false;
  const charge = await sdk.charges.retrieve(intent.latest_charge);
  return charge.object === 'charge' && charge.id === intent.latest_charge && charge.livemode === false &&
    charge.customer === customerId && charge.payment_intent === paymentId && charge.currency === 'usd' &&
    charge.amount === amount && charge.paid === true && charge.status === 'succeeded' &&
    charge.disputed === false && charge.refunded === false && charge.amount_refunded === 0;
}

export function directJourney(t: Target, secret: string, exchange: Exchange) {
  const endpoint = directEndpoint(secret, exchange);
  const { sdk, offline, pinned } = endpoint;
  const where = scope(t), identity = { ...where, ...t };
  const receipt = () => offline.db.$transaction(tx => tx.oursOwnerReceipt.findUniqueOrThrow({
    where: { ...identity, priceId },
  }));

  async function recover(auth: string) {
    if (!offline || !await pinned() || !await offline.db.$transaction(async tx =>
      await ownerSession(tx, t, auth) && await tx.oursCheckoutReservation.count({ where: {
        ...link(t), id: t.reservationId, settledAt: null, externalId: null,
        hostedPilot: { ownerId: t.ownerId, reservationId: t.reservationId, approvedUntil: null },
      } }))) return null;
    const customers = await sdk.customers.search({ query: "metadata['reservationId']:'" + t.reservationId + "'", limit: 2 });
    const customer = customers.data[0];
    if (customers.object !== 'search_result' || customers.has_more !== false || customers.data.length !== 1 ||
        !customerMatches(customer, t)) return null;
    const page = single(await sdk.checkout.sessions.list({ customer: customer.id, limit: 100 }));
    return page ? bind(endpoint, t, auth, page, customer.id) : null;
  }

  async function activate(page: Stripe.Checkout.Session, eventId: string) {
    const { customer: customerId, subscription: externalId, invoice: invoiceId } = page;
    if (typeof customerId !== 'string' || !/^cus_[a-zA-Z0-9]+$/.test(customerId) ||
        typeof externalId !== 'string' || !/^sub_[a-zA-Z0-9]+$/.test(externalId) ||
        typeof invoiceId !== 'string' || !/^in_[a-zA-Z0-9]+$/.test(invoiceId) ||
        !pageMatches(page, t, customerId) || page.status !== 'complete' || page.payment_status !== 'paid') return false;
    const customer = await sdk.customers.retrieve(customerId);
    if (customer.id !== customerId || !customerMatches(customer, t)) return false;
    const sub = await sdk.subscriptions.retrieve(externalId, { expand: ['latest_invoice.payments'] });
    const invoice = sub.latest_invoice, item = single(sub.items);
    if (!item || !invoice || typeof invoice === 'string' || sub.status !== 'active' || sub.pause_collection ||
        sub.pending_update || sub.cancel_at != null || sub.cancel_at_period_end !== false || sub.ended_at != null ||
        item.price.lookup_key !== 'ours_plan_scheduler_standard_monthly' || item.price.billing_scheme !== 'per_unit' ||
        item.price.recurring?.usage_type !== 'licensed' || item.price.custom_unit_amount || item.price.transform_quantity) return false;
    const decimal = item.price.unit_amount_decimal;
    if (decimal != null && (typeof decimal !== 'string' || decimal.replace(/\.0+$/, '') !== String(amount))) return false;
    const { current_period_start: start, current_period_end: end } = item;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end - start < 28 * 86400 || end - start > 31 * 86400) return false;
    const period = { paidFrom: new Date(start * 1000), paidThrough: new Date(end * 1000) };
    const details = invoiceDetails(invoice, { invoiceId, externalId, customerId, ...period });
    const allocation = single(invoice.payments), paymentId = allocation?.payment?.payment_intent;
    if (!details || !matchesItem(sub, { ...t, externalId, customerId }, details.subscription_item) ||
        typeof paymentId !== 'string' || !/^pi_[a-zA-Z0-9]+$/.test(paymentId) ||
        !allocated(allocation, { invoiceId, paymentId }) || !await debit(sdk, paymentId, customerId)) return false;
    const sessionDigest = digest(page.id);
    const key = { ...identity, externalId, customerId, invoiceId, paymentId };
    const purchase = { ...key, ...period, sessionDigest, priceId, eventId };
    return offline.db.$transaction(async tx => {
      const { row, bound, trial } = await lock(tx, t);
      if (ownerFixture() !== offline || bound.sessionDigest !== sessionDigest) return false;
      if (!trial) return row.plan === plan && row.billingRevision === 1 && row.externalId === externalId &&
        !!await tx.oursOwnerReceipt.count({ where: purchase }) &&
        !!await tx.oursOwnerPayment.count({ where: { ...key, revision: 1, review: null, refundId: null } });
      const now = new Date();
      if (start < Math.floor(+bound.createdAt / 1000) || period.paidFrom > now || period.paidThrough <= now ||
          await tx.oursBillingSubscription.count({ where: { organizationId: t.organizationId } }) ||
          await tx.oursCheckoutReservation.count({ where: { organizationId: t.organizationId } }) !== 1) return false;
      const payment = await trackPayment(tx, key, eventId);
      if (!payment || payment.review !== 'unallocated' || payment.revision || payment.disputeId ||
          payment.refundRequestedAt || payment.refundUnconfirmed || payment.refundId) return false;
      const approval = await readyForSale(tx, t);
      if (!approval || approval.ownerGrantId !== bound.ownerGrantId) return false;
      await tx.oursOwnerReceipt.create({ data: purchase });
      await tx.oursOwnerPayment.update({ where: key, data: { ...period, revision: 1, review: null, allocationEventId: eventId } });
      await tx.oursCheckoutReservation.update({ where: { ...link(t), id: t.reservationId },
        data: { externalId, settledAt: now, outcome: 'completed' } });
      await tx.oursBillingSubscription.create({ data: {
        ...link(t), externalId, state: 'live', decided: true, observedAt: now, liveRevision: 1,
      } });
      await tx.oursPlanSubscription.update({ where, data: {
        plan, paymentProvider: 'stripe', externalId, billingRevision: 1, trialEndsAt: null, standardPeriodRequired: true,
        standardPaidFrom: period.paidFrom, standardPaidThrough: period.paidThrough,
      } });
      return true;
    });
  }

  async function end(signed: Stripe.Subscription) {
    const r = await receipt();
    const { externalId, invoiceId, paymentId } = r;
    const current = await sdk.subscriptions.retrieve(externalId);
    const invoice = await sdk.invoices.retrieve(invoiceId, { expand: ['payments'] });
    const details = invoiceDetails(invoice, r);
    if (!details || !allocated(single(invoice.payments), r) ||
        ![signed, current].every(s => matchesItem(s, r, details.subscription_item) &&
          s.status === 'canceled' && s.latest_invoice === invoiceId && s.ended_at === signed.ended_at) ||
        !Number.isSafeInteger(signed.ended_at) || signed.ended_at * 1000 > Date.now() ||
        signed.ended_at * 1000 < +r.paidFrom) return false;
    const endedAt = new Date(signed.ended_at * 1000);
    return offline.db.$transaction(async tx => {
      const { row, bound } = await lock(tx, t);
      if (ownerFixture() !== offline || bound.externalId !== externalId || bound.sessionDigest !== r.sessionDigest ||
          bound.outcome !== 'completed' || !bound.settledAt || row.externalId !== externalId ||
          !await tx.oursOwnerReceipt.count({ where: { ...identity, externalId, invoiceId, paymentId, eventId: r.eventId } })) return false;
      const account = await tx.oursBillingSubscription.findFirstOrThrow({ where: {
        ...link(t), externalId, decided: true, liveRevision: 1,
      } });
      if (account.terminal) return account.state === 'ended' && +account.endedAt === +endedAt;
      if (row.billingRevision !== 1 || row.plan !== plan || account.state !== 'live') return false;
      await tx.oursBillingSubscription.update({ where: { ...where, id: account.id }, data: {
        terminal: true, state: 'ended', observedAt: new Date(), endedAt, latestEndedAt: endedAt, endedRevision: row.billingRevision,
      } });
      await tx.oursPlanSubscription.update({ where, data: { plan: 'trial', trialEndsAt: endedAt, billingRevision: { increment: 1 } } });
      return true;
    });
  }

  // An SDK acknowledgement alone never changes access or settles the refund.
  async function cancel() {
    if (!offline || !await pinned()) return false;
    const r = await receipt();
    const current = await sdk.subscriptions.retrieve(r.externalId);
    if (current.status !== 'active' || current.latest_invoice !== r.invoiceId) return false;
    const invoice = await sdk.invoices.retrieve(r.invoiceId, { expand: ['payments'] });
    const details = invoiceDetails(invoice, r);
    if (!details || !allocated(single(invoice.payments), r) || !matchesItem(current, r, details.subscription_item)) return false;
    const canceled = await sdk.subscriptions.cancel(r.externalId, { invoice_now: false, prorate: false });
    return canceled.id === r.externalId && canceled.status === 'canceled';
  }

  async function refund() {
    if (!offline || !await pinned()) return false;
    const { paymentId, externalId, customerId, invoiceId } = await receipt();
    if (!await debit(sdk, paymentId, customerId)) return false;
    const claimed = await offline.db.$transaction(async tx => {
      const { bound } = await lock(tx, t);
      if (bound.externalId !== externalId || bound.outcome !== 'completed' || ownerFixture() !== offline) return false;
      return (await tx.oursOwnerPayment.updateMany({ where: {
        ...identity, externalId, customerId, invoiceId, paymentId, revision: 1, review: null, disputeId: null,
        refundRequestedAt: null, refundUnconfirmed: false, refundId: null,
      }, data: { refundRequestedAt: new Date(), review: 'refund-pending' } })).count === 1;
    });
    if (!claimed) return false;
    await sdk.refunds.create({ payment_intent: paymentId, amount }, { idempotencyKey: 'refund/' + paymentId });
    return true;
  }

  function deliver(raw: Buffer, signature: string) {
    return endpoint.deliver(t, raw, signature, async event => {
      if (event.type === 'checkout.session.completed') return activate(event.data.object, event.id);
      if (event.type === 'customer.subscription.deleted') return end(event.data.object);
      return false;
    });
  }
  return { recover, deliver, cancel, refund };
}
