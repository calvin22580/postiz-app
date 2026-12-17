// OURS (2026-12-17): offline direct-account evidence and first-receipt refunds.
import { createHash } from 'node:crypto';
import type { OursOwnerReceipt, Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { digest } from './owner.checkout';
import { OWNER_SCOPE, ownerFixture } from './owner.fixture';
import { invoiceSubscriptionId } from './plan.stripe';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const account = 'acct_TestOwner01';
export const priceId = 'price_TestMonthly01';
const amount = SCHEDULER_STANDARD.monthlyPence;
const version = '2026-02-25.clover';
type Target = { organizationId: string; ownerId: string; reservationId: string };

// A completed session no longer has a URL. Check the hosted link when
// preparing the test purchase and retain only the existing session digest.
export function hostedDigest(page: Stripe.Checkout.Session) {
  if (!ownerFixture() || page.object !== 'checkout.session' || page.livemode !== false ||
      page.mode !== 'subscription' || page.status !== 'open' || page.payment_status !== 'unpaid' ||
      page.invoice || page.subscription || !/^cs_test_[a-zA-Z0-9]+$/.test(page.id) ||
      page.url?.split('#')[0] !== 'https://checkout.stripe.com/c/pay/' + page.id) return null;
  return digest(page.id);
}

export function single<T>(list?: Stripe.ApiList<T>) {
  return list?.object === 'list' && list.has_more === false && Array.isArray(list.data) &&
    list.data.length === 1 ? list.data[0] : undefined;
}

export function allocated(p: Stripe.InvoicePayment, r: Pick<OursOwnerReceipt, 'invoiceId' | 'paymentId'>) {
  return p?.object === 'invoice_payment' && /^inpay_[a-zA-Z0-9]+$/.test(p.id) && p.livemode === false &&
    p.invoice === r.invoiceId && p.status === 'paid' && p.currency === 'usd' && p.amount_paid === amount &&
    p.payment?.type === 'payment_intent' && p.payment.payment_intent === r.paymentId;
}

// Cross-check both directions. A payment can be allocated to several
// invoices, and a single invoice can have more than one payment.
async function attribution(sdk: Stripe, r: OursOwnerReceipt, charge: Stripe.Charge) {
  const intent = await sdk.paymentIntents.retrieve(r.paymentId);
  if (intent.object !== 'payment_intent' || intent.id !== r.paymentId || intent.customer !== r.customerId ||
      intent.latest_charge !== charge.id || intent.status !== 'succeeded' || intent.livemode !== false ||
      intent.currency !== 'usd' || intent.amount_received !== amount || intent.amount !== amount) return false;
  const payments: Stripe.ApiList<Stripe.InvoicePayment> | null = await sdk.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: r.paymentId }, limit: 100,
  }).catch(() => null);
  // The signed charge, retrieved intent and stored receipt already agree.
  // Missing evidence warrants a hold. A positive identity conflict does not
  // authorise any change to the target.
  if (!payments?.data?.length) return 'ambiguous';
  const match = payments.data.find(p => allocated(p, r));
  if (!match) return payments.has_more ? 'ambiguous' : false;
  if (typeof match.invoice !== 'string') return false;
  const invoice: Stripe.Invoice | null = await sdk.invoices.retrieve(match.invoice, { expand: ['payments'] }).catch(() => null);
  if (!invoice) return 'ambiguous';
  const details = invoiceDetails(invoice, r);
  if (!details) return false;
  const sub: Stripe.Subscription | null = await sdk.subscriptions.retrieve(r.externalId).catch(() => null);
  if (!sub) return 'ambiguous';
  if (!matchesItem(sub, r, details.subscription_item)) return false;
  const reverse = single(invoice.payments);
  return single(payments) && reverse?.id === match.id && allocated(reverse, r) ? 'exact' : 'ambiguous';
}

export function invoiceDetails(invoice: Stripe.Invoice,
  r: Pick<OursOwnerReceipt, 'invoiceId' | 'externalId' | 'customerId' | 'paidFrom' | 'paidThrough'>) {
  const line = single(invoice.lines);
  const details = line?.parent?.subscription_item_details;
  if (invoice.object !== 'invoice' || invoice.id !== r.invoiceId || invoice.livemode !== false ||
      invoice.customer !== r.customerId || invoiceSubscriptionId(invoice, false) !== r.externalId ||
      invoice.status !== 'paid' || invoice.billing_reason !== 'subscription_create' ||
      invoice.amount_due !== amount || invoice.amount_paid !== amount || invoice.amount_remaining !== 0 ||
      invoice.currency !== 'usd' || line?.object !== 'line_item' || line.invoice !== invoice.id ||
      line.livemode !== false || line.amount !== amount || line.quantity !== 1 || line.currency !== 'usd' ||
      line.parent?.type !== 'subscription_item_details' || details?.subscription !== r.externalId || details.proration !== false ||
      line.pricing?.type !== 'price_details' || line.pricing.price_details?.price !== priceId ||
      line.period.start * 1000 !== +r.paidFrom || line.period.end * 1000 !== +r.paidThrough) return false;

  return details;
}

