// OURS (2026-12-28): what is still to go out for a business, what has gone out,
// and whether it has been told. Every query is scoped to one organisation,
// except the sweep's look for which ones to visit.
import { Injectable } from '@nestjs/common';
import { Prisma, State } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { captionTimezone } from '../captions/caption.plan';
import { strictRedis } from '../owner-invite/owner.invite.repository';
import { SANDBOX_IDENTIFIER } from '../sandbox/sandbox.config';
import { DAY, JUST_ADDED, LAST_POST, STILL_EMPTY } from './running.low.config';

// How long one container has a business to itself. Longer than the few queries
// between its claim and its row in the bell.
const CLAIM_SECONDS = 10 * 60;

// How our messages start. It is also how an earlier one is found, so after a
// change of words a business can be told twice within the six days.
export const TOLD = {
  last: 'Your last scheduled post goes out on ',
  // others repeat
  lastNew: 'Your last new post goes out on ',
  empty: 'Nothing is scheduled on your calendar',
};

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

// Each channel has a row of its own. Those saved together, for the same time,
// are one post to the owner. So is the same picture on the same day on another
// channel: posts made from photos are saved one channel at a time, with words
// and a time for each. The most any one channel had of it is what counts.
type Saved = { batchId: string | null; group: string; publishDate: Date; integrationId: string; image: string | null };
const pictureOf = (image: string | null): string | undefined => {
  try {
    return JSON.parse(image || '[]')[0]?.path;
  } catch {
    return undefined;
  }
};
export const countPosts = (rows: Saved[]) => {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: captionTimezone() });
  const together = new Map<string, Saved[]>();
  for (const row of rows) {
    const key = `${row.batchId ?? row.group} ${+row.publishDate}`;
    together.set(key, [...(together.get(key) || []), row]);
  }
  let count = 0;
  // the channels each post with that picture that day is on so far
  const pictures = new Map<string, Set<string>[]>();
  for (const post of together.values()) {
    const channels = post.map((row) => row.integrationId);
    const keys = [...new Set(post.map((row) => pictureOf(row.image)).filter(Boolean))].map((path) => `${day.format(post[0].publishDate)} ${path}`);
    const same = keys.flatMap((key) => pictures.get(key) || []).find((on) => !channels.some((id) => on.has(id)));
    if (same) {
      channels.forEach((id) => same.add(id));
      continue;
    }
    count++;
    const on = new Set(channels);
    keys.forEach((key) => pictures.set(key, [...(pictures.get(key) || []), on]));
  }
  return count;
};
// How many more there are: one that is out on one channel and still to come on
// another has been counted.
export const countMore = (counted: Saved[], rows: Saved[]) => countPosts([...counted, ...rows]) - countPosts(counted);

const saved = { batchId: true, group: true, publishDate: true, integrationId: true, image: true } as const;

@Injectable()
export class RunningLowRepository {
  constructor(
    private _posts: PrismaRepository<'post'>,
    private _notifications: PrismaRepository<'notifications'>,
    private _users: PrismaRepository<'user'>,
    private _channels: PrismaRepository<'integration'>
  ) {}

  // Businesses with a new post due in that time, in the order of their ids. Most
  // have a later one too, so pass the last id to get past them.
  async dueSoon(now: Date, after = '', take = 50) {
    const rows = await this._posts.model.post.groupBy({
      by: ['organizationId'],
      where: {
        ...root, ...working, ...once, state: 'QUEUE', organizationId: { gt: after }, organization: { deletedAt: null },
        publishDate: { gte: new Date(+now + LAST_POST.from), lte: new Date(+now + LAST_POST.until) },
      },
      orderBy: { organizationId: 'asc' }, take,
    });
    return rows.map((row) => row.organizationId);
  }

  // Businesses something last went out for that long ago, and with nothing on
  // the calendar. Most of the others are left out here, and the rest by visit().
  async goneQuiet(now: Date, after = '', take = 50) {
    const then = STILL_EMPTY.after.map((ago) => ({ gte: new Date(+now - ago - STILL_EMPTY.latest), lte: new Date(+now - ago) }));
    const rows = await this._posts.model.post.groupBy({
      by: ['organizationId'],
      where: {
        parentPostId: null, ...real, organizationId: { gt: after },
        organization: { deletedAt: null, post: { none: { ...root, state: 'QUEUE', publishDate: { gt: now } } } },
        OR: then.flatMap((time) => [{ publishedAt: time }, { state: 'PUBLISHED' as const, publishedAt: null, publishDate: time }]),
      },
      orderBy: { organizationId: 'asc' }, take,
    });
    return rows.map((row) => row.organizationId);
  }

