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

  // Posts and replies in the queue, and the ones that go out again.
  waiting(organizationId: string, providerIdentifier: string) {
    return this._db.model.post.findMany({
      where: {
        organizationId, deletedAt: null, integration: { providerIdentifier },
        OR: [{ state: 'QUEUE' }, { state: 'PUBLISHED', intervalInDays: { gt: 0 } }],
      },
      select: { id: true, parentPostId: true, group: true, integrationId: true, state: true, publishDate: true, intervalInDays: true },
    });
  }
}
