// OURS (2026-12-14): server-only, fictional Autumn sandbox. No automatic enrolment.
import { HttpException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { METRICS, MeteredKey, PAID_PLANS, pricingDisplay, TRIAL_PLAN, trialDays } from '../plans.config';
import {
  AUTUMN_METRICS, AutumnSnapshot, balance, check, features, hasFeature, inactive, parse, snapshot, snapshotForSwitch, validateCatalogue,
} from './validation';

export type { AutumnSnapshot, AutumnSandbox };

function loopback(origin: string) {
  // Check the spelling too. URL normalises dot paths, alternate IPv4 forms and backslashes.
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?\/?$/i.test(origin)) return false;
  try {
    return new URL(origin).port !== '0';
  } catch {
    return false;
  }
}

function sandboxKey(orgId: string) {
  const env = process.env;
  const display = pricingDisplay(env);
  check(env.OURS_BILLING_MODE === 'autumn-sandbox' &&
    env.OURS_CAPTION_WEEK_BUDGET === undefined &&
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    loopback(env.FRONTEND_URL ?? '') && env.OURS_STRIPE_ALLOW_LIVE !== 'true' &&
    !env.STRIPE_SECRET_KEY?.trim() && !env.STRIPE_PUBLISHABLE_KEY?.trim() &&
    !env.OURS_STRIPE_SECRET_KEY?.trim() && !env.OURS_STRIPE_WEBHOOK_SECRET?.trim() &&
    env.OURS_PUBLIC_TRIALS !== 'true' && env.OURS_TRIAL_ONLY !== 'true' &&
    env.OURS_REAL_CHANNEL_POSTS !== 'true' && env.OURS_ALLOW_DIRECT_POSTING !== 'true' &&
    // The writer factories treat any non-empty value, including whitespace, as a paid key.
    !env.ANTHROPIC_API_KEY && !env.OURS_DATAFORSEO_LOGIN?.trim() && !env.OURS_DATAFORSEO_PASSWORD?.trim() &&
    display.currency === 'GBP' && !display.vatRegistered && trialDays(env) === 14 &&
    env.AUTUMN_SECRET_KEY && /^am_sk_test_[A-Za-z0-9_-]+$/.test(env.AUTUMN_SECRET_KEY) && env.OURS_AUTUMN_ORG_ID?.trim());
  if (orgId !== env.OURS_AUTUMN_ORG_ID) throw new HttpException('Sandbox access denied.', 403);
  return env.AUTUMN_SECRET_KEY;
}

export function autumnSandbox(orgId: string): AutumnSandbox | null {
  if (process.env.OURS_BILLING_MODE !== 'autumn-sandbox') return null;
  sandboxKey(orgId);
  return new AutumnSandbox(orgId);
}

const ai: Partial<Record<MeteredKey, [string, number]>> = {
  captionWeeks: ['ai_caption_week', 20],
  rewrites: ['ai_rewrite', 1],
  profileBuilds: ['ai_profile_read', 5],
  blogPosts: ['ai_blog_post', 10],
};

// Only the original in-process ticket can settle the locks, even across adapter instances.
export type AutumnHold = { readonly metric: MeteredKey };
type Action = 'release' | 'confirm';
type Reservation = {
  customer: string;
  locks: Set<string>;
  expiresAt: number;
  action?: Action;
  settling: boolean;
};
const holds = new WeakMap<AutumnHold, Reservation>();
// Failed settlements survive the worker handing its ticket back. Only the
// original action on the unresolved locks can be attempted again.
const unresolved = new Set<AutumnHold>();
const missing = Symbol('missing');
const ttl = 15 * 60 * 1000;
const noPayment = z.object({
  payment_url: z.null().optional(), invoice: z.null().optional(),
  required_action: z.null().optional(), client_secret: z.null().optional(),
});

class AutumnSandbox {
  readonly #orgId: string;
  readonly #customer: string;

  constructor(orgId: string) {
    this.#orgId = orgId;
    this.#customer = 'qa_' + createHash('sha256').update('kanosena:autumn-sandbox:' + orgId).digest('hex');
  }

