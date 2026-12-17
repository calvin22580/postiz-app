// OURS (2026-12-17): offline owner checkout. No controller or Stripe client.
// Only the transport installed for this test invocation can return a page.
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { HostedPilot } from './hosted.pilot';
import { fixtureInvoice, invoiceSubscriptionId } from './plan.stripe';
import { ownerFixture, OWNER_ACCOUNT, OWNER_PRICE, OWNER_SCOPE } from './owner.fixture';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const digest = (id: string) => createHash('sha256').update(id).digest('hex');
const customerFor = (id: string) => 'cus_fixture_' + digest(id);
const plan = SCHEDULER_STANDARD.key;
const link = { hostedScope: OWNER_SCOPE, paymentProvider: 'stripe' };
const origin = 'https://app.example.invalid';
const sessionId = /^cs_fixture_[a-zA-Z0-9]+$/;

export async function ownerCheckout(organizationId: string, ownerId: string, revision: number, auth: string) {
  const offline = ownerFixture();
  if (!offline) return null;
  const pilot = new HostedPilot(offline.db, digest);
  const reservationId = await pilot.reserve({
    organizationId, ownerId, environment: 'owner-fixture', account: OWNER_ACCOUNT, planKey: plan, revision, auth,
  });
  if (!reservationId || ownerFixture() !== offline) return null;

  // No retry after an ambiguous creation or failed binding.
  const customer = customerFor(reservationId);
  const metadata = { organizationId, ownerId, plan, reservationId, standardCustomer: customer };
  const page = await offline.checkout({
    mode: 'subscription', customer, currency: 'usd', client_reference_id: organizationId,
    metadata, subscription_data: { metadata }, line_items: [{ price: OWNER_PRICE, quantity: 1 }],
    success_url: origin + '/plan?checkout=success', cancel_url: origin + '/plan?checkout=cancelled',
  }, reservationId);
  if (ownerFixture() !== offline || page.customer !== customer || page.client_reference_id !== organizationId ||
      page.mode !== 'subscription' || page.livemode !== false || !sessionId.test(page.id) ||
      page.url !== 'https://checkout.example.invalid/' + page.id) return null;
  const bound = await offline.db.$transaction(tx => tx.oursCheckoutReservation.updateMany({
    where: { ...link, organizationId, id: reservationId, sessionDigest: null, externalId: null,
      outcome: null, settledAt: null, hostedPilot: { ownerId, reservationId } },
    data: { sessionDigest: digest(page.id) },
  }));
  return bound.count === 1 ? page.url : null;
}

