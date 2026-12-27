// OURS (2026-12-20): the one place Kanosena calls Autumn's API for billing
// (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md). fetch and zod, no
// SDK: autumn-js would mean editing upstream's package.json and lockfile.
// Autumn's replies and errors are never passed on to callers; the logs get
// only the status and error code of a call that failed.
import { HttpException, Logger } from '@nestjs/common';
import { z } from 'zod';
import { autumnMode } from '../plans.config';

export class AutumnUnavailable extends HttpException {
  constructor() {
    super('Billing could not be reached. Please try again shortly.', 503);
  }
}

// Recorded as the provider of billing review entries: Autumn billed them.
export const AUTUMN_PROVIDER = 'autumn';
// Plan ids from ours/autumn/catalogue.ts (catalogue.spec.ts checks they match).
export const STANDARD_PLAN_ID = 'standard';
// OURS (2026-12-21): the free trial, in days (catalogue TRIAL_DAYS)
export const STANDARD_TRIAL_DAYS = 7;

const API = 'https://api.useautumn.com/v1/';
// The reply shapes below were read from Autumn's test side on 20/12/2026.
const VERSION = '2.6.0';

// A test key without OURS_AUTUMN_ALLOW_LIVE=true; a live key only with it.
// OURS (2026-12-21): never a test key when the settings say live, so a key
// left unswapped can't open test-card checkout beside live sign-up (the
// deploy gate sees secret names only).
export function autumnKey(env: NodeJS.ProcessEnv = process.env) {
  const key = env.AUTUMN_SECRET_KEY?.trim() ?? '';
  const live = env.OURS_AUTUMN_ALLOW_LIVE === 'true';
  if (autumnMode(env)) {
    if (!live && /^am_sk_test_[A-Za-z0-9_-]+$/.test(key)) return { key, env: 'sandbox' as const };
    if (live && /^am_sk_live_[A-Za-z0-9_-]+$/.test(key)) return { key, env: 'live' as const };
  }
  throw new AutumnUnavailable();
}

const timestamp = z.number().int().nonnegative();
const subscription = z.object({
  // OURS (2026-12-28): Autumn's own id for this one, also after the same plan is bought again
  id: z.string().optional(),
  plan_id: z.string(),
  status: z.string(),
  add_on: z.boolean(),
  scope: z.string().optional(),
  past_due: z.boolean(),
  started_at: timestamp,
  canceled_at: timestamp.nullish(),
  trial_ends_at: timestamp.nullable(),
  current_period_end: timestamp.nullable(),
});
const balance = z.object({
  feature_id: z.string(),
  granted: z.number(),
  remaining: z.number(),
  usage: z.number(),
  unlimited: z.boolean(),
  next_reset_at: timestamp.nullish(),
});
const customer = z.object({
  id: z.string(),
  env: z.enum(['sandbox', 'live']),
  // written out in emails and on the plan screen, so never anything but a code
  currency: z.string().regex(/^[a-z]{3}$/i).nullish().catch(null),
  subscriptions: z.array(subscription),
  balances: z.record(balance),
  // with the same fingerprint, across customers; always asked for, so a
  // reply without it is refused rather than read as "no trial used"
  trials_used: z.array(z.object({ plan_id: z.string(), customer_id: z.string().nullish() })),
});
export type AutumnCustomer = z.output<typeof customer>;

// What the plan screen shows besides the plan: the saved card (brand and
// last four digits only) and past invoices. Nothing else is read.
const card = z.object({ brand: z.string(), last4: z.string().regex(/^\d{4}$/) });
const paymentMethod = z.object({ type: z.string(), is_default: z.boolean(), card: card.nullish() });
const invoice = z.object({
  id: z.string().nullish(),
  stripe_id: z.string(),
  plan_ids: z.array(z.string()),
  status: z.string(),
  total: z.number(),
  currency: z.string(),
  created_at: timestamp,
  hosted_invoice_url: z.string().nullish(),
  // OURS (2026-12-25): in major units, like total. Autumn keeps calling a
  // refunded invoice "paid". Only a label needs these, so a reply without
  // them still shows the plan.
  amount_paid: z.number().nullish().catch(null),
  refunded_amount: z.number().nullish().catch(null),
});
const billingCustomer = customer.extend({ payment_methods: z.array(paymentMethod), invoices: z.array(invoice) });
export type AutumnBillingCustomer = z.output<typeof billingCustomer>;

