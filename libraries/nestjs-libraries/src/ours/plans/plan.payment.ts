// OURS: the seam where a payment provider plugs in (Milestone 7). Stripe is
// in plan.stripe.ts, under our own env names (OURS_STRIPE_*), never
// upstream's STRIPE_* names, which switch on upstream's billing screens and
// limits.
import type { BillingMode, PlanDefinition } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { StripePaymentProvider } from '@gitroom/nestjs-libraries/ours/plans/plan.stripe';

export type PlanChangeResult =
  // the plan applies straight away
  | { status: 'changed' }
  // send the owner to a checkout page; the plan changes when payment succeeds
  | { status: 'redirect'; url: string };

// what we already know about the organisation's billing (ours_plan_subscription)
export interface CurrentBilling {
  paymentProvider: string;
  externalId: string | null;
}

// What a provider's webhook means for our plan row, worked out by the
// provider so PlanService needs no provider-specific code.
export type BillingUpdate =
  | { state: 'ignore' }
  // paid up: the organisation is on planKey
  // billingAnchor: when the subscription's billing month starts
  | { state: 'live'; orgId: string; externalId: string; planKey: string; billingAnchor?: Date;
      // OURS (2026-12-17): only after verifying the entire paid Standard line.
      standardPeriod?: { standardPaidFrom: Date; standardPaidThrough: Date } }
  // over: new work stops until the owner picks a plan again
  // terminal: over for good (cancelled, or never paid for and expired), so
  // nothing later about this subscription can give the plan back. Otherwise
  // (unpaid, paused) paying or resuming can make it live again.
  | { state: 'ended'; orgId: string; externalId: string; endedAt: Date; terminal: boolean };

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
    | { state: 'unverified'; orgId: string; externalId: string }
  >;
}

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
  changePlan(
    orgId: string,
    plan: PlanDefinition,
    current: CurrentBilling | null,
    email?: string,
    openCheckout?: () => Promise<(checkoutId: string) => Promise<void>>
  ): Promise<PlanChangeResult>;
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
