// OURS (2026-12-21): refunds and disputes while Autumn bills (step 6b,
// OURS_BILLING_MODE=autumn). Autumn handles every other Stripe event itself,
// so our Stripe webhook only listens for money going back.
//
// Each one is traced from the signed event to the charge, its Stripe
// customer (Autumn tags it with our organisation's id as `autumn_id`) and its
// invoice, all read fresh, and recorded for a person (ours_billing_review,
// emailed to OURS_BILLING_REVIEW_EMAIL). After a full refund or a lost
// dispute of a Standard payment, Standard is set to end at the close of the
// period, so the customer isn't charged again. Nothing here moves money:
// Autumn's immediate cancel would refund again on top, so ending access
// sooner is left to the person who reads the review.
import { Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { autumnMode, stripeKeyUsable, stripeTestKey } from '../plans.config';
import { PlanService } from '../plan.service';
import { stripeClient, STRIPE_REVERSAL_EVENTS } from '../plan.stripe';
import type { BillingReviewNote } from '../plan.payment';
import { autumn, autumnKey, STANDARD_PLAN_ID } from './client';
import { AutumnRepository } from './autumn.repository';
import { AutumnCustomers, planState } from './customers';

// Recorded as the provider of these review entries: Autumn billed them.
export const AUTUMN_PROVIDER = 'autumn';

const id = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : value?.id);
const reason = (status: unknown) => (typeof status === 'string' && /^[a-z_]{1,40}$/.test(status) ? status : 'unknown');

export type AutumnReversal = BillingReviewNote & {
  // a full refund, or a dispute closed as lost: Standard must not renew
  stopsRenewal: boolean;
};

// What the event is about, read fresh from Stripe. Null when it isn't money
// going back on a payment by one of Autumn's customers.
export async function readReversal(event: Stripe.Event, stripe: Stripe, live: boolean): Promise<AutumnReversal | null> {
  const object = event.data?.object as Stripe.Charge | Stripe.Dispute | undefined;
  const disputed = event.type.startsWith('charge.dispute.');
  if (event.livemode !== live || object?.object !== (disputed ? 'dispute' : 'charge') || !object.id) return null;
  const chargeId = object.object === 'dispute' ? id(object.charge) : object.id;
  if (!chargeId) return null;
  const charge = await stripe.charges.retrieve(chargeId);
  const customerId = id(charge.customer);
  const intent = id(charge.payment_intent);
  if (charge.object !== 'charge' || charge.id !== chargeId || charge.livemode !== live || !customerId) return null;
  const customer = await stripe.customers.retrieve(customerId);
  const owner = customer.deleted ? null : (customer as Stripe.Customer);
  const orgId = owner?.id === customerId && owner.livemode === live ? owner.metadata?.autumn_id : undefined;
  if (typeof orgId !== 'string' || !orgId) return null;
  // the invoice the charge paid, when it paid exactly one
  let invoiceId: string | undefined;
  if (intent) {
    const paid = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: intent }, limit: 2 });
    if (paid.has_more === false && paid.data.length === 1 && paid.data[0].livemode === live) invoiceId = id(paid.data[0].invoice);
  }
  const about = { orgId, externalId: customerId, invoiceId, currency: charge.currency };
  if (object.object === 'charge') {
    const refunded = charge.amount_refunded;
    if (!Number.isSafeInteger(refunded) || refunded <= 0) return null;
    const full = charge.refunded === true || refunded >= charge.amount;
    return {
      ...about, kind: full ? 'refund' : 'partial-refund', reference: charge.id,
      reason: full ? 'full-refund' : 'partial-refund', amount: refunded, stopsRenewal: full,
    };
  }
  const dispute = await stripe.disputes.retrieve(object.id);
  if (dispute.object !== 'dispute' || dispute.id !== object.id || dispute.livemode !== live || id(dispute.charge) !== chargeId) {
    return null;
  }
  // An inquiry (warning_*) takes no money yet. A dispute we won gave it back.
  const kind = dispute.status === 'won' ? 'dispute-won'
    : String(dispute.status).startsWith('warning_') ? 'dispute-inquiry' : 'dispute';
  return {
    ...about, kind, reference: dispute.id, reason: reason(dispute.status),
    amount: dispute.amount, stopsRenewal: dispute.status === 'lost',
  };
}