// A page for the owner to go to: Stripe's (or Autumn's own), always https.
const PAGE_HOST = /(^|\.)(stripe\.com|useautumn\.com)$/;
export const isBillingPage = (url: unknown): url is string => {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === 'https:' && PAGE_HOST.test(parsed.hostname);
  } catch {
    return false;
  }
};
const https = z.string().refine(isBillingPage);
const page = (customerId: string) => z.object({ customer_id: z.literal(customerId), url: https });

const started = (customerId: string) => z.object({
  customer_id: z.literal(customerId),
  payment_url: https.nullish(),
  // a saved card that couldn't be charged (declined, 3D Secure, …)
  required_action: z.object({ code: z.string() }).nullish(),
});

// OURS (2026-12-24): what a move to another plan would cost today, in major
// units, as Autumn quotes it, and the payment after that.
const quoted = (customerId: string) => z.object({
  customer_id: z.literal(customerId), currency: z.string().regex(/^[a-z]{3}$/i), total: z.number().finite(),
  next_cycle: z.object({ starts_at: z.number().int(), total: z.number().finite() }).nullish(),
});
// OURS (2026-12-28): a change that charges, credits and invoices nothing.
const nothingMoves = (customerId: string) => z.object({
  customer_id: z.literal(customerId), total: z.literal(0), line_items: z.array(z.unknown()).length(0),
  immediate_invoice: z.object({ type: z.literal('none') }),
});
type MoveWhen = 'now' | 'year' | 'later';
// now: the rest of the period is paid for at the new price today, less what
// was paid for it at the old one, and the period stays as it is. year: a
// year starts and is paid for today, less the rest of the month they had paid
// for. later: the new plan starts, and is paid for, when the period ends.
// free_trial null: a move never starts another free trial.
const moving = (customerId: string, planId: string, when: MoveWhen): object => ({
  customer_id: customerId, plan_id: planId, redirect_mode: 'if_required', free_trial: null,
  ...(when === 'later'
    ? { plan_schedule: 'end_of_cycle' }
    : { plan_schedule: 'immediate', proration_behavior: 'prorate_immediately', ...(when === 'year' && { billing_cycle_anchor: 'now' }) }),
});

const accepted = z.object({}).passthrough();
const succeeded = z.object({ success: z.literal(true) });

// OURS (2026-12-22): why a call failed, for our logs only: Autumn's status and
// its error code, never its message, the body or whose call it was.
const UNKNOWN_REPLY = 'a reply we don’t recognise';
const failed = (method: string, reason: string) => {
  Logger.warn(`Autumn ${method} failed: ${reason}`, 'AutumnClient');
  return new AutumnUnavailable();
};

// Refuses a customer other than the one asked for.
async function customerCall<T extends typeof customer | typeof billingCustomer = typeof customer>(
  method: string, body: { customer_id: string; [field: string]: unknown }, schema: T = customer as T
): Promise<z.output<T>> {
  const reply = await call(method, body, schema);
  if (reply.id !== body.customer_id) throw failed(method, UNKNOWN_REPLY);
  return reply;
}
const duplicate = z.object({ code: z.literal('duplicate_idempotency_key') });

// Autumn's error codes are short words ("rate_limit_exceeded").
const refusal = z.object({ code: z.string().regex(/^[a-z0-9_]{1,60}$/) });

