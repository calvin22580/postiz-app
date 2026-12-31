// OURS (2026-12-21): refunds and disputes while Autumn bills (step 6b,
// OURS_BILLING_MODE=autumn). Autumn handles every other Stripe event itself,
// so our Stripe webhook only listens for money going back.
//
// Each one is traced from the signed event to the charge, its Stripe
// customer (Autumn tags it with our organisation's id as `autumn_id`) and its
// invoice, all read fresh, and recorded for a person (ours_billing_review,
// emailed to OURS_BILLING_REVIEW_EMAIL). After a full refund of the payment
// for Standard's current period, and as soon as a real dispute opens (not an
// inquiry) whatever it was for, Standard is set to end at the close of the
// period, so the customer isn't charged again, and "Keep my plan" is refused
// while the entry is open. Nothing here moves money: Autumn's immediate
// cancel would refund again on top, so ending access sooner is left to the
// person who reads the review (autumn-billing.md, "Ending access by hand").
import { Injectable, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import { autumnMode, stripeKeyUsable, stripeTestKey } from '../plans.config';
import { PlanService } from '../plan.service';
import { stripeClient, STRIPE_REVERSAL_EVENTS } from '../plan.stripe';
import type { BillingReviewNote } from '../plan.payment';
import { AUTUMN_PROVIDER, autumn, autumnKey } from './client';
import { isOurPlan } from './offers';
import { AutumnRepository } from './autumn.repository';
import { AutumnCustomers, planState } from './customers';
import { AutumnNotices } from './notices';

const HOUR = 3_600_000;


const id = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : value?.id);
const reason = (status: unknown) => (typeof status === 'string' && /^[a-z_]{1,40}$/.test(status) ? status : 'unknown');

export type AutumnReversal = BillingReviewNote & {
  // a full refund, or a real dispute: Standard must not renew
  stopsRenewal: boolean;
  // the end of the period the invoice paid for (its subscription lines)
  paidThrough?: Date;
  // OURS (2026-12-23): the Stripe subscription the invoice was for
  subscriptionId?: string;
  // OURS (2026-12-28): what the payment was, for a refund
  paid?: number;
};

// A charge that can't be tied to a workspace: logged for a person to look at.
export type Untraced = { untraced: string };
const untraced = (read: AutumnReversal | Untraced | null): read is Untraced => !!read && 'untraced' in read;

// OURS (2026-12-30): the charge the event is about
const paymentOf = (event: Stripe.Event) => {
  const object = event.data?.object as Stripe.Charge | Stripe.Dispute | undefined;
  return object?.object === 'dispute' ? id(object.charge) : object?.id;
};