@Injectable()
export class AutumnReversals {
  private readonly logger = new Logger('AutumnReversals');

  constructor(
    private plans: PlanService,
    private repository: AutumnRepository,
    private customers: AutumnCustomers
  ) {}

  // Never throws. retry asks Stripe to send the event again later.
  async receive(rawBody: Buffer | undefined, signature: string | undefined): Promise<{ ok: boolean; retry: boolean }> {
    if (!autumnMode()) return { ok: false, retry: false };
    let live: boolean;
    try {
      live = autumnKey().env === 'live';
    } catch {
      this.logger.error('A Stripe webhook arrived, but Autumn billing has no usable key.');
      return { ok: false, retry: true };
    }
    // The Stripe key must be on the same side as Autumn's.
    if (!stripeKeyUsable() || stripeTestKey() === live) {
      this.logger.error('A Stripe webhook arrived, but OURS_STRIPE_SECRET_KEY is missing or on the other side from Autumn.');
      return { ok: false, retry: true };
    }
    const event = this.parse(rawBody, signature);
    if (!event) return { ok: false, retry: false };
    if (!STRIPE_REVERSAL_EVENTS.includes(event.type)) return { ok: true, retry: false };
    try {
      const reversal = await readReversal(event, stripeClient(), live);
      if (!reversal || !(await this.repository.find(reversal.orgId))) return { ok: true, retry: false };
      const { stopsRenewal, ...note } = reversal;
      await this.plans.noteReview(AUTUMN_PROVIDER, note, event.id);
      if (stopsRenewal && !(await this.stopRenewal(reversal, event.id))) return { ok: false, retry: true };
      return { ok: true, retry: false };
    } catch {
      this.logger.warn(`Stripe ${event.type} could not be read; Stripe will send it again.`);
      return { ok: false, retry: true };
    }
  }

  // Sets Standard to end at the close of the period, when the money was for
  // Standard and it's still renewing. False: try again later (a person has
  // been asked to look as well).
  private async stopRenewal(reversal: AutumnReversal, eventId: string) {
    const { orgId } = reversal;
    const review = (kind: BillingReviewNote['kind'], why: string) => this.plans.noteReview(AUTUMN_PROVIDER, {
      orgId, externalId: reversal.externalId, kind, reference: reversal.reference, reason: why,
      invoiceId: reversal.invoiceId, amount: reversal.amount, currency: reversal.currency,
    }, eventId);
    try {
      const customer = await autumn.billingCustomer(orgId);
      const invoice = customer.invoices.find((i) => i.stripe_id === reversal.invoiceId);
      // Not a Standard payment we can find (an add-on, or too old to list):
      // a person decides.
      if (!invoice?.plan_ids.includes(STANDARD_PLAN_ID)) {
        await review('unapplied', 'not-a-standard-invoice');
        return true;
      }
      const { status } = planState(customer);
      if (status === 'trialing' || status === 'active' || status === 'past_due') {
        await autumn.cancel(orgId, STANDARD_PLAN_ID, 'cancel_end_of_cycle');
        this.logger.error(`org=${orgId}: ${reversal.kind} ${reversal.reference}, so Standard won't renew.`);
      }
      await this.customers.sync(orgId).catch(() => undefined);
      return true;
    } catch {
      await review('renewal-not-stopped', 'cancel-failed').catch(() => undefined);
      return false;
    }
  }

  private parse(rawBody: Buffer | undefined, signature: string | undefined): Stripe.Event | null {
    const secret = (process.env.OURS_STRIPE_WEBHOOK_SECRET || '').trim();
    if (!rawBody || !signature || !secret) return null;
    try {
      return stripeClient().webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      this.logger.warn('Stripe webhook signature rejected');
      return null;
    }
  }
}
