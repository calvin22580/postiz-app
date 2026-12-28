// OURS: the seam where a payment provider plugs in (Milestone 7). Stripe is
// in plan.stripe.ts, under our own env names (OURS_STRIPE_*), never
// upstream's STRIPE_* names, which switch on upstream's billing screens and
// limits.
import type { BillingChoice, BillingMode, PlanDefinition, PlanPrices } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';

export type PlanChangeResult =
  // the plan applies straight away
  | { status: 'changed' }
  // send the owner to a checkout page; the plan changes when payment succeeds
  | { status: 'redirect'; url: string }
  // OURS (2026-12-19): the provider's customer is already billed in this
  // currency, which isn't the one asked for. Nothing was opened.
  | { status: 'currency'; currency: string };

// what we already know about the organisation's billing (ours_plan_subscription)
export interface CurrentBilling {
  paymentProvider: string;
  externalId: string | null;
}

// What a provider's webhook means for our plan row, worked out by the
// provider so PlanService needs no provider-specific code.
export type BillingUpdate =
  // OURS (2026-12-18): review: the provider says an invoice was paid, but we
  // couldn't confirm it paid for the current period, so a person must look.
  // renewalUnpaid: the provider says the renewal from that date wasn't paid
  | { state: 'ignore'; review?: BillingReviewNote; renewalUnpaid?: RenewalUnpaid }
  // paid up: the organisation is on planKey
  // billingAnchor: when the subscription's billing month starts
  | { state: 'live'; orgId: string; externalId: string; planKey: string; billingAnchor?: Date;
      // OURS (2026-12-17): only after verifying the entire paid Standard line.
      standardPeriod?: { standardPaidFrom: Date; standardPaidThrough: Date };
      // OURS (2026-12-18): the invoice that paid for standardPeriod
      invoiceId?: string }
  // over: new work stops until the owner picks a plan again
  // terminal: over for good (cancelled, or never paid for and expired), so
  // nothing later about this subscription can give the plan back. Otherwise
  // (unpaid, paused) paying or resuming can make it live again.
  | { state: 'ended'; orgId: string; externalId: string; endedAt: Date; terminal: boolean };

export interface RenewalUnpaid {
  orgId: string;
  externalId: string;
  from: Date;
}

// OURS (2026-12-18): something about a subscription's money a person has to
// look at, kept for good (ours_billing_review). kind and reason are our own
// short codes, never the provider's free text. reference: the provider's id
// for the invoice, charge or dispute it is about, so a repeat keeps one entry.
export interface BillingReviewNote {
  orgId: string;
  externalId: string;
  // unapplied: a paid decision or a reversal the plan row refused.
  // renewal-not-stopped: money went back and the subscription still renews.
  // refund-asked: the customer cancelled for a full refund (autumn/subscription.ts).
  // refund-late: a week later, that refund still isn't recorded.
  // cancelled-unpaid: they ended a plan whose payment hadn't gone through (autumn/customers.ts).
  // two-plans: Autumn lists Standard twice for one customer (autumn/customers.ts).
  // closed-account: a plan was paid for after its account was deleted (autumn/customers.ts).
  kind: 'invoice' | 'payment-unconfirmed' | 'refund' | 'partial-refund' | 'dispute' | 'dispute-inquiry' | 'dispute-won' |
    'unapplied' | 'renewal-not-stopped' | 'refund-asked' |
    'refund-late' | 'cancelled-unpaid' | 'two-plans' | 'closed-account';
  reference: string;
  reason: string;
  invoiceId?: string;
  // minor currency units: what was billed, refunded or disputed
  amount?: number;
  currency?: string;
  // OURS (2026-12-21): what the person should do, said in the review email
  // only (never stored): end access today after a dispute marked
  // fraudulent; reply or refund in full to head off a dispute after an
  // inquiry; refund in full someone who cancelled in time; end a second plan, or one left without an account.
  advice?: 'end-access-today' | 'head-off-dispute' | 'refund-in-full' | 'refund-late' | 'cancelled-unpaid' | 'two-plans' | 'closed-account';
}

// OURS (2026-12-18): money for a paid period went back (a full refund) or is
// being taken back (a dispute). period: the paid interval it bought, when the
// invoice shows one. reverses: access bought by that interval ends now, and a
// later read of the same invoice can't give it back. A partial refund, an
// inquiry and a dispute we won are only kept for a person.
export type BillingReversal = BillingReviewNote & {
  state: 'reversal';
  reverses: boolean;
  period?: { paidFrom: Date; paidThrough: Date };
};

// OURS (2026-12-18): what the provider says about the payment pages an
// organisation's customer has. open: one still waiting for payment that the
// organisation's own record matches. expired: ones on record the provider
// says ran out unpaid. seen: every record reference its pages carry.
// complete: the provider listed all of them, so a record it doesn't name
// never became a page.
export interface OpenCheckouts {
  url?: string;
  expired: string[];
  seen: string[];
  complete: boolean;
}

