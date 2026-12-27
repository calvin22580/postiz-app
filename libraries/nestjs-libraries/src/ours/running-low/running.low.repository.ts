// OURS (2026-12-28): what is still to go out for a business, what has gone out,
// and whether it has been told. Every query is scoped to one organisation,
// except the sweep's look for which ones to visit.
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '../owner-invite/owner.invite.repository';
import { SANDBOX_IDENTIFIER } from '../sandbox/sandbox.config';
import { JUST_ADDED, LAST_POST } from './running.low.config';

// How long one container has a business to itself. Longer than the few queries
// between its claim and its row in the bell.
const CLAIM_SECONDS = 10 * 60;

// How every message of ours starts. It is also how an earlier one is found, so
// after a change of words a business can be told twice within the six days.
export const TOLD = 'Your last scheduled post goes out on ';

// Never a comment. Nothing sent to the Sandbox has really gone out.
const root = { deletedAt: null as Date | null, parentPostId: null as string | null };
const real = { integration: { providerIdentifier: { not: SANDBOX_IDENTIFIER } } };

// Each channel has a row and a group of its own. Those saved together, for the
// same time, are one post to the owner.
type Saved = { batchId: string | null; group: string; publishDate: Date };
export const countPosts = (rows: Saved[]) =>
  new Set(rows.map(({ batchId, group, publishDate }) => `${batchId ?? group} ${+publishDate}`)).size;

const saved = { batchId: true, group: true, publishDate: true, integrationId: true } as const;

@Injectable()
export class RunningLowRepository {
  constructor(
    private _posts: PrismaRepository<'post'>,
    private _notifications: PrismaRepository<'notifications'>,
    private _users: PrismaRepository<'user'>
  ) {}

  // Businesses with a post due in that time, in the order of their ids. Most
  // have a later one too, so pass the last id to get past them.
  async dueSoon(now: Date, after = '', take = 50) {
    const rows = await this._posts.model.post.groupBy({
      by: ['organizationId'],
      where: {
        ...root, ...real, state: 'QUEUE', organizationId: { gt: after }, organization: { deletedAt: null },
        publishDate: { gte: new Date(+now + LAST_POST.from), lte: new Date(+now + LAST_POST.until) },
      },
      orderBy: { organizationId: 'asc' }, take,
    });
    return rows.map((row) => row.organizationId);
  }

  // The last moment anything is due, with every channel it is due on.
  async last(orgId: string) {
    const waiting = { organizationId: orgId, ...root, state: 'QUEUE' } satisfies Prisma.PostWhereInput;
    const post = await this._posts.model.post.findFirst({
      where: waiting, orderBy: { publishDate: 'desc' }, select: { publishDate: true },
    });
    if (!post) return null;
    const rows = await this._posts.model.post.findMany({
      where: { ...waiting, publishDate: post.publishDate }, orderBy: { createdAt: 'asc' },
      select: {
        integration: {
          select: { name: true, customName: true, providerIdentifier: true, disabled: true, refreshNeeded: true, inBetweenSteps: true, deletedAt: true },
        },
      },
    });
    return { at: post.publishDate, channels: rows.map((row) => row.integration) };
  }

  // A repeating post carries on after it has gone out, or failed once. A draft
  // is neither: nothing happens to it until someone schedules it.
  async looksAfterItself(orgId: string, now: Date) {
    return !!(await this._posts.model.post.findFirst({
      where: {
        organizationId: orgId, ...root, state: { not: 'DRAFT' },
        OR: [{ intervalInDays: { gt: 0 } }, { createdAt: { gte: new Date(+now - JUST_ADDED) } }],
      },
      select: { id: true },
    }));
  }

  goneOut(orgId: string, since?: Date) {
    return this._posts.model.post.findMany({
      where: {
        organizationId: orgId, ...root, ...real, state: 'PUBLISHED',
        // rows from before we kept when a post went out have only its date
        ...(since && { OR: [{ publishedAt: { gte: since } }, { publishedAt: null, publishDate: { gte: since } }] }),
      },
      select: saved,
    });
  }

  scheduled(orgId: string, now: Date) {
    return this._posts.model.post.findMany({
      where: { organizationId: orgId, ...root, ...real, state: 'QUEUE', publishDate: { gt: now } },
      select: saved,
    });
  }

  // The bell is the record: also counts one the owner can't see any more.
  async told(orgId: string, since: Date) {
    return !!(await this._notifications.model.notifications.findFirst({
      where: { organizationId: orgId, createdAt: { gte: since }, content: { startsWith: TOLD } }, select: { id: true },
    }));
  }

  // One container at a time. Throws without Redis, so then nobody is told.
  async claim(orgId: string) {
    return (await strictRedis(() => ioRedis.set(`ours:running-low:${orgId}`, '1', 'EX', CLAIM_SECONDS, 'NX'))) === 'OK';
  }

  // "Success Emails" in their settings
  async wantsEmail(orgId: string, userId: string) {
    const user = await this._users.model.user.findFirst({
      where: { id: userId, organizations: { some: { organizationId: orgId } } }, select: { sendSuccessEmails: true },
    });
    return !!user?.sendSuccessEmails;
  }
}
