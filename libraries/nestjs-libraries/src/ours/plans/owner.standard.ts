// OURS (2026-12-17): signed events for the isolated offline owner fixture.
import type { OursBillingSubscription, OursCheckoutReservation, OursPlanSubscription, Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { fixtureInvoice, invoiceSubscriptionId } from './plan.stripe';
import { lockOwnerGrant, ownerFixture, OWNER_ACCOUNT, OWNER_PRICE, OWNER_SCOPE } from './owner.fixture';
import { customerFor, digest, matchesPage } from './owner.checkout';
import { holdDispute, recordReversal, trackPayment, type PaymentKey, type Reversal } from './owner.reconciliation';
import { SCHEDULER_STANDARD } from './scheduler.plans';
export { ownerCheckout, recoverOwnerCheckout } from './owner.checkout';
export { refundOwnerPayment } from './owner.reconciliation';

const plan = SCHEDULER_STANDARD.key;
const link = { hostedScope: OWNER_SCOPE, paymentProvider: 'stripe' };
const amount = SCHEDULER_STANDARD.monthlyPence;
const invoiceId = /^in_fixture_[a-zA-Z0-9]+$/;
const paymentId = /^pi_fixture_[a-zA-Z0-9]+$/;
type Identity = Omit<PaymentKey, 'invoiceId' | 'paymentId'>;
type Tx = Prisma.TransactionClient;
type Holds = Map<string, number>;

function allocations(invoice: Stripe.Invoice) {
  return (invoice.payments?.data ?? []).flatMap(p => {
    const id = p.payment?.payment_intent;
    return p.payment?.type === 'payment_intent' && typeof id === 'string' && paymentId.test(id) &&
      p.invoice === invoice.id && p.status === 'paid' && p.livemode === false ? [id] : [];
  });
}

// Preserve even a second allocation on the same invoice. A truncated list
// also leaves an invoice-level hold until complete evidence arrives.
async function observe(tx: Tx, identity: Identity, invoice: Stripe.Invoice, eventId: string, holds?: Holds) {
  const ids = allocations(invoice);
  let complete = ids.length > 0 && invoice.payments.has_more === false && ids.length === invoice.payments.data.length;
  const key = { ...identity, invoiceId: invoice.id };
  const unknown = 'invoice/' + invoice.id;

  for (const paymentId of ids) {
    if (!await trackPayment(tx, { ...key, paymentId }, eventId)) complete = false;
  }
  if (!complete) await tx.oursOwnerPayment.upsert({
    where: { ...key, paymentId: unknown },
    create: { ...key, paymentId: unknown, eventId, review: 'unallocated', holdVersion: 1 },
    update: { review: 'unallocated', holdVersion: { increment: 1 } },
  });
  // A signed payload can add evidence but only a later provider read
  // can clear a hold. Repeated truncation also invalidates in-flight reads.
  const holdVersion = holds?.get(invoice.id);
  if (complete && holdVersion !== undefined) await tx.oursOwnerPayment.updateMany({
    where: { ...key, paymentId: unknown, review: 'unallocated', holdVersion }, data: { review: null },
  });
  return complete;
}

function matchesSub(sub: Stripe.Subscription, key: Identity) {
  return sub.object === 'subscription' && sub.id === key.externalId && sub.livemode === false &&
    sub.customer === key.customerId && sub.metadata?.organizationId === key.organizationId &&
    sub.metadata.ownerId === key.ownerId && sub.metadata.reservationId === key.reservationId &&
    sub.metadata.standardCustomer === key.customerId && sub.metadata.plan === plan;
}

function matchesInvoice(invoice: Stripe.Invoice, key: Identity) {
  return invoice.object === 'invoice' && invoice.livemode === false && invoiceId.test(invoice.id) &&
    invoice.customer === key.customerId && invoiceSubscriptionId(invoice, false) === key.externalId;
}

// An effective end stops service even if the last bill is still unknown.
// The subscription is terminal for closure only after that bill is identified.
// Any individual charge under review has its own independent closure hold.
async function endSubscription(tx: Tx, identity: Identity, row: OursPlanSubscription,
  bound: OursCheckoutReservation, account: OursBillingSubscription | null, endedAt: Date,
  latest: Stripe.Invoice | null, eventId: string, holds: Holds) {
  const { organizationId, externalId, hostedScope } = identity;
  const where = { organizationId, hostedScope };
  const terminal = latest?.status === 'paid' || (latest?.status === 'void' && latest.amount_paid === 0);
  if (latest?.status === 'paid') await observe(tx, identity, latest, eventId, holds);
  if (account?.terminal) return true;
  const now = new Date();
  const end = { state: 'ended', decided: true, terminal, observedAt: now, endedAt,
    latestEndedAt: endedAt, endedRevision: row.billingRevision };
  if (account) await tx.oursBillingSubscription.update({ where: { id: account.id }, data: end });
  else await tx.oursBillingSubscription.create({ data: { ...link, organizationId, externalId, ...end } });
  if (!bound.settledAt) await tx.oursCheckoutReservation.update({
    where: { ...where, id: bound.id }, data: { outcome: 'completed', settledAt: now },
  });
  await tx.oursPlanSubscription.update({ where, data: {
    plan: 'trial', paymentProvider: 'stripe', externalId, trialEndsAt: endedAt, billingRevision: { increment: 1 },
  } });
  return terminal;
}

export async function ownerPayment(raw: Buffer, signature: string) {
  const offline = ownerFixture();
  if (!offline) return false;
  try {
    const event = Stripe.webhooks.constructEvent(raw, signature, offline.signingSecret);
    if (event.object !== 'event' || event.account !== OWNER_ACCOUNT || event.livemode !== false ||
        !/^evt_fixture_[a-zA-Z0-9-]+$/.test(event.id)) return false;
    const invoice = event.type === 'invoice.paid' ? event.data.object : null;
    const page = event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded'
      ? event.data.object : null;
    const cancelled = event.type === 'customer.subscription.deleted' ? event.data.object : null;
    let reversal: Reversal | undefined;
    if (event.type === 'charge.refunded') reversal = { charge: event.data.object };
    if (event.type === 'charge.dispute.created' || event.type === 'charge.dispute.closed') {
      const dispute = event.data.object;
      if (dispute.object !== 'dispute' || dispute.livemode !== false || typeof dispute.payment_intent !== 'string' ||
          !paymentId.test(dispute.payment_intent) || !/^dp_fixture_[a-zA-Z0-9]+$/.test(dispute.id)) return false;
      if (!await holdDispute(dispute, event.id)) return false;
      const charge = await offline.charge?.(dispute.payment_intent).catch(() => null);
      if (!charge || charge.id !== dispute.charge || charge.payment_intent !== dispute.payment_intent) return false;
      reversal = { dispute, charge, closed: event.type === 'charge.dispute.closed' };
    }
    if (!invoice && !page && !cancelled && !reversal) return false;
    const externalId = page ? page.subscription : invoice ? invoiceSubscriptionId(invoice, false) :
      cancelled ? cancelled.id : reversal.charge.metadata.externalId;
    if (typeof externalId !== 'string' || !/^sub_fixture_[a-zA-Z0-9]+$/.test(externalId)) return false;
    const pilot = await offline.db.$transaction(tx => tx.oursHostedPilot.findUnique({
      where: { slot: 'STANDARD', hostedScope: OWNER_SCOPE, approvedUntil: null },
      include: { pages: { select: { id: true, externalId: true } } },
    }));
    if (!pilot?.reservationId) return false;
    const { organizationId, ownerId, reservationId } = pilot;
    const customerId = customerFor(reservationId);
    const where = { organizationId, hostedScope: OWNER_SCOPE };
    const identity = { ...where, ownerId, reservationId, externalId, customerId };
    if (page && (!matchesPage(page, identity) || page.status !== 'complete' || page.amount_total !== amount ||
        !(page.payment_status === 'paid' || (event.type === 'checkout.session.completed' && page.payment_status === 'unpaid')))) return false;
    if (invoice && (!matchesInvoice(invoice, identity) || invoice.status !== 'paid')) return false;
    if (cancelled && (!matchesSub(cancelled, identity) || cancelled.status !== 'canceled')) return false;

    async function lockReservation(tx: Tx) {
      const row = await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
      const bound = await tx.oursCheckoutReservation.findUnique({
        where: { ...link, organizationId, id: reservationId, hostedPilot: {
          ownerId, reservationId, planId: row.id, revision: pilot.revision, approvedUntil: null,
        } },
      });
      if (ownerFixture() !== offline || !bound || bound.outcome === 'expired' ||
          (bound.externalId && bound.externalId !== externalId) ||
          (page && bound.sessionDigest !== digest(page.id))) return null;
      if (!await tx.oursHostedChange.count({ where: { ...where, action: 'reserve', actor: ownerId,
            revision: pilot.revision, reservationId } })) return null;
      const receiptKey = { ...identity, sessionDigest: bound.sessionDigest, priceId: OWNER_PRICE };
      const receipt = bound.settledAt && await tx.oursOwnerReceipt.findUnique({ where: receiptKey });
      if (receipt) {
        // Include first purchases made before the ledger was introduced.
        const { invoiceId, paymentId, eventId, paidFrom, paidThrough } = receipt;
        await tx.oursOwnerPayment.createMany({ skipDuplicates: true, data: [{
          ...identity, invoiceId, paymentId, eventId, paidFrom, paidThrough, revision: 1,
        }] });
      }
      return { row, bound, receiptKey, receipt };
    }

    // Commit signed allocations before any provider I/O. The customer
    // digest identifies this reservation even when Checkout lost its
    // response. Observation alone never binds a subscription or grants use.
    const allocation = invoice && await offline.db.$transaction(async tx => {
      const locked = await lockReservation(tx);
      if (!locked) return null;
      const complete = await observe(tx, identity, invoice, event.id);
      return { complete, bound: !!locked.bound.externalId };
    });
    if (invoice && !allocation?.bound) return false;

    const outstanding = reversal ? [] : await offline.db.$transaction(tx => tx.oursOwnerPayment.findMany({
      where: { ...identity, paymentId: { startsWith: 'invoice/' }, review: 'unallocated' },
      select: { invoiceId: true, holdVersion: true },
    }));
    const holds: Holds = new Map(outstanding.map(h => [h.invoiceId, h.holdVersion]));
    // Read outside the plan lock. A stale read can never move a terminal
    // decision, a reversed payment, or a later interval back to live.
    const sub = reversal ? null : await offline.subscription(externalId).catch(() => null);
    const customer = sub && await offline.customer(customerId).catch(() => null);
    const verified = sub && matchesSub(sub, identity) && customer && customer.id === customerId &&
      customer.livemode === false && customer.metadata.organizationId === organizationId && !customer.deleted;
    // A cancellation can beat the signed checkout completion. Bind it
    // only to the exact completed session recovered for this reservation.
    let cancelledPage: string | undefined;
    if (cancelled && verified && offline.lookupCheckout &&
        pilot.pages.some(p => p.id === reservationId && !p.externalId)) {
      const result = await offline.lookupCheckout(reservationId);
      const recovered = result.pages[0];
      if (result.account === OWNER_ACCOUNT && result.pages.length === 1 && recovered.status === 'complete' &&
          recovered.subscription === externalId && matchesPage(recovered, identity)) cancelledPage = digest(recovered.id);
    }
    const latest = verified && typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
    const validLatest = latest && matchesInvoice(latest, identity) ? latest : null;
    const renewal = invoice?.billing_reason === 'subscription_cycle';
    const reason = renewal ? 'subscription_cycle' : 'subscription_create';
    const proof = validLatest && fixtureInvoice(sub, OWNER_PRICE, reason);

    return await offline.db.$transaction(async tx => {
      const locked = await lockReservation(tx);
      if (!locked) return false;
      const { row, bound, receiptKey, receipt } = locked;
      if (cancelled && (!verified || sub.status !== 'canceled' || !Number.isSafeInteger(sub.ended_at) ||
          sub.ended_at !== cancelled.ended_at || sub.ended_at * 1000 > Date.now() ||
          sub.ended_at < Math.floor(+bound.createdAt / 1000))) return false;
      if (!bound.sessionDigest && !reversal && !cancelledPage) return false;
      const billing = { ...link, organizationId, externalId };
      const key = { ...where, id: reservationId };
      // A signed reversal can precede even the session lookup. Remember it
      // without introducing a subscription or settling the checkout.
      if (!bound.externalId && !reversal) {
        if (!verified || (!page && !cancelledPage) ||
            (cancelledPage && bound.sessionDigest && cancelledPage !== bound.sessionDigest)) return false;
        const other = { paymentProvider: 'stripe', externalId };
        if (bound.settledAt || bound.outcome || row.billingRevision !== 0 || row.closedAt || row.closingBy ||
            row.closingUntil || await tx.oursCheckoutReservation.count({ where: other }) ||
            await tx.oursPlanSubscription.count({ where: other }) ||
            await tx.oursBillingSubscription.count({ where: other })) return false;
        await tx.oursCheckoutReservation.update({ where: key, data: { externalId, sessionDigest: bound.sessionDigest ?? cancelledPage } });
      }
      if (reversal) {
        const id = reversal.charge.payment_intent;
        const bill = reversal.charge.metadata.invoiceId;
        if (typeof id !== 'string' || !paymentId.test(id) || !invoiceId.test(bill)) return false;
        return recordReversal(tx, row, { ...identity, paymentId: id, invoiceId: bill }, event.id, reversal);
      }
      const account = await tx.oursBillingSubscription.findFirst({ where: billing });
      const now = new Date();
      if (cancelled) {
        return endSubscription(tx, identity, row, bound, account, new Date(sub.ended_at * 1000), validLatest, event.id, holds);
      }
      if (page?.payment_status === 'unpaid') return !!verified && !bound.settledAt;
      // A retried delivery may contain only the original allocation, while
      // the fresh expansion now shows an extra payment (or vice versa).
      const observed = invoice ?? validLatest;
      if (!observed || observed.status !== 'paid' || (page && page.invoice !== observed.id)) return false;
      if (validLatest?.status === 'paid' && validLatest.id === observed.id) {
        if (!await observe(tx, identity, validLatest, event.id, holds)) return false;
      }
      if ((invoice && !allocation.complete) || !proof || observed.id !== proof.invoiceId) return false;
      const signed = invoice ? fixtureInvoice({ ...sub, latest_invoice: invoice }, OWNER_PRICE, reason) : proof;
      if (!signed || signed.paymentId !== proof.paymentId || +signed.paidFrom !== +proof.paidFrom ||
          +signed.paidThrough !== +proof.paidThrough) return false;
      const payment = await tx.oursOwnerPayment.findUniqueOrThrow({
        where: { ...identity, invoiceId: proof.invoiceId, paymentId: proof.paymentId },
      });
      if (await tx.oursOwnerPayment.count({ where: {
        ...identity, paymentId: 'invoice/' + proof.invoiceId, review: 'unallocated',
      } })) return false;
      if (payment.revision) return !payment.review && !payment.refundId && !payment.disputeId &&
        +payment.paidFrom === +proof.paidFrom && +payment.paidThrough === +proof.paidThrough;
      if (row.closedAt || row.closingBy || row.closingUntil || account?.terminal ||
          payment.review !== 'unallocated' || payment.refundId || payment.disputeId || payment.refundRequestedAt ||
          (sub.cancel_at != null && sub.cancel_at * 1000 < +proof.paidThrough) ||
          !(proof.paidFrom <= now && now < proof.paidThrough) ||
          +proof.paidFrom < Math.floor(+bound.createdAt / 1000) * 1000 ||
          await tx.oursOwnerPayment.count({ where: { ...where, invoiceId: proof.invoiceId, revision: { not: null } } })) return false;

      // A shared URL outlives revocation. Keep the observed debit and the
      // billing binding for cancellation, even if another grant is now active.
      if (!bound.ownerGrantId || (await lockOwnerGrant(tx, identity))?.id !== bound.ownerGrantId) {
        await tx.oursOwnerPayment.update({
          where: { ...identity, paymentId: payment.paymentId }, data: { review: 'cancel-refund-review' },
        });
        return false;
      }
      const revision = row.billingRevision + 1;
      if (renewal) {
        if (!receipt || !bound.settledAt || bound.outcome !== 'completed' || row.plan !== plan ||
            row.externalId !== externalId || row.paymentProvider !== 'stripe' || row.standardPeriodRequired !== true ||
            !account?.decided || account.state !== 'live' || account.liveRevision !== row.billingRevision ||
            +proof.paidFrom !== +row.standardPaidThrough ||
            !await tx.oursOwnerPayment.count({ where: { ...identity, revision: row.billingRevision,
              paidFrom: row.standardPaidFrom, paidThrough: row.standardPaidThrough, review: null, refundId: null } })) return false;
        await tx.oursBillingSubscription.update({
          where: { id: account.id }, data: { liveRevision: revision, observedAt: now },
        });
      } else {
        if (bound.settledAt || bound.outcome || row.plan !== 'trial' || row.billingRevision !== 0 || row.externalId ||
            row.paymentProvider !== 'none' || row.standardPeriodRequired !== null || row.standardPaidFrom ||
            row.standardPaidThrough || +row.trialEndsAt !== +pilot.trialEndsAt || +row.startedAt !== +pilot.trialStartedAt ||
            await tx.oursBillingSubscription.count({ where: { organizationId } }) ||
            await tx.oursCheckoutReservation.count({ where: { organizationId } }) !== 1) return false;
        await tx.oursOwnerReceipt.create({ data: { ...receiptKey, ...proof, eventId: event.id } });
        await tx.oursBillingSubscription.create({ data: {
          ...billing, state: 'live', decided: true, observedAt: now, liveRevision: revision,
        } });
        await tx.oursCheckoutReservation.update({ where: key, data: { outcome: 'completed', settledAt: now } });
      }
      await tx.oursOwnerPayment.update({ where: { ...identity, paymentId: payment.paymentId }, data: {
        revision, paidFrom: proof.paidFrom, paidThrough: proof.paidThrough, review: null,
      } });
      await tx.oursPlanSubscription.update({ where, data: {
        plan, paymentProvider: 'stripe', externalId, billingRevision: revision, trialEndsAt: null,
        standardPeriodRequired: true, standardPaidFrom: proof.paidFrom, standardPaidThrough: proof.paidThrough,
      } });
      if (new Date() >= proof.paidThrough) throw new Error('Expired during settlement');
      return true;
    });
  } catch {
    return false;
  }
}
