// OURS (2026-12-20): the one place Kanosena calls Autumn's API for billing
// (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md). fetch and zod, no
// SDK: autumn-js would mean editing upstream's package.json and lockfile.
// Autumn's replies and errors are never passed on to callers or logs.
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { autumnMode } from '../plans.config';

export class AutumnUnavailable extends HttpException {
  constructor() {
    super('Billing could not be reached. Please try again shortly.', 503);
  }
}

// Plan ids from ours/autumn/catalogue.ts (catalogue.spec.ts checks they match).
export const STANDARD_PLAN_ID = 'standard';

const API = 'https://api.useautumn.com/v1/';
// The reply shapes below were read from Autumn's test side on 20/12/2026.
const VERSION = '2.6.0';

// A test key always; a live key only with OURS_AUTUMN_ALLOW_LIVE=true.
export function autumnKey(env: NodeJS.ProcessEnv = process.env) {
  const key = env.AUTUMN_SECRET_KEY?.trim() ?? '';
  if (autumnMode(env)) {
    if (/^am_sk_test_[A-Za-z0-9_-]+$/.test(key)) return { key, env: 'sandbox' as const };
    if (/^am_sk_live_[A-Za-z0-9_-]+$/.test(key) && env.OURS_AUTUMN_ALLOW_LIVE === 'true') {
      return { key, env: 'live' as const };
    }
  }
  throw new AutumnUnavailable();
}

const timestamp = z.number().int().nonnegative();
const subscription = z.object({
  plan_id: z.string(),
  status: z.string(),
  add_on: z.boolean(),
  scope: z.string().optional(),
  past_due: z.boolean(),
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
  currency: z.string().nullish(),
  subscriptions: z.array(subscription),
  balances: z.record(balance),
  // with the same fingerprint, across customers; always asked for, so a
  // reply without it is refused rather than read as "no trial used"
  trials_used: z.array(z.object({ plan_id: z.string() })),
});
export type AutumnCustomer = z.output<typeof customer>;

const accepted = z.object({}).passthrough();
const succeeded = z.object({ success: z.literal(true) });

// Refuses a customer other than the one asked for.
async function customerCall(method: string, body: { customer_id: string; [field: string]: unknown }) {
  const reply = await call(method, body, customer);
  if (reply.id !== body.customer_id) throw new AutumnUnavailable();
  return reply;
}
const duplicate = z.object({ code: z.literal('duplicate_idempotency_key') });

async function call<T extends z.ZodTypeAny>(method: string, body: object, schema: T, allowDuplicate = false) {
  const { key, env } = autumnKey();
  try {
    const response = await fetch(API + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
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
    }
  } catch {
    // Network errors and Autumn's own messages are not safe to pass on.
  }
  throw new AutumnUnavailable();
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

  // Starts a plan. A plan with a no-card trial starts at once; anything
  // that needs paying for returns a payment page instead ("if_required":
  // "never" would charge a saved card without asking).
  attach(customerId: string, planId: string) {
    return call('billing.attach', { customer_id: customerId, plan_id: planId, redirect_mode: 'if_required' },
      z.object({ payment_url: z.string().url().nullish() }));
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