export function matchesItem(sub: Stripe.Subscription, r: Target & { externalId: string; customerId: string },
  subscriptionItem: string) {
  const item = single(sub.items);
  const price = item?.price;
  if (sub.object !== 'subscription' || sub.id !== r.externalId || sub.livemode !== false ||
      sub.customer !== r.customerId || sub.currency !== 'usd' || sub.metadata?.organizationId !== r.organizationId ||
      sub.metadata.ownerId !== r.ownerId || sub.metadata.reservationId !== r.reservationId ||
      sub.metadata.standardCustomer !== r.customerId || sub.metadata.plan !== SCHEDULER_STANDARD.key ||
      item?.id !== subscriptionItem || item.subscription !== sub.id || item.quantity !== 1 ||
      price?.id !== priceId || price.livemode !== false || price.currency !== 'usd' ||
      price.unit_amount !== amount || price.type !== 'recurring' || price.recurring?.interval !== 'month' ||
      price.recurring.interval_count !== 1) return false;
  return true;
}

function refundId(list: Stripe.ApiList<Stripe.Refund>, charge: Stripe.Charge) {
  const refund = single(list);
  return refund?.object === 'refund' && /^re_[a-zA-Z0-9]+$/.test(refund.id) &&
    refund.charge === charge.id && refund.payment_intent === charge.payment_intent &&
    refund.amount === amount && refund.currency === 'usd' && refund.status === 'succeeded' ? refund.id : null;
}

// Use the same plan lock as account closure. Recheck the stored binding after
// provider reads. A historical refund never ends a newer paid interval.
async function apply(tx: Prisma.TransactionClient, r: OursOwnerReceipt, confirmation?: { id: string; version: number }) {
  const { organizationId, ownerId, reservationId, sessionDigest, externalId, customerId,
    invoiceId, paymentId, eventId, paidFrom, paidThrough } = r;
  const scope = { organizationId, hostedScope: OWNER_SCOPE };
  const billing = { ...scope, paymentProvider: 'stripe', externalId };
  const key = { ...scope, ownerId, reservationId, externalId, customerId, invoiceId, paymentId, paidFrom, paidThrough };
  const row = await tx.oursPlanSubscription.update({
    where: { ...billing, closedAt: null, standardPeriodRequired: true }, data: { updatedAt: new Date() },
  });
  const pilot = await tx.oursHostedPilot.findUniqueOrThrow({
    where: { ...scope, slot: 'STANDARD', ownerId, reservationId, planId: row.id, approvedUntil: null,
      pages: { some: { ...billing, id: reservationId, sessionDigest, outcome: 'completed', settledAt: { not: null } } },
      subscriptions: { some: { ...billing, decided: true } },
      receipt: { ...key, sessionDigest, priceId, eventId } },
  });
  await tx.oursHostedChange.findFirstOrThrow({ where: {
    ...scope, revision: pilot.revision, action: 'reserve', actor: ownerId, reservationId,
  } });
  const payment = await tx.oursOwnerPayment.findUniqueOrThrow({ where: { ...key, revision: 1 } });
  if (payment.disputeId || ![null, 'refund-pending', 'refund-unconfirmed'].includes(payment.review)) return null;
  if (payment.refundId) return payment;
  if (confirmation) {
    if (!payment.refundUnconfirmed || payment.holdVersion !== confirmation.version) return null;
    return tx.oursOwnerPayment.update({ where: key, data: {
      review: null, refundUnconfirmed: false, refundId: confirmation.id,
    } });
  }
  if (row.billingRevision === payment.revision && row.plan === SCHEDULER_STANDARD.key) {
    if (+row.standardPaidFrom !== +paidFrom || +row.standardPaidThrough !== +paidThrough) return null;
    await tx.oursPlanSubscription.update({ where: scope, data: {
      plan: 'trial', trialEndsAt: new Date(), billingRevision: { increment: 1 },
    } });
  }
  return tx.oursOwnerPayment.update({ where: key, data: {
    review: 'refund-unconfirmed', refundUnconfirmed: true, holdVersion: { increment: 1 },
  } });
}

