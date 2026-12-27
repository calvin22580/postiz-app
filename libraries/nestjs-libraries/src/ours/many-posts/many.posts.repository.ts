// OURS: what "Add many posts" reads from the calendar. Nothing of its own is
// stored: posts are saved by the calendar, one at a time. Every query is
// scoped by organizationId.
import { Injectable } from '@nestjs/common';
import { State } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// more than anyone looks back over
const MOST_COMPARED = 1000;

@Injectable()
export class ManyPostsRepository {
  constructor(private _post: PrismaRepository<'post'>) {}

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
  wordsSince(organizationId: string, publishedSince: Date) {
    return this._post.model.post.findMany({
      where: {
        organizationId,
        deletedAt: null,
        parentPostId: null,
        OR: [
          { state: { in: [State.QUEUE, State.DRAFT] } },
          { state: State.PUBLISHED, publishDate: { gte: publishedSince } },
        ],
      },
      orderBy: { publishDate: 'desc' },
      take: MOST_COMPARED,
      select: { integrationId: true, content: true, publishDate: true },
    });
  }

  savedAt(organizationId: string, integrationId: string, publishDate: Date, createdSince: Date) {
    return this._post.model.post.findMany({
      where: { organizationId, integrationId, publishDate, deletedAt: null, parentPostId: null, createdAt: { gte: createdSince } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, content: true },
    });
  }

  roots(organizationId: string, ids: string[]) {
    return this._post.model.post.findMany({
      where: { organizationId, id: { in: ids }, parentPostId: null },
      select: { id: true, group: true, state: true, deletedAt: true },
    });
  }
}
