// OURS: what "What this brought you" reads and keeps. Every query is scoped by
// organizationId, except the one lookup of a counted link by its code, which
// is how someone who clicked it finds the owner's page.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { SANDBOX_IDENTIFIER } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';
import type { MonthAnswer } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

const LINK_SELECT = {
  id: true,
  code: true,
  label: true,
  url: true,
  campaignId: true,
  createdAt: true,
} satisfies Prisma.OursCountedLinkSelect;

export type StoredLink = Prisma.OursCountedLinkGetPayload<{ select: typeof LINK_SELECT }>;

@Injectable()
export class BroughtRepository {
  constructor(
    private _post: PrismaRepository<'post'>,
    private _send: PrismaRepository<'oursPostSend'>,
    private _link: PrismaRepository<'oursCountedLink'>,
    private _clicks: PrismaRepository<'oursLinkClicks'>,
    private _answer: PrismaRepository<'oursMonthAnswer'>
  ) {}

  // Every time a post really went out in this time, from the record the sender
  // keeps (ours/publishing/post.send.ts): a repeating post has one for each.
  sends(orgId: string, from: Date, to: Date) {
    return this._send.model.oursPostSend.findMany({
      where: { organizationId: orgId, state: 'SENT', createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'desc' },
      select: { rootId: true, postId: true, releaseURL: true, createdAt: true },
    });
  }

  // Which of these posts have a record of being sent, at any time.
  async recorded(orgId: string, postIds: string[]) {
    const rows = await this._send.model.oursPostSend.findMany({
      where: { organizationId: orgId, state: 'SENT', postId: { in: postIds } },
      distinct: ['postId'],
      select: { postId: true },
    });
    return new Set(rows.map((row) => row.postId));
  }

  // Whole posts (never a comment under one): those with these ids, and those
  // the calendar says went out in this time.
  posts(orgId: string, ids: string[], from: Date, to: Date) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        parentPostId: null,
        OR: [
          { id: { in: ids } },
          { state: 'PUBLISHED', publishedAt: { gte: from, lt: to } },
          { state: 'PUBLISHED', publishedAt: null, publishDate: { gte: from, lt: to } },
        ],
      },
      select: {
        id: true,
        publishDate: true,
        publishedAt: true,
        intervalInDays: true,
        content: true,
        releaseURL: true,
        integration: { select: { id: true, name: true, customName: true, providerIdentifier: true } },
      },
    });
  }

  // Posts that had a problem in this time and didn't go out. A repeating post
  // keeps its first date, so for that one the day of the problem counts.
  failed(orgId: string, from: Date, to: Date, sentIds: string[]) {
    return this._post.model.post.count({
      where: {
        organizationId: orgId,
        deletedAt: null,
        parentPostId: null,
        state: 'ERROR',
        integration: { providerIdentifier: { not: SANDBOX_IDENTIFIER } },
        OR: [
          { intervalInDays: null, publishDate: { gte: from, lt: to }, id: { notIn: sentIds } },
          { intervalInDays: { not: null }, errors: { some: { createdAt: { gte: from, lt: to } } } },
        ],
      },
    });
  }

  // When the first post was due that went out, or had a problem.
  async firstOut(orgId: string) {
    const post = await this._post.model.post.findFirst({
      where: {
        organizationId: orgId,
        deletedAt: null,
        parentPostId: null,
        state: { in: ['PUBLISHED', 'ERROR'] },
        integration: { providerIdentifier: { not: SANDBOX_IDENTIFIER } },
      },
      orderBy: { publishDate: 'asc' },
      select: { publishDate: true },
    });
    return post?.publishDate ?? null;
  }

  links(orgId: string) {
    return this._link.model.oursCountedLink.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'asc' },
      select: LINK_SELECT,
    });
  }

  linkByCode(code: string) {
    return this._link.model.oursCountedLink.findUnique({
      where: { code },
      select: { ...LINK_SELECT, organizationId: true },
    });
  }

  campaignLink(orgId: string, campaignId: string) {
    return this._link.model.oursCountedLink.findFirst({
      where: { organizationId: orgId, campaignId },
      select: LINK_SELECT,
    });
  }

  // null when the code is taken, or the campaign has its link already (two
  // tabs open at once)
  async addLink(orgId: string, data: { code: string; label: string; url: string; campaignId?: string }) {
    try {
      return await this._link.model.oursCountedLink.create({
        data: { ...data, organizationId: orgId },
        select: LINK_SELECT,
      });
    } catch (e) {
      if ((e as Prisma.PrismaClientKnownRequestError)?.code === 'P2002') return null;
      throw e;
    }
  }

  async changeLink(orgId: string, id: string, url: string) {
    const { count } = await this._link.model.oursCountedLink.updateMany({
      where: { organizationId: orgId, id },
      data: { url },
    });
    return count === 1;
  }

  // One more click that day, in one step, so clicks at the same moment all count.
  addClick(orgId: string, linkId: string, day: string) {
    return this._clicks.model.oursLinkClicks.upsert({
      where: { linkId_day: { linkId, day } },
      create: { organizationId: orgId, linkId, day, clicks: 1 },
      update: { clicks: { increment: 1 } },
      select: { id: true },
    });
  }

  // Clicks by link in a month (YYYY-MM).
  async clicks(orgId: string, month: string) {
    const rows = await this._clicks.model.oursLinkClicks.groupBy({
      by: ['linkId'],
      where: { organizationId: orgId, day: { startsWith: `${month}-` } },
      _sum: { clicks: true },
    });
    return new Map(rows.map((r) => [r.linkId, r._sum.clicks || 0]));
  }

  // Which links were ever clicked.
  async clicked(orgId: string) {
    const rows = await this._clicks.model.oursLinkClicks.findMany({
      where: { organizationId: orgId },
      distinct: ['linkId'],
      select: { linkId: true },
    });
    return new Set(rows.map((row) => row.linkId));
  }

  answer(orgId: string, month: string) {
    return this._answer.model.oursMonthAnswer.findUnique({
      where: { organizationId_month: { organizationId: orgId, month } },
      select: { answer: true, note: true, updatedAt: true },
    });
  }

  saveAnswer(orgId: string, month: string, data: { answer: MonthAnswer; note: string | null }) {
    return this._answer.model.oursMonthAnswer.upsert({
      where: { organizationId_month: { organizationId: orgId, month } },
      create: { ...data, organizationId: orgId, month },
      update: data,
      select: { id: true },
    });
  }
}
