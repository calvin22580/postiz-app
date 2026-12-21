// OURS (2026-12-20): each workspace's Autumn customer and the local copy of
// its plan (OURS_BILLING_MODE=autumn, ours/docs/autumn-billing.md).
//
// A new workspace gets a "pending" row in the transaction that creates it.
// The sweep (every minute, in any container) then creates the Autumn
// customer, starts its one free trial and saves the plan locally. A sweep that
// fails is tried again later, so sign-up never waits for Autumn.
import { createHmac } from 'node:crypto';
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
// so they can't be used to start a second trial. Autumn gets only a keyed
// hash, which can't be turned back into the address without our secret.
export function trialFingerprint(email: string, secret = process.env.JWT_SECRET?.trim()) {
  if (!secret) throw new AutumnUnavailable();
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@');
  const host = domain === 'googlemail.com' ? 'gmail.com' : domain;
  let name = local.split('+')[0];
  if (host === 'gmail.com') name = name.replace(/\./g, '');
  return 'kt1_' + createHmac('sha256', secret).update('autumn-trial:' + name + '@' + host).digest('hex');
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
  // Unpaid and cancelling matter more than "in trial", so they come first.
  const status: AutumnPlanState['status'] = !sub ? 'none'
    : sub.past_due ? 'past_due'
    : sub.canceled_at != null ? 'canceling'
    : sub.trial_ends_at != null && sub.trial_ends_at > now ? 'trialing'
    : 'active';
  return {
    planId: sub ? STANDARD_PLAN_ID : null, status, trialEndsAt: date(sub?.trial_ends_at),
    periodEnd: date(sub?.current_period_end), currency: customer.currency ?? null, balances,
  };
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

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

  // Never throws. One sweep at a time in this process. Each step reads the
  // clock afresh, because a sweep can take longer than a claim lasts.
  sweep(): Promise<void> {
    if (!this.running) {
      this.running = this.run().finally(() => (this.running = undefined));
    }
    return this.running;
  }

  private async run() {
    try {
      for (const organizationId of await this.repository.duePending()) {
        await this.create(organizationId);
      }
    } catch {
      this.logger.warn('Autumn customers: the sweep stopped early; it runs again in a minute.');
    }
    await this.outbox.flush();
    await this.recheck();
  }

  // The daily check: a few workspaces a minute whose copy is over a day old
  // are read again, so a missed webhook is put right within a day. A failed
  // read waits longer each time and ends this minute's batch, so an outage
  // doesn't hold up the sweep.
  private async recheck() {
    try {
      const before = new Date(Date.now() - DAY);
      for (const organizationId of await this.repository.staleReady(before, new Date())) {
        const claim = await this.repository.claimStale(organizationId, before, new Date());
        if (!claim) continue;
        try {
          await this.sync(organizationId);
        } catch {
          this.logger.warn('Autumn customers: one plan could not be checked; it will be tried again.');
          await this.repository.retryStale(organizationId, claim, new Date()).catch(() => undefined);
          return;
        }
      }
    } catch {
      this.logger.warn('Autumn customers: the daily check stopped early; it carries on in a minute.');
    }
  }

  // Creates the Autumn customer of a pending workspace and starts its free
  // trial, unless the same person already had one. True once saved.
  async create(organizationId: string) {
    const claim = await this.repository.claimPending(organizationId, new Date());
    if (!claim) return false;
    try {
      const owner = await this.repository.owner(organizationId);
      if (!owner) throw new Error('No owner yet');
      const fingerprint = trialFingerprint(owner.email);
      let readAt = new Date();
      let customer = await autumn.getOrCreateCustomer({
        customerId: organizationId, name: owner.name, email: owner.email, fingerprint,
      });
      // Autumn records the fingerprint but still gave a second trial when
      // tested on 20/12/2026, so the one-trial rule is kept here: no Standard
      // trial in Autumn for this fingerprint, and this workspace holds the
      // fingerprint in our database (unique, so two at once can't both).
      const hasPlan = planState(customer).planId !== null;
      const trialUsed = customer.trials_used.some((t) => t.plan_id === STANDARD_PLAN_ID);
      const startTrial = !hasPlan && !trialUsed && (await this.repository.claimTrial(organizationId, fingerprint));
      if (startTrial) {
        const { payment_url } = await autumn.attach(organizationId, STANDARD_PLAN_ID);
        // The free trial needs no card: a payment page means the plan in
        // Autumn is set up wrongly.
        if (payment_url) throw new Error('The free trial asked for payment');
        readAt = new Date();
        customer = await autumn.getCustomer(organizationId);
      }
      // A new workspace has its free trial or no plan. Anything else (a plan
      // that started without a trial, also on a retry) stays pending and is
      // logged, never saved as "ready".
      const plan = planState(customer);
      if (plan.status !== 'trialing' && (startTrial || plan.status !== 'none')) throw new Error('Not a free trial');
      await this.repository.save(organizationId, plan, readAt);
      return true;
    } catch {
      this.logger.warn('Autumn customers: one could not be created yet; it will be tried again.');
      await this.repository.retryPending(organizationId, claim, new Date()).catch(() => undefined);
      return false;
    }
  }

  // Reads the plan from Autumn into the local copy (the plan screen, the
  // nightly check and Autumn's webhooks use this). Throws AutumnUnavailable.
  async sync(organizationId: string) {
    const readAt = new Date();
    const plan = planState(await autumn.getCustomer(organizationId));
    await this.repository.save(organizationId, plan, readAt);
    return plan;
  }
}
