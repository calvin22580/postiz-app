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
import { autumn, AutumnCustomer, AutumnUnavailable, STANDARD_PLAN_ID, STANDARD_TRIAL_DAYS } from './client';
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

// The customer's Standard plan, if it has one.
export function standardPlan(customer: AutumnCustomer, now = Date.now()) {
  // OURS (2026-12-22): the free trial never turns into a paid plan by itself,
  // so one whose end has passed is over, even if Autumn still lists it for a
  // moment. A plan that was paid for has a period that runs past any trial.
  const over = (s: AutumnCustomer['subscriptions'][number]) => !s.past_due && s.trial_ends_at != null &&
    s.trial_ends_at <= now && (s.current_period_end ?? 0) <= s.trial_ends_at;
  const subs = customer.subscriptions.filter((s) =>
    s.plan_id === STANDARD_PLAN_ID && s.status === 'active' && !s.add_on && (s.scope ?? 'customer') === 'customer' && !over(s));
  // Two would be a billing mistake to look at, never something to guess.
  if (subs.length > 1) throw new AutumnUnavailable();
  return subs[0];
}

// What the workspace's Autumn customer says about its plan.
export function planState(customer: AutumnCustomer, now = Date.now()): AutumnPlanState {
  const sub = standardPlan(customer, now);
  const balances: AutumnPlanState['balances'] = {};
  // with no plan, anything still listed is left over from the last one
  for (const b of sub ? Object.values(customer.balances) : []) {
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
    void this.reportImport();
  }

  // OURS (2026-12-21): the import's dry run (step 8), once at start-up:
  // workspaces from before the move are brought in the first time they're
  // used, so this only says what is still to come. Never throws.
  async reportImport() {
    try {
      const { inTrial, trialOver, forAPerson, more } = await this.repository.importReport();
      this.logger.log(
        `Autumn import still to come: ${inTrial} in a free trial (days left carried over), ${trialOver} with the trial over (no plan). ` +
        `Left for a person: ${forAPerson.length ? forAPerson.join(', ') : 'none'}.` +
        (more ? ' Only the first 5,000 workspaces were read.' : '')
      );
    } catch {
      this.logger.warn('Autumn import: the report could not be read.');
    }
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

  // The daily check: a few workspaces a minute that are due (a day after the
  // last read, or a minute after a trial or paid period ends) are read
  // again, so a missed webhook is put right within a day. A failed
  // read waits longer each time and ends this minute's batch, so an outage
  // doesn't hold up the sweep.
  private async recheck() {
    try {
      for (const organizationId of await this.repository.staleReady(new Date())) {
        const claim = await this.repository.claimStale(organizationId, new Date());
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
  // trial, unless the same person already had one. True once saved. A
  // workspace from before the move keeps the days its trial had left, and
  // one whose trial is over gets none; either way its sign-up address then
  // counts as having had the trial.
  async create(organizationId: string) {
    const claim = await this.repository.claimPending(organizationId, new Date());
    if (!claim) return false;
    try {
      // OURS (2026-12-21): account closure (step 8). Nothing is sent to
      // Autumn for a business being closed (tried again later, in case the
      // closure stops) or closed (set aside for good)
      const closure = await this.repository.closure(organizationId);
      if (closure === 'closed') {
        await this.repository.setAsideClosed(organizationId);
        return false;
      }
      if (closure === 'closing') throw new Error('Being closed');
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
      // a carried trial only checks this workspace's own trial in Autumn
      const ownTrialUsed = customer.trials_used.some(
        (t) => t.plan_id === STANDARD_PLAN_ID && t.customer_id === organizationId);
      const daysLeft = claim.carriedTrialEndsAt
        ? Math.min(Math.ceil((+claim.carriedTrialEndsAt - Date.now()) / DAY), STANDARD_TRIAL_DAYS) : undefined;
      // A trial carried over was already given before the move, so it is
      // kept even when the same address had another; the address is still
      // recorded where it can be, so no new workspace gets a fresh one.
      // the closure may have begun while Autumn was asked
      const closing = await this.repository.closure(organizationId);
      if (closing === 'closed') {
        await this.repository.setAsideClosed(organizationId);
        return false;
      }
      if (closing === 'closing') throw new Error('Being closed');
      const claimed = !hasPlan && !trialUsed && (await this.repository.claimTrial(organizationId, fingerprint));
      const startTrial = daysLeft === undefined ? claimed : !hasPlan && !ownTrialUsed && daysLeft > 0;
      if (startTrial) {
        const { payment_url } = await autumn.attach(organizationId, STANDARD_PLAN_ID, daysLeft);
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
    // OURS (2026-12-21): a payment page opened before the business closed
    // can still be paid; a person checks (ours/docs/autumn-billing.md)
    if (['trialing', 'active', 'past_due'].includes(plan.status)) {
      const closure = await this.repository.closure(organizationId).catch(() => null);
      if (closure === 'closed') {
        this.logger.warn(`Autumn customers: closed business ${organizationId} has a plan (${plan.status}); a person should check it.`);
      }
    }
    return plan;
  }
}