// What the event is about, read fresh from Stripe. Null when it isn't money
// going back on a payment by one of Autumn's customers.
export async function readReversal(event: Stripe.Event, stripe: Stripe, live: boolean): Promise<AutumnReversal | Untraced | null> {
  const object = event.data?.object as Stripe.Charge | Stripe.Dispute | undefined;
  const disputed = event.type.startsWith('charge.dispute.');
  if (event.livemode !== live || object?.object !== (disputed ? 'dispute' : 'charge') || !object.id) return null;
  const chargeId = paymentOf(event);
  if (!chargeId) return null;
  const charge = await stripe.charges.retrieve(chargeId);
  const customerId = id(charge.customer);
  const intent = id(charge.payment_intent);
  if (charge.object !== 'charge' || charge.id !== chargeId || charge.livemode !== live || !customerId) return null;
  const customer = await stripe.customers.retrieve(customerId);
  // A deleted Stripe customer has lost its tag: nothing to tie it to.
  if (customer.deleted) return { untraced: `${event.type} for deleted Stripe customer ${customerId}, charge ${chargeId}` };
  const owner = customer as Stripe.Customer;
  const orgId = owner.id === customerId && owner.livemode === live ? owner.metadata?.autumn_id : undefined;
  if (typeof orgId !== 'string' || !orgId) return null;
  // the invoice the charge paid, when it paid exactly one, and the end of
  // the period it paid for
  let invoiceId: string | undefined;
  let paidThrough: Date | undefined;
  let subscriptionId: string | undefined;
  if (intent) {
    const paid = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: intent }, limit: 2 });
    if (paid.has_more === false && paid.data.length === 1 && paid.data[0].livemode === live) invoiceId = id(paid.data[0].invoice);
  }
  if (invoiceId) {
    const invoice = await stripe.invoices.retrieve(invoiceId);
    const lines = (invoice.id === invoiceId ? invoice.lines?.data ?? [] : [])
      .filter((line) => line.amount > 0 && line.parent?.type === 'subscription_item_details' &&
        line.parent.subscription_item_details?.proration === false && Number.isSafeInteger(line.period?.end));
    if (lines.length) paidThrough = new Date(Math.max(...lines.map((line) => line.period.end * 1000)));
    subscriptionId = id(lines[0]?.parent?.subscription_item_details?.subscription);
  }
  const about = { orgId, externalId: customerId, invoiceId, currency: charge.currency, ...(paidThrough && { paidThrough }), ...(subscriptionId && { subscriptionId }) };
  if (object.object === 'charge') {
    const refunded = charge.amount_refunded;
    if (!Number.isSafeInteger(refunded) || refunded <= 0) return null;
    const full = charge.refunded === true || refunded >= charge.amount;
    return {
      ...about, kind: full ? 'refund' : 'partial-refund', reference: charge.id,
      reason: full ? 'full-refund' : 'partial-refund', amount: refunded, stopsRenewal: full, paid: charge.amount,
    };
  }
  const dispute = await stripe.disputes.retrieve(object.id);
  if (dispute.object !== 'dispute' || dispute.id !== object.id || dispute.livemode !== live || id(dispute.charge) !== chargeId) {
    return null;
  }
  // An inquiry (warning_*) takes no money yet. A dispute we won gave it back.
  // Any other status is a real dispute, open or lost: renewal stops at once.
  const kind = dispute.status === 'won' ? 'dispute-won'
    : String(dispute.status).startsWith('warning_') ? 'dispute-inquiry' : 'dispute';
  // an inquiry still waiting for an answer can be headed off
  const advice = dispute.status === 'warning_needs_response' ? 'head-off-dispute' as const
    : kind === 'dispute' && dispute.reason === 'fraudulent' ? 'end-access-today' as const : undefined;
  return {
    ...about, kind, reference: dispute.id, reason: reason(dispute.status), currency: dispute.currency || charge.currency,
    amount: dispute.amount, stopsRenewal: kind === 'dispute', ...(advice && { advice }),
  };
}

@Injectable()
export class AutumnReversals {
  private readonly logger = new Logger('AutumnReversals');
  // the last work under way for each payment, and for each workspace (inTurn)
  private readonly turns = new Map<string, Promise<unknown>>();

  constructor(
    private plans: PlanService,
    private repository: AutumnRepository,
    private customers: AutumnCustomers,
    private notices: AutumnNotices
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
    if (!(process.env.OURS_STRIPE_WEBHOOK_SECRET || '').trim()) {
      this.logger.error('A Stripe webhook arrived, but OURS_STRIPE_WEBHOOK_SECRET is not set.');
      return { ok: false, retry: true };
    }
    const event = this.parse(rawBody, signature);
    if (!event) return { ok: false, retry: false };
    if (!STRIPE_REVERSAL_EVENTS.includes(event.type)) return { ok: true, retry: false };
    try {
      // OURS (2026-12-30): read and noted in one turn, so an older reading of
      // a payment is never noted after a newer one
      const noted = await this.inTurn(paymentOf(event) ?? event.id, async () => {
        const read = await readReversal(event, stripeClient(), live);
        if (untraced(read)) {
          this.logger.error(`Billing review needed: ${read.untraced}. Check it in Stripe by hand.`);
          return null;
        }
        const reversal = read as AutumnReversal | null;
        if (!reversal || !(await this.repository.find(reversal.orgId))) return null;
        const { stopsRenewal, paidThrough, subscriptionId, paid, ...note } = reversal;
        return { reversal, note, paid, stopsRenewal, more: await this.plans.noteAutumnReversal(AUTUMN_PROVIDER, note, event.id) };
      });
      if (!noted) return { ok: true, retry: false };
      const { reversal, note, paid, stopsRenewal, more } = noted;
      // OURS (2026-12-28): the owner is told once for each amount that goes back:
      // the whole payment, or how much more of it
      if (more && paid) {
        await this.notices.refunded(note.orgId, { minor: more, of: paid, currency: (note.currency ?? 'gbp').toUpperCase() });
      }
      if (stopsRenewal && !(await this.inTurn(reversal.orgId, () => this.stopRenewal(reversal, event.id)))) return { ok: false, retry: true };
      return { ok: true, retry: false };
    } catch {
      this.logger.warn(`Stripe ${event.type} could not be read; Stripe will send it again.`);
      return { ok: false, retry: true };
    }
  }

