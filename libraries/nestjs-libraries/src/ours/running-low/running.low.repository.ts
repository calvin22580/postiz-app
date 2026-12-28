// OURS (2026-12-28): what is still to go out for a business, what has gone out,
// and whether it has been told. Every query is scoped to one organisation,
// except the sweep's look for which ones to visit.
import { Injectable } from '@nestjs/common';
import { Prisma, State } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '../owner-invite/owner.invite.repository';
import { SANDBOX_IDENTIFIER } from '../sandbox/sandbox.config';
import { DAY, JUST_ADDED, LAST_POST } from './running.low.config';

// How long one container has a business to itself. Longer than the few queries
// between its claim and its row in the bell.
const CLAIM_SECONDS = 10 * 60;

// How every message of ours starts. It is also how an earlier one is found, so
// after a change of words a business can be told twice within the six days.
export const TOLD = 'Your last scheduled post goes out on ';

// Never a comment. Nothing sent to the Sandbox has really gone out.
const root = { deletedAt: null as Date | null, parentPostId: null as string | null };
const real = { integration: { providerIdentifier: { not: SANDBOX_IDENTIFIER } } };
// The same channels as upstream's own check for missed posts: a post waiting on
// any other won't go out until the owner sorts the channel out.
const working = { integration: { ...real.integration, disabled: false, refreshNeeded: false, inBetweenSteps: false, deletedAt: null as Date | null } };
// A repeating post is one row with its first date, however often it went out.
// The records of its sends (OursPostSend) go when the owner saves it again, so
// nothing says how often that was, and it is in none of the counts.
const once = { OR: [{ intervalInDays: null as number | null }, { intervalInDays: 0 }] };

// One that failed carries on, until it has failed five times in a row
// (post.workflow.v1.ts). Every try is stored, so a stopped one goes quiet.
type Repeat = { state: State; intervalInDays: number | null; updatedAt: Date };
export const stillRepeats = ({ state, intervalInDays, updatedAt }: Repeat, now: Date) =>
  state !== 'DRAFT' && (state !== 'ERROR' || +updatedAt >= +now - ((intervalInDays ?? 0) + 1) * DAY);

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
        ...root, ...working, state: 'QUEUE', organizationId: { gt: after }, organization: { deletedAt: null },
        publishDate: { gte: new Date(+now + LAST_POST.from), lte: new Date(+now + LAST_POST.until) },
      },
      orderBy: { organizationId: 'asc' }, take,
    });
    return rows.map((row) => row.organizationId);
  }

  // The last moment anything is due on a channel that works, with every such
  // channel it is due on.
  async last(orgId: string) {
    const waiting = { organizationId: orgId, ...root, ...working, state: 'QUEUE' } satisfies Prisma.PostWhereInput;
    const post = await this._posts.model.post.findFirst({
      where: waiting, orderBy: { publishDate: 'desc' }, select: { publishDate: true },
    });
    if (!post) return null;
    const rows = await this._posts.model.post.findMany({
      where: { ...waiting, publishDate: post.publishDate }, orderBy: { createdAt: 'asc' },
      select: { integration: { select: { name: true, customName: true, providerIdentifier: true } } },
    });
    return { at: post.publishDate, channels: rows.map((row) => row.integration) };
  }

  // Anything still to come after that, whatever its channel.
  async anyLater(orgId: string, after: Date, now: Date) {
    const post = await this._posts.model.post.findFirst({
      where: { organizationId: orgId, ...root, state: 'QUEUE', publishDate: { gt: after } }, select: { id: true },
    });
    return !!post || (await this.repeats(orgId, {})).some((row) => stillRepeats(row, now));
  }

  // A post repeats on a channel that works, or somebody was here in the last
  // day. A draft keeps the day it was written when it is scheduled, so a waiting
  // post goes by its last change: only people change one before it is due.
  async looksAfterItself(orgId: string, now: Date) {
    const since = { gte: new Date(+now - JUST_ADDED) };
    const added = await this._posts.model.post.findFirst({
      where: {
        organizationId: orgId, ...root,
        OR: [{ state: 'QUEUE', updatedAt: since }, { state: { not: 'DRAFT' }, createdAt: since }],
      },
      select: { id: true },
    });
    return !!added || (await this.repeats(orgId, working)).some((row) => stillRepeats(row, now));
  }

  // Stopped ones and drafts too: they may have gone out before.
  repeats(orgId: string, channel: Prisma.PostWhereInput = real) {
    return this._posts.model.post.findMany({
      where: { organizationId: orgId, ...root, ...channel, intervalInDays: { gt: 0 } },
      select: { state: true, intervalInDays: true, updatedAt: true, publishedAt: true, releaseId: true },
    });
  }

  goneOut(orgId: string, since?: Date) {
    return this._posts.model.post.findMany({
      where: {
        organizationId: orgId, ...root, ...real, state: 'PUBLISHED',
        AND: [
          once,
          // rows from before we kept when a post went out have only its date
          ...(since ? [{ OR: [{ publishedAt: { gte: since } }, { publishedAt: null, publishDate: { gte: since } }] }] : []),
        ],
      },
      select: saved,
    });
  }

  scheduled(orgId: string, now: Date) {
    return this._posts.model.post.findMany({
      where: { organizationId: orgId, ...root, ...real, ...once, state: 'QUEUE', publishDate: { gt: now } },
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
