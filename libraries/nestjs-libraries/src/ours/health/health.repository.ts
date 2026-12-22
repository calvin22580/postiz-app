// OURS (2026-12-21): what the operator's alerts need to know about posts.
// Across every organisation on purpose: only counts and platform names leave
// here, nothing that says whose posts they are.
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import dayjs from 'dayjs';

// A slow video can be processing at the platform for 30 minutes, still queued.
const OVERDUE_MINUTES = 35;

@Injectable()
export class HealthRepository {
  constructor(private _post: PrismaRepository<'post'>) {}

  // The same posts upstream's missingPostWorkflow looks for.
  overdue() {
    return this._post.model.post.count({
      where: {
        integration: {
          refreshNeeded: false,
          inBetweenSteps: false,
          disabled: false,
          deletedAt: null,
        },
        publishDate: {
          gte: dayjs.utc().subtract(2, 'day').toDate(),
          lt: dayjs.utc().subtract(OVERDUE_MINUTES, 'minute').toDate(),
        },
        state: 'QUEUE',
        deletedAt: null,
        parentPostId: null,
      },
    });
  }

  failedSince(since: Date) {
    return this._post.model.post.findMany({
      where: {
        state: 'ERROR',
        updatedAt: { gte: since },
        deletedAt: null,
        parentPostId: null,
      },
      select: { integration: { select: { providerIdentifier: true } } },
      take: 1000,
    });
  }
}
