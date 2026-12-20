// OURS (2026-12-20): each workspace's Autumn customer and the local copy of
// its plan (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md).
//
// A new workspace gets a "pending" row in the transaction that creates it.
// The sweep (every minute, in any container) then creates the Autumn
// customer, starts its one free trial and saves the plan locally. A sweep that
// fails is tried again later, so sign-up never waits for Autumn.
import { createHash } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { autumnMode } from '../plans.config';
import { autumn, AutumnCustomer, AutumnUnavailable, STANDARD_PLAN_ID } from './client';
import { AutumnRepository } from './autumn.repository';
import { AutumnOutbox } from './outbox';

export type AutumnPlanState = {
  planId: string | null;
  status: 'none' | 'trialing' | 'active' | 'past_due' | 'canceling';
  trialEndsAt: Date | null;
  periodEnd: Date | null;
  currency: string | null;
  balances: Record<string, { granted: number; remaining: number; resetsAt: number | null }>;
};

const date = (ms: number | null | undefined) => (ms == null ? null : new Date(ms));

// One free trial per person, by the address they signed up with: the most we
// know about the business at sign-up. Plus-tags and Gmail's dots are ignored,
// so they can't be used to start a second trial. Autumn gets only a hash.
export function trialFingerprint(email: string) {
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  const host = domain === 'googlemail.com' ? 'gmail.com' : domain;
  let name = local.split('+')[0];
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return 'kt1_' + createHash('sha256').update(name + '@' + host).digest('hex');
}

// What the workspace's Autumn customer says about its plan.
export function planState(customer: AutumnCustomer, now = Date.now()): AutumnPlanState {
  const subs = customer.subscriptions.filter((s) =>
    s.plan_id === STANDARD_PLAN_ID && s.status === 'active' && !s.add_on && (s.scope ?? 'customer') === 'customer');
  // Two would be a billing mistake to look at, never something to guess.
  if (subs.length > 1) throw new AutumnUnavailable();
  const sub = subs[0];
  const balances: AutumnPlanState['balances'] = {};
  for (const b of Object.values(customer.balances)) {
    balances[b.feature_id] = { granted: b.granted, remaining: b.remaining, resetsAt: b.next_reset_at ?? null };
  }
  const status: AutumnPlanState['status'] = !sub ? 'none'
    : sub.trial_ends_at != null && sub.trial_ends_at > now ? 'trialing'
    : sub.past_due ? 'past_due'
    : sub.canceled_at != null ? 'canceling'
    : 'active';
  return {
    planId: sub ? STANDARD_PLAN_ID : null, status, trialEndsAt: date(sub?.trial_ends_at),
    periodEnd: date(sub?.current_period_end), currency: customer.currency ?? null, balances,
  };
}

const MINUTE = 60_000;

@Injectable()
export class AutumnCustomers implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('AutumnCustomers');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private repository: AutumnRepository, private outbox: AutumnOutbox) {}

  onApplicationBootstrap() {
    if (!autumnMode()) return;
    this.timer = setInterval(() => void this.sweep(), MINUTE);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // Never throws. One sweep at a time in this process.
  sweep(now = new Date()): Promise<void> {
    if (!this.running) {
      this.running = this.run(now).finally(() => (this.running = undefined));
    }
    return this.running;
  }

  private async run(now: Date) {
    try {
      for (const organizationId of await this.repository.duePending(now)) {
        await this.create(organizationId, now);
      }
      await this.outbox.flush(now);
    } catch {
      this.logger.warn('Autumn sweep stopped early; it runs again in a minute.');
    }
  }

  // Creates the Autumn customer of a pending workspace and starts its free
  // trial, unless the same person already had one. True once saved.
  async create(organizationId: string, now = new Date()) {
    if (!(await this.repository.claimPending(organizationId, now))) return false;
    try {
      const owner = await this.repository.owner(organizationId);
      if (!owner) throw new Error('No owner yet');
      let customer = await autumn.getOrCreateCustomer({
        customerId: organizationId, name: owner.name, email: owner.email,
        fingerprint: trialFingerprint(owner.email),
      });
      const hasPlan = planState(customer, +now).planId !== null;
      // Autumn records the fingerprint but still gave a second trial when
      // tested on 20/12/2026, so the one-trial rule is checked here.
      const trialUsed = (customer.trials_used ?? []).some((t) => t.plan_id === STANDARD_PLAN_ID);
      if (!hasPlan && !trialUsed) {
        await autumn.attach(organizationId, STANDARD_PLAN_ID);
        customer = await autumn.getCustomer(organizationId);
      }
      await this.repository.save(organizationId, planState(customer, +now), now);
      return true;
    } catch {
      this.logger.warn('An Autumn customer could not be created yet; it will be tried again.');
      await this.repository.retryPending(organizationId, now).catch(() => undefined);
      return false;
    }
  }

  // Reads the plan from Autumn into the local copy (the plan screen, the
  // nightly check and Autumn's webhooks use this). Throws AutumnUnavailable.
  async sync(organizationId: string, now = new Date()) {
    const plan = planState(await autumn.getCustomer(organizationId), +now);
    await this.repository.save(organizationId, plan, now);
    return plan;
  }
}
