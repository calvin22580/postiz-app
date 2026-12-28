// OURS: what a workspace has sent this month, and has waiting, on a platform
// that charges us for each post (publishing/charged.posts.ts).
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { Place } from '../publishing/charged.posts';

@Injectable()
export class ChargedPostsRepository {
  constructor(private _db: PrismaRepository<'post' | 'integration' | 'oursUsageCounter'>) {}

  platforms(organizationId: string, ids: string[]) {
    return this._db.model.integration.findMany({
      where: { organizationId, id: { in: ids } }, select: { id: true, providerIdentifier: true },
    });
  }

  async sent(place: Place) {
    const row = await this._db.model.oursUsageCounter.findUnique({
      where: { organizationId_period_metric: place }, select: { used: true },
    });
    return row?.used ?? 0;
  }

  // Every thread with something left to go out, or that is asked about, with
  // all its posts: the first one says when, and whether, the replies follow.
  async threads(organizationId: string, providerIdentifier: string, ids: string[]) {
    const where = { organizationId, deletedAt: null as Date | null, integration: { providerIdentifier } };
    const found = await this._db.model.post.findMany({
      where: { ...where, OR: [{ state: 'QUEUE' }, { intervalInDays: { gt: 0 } }, { id: { in: ids } }] },
      select: { group: true }, distinct: ['group'],
    });
    return this._db.model.post.findMany({
      where: { ...where, group: { in: found.map(({ group }) => group) } },
      select: {
        id: true, parentPostId: true, group: true, integrationId: true, state: true, publishDate: true, intervalInDays: true, updatedAt: true,
        content: true, createdAt: true,
      },
    });
  }
}