  // When something last went out, a repeating post too, and one deleted here
  // since. Rows from before we kept when a post went out have only its date.
  async lastOut(orgId: string) {
    const out = { organizationId: orgId, parentPostId: root.parentPostId, ...real } satisfies Prisma.PostWhereInput;
    const [kept, old] = await Promise.all([
      this._posts.model.post.findFirst({ where: { ...out, publishedAt: { not: null } }, orderBy: { publishedAt: 'desc' }, select: { publishedAt: true } }),
      this._posts.model.post.findFirst({ where: { ...out, state: 'PUBLISHED', publishedAt: null }, orderBy: { publishDate: 'desc' }, select: { publishDate: true } }),
    ]);
    return [kept?.publishedAt, old?.publishDate].filter((at): at is Date => !!at).sort((a, b) => +b - +a)[0] ?? null;
  }

  // Something is waiting, on any channel, or has been scheduled since then,
  // whatever became of it, or was due since then and failed: they did schedule
  // that one. One that was due in the last day may be on its way.
  async scheduledSince(orgId: string, since: Date, now: Date) {
    return !!(await this._posts.model.post.findFirst({
      where: {
        organizationId: orgId, parentPostId: null,
        OR: [
          { state: { not: 'DRAFT' }, createdAt: { gt: since } },
          { state: 'QUEUE', deletedAt: null, publishDate: { gt: new Date(+now - DAY) } },
          { state: 'ERROR', deletedAt: null, publishDate: { gt: since } },
        ],
      },
      select: { id: true },
    }));
  }

  async hasChannel(orgId: string) {
    return !!(await this._channels.model.integration.findFirst({ where: { organizationId: orgId, ...working.integration }, select: { id: true } }));
  }

  // The last moment a new post is due on a channel that works, with every such
  // channel one is due on.
  async last(orgId: string) {
    const waiting = { organizationId: orgId, ...root, ...working, ...once, state: 'QUEUE' } satisfies Prisma.PostWhereInput;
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
    return !!post || (await this.repeating(orgId, now, {}));
  }

  // A post repeats, on a channel that works unless told otherwise.
  async repeating(orgId: string, now: Date, channel: Prisma.PostWhereInput = working) {
    return (await this.repeats(orgId, channel)).some((row) => stillRepeats(row, now));
  }

  // Somebody was here in the last day. A draft keeps the day it was written when it is scheduled, so a waiting
  // post goes by its last change: only people change one before it is due.
  async justAdded(orgId: string, now: Date) {
    const since = { gte: new Date(+now - JUST_ADDED) };
    return !!(await this._posts.model.post.findFirst({
      where: {
        organizationId: orgId, ...root,
        OR: [{ state: 'QUEUE', updatedAt: since }, { state: { not: 'DRAFT' }, createdAt: since }],
      },
      select: { id: true },
    }));
  }

  // Stopped ones and drafts too: they may have gone out before.
  repeats(orgId: string, channel: Prisma.PostWhereInput = real) {
    return this._posts.model.post.findMany({
      where: { organizationId: orgId, ...root, ...channel, intervalInDays: { gt: 0 } },
      select: { state: true, intervalInDays: true, updatedAt: true, publishedAt: true, releaseId: true },
    });
  }

  // One deleted here since went out all the same: removing a channel deletes all of its posts.
  goneOut(orgId: string, since?: Date) {
    return this._posts.model.post.findMany({
      where: {
        organizationId: orgId, parentPostId: root.parentPostId, ...real, state: 'PUBLISHED',
        AND: [
          once,
          // rows from before we kept when a post went out have only its date
          ...(since ? [{ OR: [{ publishedAt: { gte: since } }, { publishedAt: null, publishDate: { gte: since } }] }] : []),
        ],
      },
      select: saved,
    });
  }

  // On a channel that works: the others won't go out as things are.
  scheduled(orgId: string, now: Date) {
    return this._posts.model.post.findMany({
      where: { organizationId: orgId, ...root, ...working, ...once, state: 'QUEUE', publishDate: { gt: now } },
      select: saved,
    });
  }

  // The bell is the record: also counts one the owner can't see any more.
  async told(orgId: string, since: Date) {
    return !!(await this._notifications.model.notifications.findFirst({
      where: { organizationId: orgId, createdAt: { gte: since }, OR: Object.values(TOLD).map((start) => ({ content: { startsWith: start } })) }, select: { id: true },
    }));
  }

  toldOfLast(orgId: string, since: Date) {
    return this._notifications.model.notifications.count({
      where: { organizationId: orgId, createdAt: { gte: since }, OR: [TOLD.last, TOLD.lastNew].map((start) => ({ content: { startsWith: start } })) },
    });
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
