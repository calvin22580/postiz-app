// OURS (2026-12-20): the local copy of each workspace's Autumn plan and the
// usage outbox (OURS_BILLING_MODE=autumn). Every query is scoped by
// organisation, except the sweeps, which pick up due rows of every workspace.
//
// A worker claims a row by pushing its nextAttemptAt to the end of a short
// lease. Only that worker, holding that exact lease, can then reschedule it,
// so a slow container can never cut short another container's claim.
import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { AutumnPlanState } from './customers';

const MINUTE = 60_000;
// 1, 2, 4 … minutes, at most an hour apart
export const retryDelay = (attempts: number) => Math.min(2 ** Math.max(attempts - 1, 0), 60) * MINUTE;
// Autumn forgets an idempotency key after 24 hours: an older unsent count
// could be counted twice, so it waits for a person instead.
export const USAGE_WINDOW = 23 * 60 * MINUTE;
const LEASE = 2 * MINUTE;
// The daily check reads each ready workspace again this long after its last read.
export const RECHECK_AFTER = 24 * 60 * MINUTE;

// OURS (2026-12-21): when to read a workspace again: a day on, or a minute
// after its trial or paid period ends, if sooner. Those are the moments a
// plan changes by itself (a trial ends or is paid for, a cancelled plan
// stops, a renewal is paid or fails), so the copy the app's limits read
// (PlanService) is put right even if Autumn's webhook doesn't come.
export const nextCheck = (plan: AutumnPlanState, readAt: Date) => {
  const day = +readAt + RECHECK_AFTER;
  const ends = [plan.trialEndsAt, plan.periodEnd]
    // a read in the minute after an end still checks again just after it
    .filter((end): end is Date => !!end && +end + MINUTE > +readAt)
    .map((end) => +end + MINUTE);
  return new Date(Math.min(day, ...ends));
};
const isUniqueClash = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export type Claim = { attempts: number; lease: Date };

@Injectable()
export class AutumnRepository {
  constructor(
    private customers: PrismaRepository<'oursAutumnCustomer'>,
    private outbox: PrismaRepository<'oursUsageOutbox'>,
    private organisations: PrismaRepository<'organization'>,
    private reviews: PrismaRepository<'oursBillingReview'>
  ) {}

  // A full refund or a dispute (open or lost) still open for review: the
  // plan was set to end because of it, so it can't simply be kept
  // (autumn/reversals.ts). A won dispute closes its entry, so the plan can
  // be kept again.
  async reversalHold(organizationId: string) {
    const count = await this.reviews.model.oursBillingReview.count({
      where: {
        organizationId, paymentProvider: 'autumn', resolvedAt: null,
        kind: { in: ['refund', 'dispute'] },
      },
    });
    return count > 0;
  }

  // For a workspace made some other way (an owner invite): same row, later.
  async ensurePending(organizationId: string) {
    await this.customers.model.oursAutumnCustomer.upsert({
      where: { organizationId }, create: { organizationId }, update: {}, select: { id: true },
    });
  }

  find(organizationId: string) {
    return this.customers.model.oursAutumnCustomer.findUnique({ where: { organizationId } });
  }