  // One at a time per workspace (or per payment, to note it): Stripe sends a dispute's "created" and
  // "funds withdrawn" together, and Autumn refuses the second cancel while
  // the first runs, which asked a person about a renewal that had stopped
  // (rehearsal, 21/12/2026). In turn, the second finds the plan ending.
  // OURS (2026-12-28): and of two refunds together, each is only what came after the other.
  private async inTurn<T>(key: string, work: () => Promise<T>) {
    const turn = (this.turns.get(key) ?? Promise.resolve()).then(work, work);
    this.turns.set(key, turn);
    try {
      return await turn;
    } finally {
      if (this.turns.get(key) === turn) this.turns.delete(key);
    }
  }

  // Sets Standard to end at the close of the period while it's still
  // renewing: after a real dispute of any payment, or a full refund of the
  // payment for Standard's current period. A refund for an earlier period,
  // or of one that isn't Standard's, leaves the plan alone and asks a
  // person. False: try again later (a person has been asked too).
  private async stopRenewal(reversal: AutumnReversal, eventId: string) {
    const { orgId, reference } = reversal;
    const review = (kind: BillingReviewNote['kind'], why: string) => this.plans.noteReview(AUTUMN_PROVIDER, {
      orgId, externalId: reversal.externalId, kind, reference, reason: why,
      invoiceId: reversal.invoiceId, amount: reversal.amount, currency: reversal.currency,
    }, eventId);
    const disputed = reversal.kind === 'dispute';
    let customer: Awaited<ReturnType<typeof autumn.billingCustomer>>;
    let plan: ReturnType<typeof planState>;
    try {
      customer = await autumn.billingCustomer(orgId);
      plan = planState(customer);
      // OURS (2026-12-23): a refund of a plan a person has already ended has
      // nothing left to stop. Any plan listed now is another one, perhaps paid
      // for the same dates (autumn-billing.md, "Two plans on one customer").
      if (!disputed && reversal.subscriptionId &&
        (await stripeClient().subscriptions.retrieve(reversal.subscriptionId)).status === 'canceled') {
        return this.stopped(orgId, reference);
      }
    } catch {
      await review('renewal-not-stopped', 'cancel-failed');
      return false;
    }
    const invoice = customer.invoices.find((i) => i.stripe_id === reversal.invoiceId);
    // A refund that isn't of a Standard payment we can find (an add-on, or
    // too old to list).
    if (!disputed && !invoice?.plan_ids.some(isOurPlan)) {
      await review('unapplied', 'not-a-standard-invoice');
      return true;
    }
    // Already ending, or gone: nothing renews. (A try that timed out may
    // have set it to end: close what that try asked a person.)
    if (!plan.planId || plan.ending) return this.stopped(orgId, reference);
    // A refund for an earlier period (or a period we can't read) leaves the
    // period being paid for now alone.
    const current = disputed || (!!reversal.paidThrough && plan.periodEnd != null &&
      (plan.trialEndsAt == null || +plan.trialEndsAt <= Date.now()) &&
      Math.abs(+reversal.paidThrough - +plan.periodEnd) <= HOUR);
    if (!current) {
      await review('renewal-not-stopped',
        reversal.paidThrough && plan.periodEnd != null ? 'earlier-period' : 'period-unknown');
      return true;
    }
    try {
      await autumn.stop(orgId, plan);
    } catch {
      await review('renewal-not-stopped', 'cancel-failed');
      return false;
    }
    this.logger.error(`org=${orgId}: ${reversal.kind} ${reference}, so ${plan.planId} won't renew.`);
    return this.stopped(orgId, reference);
  }

  // Renewal is stopped: a failed earlier try asked a person, so close that,
  // and bring the local copy up to date.
  private async stopped(orgId: string, reference: string) {
    await this.plans.resolveReview(AUTUMN_PROVIDER, orgId, 'renewal-not-stopped', reference, 'cancel-failed', 'stopped-on-retry');
    await this.customers.sync(orgId).catch(() => undefined);
    return true;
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