// A payment page that can start a subscription (Stripe: a Checkout Session)
// a webhook says is over, so account closure stops waiting for it. orgId: the
// organisation the page was opened for. checkoutId: the provider's id for the
// page, only ever stored as a digest, never logged or shown. subscription:
// the one it started when it completed; none when it expired unpaid.
export type CheckoutOutcome = { orgId: string; checkoutId: string; subscription?: string };

// A webhook the provider has checked came from it
export interface BillingWebhook {
  // the organisation the signed event names, when it names one, so PlanService
  // can note where its billing stands before the first read
  orgId?: string;
  // the payment page the signed event says completed or expired, if any; its
  // record is settled only once the decision it needs has been applied
  checkout?: CheckoutOutcome;
  // OURS (2026-12-17): a paid trigger with an inconclusive read can
  // request redelivery for a purchase or renewal, never a live sighting.
  retryUntil?: number;
  eventId?: string;
  // An explicit cycle cannot be the missing link for a new purchase.
  invoice?: 'cycle' | 'unspecified';
  // Read fresh on every call. A missing customer tag requires prior local ownership.
  read(): Promise<
    | (BillingUpdate & { requireExisting?: boolean })
    | { state: 'unverified'; orgId: string; externalId: string; invoiceId?: string; review?: BillingReviewNote;
        renewalUnpaid?: RenewalUnpaid }
    | BillingReversal
  >;
}

export type StopRenewal = 'stopped' | 'moved-on' | 'failed';

// release: the provider refused to make the page, so the record is let go
export type BindCheckout = ((checkoutId: string) => Promise<void>) & { reference?: string; release?: () => Promise<unknown> };

export interface PlanPaymentProvider {
  // stored on the plan row as paymentProvider
  name: string;
  // email: the signed-in admin's, for the provider's customer and receipts
  // openCheckout: called right before opening a page that can start a new
  // subscription, never after it; it records the page (so account closure
  // waits for the outcome) or throws when the organisation is closing, and
  // then no page may open. What it returns is called with the provider's id
  // for the page as soon as the page exists, before its link is given out, so
  // only that page's own outcome settles the record; if it throws, the link
  // isn't given out
  // OURS (2026-12-18): reference names our record on the page, so a page
  // that was made but never tied to its record can still be found.
  // OURS (2026-12-19): price: the currency and monthly amount the owner was
  // shown (plans.config.ts chooseBillingCurrency). A new page charges exactly
  // that, or doesn't open.
  changePlan(
    orgId: string,
    plan: PlanDefinition,
    current: CurrentBilling | null,
    email?: string,
    openCheckout?: () => Promise<BindCheckout>,
    price?: BillingChoice
  ): Promise<PlanChangeResult>;
  // OURS (2026-12-19): what the plan costs a month in each currency the
  // provider can charge it in, read fresh or from a few minutes ago. null
  // when that can't be read or doesn't match the plan.
  prices?(plan: PlanDefinition): Promise<PlanPrices | null>;
  // OURS (2026-12-18): instead of a second payment page: the one already
  // open for the organisation, read fresh. owns: whether a page (by the
  // provider's id, or the record reference it carries) is on record and
  // unsettled for the organisation. Never opens a page.
  openCheckouts?(
    orgId: string,
    plan: PlanDefinition,
    current: CurrentBilling | null,
    owns: (checkoutId: string, reference?: string) => Promise<boolean>
  ): Promise<OpenCheckouts>;
  // OURS (2026-12-18): cancels the organisation's subscription now, with no
  // credit and no final invoice, after money for it went back, so it isn't
  // charged again. currentFrom: cancel only while the subscription is still
  // in the period that began then (the money paid for it). Never throws.
  // stopped: cancelled, or already over. moved-on: it is in a later period,
  // left alone. failed: it couldn't be confirmed or cancelled.
  stopRenewal?(orgId: string, externalId: string, currentFrom?: Date): Promise<StopRenewal>;
  // a page where the owner manages payment details, invoices and cancelling;
  // null when there's nothing to manage yet
  manageUrl?(orgId: string, current: CurrentBilling | null): Promise<string | null>;
  // checks a webhook came from the provider (null when it didn't); reading
  // what it means is separate, so it can be read again
  openWebhook?(rawBody: Buffer | undefined, signature: string | undefined): BillingWebhook | null;
  // payments in the provider's test mode: no real money moves
  isTest?(): boolean;
}

// Test mode: the plan changes at once and no payment is taken. The plan
// screen says so.
export class TestModePaymentProvider implements PlanPaymentProvider {
  name = 'test';
  async changePlan(): Promise<PlanChangeResult> {
    return { status: 'changed' };
  }
}

// null: the app can't change plans ("off" mode)
export const paymentProviderFor = (mode: BillingMode): PlanPaymentProvider | null => {
  if (mode === 'test') {
    return new TestModePaymentProvider();
  }
  if (mode === 'stripe') {
    return new StripePaymentProvider();
  }
  return null;
};