  async duePending(now = new Date(), take = 20) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: { state: 'pending', nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, works on a pending customer at a time.
  async claimPending(organizationId: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending', nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.find(organizationId);
    return row ? { attempts: row.attempts, lease } : null;
  }

  async retryPending(organizationId: string, claim: Claim, now = new Date()) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending', nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // Marks this workspace as the one that has the free trial for this sign-up
  // address. False when another workspace already has it.
  async claimTrial(organizationId: string, fingerprint: string) {
    const row = await this.find(organizationId);
    if (row?.trialFingerprint === fingerprint) return true;
    if (!row || row.trialFingerprint) return false;
    try {
      const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
        where: { organizationId, trialFingerprint: null }, data: { trialFingerprint: fingerprint },
      });
      return count === 1;
    } catch (e) {
      if (isUniqueClash(e)) return false;
      throw e;
    }
  }

  // readAt: when Autumn was read. The plan screen, a webhook and the daily
  // check can read Autumn at the same moment, so an older read never
  // replaces a newer one, whichever is saved last.
  async save(organizationId: string, plan: AutumnPlanState, readAt = new Date()) {
    const data = {
      state: 'ready', planId: plan.planId, status: plan.status, trialEndsAt: plan.trialEndsAt,
      periodEnd: plan.periodEnd, currency: plan.currency, balances: plan.balances, syncedAt: readAt,
      attempts: 0, nextAttemptAt: nextCheck(plan, readAt),
    };
    const update = async () => (await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, OR: [{ syncedAt: null }, { syncedAt: { lte: readAt } }] }, data,
    })).count;
    if (await update()) return;
    // Not updated: the row holds a newer read, or there was no row yet.
    const row = await this.find(organizationId);
    if (row) {
      // made a moment ago: kept only if it holds an older read
      if (!row.syncedAt || row.syncedAt <= readAt) await update();
      return;
    }
    try {
      await this.customers.model.oursAutumnCustomer.create({ data: { organizationId, ...data }, select: { id: true } });
    } catch (e) {
      if (!isUniqueClash(e)) throw e;
      // made a moment ago: kept only if it holds an older read
      await update();
    }
  }

  // The daily check, which catches anything a webhook missed: ready
  // workspaces that are due (a save sets `nextAttemptAt` to nextCheck, a
  // failed check a little later), soonest due first, so one that keeps
  // failing goes behind the others.
  private staleWhere(now: Date): Prisma.OursAutumnCustomerWhereInput {
    return { state: 'ready', nextAttemptAt: { lte: now } };
  }

  async staleReady(now = new Date(), take = 10) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: this.staleWhere(now), orderBy: { nextAttemptAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, checks a workspace at a time.
  async claimStale(organizationId: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, ...this.staleWhere(now) },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.find(organizationId);
    return row ? { attempts: row.attempts, lease } : null;
  }

  // A failed check waits 1, 2, 4 … minutes, at most an hour, so a workspace
  // that can't be read never holds up the others.
  async retryStale(organizationId: string, claim: Claim, now = new Date()) {
    await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'ready', nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // The business name and the owner's email address: what the privacy
  // policy says Autumn receives. Never a deleted or unactivated owner.
  async owner(organizationId: string) {
    const org = await this.organisations.model.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: {
        name: true,
        users: {
          where: { role: Role.SUPERADMIN, disabled: false, user: { deletedAt: null, activated: true } },
          orderBy: { createdAt: 'asc' }, take: 1,
          select: { user: { select: { email: true } } },
        },
      },
    });
    const email = org?.users[0]?.user.email;
    return org && email ? { name: org.name, email } : null;
  }

  // Usage is written with the work it counts, in the same transaction.
  async recordUsage(tx: Prisma.TransactionClient, usage: {
    organizationId: string; featureId: string; value: number; idempotencyKey: string;
  }) {
    await tx.oursUsageOutbox.create({ data: usage, select: { id: true } });
  }

  private dueWhere(now: Date): Prisma.OursUsageOutboxWhereInput {
    return { sentAt: null, nextAttemptAt: { lte: now }, createdAt: { gt: new Date(+now - USAGE_WINDOW) } };
  }

  // Unsent usage of workspaces whose Autumn customer exists. Workspaces that
  // aren't ready yet are left out before the limit, so they can't hold up
  // everyone else's counts.
  async dueUsage(now = new Date(), take = 100) {
    const waiting = await this.outbox.model.oursUsageOutbox.groupBy({
      by: ['organizationId'], where: this.dueWhere(now),
    });
    if (!waiting.length) return [];
    const ready = await this.customers.model.oursAutumnCustomer.findMany({
      where: { organizationId: { in: waiting.map((w) => w.organizationId) }, state: 'ready' },
      select: { organizationId: true },
    });
    if (!ready.length) return [];
    return this.outbox.model.oursUsageOutbox.findMany({
      where: { ...this.dueWhere(now), organizationId: { in: ready.map((r) => r.organizationId) } },
      orderBy: { createdAt: 'asc' }, take,
    });
  }

  async claimUsage(id: string, now = new Date()): Promise<Claim | null> {
    const lease = new Date(+now + LEASE);
    const { count } = await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, ...this.dueWhere(now) },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    if (count !== 1) return null;
    const row = await this.outbox.model.oursUsageOutbox.findUnique({ where: { id }, select: { attempts: true } });
    return row ? { attempts: row.attempts, lease } : null;
  }

  async usageSent(id: string, now = new Date()) {
    await this.outbox.model.oursUsageOutbox.updateMany({ where: { id, sentAt: null }, data: { sentAt: now } });
  }

  async retryUsage(id: string, claim: Claim, now = new Date()) {
    await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, sentAt: null, nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(claim.attempts)) },
    });
  }

  // Unsent counts too old to send safely: a person settles them.
  stuckUsage(now = new Date()) {
    return this.outbox.model.oursUsageOutbox.count({
      where: { sentAt: null, createdAt: { lte: new Date(+now - USAGE_WINDOW) } },
    });
  }
}