// No caller-supplied SDK or default fetch. Even a missed mock has no network
// fallback. The direct endpoint has its own ephemeral secret and account pin.
export type Exchange = (url: URL, init: RequestInit) => Promise<unknown>;
export function directEndpoint(secret: string, exchange: Exchange) {
  const offline = ownerFixture();
  const seen = new Map<string, string>();
  const sdk = new Stripe('offline-placeholder', {
    host: 'no-network.invalid', telemetry: false, maxNetworkRetries: 0, apiVersion: version,
    httpClient: Stripe.createFetchHttpClient(async (url: string, init: RequestInit) => {
      const u = new URL(url), headers = new Headers(init.headers);
      if (!offline || ownerFixture() !== offline || u.origin !== 'https://no-network.invalid' ||
          headers.has('stripe-account') || headers.has('stripe-context') ||
          headers.get('stripe-version') !== version) return new Response(null, { status: 403 });
      return Response.json(await exchange(u, init));
    }),
  });
  async function pinned() {
    const current = await sdk.accounts.retrieve();
    return current.object === 'account' && current.id === account && ownerFixture() === offline;
  }
  function verify(raw: Buffer, signature: string) {
    if (!offline || ownerFixture() !== offline || !/^whsec_[a-f0-9]{64}$/.test(secret)) return null;
    const event = sdk.webhooks.constructEvent(raw, signature, secret);
    if (event.object !== 'event' || event.api_version !== version ||
        event.livemode !== false || event.account !== undefined || event.context !== undefined ||
        !/^evt_[a-zA-Z0-9]+$/.test(event.id)) return null;
    const hash = createHash('sha256').update(raw).digest('hex');
    if (seen.has(event.id) && seen.get(event.id) !== hash) return null;
    seen.set(event.id, hash);
    return event;
  }
  async function deliver(target: Target, raw: Buffer, signature: string,
    purchase?: (event: Stripe.Event) => Promise<boolean>) {
    try {
      const event = verify(raw, signature);
      if (!event) return false;
      if (event.type === 'charge.refunded') return await reconcileRefund(event.data.object);
      return !!purchase && await pinned() && await purchase(event);
    } catch {
      return false;
    }
    async function reconcileRefund(charge: Stripe.Charge) {
      if (charge.object !== 'charge' || charge.livemode !== false || !/^ch_[a-zA-Z0-9]+$/.test(charge.id) ||
          charge.status !== 'succeeded' || charge.paid !== true || charge.currency !== 'usd' ||
          charge.amount !== amount || !Number.isSafeInteger(charge.amount_refunded) ||
          charge.amount_refunded <= 0 || charge.amount_refunded > amount ||
          typeof charge.payment_intent !== 'string' || !/^pi_[a-zA-Z0-9]+$/.test(charge.payment_intent) ||
          typeof charge.customer !== 'string' || !/^cus_[a-zA-Z0-9]+$/.test(charge.customer)) return false;
      if (!await pinned()) return false;
      const { customer: customerId, payment_intent: paymentId } = charge;
      const receipt = await offline.db.$transaction(tx => tx.oursOwnerReceipt.findUnique({ where: {
        ...target, hostedScope: OWNER_SCOPE, priceId, customerId, paymentId,
      } }));
      if (!receipt || !/^in_[a-zA-Z0-9]+$/.test(receipt.invoiceId) ||
          !/^sub_[a-zA-Z0-9]+$/.test(receipt.externalId)) return false;
      const proof = await attribution(sdk, receipt, charge);
      if (!proof || ownerFixture() !== offline) return false;
      // Commit the stop before the independent refund read. A failed read,
      // partial result or later ambiguity leaves a durable closure hold.
      const held = await offline.db.$transaction(tx => apply(tx, receipt));
      if (!held || proof !== 'exact' || charge.disputed !== false || charge.refunded !== true ||
          charge.amount_refunded !== amount) return false;
      const refunds = await sdk.refunds.list({ charge: charge.id, limit: 100 });
      const id = refundId(refunds, charge);
      if (!id || (charge.refunds !== undefined && refundId(charge.refunds, charge) !== id) ||
          ownerFixture() !== offline) return false;
      if (held.refundId) return held.refundId === id;
      const result = await offline.db.$transaction(tx => apply(tx, receipt, { id, version: held.holdVersion }));
      return result?.refundId === id;
    }
  }
  return { sdk, pinned, deliver, offline };
}

export function directRefund(target: Target, secret: string, read: (url: URL) => Promise<unknown>) {
  const endpoint = directEndpoint(secret, async (url, init) => {
    if (init.method !== 'GET') throw Error('Read-only refund evidence');
    return read(url);
  });
  return (raw: Buffer, signature: string) => endpoint.deliver(target, raw, signature);
}
