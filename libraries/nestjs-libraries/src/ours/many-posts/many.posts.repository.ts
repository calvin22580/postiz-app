// OURS: what "Add many posts" reads from the calendar. Nothing of its own is
// stored: posts are saved by the calendar, one at a time. Every query is
// scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { State } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// on the channels asked about: more than anyone plans or looks back over
const MOST_COMPARED = 5000;

@Injectable()
export class ManyPostsRepository {
  constructor(private _post: PrismaRepository<'post' | 'oursCalendarSave'>) {}

  // every time the calendar already uses, as upstream's own search for a free
  // time counts them
  async usedTimes(organizationId: string, from: Date, to: Date) {
    const posts = await this._post.model.post.findMany({
      where: { organizationId, deletedAt: null, publishDate: { gte: from, lte: to } },
      select: { publishDate: true },
    });
    return posts.map((p) => p.publishDate);
  }

  // the posts whose words a new one may repeat
  wordsSince(organizationId: string, channels: string[], publishedSince: Date, now: Date) {
    return this._post.model.post.findMany({
      where: {
        organizationId,
        deletedAt: null,
        parentPostId: null,
        integrationId: { in: channels },
        OR: [
          { state: State.QUEUE },
          // one whose day has passed never went out
          { state: State.DRAFT, publishDate: { gte: now } },
          { state: State.PUBLISHED, publishDate: { gte: publishedSince } },
        ],
      },
      orderBy: { publishDate: 'desc' },
      take: MOST_COMPARED,
      select: { integrationId: true, content: true, image: true, publishDate: true },
    });
  }

  // whether a save with this key was kept (calendar.repository.ts)
  async isSaved(organizationId: string, integrationId: string, saveId: string) {
    return !!(await this._post.model.oursCalendarSave.findUnique({
      where: { organizationId_integrationId_saveId: { organizationId, integrationId, saveId } },
      select: { id: true },
    }));
  }

  savedAt(organizationId: string, integrationId: string, publishDate: Date, createdSince: Date) {
    return this._post.model.post.findMany({
      where: { organizationId, integrationId, publishDate, deletedAt: null, parentPostId: null, createdAt: { gte: createdSince } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, content: true, image: true },
    });
  }

  root(organizationId: string, id: string) {
    return this._post.model.post.findFirst({
      where: { organizationId, id, parentPostId: null },
      select: { id: true, group: true, state: true, deletedAt: true, intervalInDays: true },
    });
  }

  // Whether a post just taken off the calendar had gone out after all. If so,
  // it is put back: it is the record of what is on the platform. A comment under
  // it still waiting for its turn stays off, as nothing is left to send it.
  async keepSent(organizationId: string, id: string, group: string) {
    const sent = await this._post.model.post.findFirst({
      where: { organizationId, id, group, state: State.PUBLISHED },
      select: { id: true },
    });
    if (!sent) return false;
    await this._post.model.post.updateMany({ where: { organizationId, group, deletedAt: { not: null }, state: { not: State.QUEUE } }, data: { deletedAt: null } });
    return true;
  }
}
