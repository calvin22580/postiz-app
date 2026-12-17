// OURS (2026-12-17): offline reversals. No provider client or public entry point.
import type { OursOwnerPayment, OursPlanSubscription, Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { ownerFixture, OWNER_SCOPE } from './owner.fixture';
import { customerFor } from './owner.checkout';
import { SCHEDULER_STANDARD } from './scheduler.plans';

export type PaymentKey = Pick<OursOwnerPayment, 'organizationId' | 'ownerId' | 'hostedScope' |
  'reservationId' | 'externalId' | 'customerId' | 'invoiceId' | 'paymentId'>;

type Tx = Prisma.TransactionClient;
type NoticeKey = Omit<PaymentKey, 'customerId' | 'invoiceId' | 'externalId'>;
const disputeKey = ({ organizationId, ownerId, reservationId, hostedScope, paymentId }: NoticeKey) => ({
  organizationId, ownerId, reservationId, hostedScope_paymentId: { hostedScope, paymentId },
});

// Called under the plan lock for both new allocations and early reversals.
// Only attribute an account-level notice once the payment identity is known.
export async function trackPayment(tx: Tx, key: PaymentKey, eventId: string) {
  const { organizationId, hostedScope, ownerId, reservationId, customerId, paymentId } = key;
  const prior = await tx.oursOwnerPayment.findUnique({
    where: { organizationId, hostedScope, ownerId, reservationId, customerId, paymentId },
  });
  if (prior) return prior.invoiceId === key.invoiceId && prior.externalId === key.externalId ? prior : null;
  const notice = await tx.oursOwnerDispute.findUnique({ where: disputeKey(key) });
  return tx.oursOwnerPayment.create({ data: {
    ...key, eventId, disputeId: notice?.disputeId, review: notice ? 'dispute-unverified' : 'unallocated',
  } });
}

const amount = SCHEDULER_STANDARD.monthlyPence;
function matchesCharge(charge: Stripe.Charge, key: PaymentKey) {
  return charge.object === 'charge' && /^ch_fixture_[a-zA-Z0-9]+$/.test(charge.id) &&
    charge.livemode === false && charge.status === 'succeeded' && charge.paid === true &&
    charge.amount === amount && charge.currency === 'usd' && charge.customer === key.customerId &&
    charge.payment_intent === key.paymentId && charge.metadata?.invoiceId === key.invoiceId &&
    charge.metadata.externalId === key.externalId && charge.metadata.reservationId === key.reservationId &&
    charge.metadata.organizationId === key.organizationId && charge.metadata.ownerId === key.ownerId;
}

// An explicit offline operator action. Commit the claim before the mock call.
// Even an exception after acceptance cannot trigger a second write. Only
// independently signed confirmation resolves the durable pending request.
export async function refundOwnerPayment(organizationId: string, invoiceId: string, paymentId: string) {
  const offline = ownerFixture();
  if (!offline?.charge || !offline.refund || !/^pi_fixture_[a-zA-Z0-9]+$/.test(paymentId)) return false;
  const where = { organizationId, hostedScope: OWNER_SCOPE };
  const key = { ...where, invoiceId, paymentId };
  const payment = await offline.db.$transaction(tx => tx.oursOwnerPayment.findUnique({ where: key }));
  if (!payment || payment.refundRequestedAt || payment.refundId || payment.refundUnconfirmed ||
      (payment.disputeId && (payment.disputeOutcome !== 'won' || payment.revision || payment.review !== 'unallocated')) ||
      payment.customerId !== customerFor(payment.reservationId) || ownerFixture() !== offline) return false;
  const charge = await offline.charge(paymentId);
  if (!matchesCharge(charge, payment) || charge.disputed !== false || charge.refunded !== false ||
      charge.amount_refunded !== 0 || charge.refunds?.has_more !== false || charge.refunds.data.length ||
      ownerFixture() !== offline) return false;
  const claimed = await offline.db.$transaction(async tx => {
    await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
    const { externalId, reservationId, ownerId } = payment;
    if (!await tx.oursCheckoutReservation.count({ where: {
      ...where, paymentProvider: 'stripe', id: reservationId, externalId, hostedPilot: { reservationId, ownerId },
    } })) return false;
    // A signed win only releases the same, still unexplained charge.
    // Retain both the outcome event and the one-use claim across retries.
    const { disputeId, disputeOutcome, revision, review } = payment;
    if (disputeId && !await tx.oursOwnerDispute.count({ where: {
      ...where, reservationId, ownerId, paymentId, disputeId, chargeId: charge.id, closedEventId: { not: null },
    } })) return false;
    if (review !== null && review !== 'unallocated' && review !== 'cancel-refund-review') return false;
    return (await tx.oursOwnerPayment.updateMany({
      where: { ...key, externalId, reservationId, ownerId, refundRequestedAt: null, refundId: null,
        refundUnconfirmed: false, disputeId, disputeOutcome, revision, review },
      data: { refundRequestedAt: new Date(), review: 'refund-pending' },
    })).count === 1;
  });
  if (!claimed || ownerFixture() !== offline) return false;
  await offline.refund(paymentId, OWNER_SCOPE + '/refund/' + paymentId);
  return true;
}

// Save the signed identity before the charge read. The plan lock orders
// this with first allocation, access revocation and the final closure check.
export async function holdDispute(dispute: Stripe.Dispute, eventId: string) {
  const offline = ownerFixture();
  const paymentId = dispute.payment_intent, chargeId = dispute.charge;
  if (!offline || typeof paymentId !== 'string' || typeof chargeId !== 'string' ||
      !/^ch_fixture_[a-zA-Z0-9]+$/.test(chargeId) || dispute.currency !== 'usd' ||
      !Number.isSafeInteger(dispute.amount) || dispute.amount <= 0 || dispute.amount > 2147483647) return false;
  return offline.db.$transaction(async tx => {
    const pilot = await tx.oursHostedPilot.findUnique({ where: { slot: 'STANDARD', hostedScope: OWNER_SCOPE } });
    if (!pilot?.reservationId) return false;
    const where = { organizationId: pilot.organizationId, hostedScope: OWNER_SCOPE };
    const row = await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
    if (row.id !== pilot.planId || ownerFixture() !== offline) return false;
    const key = { ...where, paymentId, reservationId: pilot.reservationId, ownerId: pilot.ownerId };
    const notice = await tx.oursOwnerDispute.upsert({
      where: disputeKey(key), update: {},
      create: { ...key, chargeId, disputeId: dispute.id, amountCents: dispute.amount, eventId },
    });
    if (notice.disputeId !== dispute.id || notice.chargeId !== chargeId ||
        (notice.amountCents ?? amount) !== dispute.amount) return false;
    let payment = await tx.oursOwnerPayment.findUnique({ where: key });
    if (!payment) {
      // A first receipt may predate the payment ledger.
      const receipt = await tx.oursOwnerReceipt.findUnique({ where: key });
      if (!receipt) return true;
      const { invoiceId, externalId, customerId, eventId, paidFrom, paidThrough } = receipt;
      payment = await tx.oursOwnerPayment.create({ data: {
        ...key, invoiceId, externalId, customerId, eventId, paidFrom, paidThrough, revision: 1,
      } });
    }
    if (payment.disputeId) return payment.disputeId === dispute.id;
    await tx.oursOwnerPayment.update({ where: key, data: { disputeId: dispute.id, review: 'dispute-unverified' } });
    await stopReversedPeriod(tx, row, payment);
    return true;
  });
}

export type Reversal = { charge: Stripe.Charge; dispute?: Stripe.Dispute; closed?: boolean };

export async function recordReversal(tx: Prisma.TransactionClient, row: OursPlanSubscription,
  key: PaymentKey, eventId: string, reversal: Reversal) {
  const { charge, dispute, closed } = reversal;
  if (!ownerFixture() || key.hostedScope !== OWNER_SCOPE || !matchesCharge(charge, key)) return false;
  const previous = await trackPayment(tx, key, eventId);
  if (!previous) return false;
  const data: Prisma.OursOwnerPaymentUpdateManyMutationInput = {};
  if (dispute) {
    if (dispute.object !== 'dispute' || dispute.livemode !== false || dispute.charge !== charge.id ||
        dispute.payment_intent !== key.paymentId || dispute.currency !== 'usd' || dispute.amount > amount ||
        !/^dp_fixture_[a-zA-Z0-9]+$/.test(dispute.id) ||
        (previous.disputeId && previous.disputeId !== dispute.id)) return false;
    if (previous.disputeOutcome && !closed) return true;
    if (previous.disputeOutcome && previous.disputeOutcome !== dispute.status) return false;
    data.disputeId = dispute.id;
    data.review = 'dispute';
    if (closed) {
      if (dispute.status !== 'lost' && dispute.status !== 'won') return false;
      await tx.oursOwnerDispute.updateMany({
        where: { organizationId: key.organizationId, hostedScope: OWNER_SCOPE, paymentId: key.paymentId, disputeId: dispute.id,
          chargeId: charge.id, closedEventId: null },
        data: { closedEventId: eventId },
      });
      if (previous.disputeOutcome) return true;
      data.disputeOutcome = dispute.status;
      // A win or a partial loss cannot account for an unexplained debit.
      data.review = previous.refundUnconfirmed ? 'refund-unconfirmed' :
        previous.refundRequestedAt && !previous.refundId ? 'refund-pending' :
        !previous.revision && !previous.refundId && (dispute.status === 'won' || dispute.amount < amount)
          ? 'unallocated' : null;
    }
  } else {
    if (previous.disputeId) {
      const notice = await tx.oursOwnerDispute.findUnique({ where: disputeKey(key) });
      if (notice && notice.chargeId !== charge.id) return false;
    }
    const refund = charge.refunds?.data[0];
    const full = charge.refunded === true && charge.amount_refunded === amount &&
      charge.refunds?.has_more === false && charge.refunds.data.length === 1 &&
      refund?.object === 'refund' && /^re_fixture_[a-zA-Z0-9]+$/.test(refund.id) &&
      refund.charge === charge.id && refund.payment_intent === key.paymentId &&
      refund.currency === 'usd' && refund.amount === amount && refund.status === 'succeeded';
    if (previous.refundId) return full && previous.refundId === refund.id;
    data.refundUnconfirmed = !full;
    if (full) data.refundId = refund.id;
    data.review = !full ? 'refund-unconfirmed' :
      previous.review === 'dispute-unverified' ? 'dispute-unverified' :
      previous.disputeId && !previous.disputeOutcome ? 'dispute' : null;
  }
  await tx.oursOwnerPayment.update({ where: key, data });
  await stopReversedPeriod(tx, row, previous);
  return true;
}

async function stopReversedPeriod(tx: Prisma.TransactionClient, row: OursPlanSubscription, previous: OursOwnerPayment) {
  // A reversal stops the affected interval immediately. Never infer that
  // recurring billing ended or reinstate access from a dispute outcome.
  if (previous.revision === row.billingRevision && row.plan === SCHEDULER_STANDARD.key) {
    await tx.oursPlanSubscription.update({
      where: { organizationId: row.organizationId, hostedScope: OWNER_SCOPE },
      data: { plan: 'trial', trialEndsAt: new Date(), billingRevision: { increment: 1 } },
    });
  }
}
