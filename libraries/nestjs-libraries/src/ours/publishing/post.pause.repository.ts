// OURS (2026-12-27): the pauses of a business, and the posts they hold. Every
// query is scoped to one organisation.
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { LATE_MS } from './send.outcome';

const heldFields = {
  id: true, organizationId: true, integrationId: true, publishDate: true, createdAt: true, updatedAt: true,
  intervalInDays: true, content: true, batchId: true, group: true, creationMethod: true,
} as const;

@Injectable()
export class PostPauseRepository {
  constructor(
    private _pauses: PrismaRepository<'oursPostPause'>,
    private _posts: PrismaRepository<'post'>,
    private _sends: PrismaRepository<'oursPostSend'>,
    private _channels: PrismaRepository<'integration'>
  ) {}

  pauses(orgId: string) {
    return this._pauses.model.oursPostPause.findMany({
      where: { organizationId: orgId }, orderBy: { startedAt: 'desc' },
      select: { id: true, channelId: true, startedAt: true, endedAt: true },
    });
  }

  async hasChannel(orgId: string, id: string) {
    return !!await this._channels.model.integration.findFirst({
      where: { id, organizationId: orgId, deletedAt: null }, select: { id: true },
    });
  }

  start(orgId: string, channelId: string | null) {
    return this._pauses.model.oursPostPause.create({ data: { organizationId: orgId, channelId }, select: { id: true } });
  }

  // Two people pausing at once can leave two rows: both end here.
  end(orgId: string, channelId: string | null) {
    return this._pauses.model.oursPostPause.updateMany({
      where: { organizationId: orgId, channelId, endedAt: null }, data: { endedAt: new Date() },
    });
  }

  // Posts still in the queue whose time has passed, oldest first. One the
  // platform was already asked about isn't waiting for the owner.
  async overdue(orgId: string, since: Date, id?: string) {
    const posts = await this._posts.model.post.findMany({
      where: {
        organizationId: orgId, id, state: 'QUEUE', deletedAt: null, parentPostId: null, integration: { deletedAt: null },
        OR: [{ intervalInDays: null }, { intervalInDays: 0 }],
        publishDate: { gte: new Date(+since - LATE_MS), lte: new Date() },
      },
      orderBy: [{ publishDate: 'asc' }, { id: 'asc' }], select: heldFields,
    });
    if (!posts.length) return [];
    const asked = await this._sends.model.oursPostSend.findMany({
      where: { organizationId: orgId, postId: { in: posts.map((post) => post.id) }, state: { not: 'PREPARING' } },
      select: { postId: true },
    });
    const ids = new Set(asked.map(({ postId }) => postId));
    return posts.filter((post) => !ids.has(post.id));
  }
}
