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
import { MonthNews } from '@gitroom/nestjs-libraries/ours/month/month.plan';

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
  news: true,
  newsStartedAt: true,
  startedAt: true,
} satisfies Prisma.OursMonthSelect;

export type StoredMonth = Prisma.OursMonthGetPayload<{ select: typeof MONTH_SELECT }>;

// what a month, or a piece of news, saves as posts waiting for approval
export interface MonthDraft {
  platform: string;
  scheduledFor: Date;
  theme: string;
  text: string;
  facts: Prisma.InputJsonValue;
  graphicLayout: string | null;
  monthIdea: string;
}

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

  // Businesses whose month, or a piece of news, a restart cut off.
  cutOff(writingSince: Date, newsSince: Date) {
    return this._month.model.oursMonth.findMany({
      where: { OR: [{ status: OursMonthStatus.WRITING, startedAt: { lt: writingSince } }, { newsStartedAt: { lt: newsSince } }] },
      distinct: ['organizationId'],
      select: { organizationId: true },
    });
  }

  // Finished months written in a free trial whose owner hasn't been told that
  // the rest can be approved.
  waitingForPlan(startsAfter: string) {
    return this._month.model.oursMonth.findMany({
      where: { waitsForPlan: true, status: OursMonthStatus.READY, monthStart: { gt: startsAfter } },
      select: { id: true, organizationId: true },
    });
  }

  // True for the one caller that changed it, so an owner is told once.
  async setWaitsForPlan(orgId: string, monthId: string, waitsForPlan: boolean) {
    const { count } = await this._month.model.oursMonth.updateMany({
      where: { organizationId: orgId, id: monthId, waitsForPlan: !waitsForPlan },
      data: { waitsForPlan },
    });
    return count === 1;
  }

  // The posts the owner said yes to before the paid plan started, soonest
  // first, and how many of them are on the calendar by now.
  approvedAhead(orgId: string, monthId: string) {
    return this._draft.model.oursCaptionDraft.findMany({
      where: { organizationId: orgId, weekId: monthId, status: OursCaptionStatus.PENDING_APPROVAL, approvedAhead: { not: Prisma.DbNull } },
      orderBy: { scheduledFor: 'asc' },
      select: { id: true },
    });
  }

  // the trial ended without a payment, so nothing starts by itself later
  forgetAhead(orgId: string, monthId: string) {
    return this._draft.model.oursCaptionDraft.updateMany({
      where: { organizationId: orgId, weekId: monthId, status: OursCaptionStatus.PENDING_APPROVAL, approvedAhead: { not: Prisma.DbNull } },
      data: { approvedAhead: Prisma.DbNull },
    });
  }

  scheduledAhead(orgId: string, monthId: string) {
    return this._draft.model.oursCaptionDraft.count({
      where: { organizationId: orgId, weekId: monthId, status: OursCaptionStatus.APPROVED, postId: { not: null }, approvedAhead: { not: Prisma.DbNull } },
    });
  }

  // The month's posts that can still be approved.
  waitingPosts(orgId: string, monthId: string, after: Date) {
    return this._draft.model.oursCaptionDraft.count({
      where: { organizationId: orgId, weekId: monthId, status: OursCaptionStatus.PENDING_APPROVAL, scheduledFor: { gt: after } },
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
  async claimMonth(orgId: string, monthStart: string, timezone: string, max: number, forgetBefore: Date, waitsForPlan = false) {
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
        waitsForPlan,
      },
      select: MONTH_SELECT,
    });
    if (retry) {
      return retry;
    }
    try {
      return await this._month.model.oursMonth.create({
        data: { organizationId: orgId, monthStart, timezone, status: OursMonthStatus.WRITING, waitsForPlan },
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
      drafts: MonthDraft[];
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

  // One piece of news at a time: null while another is being worked on. It is
  // added to the ones before it, so what it changed is kept with it.
  startNews(orgId: string, monthId: string, startedAt: Date, text: string, closure?: string) {
    const where = { organizationId: orgId, id: monthId };
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursMonth.updateMany({
        where: { ...where, status: OursMonthStatus.READY, newsStartedAt: null },
        data: { newsStartedAt: startedAt },
      });
      const month = count === 1 && (await tx.oursMonth.findFirst({ where, select: MONTH_SELECT }));
      if (!month) {
        return null;
      }
      const before = month.news as unknown as MonthNews[];
      const told: MonthNews = {
        id: `n${String(before.length + 1).padStart(2, '0')}`,
        text,
        at: startedAt.toISOString(),
        status: 'WRITING',
        errorMessage: null,
        needs: '',
        clashes: [],
        ...(closure && { closure }),
      };
      const news = [...before, told] as unknown as Prisma.JsonArray;
      await tx.oursMonth.updateMany({ where, data: { news: news as Prisma.InputJsonValue } });
      return { ...month, news };
    });
  }

  // What came of a piece of news, while it is still the one being worked on:
  // its post, and why others are wrong. Those waiting for a yes (wrongIds) get
  // a new version, so a screen that hasn't shown the reason can't approve them.
  saveNews(
    orgId: string,
    monthId: string,
    startedAt: Date,
    body: { news: Prisma.InputJsonValue; plan?: Prisma.InputJsonValue; doubts?: Prisma.InputJsonValue; drafts: MonthDraft[]; wrongIds: string[] }
  ) {
    const { drafts, wrongIds, ...month } = body;
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursMonth.updateMany({
        where: { organizationId: orgId, id: monthId, newsStartedAt: startedAt },
        data: month,
      });
      if (count !== 1) {
        return false;
      }
      await tx.oursCaptionDraft.updateMany({
        where: { organizationId: orgId, id: { in: wrongIds }, status: OursCaptionStatus.PENDING_APPROVAL },
        data: { updatedAt: new Date() },
      });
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

  // As finishMonth: only the news that is still being worked on may finish.
  async finishNews(orgId: string, monthId: string, startedAt: Date, news: Prisma.InputJsonValue) {
    const { count } = await this._month.model.oursMonth.updateMany({
      where: { organizationId: orgId, id: monthId, newsStartedAt: startedAt },
      data: { news, newsStartedAt: null },
    });
    return count === 1;
  }

  failMonth(orgId: string, monthId: string, startedAt: Date, errorMessage: string) {
    return this._month.model.oursMonth.updateMany({
      where: { organizationId: orgId, id: monthId, startedAt, status: OursMonthStatus.WRITING },
      data: { status: OursMonthStatus.FAILED, errorMessage },
    });
  }
}
