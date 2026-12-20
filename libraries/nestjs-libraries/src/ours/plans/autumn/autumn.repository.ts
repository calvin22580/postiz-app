// OURS (2026-12-20): the local copy of each workspace's Autumn plan and the
// usage outbox (OURS_BILLING_MODE=autumn). Every query is scoped by
// organisation, except the sweeps, which pick up due rows of every workspace.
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

@Injectable()
export class AutumnRepository {
  constructor(
    private customers: PrismaRepository<'oursAutumnCustomer'>,
    private outbox: PrismaRepository<'oursUsageOutbox'>,
    private organisations: PrismaRepository<'organization'>
  ) {}

  // For a workspace made some other way (an owner invite): same row, later.
  async ensurePending(organizationId: string) {
    await this.customers.model.oursAutumnCustomer.upsert({
      where: { organizationId }, create: { organizationId }, update: {}, select: { id: true },
    });
  }

  find(organizationId: string) {
    return this.customers.model.oursAutumnCustomer.findUnique({ where: { organizationId } });
  }

  async duePending(now: Date, take = 20) {
    const rows = await this.customers.model.oursAutumnCustomer.findMany({
      where: { state: 'pending', nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' }, take, select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // Only one worker, in any container, works on a pending customer at a time.
  async claimPending(organizationId: string, now: Date) {
    const { count } = await this.customers.model.oursAutumnCustomer.updateMany({
      where: { organizationId, state: 'pending', nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: new Date(+now + LEASE), attempts: { increment: 1 } },
    });
    return count === 1;
  }

  async retryPending(organizationId: string, now: Date) {
    const row = await this.find(organizationId);
    if (!row || row.state !== 'pending') return;
    await this.customers.model.oursAutumnCustomer.update({
      where: { organizationId }, data: { nextAttemptAt: new Date(+now + retryDelay(row.attempts)) },
      select: { id: true },
    });
  }

  async save(organizationId: string, plan: AutumnPlanState, now: Date) {
    const data = {
      state: 'ready', planId: plan.planId, status: plan.status, trialEndsAt: plan.trialEndsAt,
      periodEnd: plan.periodEnd, currency: plan.currency, balances: plan.balances, syncedAt: now, attempts: 0,
    };
    await this.customers.model.oursAutumnCustomer.upsert({
      where: { organizationId }, create: { organizationId, ...data }, update: data, select: { id: true },
    });
  }

  // The business name and the owner's email address: what the privacy
  // policy says Autumn receives.
  async owner(organizationId: string) {
    const org = await this.organisations.model.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: {
        name: true,
        users: {
          where: { role: Role.SUPERADMIN, disabled: false }, orderBy: { createdAt: 'asc' }, take: 1,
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

  // Unsent usage of workspaces whose Autumn customer exists.
  async dueUsage(now: Date, take = 100) {
    const rows = await this.outbox.model.oursUsageOutbox.findMany({
      where: { sentAt: null, nextAttemptAt: { lte: now }, createdAt: { gt: new Date(+now - USAGE_WINDOW) } },
      orderBy: { createdAt: 'asc' }, take,
    });
    if (!rows.length) return [];
    const ready = new Set((await this.customers.model.oursAutumnCustomer.findMany({
      where: { organizationId: { in: [...new Set(rows.map((r) => r.organizationId))] }, state: 'ready' },
      select: { organizationId: true },
    })).map((row) => row.organizationId));
    return rows.filter((row) => ready.has(row.organizationId));
  }

  async claimUsage(id: string, now: Date) {
    const { count } = await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, sentAt: null, nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: new Date(+now + LEASE), attempts: { increment: 1 } },
    });
    return count === 1;
  }

  async usageSent(id: string, now: Date) {
    await this.outbox.model.oursUsageOutbox.updateMany({ where: { id, sentAt: null }, data: { sentAt: now } });
  }

  async retryUsage(id: string, attempts: number, now: Date) {
    await this.outbox.model.oursUsageOutbox.updateMany({
      where: { id, sentAt: null }, data: { nextAttemptAt: new Date(+now + retryDelay(attempts)) },
    });
  }

  // Unsent counts too old to send safely: a person settles them.
  stuckUsage(now: Date) {
    return this.outbox.model.oursUsageOutbox.count({
      where: { sentAt: null, createdAt: { lte: new Date(+now - USAGE_WINDOW) } },
    });
  }
}
