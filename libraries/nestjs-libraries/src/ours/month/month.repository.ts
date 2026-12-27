// OURS: hands-off months. Their posts are caption drafts, so those are read
// and changed through CaptionRepository; this one starts, finishes and reads
// the month they belong to. Every query is scoped by organizationId (our
// tables have no Prisma relation to upstream models).
import { Injectable } from '@nestjs/common';
import { OursCaptionStatus, OursMonthStatus, Prisma } from '@prisma/client';
import {
  PrismaRepository,
  PrismaTransaction,
} from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const MONTH_SELECT = {
  id: true,
  monthStart: true,
  timezone: true,
  status: true,
  errorMessage: true,
  writer: true,
  attempts: true,
  plan: true,
  doubts: true,
  droppedCount: true,
  startedAt: true,
} satisfies Prisma.OursMonthSelect;

export type StoredMonth = Prisma.OursMonthGetPayload<{ select: typeof MONTH_SELECT }>;

@Injectable()
export class MonthRepository {
  constructor(
    private _month: PrismaRepository<'oursMonth'>,
    private _draft: PrismaRepository<'oursCaptionDraft'>,
    private _transaction: PrismaTransaction
  ) {}

  // the latest first
  getMonths(orgId: string, take: number) {
    return this._month.model.oursMonth.findMany({
      where: { organizationId: orgId },
      orderBy: { monthStart: 'desc' },
      take,
      select: MONTH_SELECT,
    });
  }

  getMonth(orgId: string, id: string) {
    return this._month.model.oursMonth.findFirst({
      where: { organizationId: orgId, id },
      select: MONTH_SELECT,
    });
  }

  // What the owner turned down, weekly posts included, newest first, so a new
  // month doesn't bring it back.
  rejectedPosts(orgId: string, take: number) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: { organizationId: orgId, status: OursCaptionStatus.REJECTED },
      orderBy: { rejectedAt: 'desc' },
      take,
      select: { weekId: true, monthIdea: true, text: true, rejectReason: true },
    });
  }

  // One month per organisation and start date. A failed one is started again
  // in the same row, up to `max` times; two requests at once can only start
  // one (the unique index). Null when it can't be started now.
  // Goes from before `forgetBefore` no longer count.
  async claimMonth(orgId: string, monthStart: string, timezone: string, max: number, forgetBefore: Date) {
    await this._month.model.oursMonth.updateMany({
      where: { organizationId: orgId, monthStart, status: OursMonthStatus.FAILED, startedAt: { lt: forgetBefore } },
      data: { attempts: 0 },
    });
    const [retry] = await this._month.model.oursMonth.updateManyAndReturn({
      where: {
        organizationId: orgId,
        monthStart,
        status: OursMonthStatus.FAILED,
        attempts: { lt: max },
      },
      data: {
        status: OursMonthStatus.WRITING,
        attempts: { increment: 1 },
        timezone,
        errorMessage: null,
        startedAt: new Date(),
      },
      select: MONTH_SELECT,
    });
    if (retry) {
      return retry;
    }
    try {
      return await this._month.model.oursMonth.create({
        data: { organizationId: orgId, monthStart, timezone, status: OursMonthStatus.WRITING },
        select: MONTH_SELECT,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return null;
      }
      throw e;
    }
  }

  // Only the attempt that claimed the month may finish or fail it, even when
  // an older one eventually returns.
  finishMonth(
    orgId: string,
    monthId: string,
    startedAt: Date,
    body: {
      writer: string;
      plan: Prisma.InputJsonValue;
      doubts: Prisma.InputJsonValue;
      droppedCount: number;
      drafts: {
        platform: string;
        scheduledFor: Date;
        theme: string;
        text: string;
        facts: Prisma.InputJsonValue;
        graphicLayout: string | null;
        monthIdea: string;
      }[];
    }
  ) {
    const { drafts, ...month } = body;
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursMonth.updateMany({
        where: { organizationId: orgId, id: monthId, startedAt, status: OursMonthStatus.WRITING },
        data: { ...month, status: OursMonthStatus.READY, errorMessage: null },
      });
      if (count !== 1) {
        return false;
      }
      await tx.oursCaptionDraft.createMany({
        data: drafts.map((d) => ({
          ...d,
          organizationId: orgId,
          weekId: monthId,
          status: OursCaptionStatus.PENDING_APPROVAL,
        })),
      });
      return true;
    });
  }

  failMonth(orgId: string, monthId: string, startedAt: Date, errorMessage: string) {
    return this._month.model.oursMonth.updateMany({
      where: { organizationId: orgId, id: monthId, startedAt, status: OursMonthStatus.WRITING },
      data: { status: OursMonthStatus.FAILED, errorMessage },
    });
  }
}