const ANSWER_TIMEOUT = 8000;
// OURS (2026-12-24): one that may charge a card, which takes about 7 seconds:
// giving up sooner would leave someone who has paid unsure of it
const CHARGE_TIMEOUT = 25_000;
async function call<T extends z.ZodTypeAny>(method: string, body: object, schema: T, allowDuplicate = false, timeout = ANSWER_TIMEOUT) {
  let reason = 'no usable key';
  try {
    const { key, env } = autumnKey();
    reason = 'no answer';
    const response = await fetch(API + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'x-api-version': VERSION },
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => null);
    if (allowDuplicate && response.status === 409 && duplicate.safeParse(data).success) return null;
    if (response.ok) {
      const parsed = schema.safeParse(data);
      // A customer from the other side (test or live) is never used.
      const side = (parsed.data as { env?: unknown } | undefined)?.env;
      if (parsed.success && (side === undefined || side === env)) return parsed.data as z.output<T>;
      reason = UNKNOWN_REPLY;
    } else {
      const code = refusal.safeParse(data);
      reason = response.status + (code.success ? ' ' + code.data.code : '');
    }
  } catch {
    // Network errors and Autumn's own messages are not safe to pass on.
  }
  throw failed(method, reason);
}

export const autumn = {
  // Creates the customer, or returns it. Includes trials already used by
  // any customer with the same fingerprint.
  getOrCreateCustomer(params: { customerId: string; name: string; email: string; fingerprint: string }) {
    return customerCall('customers.get_or_create', {
      customer_id: params.customerId, name: params.name, email: params.email,
      fingerprint: params.fingerprint, expand: ['trials_used'],
    });
  },

  getCustomer(customerId: string) {
    return customerCall('customers.get', { customer_id: customerId, expand: ['trials_used'] });
  },

  // The plan, the saved card and the invoices, for the plan screen.
  billingCustomer(customerId: string) {
    return customerCall('customers.get', {
      customer_id: customerId, expand: ['trials_used', 'payment_methods', 'invoices'],
    }, billingCustomer);
  },

  // Stripe's payment page for a workspace with no plan. A saved card is
  // charged without one (payment_url null): the owner chose to pay on our
  // screen, which shows the price and the card first.
  checkout(customerId: string, planId: string, successUrl: string) {
    return call('billing.attach', {
      // free_trial null: without it Autumn starts another free trial instead
      // of asking for payment (previewed on the test side, 20/12/2026). The
      // only trial is the one a new workspace gets (customers.ts).
      customer_id: customerId, plan_id: planId, redirect_mode: 'if_required', success_url: successUrl,
      free_trial: null,
      // Stripe Checkout offers promotion codes unless told not to; we have none.
      // It also converts the price for customers abroad (29 GBP became 36.01
      // EUR with a 4% fee, 21/12/2026): charge what the plan screen shows.
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } },
    }, started(customerId), false, CHARGE_TIMEOUT);
  },

  // OURS (2026-12-22): Stripe's page for starting the free trial: it takes a
  // card, charges nothing, and Standard is paid for when the trial ends
  // unless it is cancelled first. The trial is spelled out here, so a
  // workspace shown "free trial" can never be charged today instead. With a
  // card already saved it starts without a page (payment_url null).
  startTrial(customerId: string, planId: string, successUrl: string) {
    return call('billing.attach', {
      customer_id: customerId, plan_id: planId, redirect_mode: 'if_required', success_url: successUrl,
      customize: { free_trial: {
        duration_length: STANDARD_TRIAL_DAYS, duration_type: 'day', card_required: true, on_end: 'bill',
      } },
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } },
    }, started(customerId), false, CHARGE_TIMEOUT);
  },

  // OURS (2026-12-24): moving to another plan. Changes nothing.
  quoteMove(customerId: string, planId: string, when: MoveWhen) {
    return call('billing.preview_attach', moving(customerId, planId, when), quoted(customerId));
  },

  move(customerId: string, planId: string, when: MoveWhen, successUrl: string) {
    return call('billing.attach', {
      ...moving(customerId, planId, when), success_url: successUrl,
      checkout_session_params: { allow_promotion_codes: false, adaptive_pricing: { enabled: false } },
    }, started(customerId), false, CHARGE_TIMEOUT);
  },

  // OURS (2026-12-24): an invoice that can no longer be paid. Refused by Stripe
  // once it has been.
  async voidInvoice(invoiceId: string) {
    await call('invoices.void', { invoice_id: invoiceId }, z.object({ invoice: z.object({ id: z.literal(invoiceId), status: z.literal('void') }) }));
  },

  // OURS (2026-12-28): ends this one subscription now, in Stripe too, and gives
  // nothing back. Only for a plan whose payment never went through and has been
  // voided (customers.ts, endVoided). Without proration_behavior "none" Autumn
  // would credit the rest of a period nobody paid for. So it is asked first what
  // would happen, and anything but nothing is left to a person.
  async endNow(customerId: string, planId: string, subscriptionId: string) {
    const change = {
      customer_id: customerId, plan_id: planId, subscription_id: subscriptionId,
      cancel_action: 'cancel_immediately', proration_behavior: 'none',
    };
    await call('billing.preview_update', change, nothingMoves(customerId));
    await call('billing.update', change, z.object({ customer_id: z.literal(customerId) }));
  },

  // Stripe's billing page: cards, invoices, cancelling.
  async portal(customerId: string, returnUrl: string) {
    const reply = await call('billing.open_customer_portal', {
      customer_id: customerId, return_url: returnUrl,
    }, page(customerId));
    return reply.url;
  },

  // Cancels at the end of the period already paid for (or the trial), or
  // takes that back. Never cancels at once (endNow does). "uncancel" also takes back a move
  // that hasn't happened yet.
  async cancel(customerId: string, planId: string, action: 'cancel_end_of_cycle' | 'uncancel') {
    await call('billing.update', { customer_id: customerId, plan_id: planId, cancel_action: action },
      z.object({ customer_id: z.literal(customerId) }));
  },

  // OURS (2026-12-24): stops the plan at the end of its period whatever is
  // booked for then. A booked move goes first, or the new plan would start.
  async stop(customerId: string, plan: { planId: string | null; nextPlanId: string | null }) {
    const planId = plan.planId ?? STANDARD_PLAN_ID;
    if (plan.nextPlanId) await autumn.cancel(customerId, planId, 'uncancel');
    await autumn.cancel(customerId, planId, 'cancel_end_of_cycle');
  },

  // Carries over the free trial of a workspace from before the move, with the
  // days it had left. It was promised no card and no charge, so it takes no
  // card and never charges one when it ends ("revert").
  carryTrial(customerId: string, planId: string, trialDays: number) {
    return call('billing.attach', {
      customer_id: customerId, plan_id: planId, redirect_mode: 'if_required',
      customize: { free_trial: { duration_length: trialDays, duration_type: 'day', card_required: false, on_end: 'revert' } },
    }, z.object({ payment_url: z.string().url().nullish() }));
  },

  // Records usage that already happened. A key Autumn has seen in the last
  // 24 hours is already counted, so it is a success too.
  async track(params: { customerId: string; featureId: string; value: number; idempotencyKey: string }) {
    await call('balances.track', {
      customer_id: params.customerId, feature_id: params.featureId, value: params.value,
      idempotency_key: params.idempotencyKey, overage_behavior: 'overflow',
    }, accepted, true);
  },

  // Reserves usage before work that costs money. The lock is confirmed or
  // released with finalize; Autumn releases it by itself at expiresAt.
  async reserve(params: { customerId: string; featureId: string; value: number; lockId: string; expiresAt: Date }) {
    const reply = await call('balances.check', {
      customer_id: params.customerId, feature_id: params.featureId, required_balance: params.value,
      send_event: true, lock: { enabled: true, lock_id: params.lockId, expires_at: +params.expiresAt },
    }, z.object({ allowed: z.boolean() }));
    return reply.allowed;
  },

  async finalize(params: { customerId: string; lockId: string; action: 'confirm' | 'release' }) {
    await call('balances.finalize', {
      customer_id: params.customerId, lock_id: params.lockId, action: params.action,
    }, succeeded);
  },
};