// A signed completion may precede the payment. Only a matching paid read
// settles it. A late invoice alone can never introduce a new subscription.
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
    if (page) {
      if (page.object !== 'checkout.session' || page.livemode !== false || !sessionId.test(page.id) ||
          page.status !== 'complete' || page.mode !== 'subscription' || page.currency !== 'usd' ||
          page.amount_total !== SCHEDULER_STANDARD.monthlyPence ||
          !(page.payment_status === 'paid' ||
            (event.type === 'checkout.session.completed' && page.payment_status === 'unpaid'))) return false;
    } else if (!invoice || invoice.object !== 'invoice' || invoice.livemode !== false ||
        invoice.status !== 'paid' || invoice.billing_reason !== 'subscription_create') return false;
    const externalId = page ? page.subscription : invoiceSubscriptionId(invoice, false);
    if (typeof externalId !== 'string' || !/^sub_fixture_[a-zA-Z0-9]+$/.test(externalId)) return false;
    const sub = await offline.subscription(externalId);
    const { organizationId, ownerId, reservationId } = sub.metadata;
    if (!organizationId || !ownerId || !reservationId || sub.id !== externalId ||
        sub.object !== 'subscription' || sub.livemode !== false || sub.metadata.plan !== plan) return false;
    const customerId = customerFor(reservationId);
    if (sub.customer !== customerId || sub.metadata.standardCustomer !== customerId ||
        (page && (page.client_reference_id !== organizationId || page.customer !== customerId ||
          page.metadata?.organizationId !== organizationId || page.metadata.ownerId !== ownerId ||
          page.metadata.plan !== plan || page.metadata.reservationId !== reservationId ||
          page.metadata.standardCustomer !== customerId))) return false;
    const customer = await offline.customer(customerId);
    if (customer.id !== customerId || customer.livemode !== false || customer.metadata.organizationId !== organizationId ||
        customer.deleted || ownerFixture() !== offline) return false;
    const proof = page?.payment_status === 'unpaid' ? null : fixtureInvoice(sub, OWNER_PRICE);
    if ((!proof && page?.payment_status !== 'unpaid') ||
        (proof && page && page.invoice !== proof.invoiceId) ||
        (invoice && (invoice.id !== proof.invoiceId || invoice.customer !== customerId ||
          invoice.amount_paid !== SCHEDULER_STANDARD.monthlyPence || invoice.currency !== 'usd'))) return false;

    return await offline.db.$transaction(async tx => {
      const where = { organizationId, hostedScope: OWNER_SCOPE };
      const row = await tx.oursPlanSubscription.update({ where, data: { updatedAt: new Date() } });
      if (row.closedAt || row.closingBy || row.closingUntil || ownerFixture() !== offline) return false;
      const pilot = await tx.oursHostedPilot.findUnique({
        where: { ...where, planId: row.id, ownerId, reservationId, approvedUntil: null },
      });
      const bound = await tx.oursCheckoutReservation.findUnique({
        where: { organizationId, ...link, id: reservationId },
      });
      if (!pilot || !bound?.sessionDigest || (page && bound.sessionDigest !== digest(page.id)) ||
          (bound.externalId !== externalId && (!page || bound.externalId !== null)) ||
          !await tx.oursHostedChange.count({ where: { ...where, action: 'reserve', actor: ownerId,
            revision: pilot.revision, reservationId } })) return false;
      const billing = { ...link, organizationId, externalId };
      const sessionDigest = bound.sessionDigest;
      const identity = { ...where, ownerId, reservationId, sessionDigest, externalId, customerId, priceId: OWNER_PRICE };
      if (bound.settledAt) {
        return !!proof && bound.outcome === 'completed' && row.plan === plan && row.externalId === externalId &&
          !!await tx.oursOwnerReceipt.count({ where: { ...identity, ...proof } });
      }
      if (bound.outcome || row.plan !== 'trial' || row.billingRevision !== 0 || row.externalId ||
          row.paymentProvider !== 'none' || row.standardPeriodRequired !== null ||
          row.standardPaidFrom || row.standardPaidThrough || +row.trialEndsAt !== +pilot.trialEndsAt ||
          +row.startedAt !== +pilot.trialStartedAt ||
          await tx.oursBillingSubscription.count({ where: { organizationId } }) ||
          await tx.oursCheckoutReservation.count({ where: { organizationId } }) !== 1 ||
          await tx.oursCheckoutReservation.count({ where: { paymentProvider: 'stripe', externalId, NOT: { organizationId } } }) ||
          await tx.oursPlanSubscription.count({ where: { paymentProvider: 'stripe', externalId } })) return false;
      const key = { ...where, id: reservationId };
      if (!proof) {
        await tx.oursCheckoutReservation.update({ where: key, data: { externalId } });
        return true;
      }
      const now = new Date();
      if (!(proof.paidFrom <= now && now < proof.paidThrough) ||
          +proof.paidFrom < Math.floor(+bound.createdAt / 1000) * 1000) return false;
      await tx.oursOwnerReceipt.create({ data: { ...identity, ...proof, eventId: event.id } });
      await tx.oursBillingSubscription.create({ data: {
        ...billing, state: 'live', decided: true, observedAt: now, liveRevision: 1,
      } });
      await tx.oursCheckoutReservation.update({
        where: key, data: { externalId, outcome: 'completed', settledAt: now },
      });
      await tx.oursPlanSubscription.update({ where, data: {
        plan, paymentProvider: 'stripe', externalId, billingRevision: 1, trialEndsAt: null,
        standardPeriodRequired: true, standardPaidFrom: proof.paidFrom, standardPaidThrough: proof.paidThrough,
      } });
      if (new Date() >= proof.paidThrough) throw new Error('Expired during settlement');
      return true;
    });
  } catch {
    // Invalid signature, inconsistent expansion or failed transaction.
    // Leave the reservation pending for explicit reconciliation.
    return false;
  }
}
