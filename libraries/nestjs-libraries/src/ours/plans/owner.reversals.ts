// Only reached after raw signature, direct account and offline installation checks.
import type { OursOwnerReceipt, Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { ownerAccess, OWNER_SCOPE, type LocalStripe, type OwnerAccess } from './owner.access';
import { allocated, attribution, invoiceDetails, matchesItem, refundId, single } from './owner.evidence';
import { lock } from './owner.lock';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const amount = SCHEDULER_STANDARD.monthlyPence;
type Tx = Prisma.TransactionClient;
type Notice = { eventId: string; eventDigest: string; type: string; reservationId: string };

function debit(c: Stripe.Charge) {
  return c.object === 'charge' && c.livemode === false && /^ch_[a-zA-Z0-9]+$/.test(c.id) &&
    c.status === 'succeeded' && c.paid === true && c.amount === amount && c.currency === 'usd' &&
    typeof c.payment_intent === 'string' && /^pi_[a-zA-Z0-9]+$/.test(c.payment_intent);
}

async function cancellation(sdk: Stripe, r: OursOwnerReceipt, signed: Stripe.Subscription) {
  if (signed.id !== r.externalId || signed.latest_invoice !== r.invoiceId ||
      signed.ended_at * 1000 < +r.paidFrom) return false;
  const current = await sdk.subscriptions.retrieve(r.externalId);
  const invoice = await sdk.invoices.retrieve(r.invoiceId, { expand: ['payments'] });
  const details = invoiceDetails(invoice, r, r.priceId);
  return !!details && allocated(single(invoice.payments), r) &&
    [signed, current].every(s => matchesItem(s, r, details.subscription_item, r.priceId) &&
      s.status === 'canceled' && s.latest_invoice === r.invoiceId && s.ended_at === signed.ended_at);
}

// Re-read all local bindings under the same plan lock as allocation and closure.
// Only revision 1 and its own stopped interval belong to this first purchase.
async function state(tx: Tx, r: OursOwnerReceipt, config: LocalStripe, notice: Notice) {
  const { organizationId, ownerId, reservationId, customerId, externalId, invoiceId, paymentId,
    paidFrom, paidThrough, eventId, sessionDigest } = r;
  const target = { organizationId, ownerId, reservationId };
  const { row, where, link, bound } = await lock(tx, target);
  const live = row.billingRevision === 1 && row.plan === SCHEDULER_STANDARD.key;
  const stopped = row.billingRevision === 2 && row.plan === 'trial' && row.trialEndsAt && +row.trialEndsAt <= Date.now();
  if (ownerAccess()?.stripe !== config || (!live && !stopped) || row.paymentProvider !== 'stripe' ||
      row.externalId !== externalId || !row.standardPeriodRequired || +row.standardPaidFrom !== +paidFrom ||
      +row.standardPaidThrough !== +paidThrough || bound.sessionDigest !== sessionDigest ||
      bound.sandboxCustomer !== customerId || bound.sandboxPrice !== config.priceId || bound.sandboxAccount !== config.account ||
      bound.externalId !== externalId || bound.outcome !== 'completed' || !bound.settledAt ||
      !await tx.oursOwnerReceipt.count({ where: r })) return null;
  const billing = await tx.oursBillingSubscription.findFirst({ where: { ...link, externalId, decided: true, liveRevision: 1 } });
  const payment = await tx.oursOwnerPayment.findUnique({ where: {
    ...where, ...target, customerId, externalId, invoiceId, paymentId, paidFrom, paidThrough, eventId,
    allocationEventId: eventId, revision: 1,
  } });
  if (!billing || billing.state !== (billing.terminal ? 'ended' : 'live') || (live && billing.terminal) ||
      !payment || payment.disputeId || ![null, 'refund-pending', 'refund-unconfirmed', 'cancel-refund-review'].includes(payment.review)) return null;
  const old = await tx.oursOwnerReversal.findUnique({ where: { eventId: notice.eventId } });
  if (old && (old.eventDigest !== notice.eventDigest || old.type !== notice.type || old.reservationId !== reservationId)) return null;
  return { where, live, billing, payment, old };
}

export async function reverse(access: OwnerAccess, config: LocalStripe, sdk: Stripe,
  event: Stripe.CustomerSubscriptionDeletedEvent | Stripe.ChargeRefundedEvent, eventDigest: string) {
  const { db } = access;
  const { organizationId, ownerId, priceId, account } = config;
  const customerId = event.data?.object?.customer;
  if (typeof customerId !== 'string' || !/^cus_[a-zA-Z0-9]+$/.test(customerId)) return false;
  const scope = { organizationId, hostedScope: OWNER_SCOPE };
  const binding: Prisma.OursCheckoutReservationWhereInput = { ...scope, paymentProvider: 'stripe', sandboxAccount: account, sandboxPrice: priceId,
    sandboxCustomer: customerId, sessionDigest: { not: null }, hostedPilot: { ownerId, slot: 'STANDARD' } };
  const pages = await db.$transaction(tx => tx.oursCheckoutReservation.findMany({ where: binding, take: 2 }));
  if (pages.length !== 1) return false;
  const [page] = pages;
  const reservationId = page.id;
  const target = { organizationId, ownerId, reservationId };
  const notice = { eventId: event.id, eventDigest, type: event.type, reservationId };
  const sub = event.type === 'customer.subscription.deleted' ? event.data.object : null;
  const charge = event.type === 'charge.refunded' ? event.data.object : null;
  if (sub) {
    if (!/^sub_[a-zA-Z0-9]+$/.test(sub.id) || sub.status !== 'canceled' || !Number.isSafeInteger(sub.ended_at) ||
        sub.ended_at <= 0 || sub.ended_at * 1000 > Date.now() ||
        !matchesItem(sub, { ...target, customerId, externalId: sub.id }, single(sub.items)?.id, priceId)) return false;
  } else if (!charge || !debit(charge) || !Number.isSafeInteger(charge.amount_refunded) ||
      charge.amount_refunded <= 0 || charge.amount_refunded > amount) return false;

  // A reversal can arrive before the completion. The dedicated customer was
  // bound before Checkout. Fence that open reservation for manual review,
  // without inventing an allocation, subscription or successful refund.
  const r = await db.$transaction(async tx => {
    const { fresh, bound } = await lock(tx, target);
    if (ownerAccess() !== access || bound.sessionDigest !== page.sessionDigest ||
        !await tx.oursCheckoutReservation.count({ where: { ...binding, id: reservationId } })) return null;
    if (fresh) {
      await tx.oursOwnerReversal.createMany({ data: [notice], skipDuplicates: true });
      return null;
    }
    return tx.oursOwnerReceipt.findUnique({ where: { ...scope, ...target, customerId, priceId,
      sessionDigest: page.sessionDigest, eventDigest: { not: null } } });
  });
  if (!r || r.eventId === event.id || !r.chargeId || !/^in_[a-zA-Z0-9]+$/.test(r.invoiceId) ||
      !/^sub_[a-zA-Z0-9]+$/.test(r.externalId)) return false;
  let exact = false;
  let currentRefunds: Stripe.ApiList<Stripe.Refund> | undefined;
  if (sub) {
    if (!await cancellation(sdk, r, sub)) return false;
  } else {
    if (charge.id !== r.chargeId || charge.payment_intent !== r.paymentId) return false;
    const current = await sdk.charges.retrieve(charge.id).catch(() => null);
    if (current && (!debit(current) || current.id !== charge.id || current.customer !== customerId ||
        current.payment_intent !== r.paymentId)) return false;
    currentRefunds = current?.refunds;
    const proof = await attribution(sdk, r, charge);
    if (!proof) return false;
    exact = proof === 'exact' && current?.refunded === true && current.amount_refunded === amount &&
      current.disputed === false && charge.refunded === true && charge.amount_refunded === amount && charge.disputed === false;
  }

  const result = await db.$transaction(async tx => {
    const found = await state(tx, r, config, notice);
    if (!found) return false;
    const { where, live, billing, payment, old } = found;
    if (old?.appliedAt) return true;
    const endedAt = sub ? new Date(sub.ended_at * 1000) : new Date();
    if (sub && billing.terminal && +billing.endedAt !== +endedAt) return false;
    if (live) await tx.oursPlanSubscription.update({ where, data: {
      plan: 'trial', trialEndsAt: endedAt, billingRevision: { increment: 1 },
    } });
    const key = { paymentId: payment.paymentId };
    if (sub) {
      if (!billing.terminal) await tx.oursBillingSubscription.update({ where: { id: billing.id }, data: {
        terminal: true, state: 'ended', observedAt: new Date(), endedAt, latestEndedAt: endedAt, endedRevision: 1,
      } });
      if (!payment.review && !payment.refundId) await tx.oursOwnerPayment.update({
        where: key, data: { review: 'cancel-refund-review' },
      });
      await tx.oursOwnerReversal.create({ data: { ...notice, appliedAt: new Date() } });
      return true;
    }
    // Commit the stop and the closure hold before asking for independent
    // refund evidence. Concurrent copies of one delivery share its version.
    if (payment.refundId) return exact ? payment.holdVersion : false;
    if (exact && old?.holdVersion === payment.holdVersion) return payment.holdVersion;
    const holdVersion = payment.holdVersion + 1;
    await tx.oursOwnerPayment.update({ where: key, data: {
      review: 'refund-unconfirmed', refundUnconfirmed: true, holdVersion,
    } });
    await tx.oursOwnerReversal.upsert({ where: { eventId: event.id },
      create: { ...notice, holdVersion }, update: { holdVersion } });
    return holdVersion;
  });
  if (typeof result === 'boolean') return result;
  if (!exact) return false;
  const refunds = await sdk.refunds.list({ charge: charge.id, limit: 100 });
  const id = refundId(refunds, charge);
  if (!id || [charge.refunds, currentRefunds].some(list => list !== undefined && refundId(list, charge) !== id)) return false;
  return db.$transaction(async tx => {
    const found = await state(tx, r, config, notice);
    if (!found || found.payment.holdVersion !== result) return false;
    const { payment, old } = found;
    if (payment.refundId) {
      if (payment.refundId !== id) return false;
    } else {
      if (!payment.refundUnconfirmed || payment.review !== 'refund-unconfirmed' || old?.holdVersion !== result) return false;
      await tx.oursOwnerPayment.update({ where: { paymentId: payment.paymentId }, data: {
        review: null, refundUnconfirmed: false, refundId: id,
      } });
    }
    if (!old?.appliedAt) await tx.oursOwnerReversal.upsert({ where: { eventId: event.id },
      create: { ...notice, appliedAt: new Date() }, update: { appliedAt: new Date() } });
    return true;
  });
}