  async #post(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const key = sandboxKey(this.#orgId);
    try {
      const response = await fetch('https://api.useautumn.com/v1/' + method, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'x-api-version': '2.6.0' },
        body: JSON.stringify(method === 'plans.list' ? {} : { customer_id: this.#customer, ...params }),
      });
      if (method === 'customers.get' && response.status === 404) {
        parse(z.object({ code: z.literal('customer_not_found') }), await response.json());
        return missing;
      }
      if (response.ok) return await response.json();
    } catch {
      // Neither network exceptions nor provider responses are safe to forward.
    }
    throw new HttpException('Sandbox billing is unavailable.', 503);
  }

  async #customerData() {
    validateCatalogue(await this.#post('plans.list'));
    return this.#post('customers.get');
  }

  async read(): Promise<AutumnSnapshot> {
    const data = await this.#customerData();
    return data === missing ? inactive('unstarted') : snapshot(data, this.#customer);
  }

  async startTrial(): Promise<AutumnSnapshot> {
    await this.#recover();
    const current = await this.read();
    if (current.status !== 'unstarted') return current;
    // Only the creator can attach. A race or an interrupted creation grants nothing.
    const creationId = randomUUID();
    const customer = await this.#post('customers.get_or_create', {
      create_in_stripe: false, send_email_receipts: false,
      config: { disable_overage_billing: true },
      metadata: { fictional: true, creation_id: creationId },
    });
    check(snapshot(customer, this.#customer, creationId).status === 'trial-ended');
    return this.#attach(attachParams(TRIAL_PLAN.key));
  }

  async simulatePaid(planKey: string): Promise<AutumnSnapshot> {
    const plan = PAID_PLANS.find((p) => p.key === planKey);
    if (!plan) throw new HttpException('Unknown sandbox plan.', 400);
    await this.#recover();
    const data = await this.#customerData();
    if (data === missing) throw new HttpException('Start the sandbox trial first.', 403);
    const current = snapshotForSwitch(data, this.#customer, plan);
    if (current.planKey === planKey) return current;
    check(plan.monthlyPence !== null);
    const price = plan.monthlyPence / 100;
    const switching = current.status === 'active';
    const params = {
      ...attachParams(planKey), plan_schedule: 'immediate', carry_over_usages: { enabled: switching },
    };
    const preview = await this.#post('billing.preview_attach', params);
    const discounts = z.array(z.never()).nullish();
    parse(noPayment.extend({
      customer_id: z.literal(this.#customer), currency: z.literal('gbp'),
      total: z.literal(0), subtotal: z.literal(0), amount_due: z.literal(0).optional(), discounts,
      redirect_to_checkout: z.literal(false), plan_activates: z.literal('now'),
      incoming: z.array(z.object({
        plan_id: z.literal(planKey),
        plan: z.object({ id: z.literal(planKey), price: z.object({ amount: z.literal(price) }) }).optional(),
      })).length(1),
      next_cycle: z.object({ total: z.literal(price), subtotal: z.literal(price), discounts }),
    }), preview);
    const updated = await this.#attach(params);
    if (switching) {
      check(updated.credits.used >= current.credits.used &&
        AUTUMN_METRICS.every((key) => updated.usage[key]! >= current.usage[key]!));
    }
    return updated;
  }

  async #attach(params: ReturnType<typeof attachParams>) {
    const result = await this.#post('billing.attach', params);
    parse(noPayment.extend({ customer_id: z.literal(this.#customer) }), result);
    const updated = await this.read();
    check(updated.planKey === params.plan_id && (updated.status === 'trial' || updated.status === 'active'));
    return updated;
  }

  async reserve(metric: MeteredKey): Promise<AutumnHold> {
    check(METRICS.some(({ key }) => key === metric));
    // a metric the sandbox catalogue has no feature for is never allowed
    if (!hasFeature(metric)) throw new HttpException('Sandbox billing is unavailable.', 503);
    await this.#recover();
    const state = await this.read();
    const weighted = ai[metric];
    const used = state.usage[metric];
    if (used === undefined || used >= state.limits[metric] ||
        (weighted && state.credits.used + weighted[1] > state.credits.limit)) {
      throw exhausted();
    }
    const hold = Object.freeze({ metric });
    const locks = new Set<string>();
    const expiresAt = Date.now() + ttl;
    holds.set(hold, { customer: this.#customer, locks, expiresAt, settling: false });
    const reserveOne = async (feature: string, pool: string, cost: number, limit: number) => {
      const id = randomUUID();
      // A lost reply can still have reserved the allowance. Only a verified
      // denial proves that this lock does not need releasing.
      locks.add(id);
      const data = await this.#post('balances.check', {
        feature_id: feature, required_balance: 1, send_event: true,
        // Omit overage_behavior. Autumn defaults to reject. Both explicit modes permit overspend or partial holds.
        lock: { enabled: true, lock_id: id, expires_at: expiresAt },
      });
      const { allowed } = parse(z.object({ allowed: z.boolean(), customer_id: z.literal(this.#customer) }), data);
      if (!allowed) {
        locks.delete(id);
        throw exhausted();
      }
      const result = parse(z.object({ required_balance: z.literal(cost), balance }), data);
      check(result.balance.feature_id === pool && result.balance.granted === limit);
    };
    try {
      await reserveOne(features[metric], features[metric], 1, state.limits[metric]);
      if (weighted) await reserveOne(weighted[0], 'ai_credits', weighted[1], state.credits.limit);
    } catch (error) {
      await this.settle(hold, 'release');
      throw error;
    }
    return hold;
  }

  // No background writes. Before the next mutation, retry only outstanding
  // IDs for this same customer. Never create a replacement deduction.
  async #recover() {
    for (const hold of Array.from(unresolved)) {
      const entry = holds.get(hold);
      if (!entry || entry.expiresAt <= Date.now()) {
        unresolved.delete(hold);
        holds.delete(hold);
      } else if (entry.customer === this.#customer && entry.action) {
        check(!entry.settling);
        await this.settle(hold, entry.action);
      }
    }
  }

  async settle(hold: AutumnHold, action: Action): Promise<void> {
    const entry = holds.get(hold);
    if (!entry || entry.customer !== this.#customer || !['release', 'confirm'].includes(action) ||
        entry.settling || (entry.action && entry.action !== action)) {
      throw new HttpException('Invalid sandbox reservation.', 403);
    }
    entry.action = action;
    entry.settling = true;
    try {
      check(entry.expiresAt > Date.now());
      await Promise.allSettled(Array.from(entry.locks, async (lock_id) => {
        const data = await this.#post('balances.finalize', { lock_id, action });
        parse(z.object({ success: z.literal(true) }), data);
        entry.locks.delete(lock_id);
      }));
      check(entry.locks.size === 0);
    } finally {
      entry.settling = false;
      if (entry.locks.size && entry.expiresAt > Date.now()) {
        unresolved.add(hold);
      } else {
        unresolved.delete(hold);
        holds.delete(hold);
      }
    }
  }
}

function attachParams(plan_id: string) {
  return { plan_id, no_billing_changes: true, redirect_mode: 'never' };
}

function exhausted() {
  return new HttpException('This sandbox allowance is unavailable or used up.', 403);
}
