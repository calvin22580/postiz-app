// Read-only evidence shared by the direct owner endpoint and its offline journey.
import type { OursOwnerReceipt } from '@prisma/client';
import type Stripe from 'stripe';
import { invoiceSubscriptionId } from './plan.stripe';
import { SCHEDULER_STANDARD } from './scheduler.plans';

const amount = SCHEDULER_STANDARD.monthlyPence;
type Target = Pick<OursOwnerReceipt, 'organizationId' | 'ownerId' | 'reservationId'>;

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
export async function attribution(sdk: Stripe, r: OursOwnerReceipt, charge: Stripe.Charge) {
  const intent = await sdk.paymentIntents.retrieve(r.paymentId).catch(() => null);
  if (!intent) return r.chargeId === charge.id ? 'ambiguous' : false;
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
  const details = invoiceDetails(invoice, r, r.priceId);
  if (!details) return false;
  const sub: Stripe.Subscription | null = await sdk.subscriptions.retrieve(r.externalId).catch(() => null);
  if (!sub) return 'ambiguous';
  if (!matchesItem(sub, r, details.subscription_item, r.priceId)) return false;
  const reverse = single(invoice.payments);
  return single(payments) && reverse?.id === match.id && allocated(reverse, r) ? 'exact' : 'ambiguous';
}

export function invoiceDetails(invoice: Stripe.Invoice,
  r: Pick<OursOwnerReceipt, 'invoiceId' | 'externalId' | 'customerId' | 'paidFrom' | 'paidThrough'>, priceId: string) {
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
      line.period?.start * 1000 !== +r.paidFrom || line.period.end * 1000 !== +r.paidThrough) return false;

  return details;
}

export function matchesItem(sub: Stripe.Subscription, r: Target & { externalId: string; customerId: string },
  subscriptionItem: string, priceId: string) {
  const item = single(sub.items);
  const price = item?.price;
  if (sub.object !== 'subscription' || sub.id !== r.externalId || sub.livemode !== false ||
      sub.customer !== r.customerId || sub.currency !== 'usd' || sub.metadata?.organizationId !== r.organizationId ||
      sub.metadata.ownerId !== r.ownerId || sub.metadata.reservationId !== r.reservationId ||
      sub.metadata.standardCustomer !== r.customerId || sub.metadata.plan !== SCHEDULER_STANDARD.key ||
      !subscriptionItem || item?.id !== subscriptionItem || item.subscription !== sub.id || item.quantity !== 1 ||
      price?.id !== priceId || price.livemode !== false || price.currency !== 'usd' ||
      price.unit_amount !== amount || price.type !== 'recurring' || price.recurring?.interval !== 'month' ||
      price.recurring.interval_count !== 1) return false;
  return true;
}

export function refundId(list: Stripe.ApiList<Stripe.Refund>, charge: Stripe.Charge) {
  const refund = single(list);
  return refund?.object === 'refund' && /^re_[a-zA-Z0-9]+$/.test(refund.id) &&
    refund.charge === charge.id && refund.payment_intent === charge.payment_intent &&
    refund.amount === amount && refund.currency === 'usd' && refund.status === 'succeeded' ? refund.id : null;
}
