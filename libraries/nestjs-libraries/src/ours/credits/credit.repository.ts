// OURS: AI credits. Every query is scoped by organizationId, except the daily
// limit's: it adds up what the paid AI tools cost across every business, and
// returns one number.
import { Injectable } from '@nestjs/common';
import { OursCreditHoldStatus, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const ATTEMPTS = 5;

export interface HoldRequest {
  tool: string;
  credits: number;
  period: string;
  estimateUsd: number;
  expiresAt: Date;
}

export interface HoldLimits {
  // credits in the pot for this period
  pot: number;
  // US dollars across every business since dayStart
  dailyUsd: number;
  dayStart: Date;
  features: string[];
}

export type HoldRefusal = 'running' | 'pot' | 'daily' | 'busy';

@Injectable()
export class CreditRepository {
  constructor(
    private _hold: PrismaRepository<'oursCreditHold'>,
    private _aiUsage: PrismaRepository<'oursAiUsage'>,
    private _transaction: PrismaTransaction
  ) {}

  // Confirmed credits, and those held by jobs still running.
  async used(orgId: string, period: string, now: Date, tx?: Prisma.TransactionClient) {
    const { _sum } = await (tx || this._hold.model).oursCreditHold.aggregate({
      where: {
        organizationId: orgId,
        period,
        OR: [
          { status: OursCreditHoldStatus.CONFIRMED },
          { status: OursCreditHoldStatus.HELD, expiresAt: { gt: now } },
        ],
      },
      _sum: { credits: true },
    });
    return _sum.credits || 0;
  }

  // What the paid AI tools have cost since dayStart, across every business:
  // the calls logged so far, and the expected cost of every job that hasn't
  // said how it went (a lost one may still have been charged).
  async spentUsd(limits: Pick<HoldLimits, 'dayStart' | 'features'>, tx?: Prisma.TransactionClient) {
    const [logged, held] = await Promise.all([
      (tx || this._aiUsage.model).oursAiUsage.aggregate({
        where: { feature: { in: limits.features }, createdAt: { gte: limits.dayStart } },
        _sum: { costUsd: true },
      }),
      (tx || this._hold.model).oursCreditHold.aggregate({
        where: { status: OursCreditHoldStatus.HELD, createdAt: { gte: limits.dayStart } },
        _sum: { estimateUsd: true },
      }),
    ]);
    return Number(logged._sum.costUsd || 0) + Number(held._sum.estimateUsd || 0);
  }

  // Checks both limits and holds the credits in one step, so two requests at
  // the same moment can't both take the last of either. A business runs one
  // job at a time of each tool that takes credits.
  async hold(orgId: string, request: HoldRequest, limits: HoldLimits, now: Date): Promise<{ id: string } | { refused: HoldRefusal }> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this._transaction.model.$transaction(
          async (tx) => {
            if (request.credits) {
              const running = await tx.oursCreditHold.count({
                where: { organizationId: orgId, tool: request.tool, status: OursCreditHoldStatus.HELD, expiresAt: { gt: now } },
              });
              if (running) return { refused: 'running' as const };
              if ((await this.used(orgId, request.period, now, tx)) + request.credits > limits.pot) {
                return { refused: 'pot' as const };
              }
            }
            // a demo job costs nothing, so no limit stops it
            if (request.estimateUsd > 0 && (await this.spentUsd(limits, tx)) + request.estimateUsd > limits.dailyUsd) {
              return { refused: 'daily' as const };
            }
            return tx.oursCreditHold.create({ data: { organizationId: orgId, ...request }, select: { id: true } });
          },
          { isolationLevel: 'Serializable' }
        );
      } catch (error) {
        if ((error as Prisma.PrismaClientKnownRequestError)?.code !== 'P2034') throw error;
        if (attempt === ATTEMPTS) return { refused: 'busy' };
        await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt));
      }
    }
  }

  // holds that ran out without anyone saying how the job went
  expired(orgId: string, now: Date) {
    return this._hold.model.oursCreditHold.findMany({
      where: { organizationId: orgId, status: OursCreditHoldStatus.HELD, expiresAt: { lte: now } },
      select: { id: true },
    });
  }

  // Settles a hold once: the hold as it was, or null when it was settled
  // before (or never existed).
  async settle(orgId: string, id: string, status: 'CONFIRMED' | 'RELEASED') {
    const hold = await this._hold.model.oursCreditHold.findFirst({
      where: { organizationId: orgId, id },
      select: { tool: true, estimateUsd: true },
    });
    const { count } = await this._hold.model.oursCreditHold.updateMany({
      where: { organizationId: orgId, id, status: OursCreditHoldStatus.HELD },
      data: { status, settledAt: new Date() },
    });
    return hold && count === 1 ? { tool: hold.tool, estimateUsd: Number(hold.estimateUsd) } : null;
  }
}
