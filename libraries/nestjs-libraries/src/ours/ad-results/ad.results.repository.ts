// OURS (2026-12-28): the click reference of an advert that brought a business,
// and what it led to (ours/docs/visitors.md). Every query is scoped to one
// organisation, except the sweep's: what to send next and what is too old to keep.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { retryDelay } from '@gitroom/nestjs-libraries/ours/plans/autumn/autumn.repository';
import { SEND_WINDOW, type AdResult } from './openai.ads';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// How long a click reference and what it led to are kept.
const KEPT_DAYS = 30;
const oldest = (now = new Date()) => new Date(+now - KEPT_DAYS * DAY);
const LEASE = 2 * MINUTE;

export type NewResult = Pick<AdResult, 'type' | 'happenedAt'> & Partial<Pick<AdResult, 'planId' | 'amount' | 'currency'>> & {
  // when to send it, if not straight away
  sendAt?: Date;
  // when the plan it is about began: a result still waiting from the plan before it goes
  planSince?: Date | null;
};

@Injectable()
export class AdResultsRepository {
  constructor(
    private _clicks: PrismaRepository<'oursAdClick'>,
    private _results: PrismaRepository<'oursAdResult'>,
    private _plans: PrismaRepository<'oursAutumnCustomer'>,
    private _transaction: PrismaTransaction
  ) {}

  // Writes only for a business that is still open, and holds its row until
  // the write is in: it can't be deleted, and so erased, in between.
  private whileOpen(orgId: string, write: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.organization.updateMany({ where: { id: orgId, deletedAt: null }, data: { deletedAt: null } });
      if (count) await write(tx);
    });
  }

  remember(orgId: string, clickId: string) {
    return this.whileOpen(orgId, (tx) =>
      tx.oursAdClick.createMany({ data: { organizationId: orgId, clickId }, skipDuplicates: true }));
  }

  // Each kind once for a business, and only for one an advert brought.
  async record(orgId: string, { sendAt, planSince, ...result }: NewResult) {
    if (!(await this.clickId(orgId))) return;
    await this.whileOpen(orgId, async (tx) => {
      const click = await tx.oursAdClick.findUnique({
        where: { organizationId: orgId, createdAt: { gt: oldest() } }, select: { organizationId: true },
      });
      if (!click) return;
      if (planSince) {
        await tx.oursAdResult.deleteMany({ where: { organizationId: orgId, type: result.type, sentAt: null, happenedAt: { lt: planSince } } });
      }
      await tx.oursAdResult.createMany({
        data: { organizationId: orgId, ...result, ...(sendAt && { nextAttemptAt: sendAt }) }, skipDuplicates: true,
      });
    });
  }

  async forget(orgId: string) {
    await this.whileOpen(orgId, async (tx) => {
      await tx.oursAdClick.deleteMany({ where: { organizationId: orgId } });
      await tx.oursAdResult.deleteMany({ where: { organizationId: orgId } });
    });
  }

  private dueWhere(now: Date): Prisma.OursAdResultWhereInput {
    return { sentAt: null, nextAttemptAt: { lte: now }, happenedAt: { gt: new Date(+now - SEND_WINDOW) } };
  }

  due(now = new Date(), take = 50) {
    return this._results.model.oursAdResult.findMany({ where: this.dueWhere(now), orderBy: { createdAt: 'asc' }, take });
  }

  async claim(id: string, now = new Date()) {
    const lease = new Date(+now + LEASE);
    const { count } = await this._results.model.oursAdResult.updateMany({
      where: { id, ...this.dueWhere(now) },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    });
    return count === 1 ? lease : null;
  }

  // Read just before it is sent: null once the owner has changed their mind,
  // or it is too old to use, even if the sweep hasn't got to it yet.
  async clickId(orgId: string) {
    const click = await this._clicks.model.oursAdClick.findUnique({
      where: { organizationId: orgId, createdAt: { gt: oldest() } }, select: { clickId: true },
    });
    return click?.clickId ?? null;
  }

  // Not once a refund is asked for. That is also set when they cancel after a
  // payment that failed, and Autumn then calls the plan active again. Nor for a
  // plan bought after that payment (a minute for clocks that differ).
  async paying(orgId: string, paidAt: Date) {
    const plan = await this._plans.model.oursAutumnCustomer.findUnique({
      where: { organizationId: orgId, refundAskedAt: null, OR: [{ planStartedAt: null }, { planStartedAt: { lte: new Date(+paidAt + MINUTE) } }] }, select: { status: true },
    });
    return ['active', 'canceling'].includes(plan?.status ?? '');
  }

  async sent(orgId: string, id: string, now = new Date()) {
    await this._results.model.oursAdResult.updateMany({ where: { id, organizationId: orgId, sentAt: null }, data: { sentAt: now } });
  }

  async retry(orgId: string, id: string, lease: Date, attempts: number, now = new Date()) {
    await this._results.model.oursAdResult.updateMany({
      where: { id, organizationId: orgId, sentAt: null, nextAttemptAt: lease },
      data: { nextAttemptAt: new Date(+now + retryDelay(attempts)) },
    });
  }

  async drop(orgId: string, id: string) {
    await this._results.model.oursAdResult.deleteMany({ where: { id, organizationId: orgId, sentAt: null } });
  }

  // The results go with their click, so neither outlives what we promise.
  async forgetOld(now = new Date()) {
    const old = await this._clicks.model.oursAdClick.findMany({
      where: { createdAt: { lte: oldest(now) } }, select: { organizationId: true }, take: 100,
    });
    for (const { organizationId } of old) {
      await this._results.model.oursAdResult.deleteMany({ where: { organizationId } });
      await this._clicks.model.oursAdClick.deleteMany({ where: { organizationId } });
    }
  }
}
