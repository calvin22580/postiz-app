// OURS: photos into scheduled posts. Every query is scoped by organizationId,
// except the sweep's lookups of batches a restart left half done.
import { Injectable } from '@nestjs/common';
import { OursPhotoBatchState, Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { BatchPhoto, BatchPost } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';

const BATCH_SELECT = {
  id: true,
  organizationId: true,
  request: true,
  state: true,
  timezone: true,
  note: true,
  about: true,
  everyDays: true,
  askPeople: true,
  askAll: true,
  channels: true,
  media: true,
  posts: true,
  replaces: true,
  writer: true,
  runId: true,
  attempts: true,
  version: true,
  finishedAt: true,
  createdAt: true,
} satisfies Prisma.OursPhotoBatchSelect;

type Row = Prisma.OursPhotoBatchGetPayload<{ select: typeof BATCH_SELECT }>;
export type StoredBatch = Omit<Row, 'channels' | 'media' | 'posts'> & {
  channels: string[];
  media: BatchPhoto[];
  posts: BatchPost[];
};
const stored = (row: Row | null) => row as unknown as StoredBatch | null;
const json = (value: unknown) => value as Prisma.InputJsonValue;

export const RUNNING: OursPhotoBatchState[] = [OursPhotoBatchState.WRITING, OursPhotoBatchState.SCHEDULING];

export type BatchChange = {
  state?: OursPhotoBatchState;
  media?: BatchPhoto[];
  posts?: BatchPost[];
  writer?: string;
  finishedAt?: Date;
};
const data = ({ media, posts, ...rest }: BatchChange) => ({
  ...rest,
  ...(media && { media: json(media) }),
  ...(posts && { posts: json(posts) }),
  version: { increment: 1 },
});

@Injectable()
export class PhotoPostsRepository {
  constructor(
    private _batch: PrismaRepository<'oursPhotoBatch'>,
    private _upstream: PrismaRepository<'post' | 'media' | 'oursAiUsage' | 'oursCalendarSave'>
  ) {}

  // The app chose the id, so it is read before anyone knows whose it is.
  // Only its owner is ever told more than "that id is taken".
  async byId(id: string) {
    return stored(await this._batch.model.oursPhotoBatch.findUnique({ where: { id }, select: BATCH_SELECT }));
  }

  async get(orgId: string, id: string) {
    return stored(
      await this._batch.model.oursPhotoBatch.findFirst({ where: { organizationId: orgId, id }, select: BATCH_SELECT })
    );
  }

  // These batches and the ones that answer a question of theirs, oldest first.
  together(orgId: string, ids: string[]) {
    return this._batch.model.oursPhotoBatch.findMany({
      where: { organizationId: orgId, OR: [{ id: { in: ids } }, { replaces: { in: ids } }] },
      orderBy: { createdAt: 'asc' },
      select: BATCH_SELECT,
    }) as unknown as Promise<StoredBatch[]>;
  }

  // The last pile the owner sent, which has their usual choices. An answer to a
  // question has those of an earlier pile.
  async lastPile(orgId: string) {
    return stored(
      await this._batch.model.oursPhotoBatch.findFirst({
        where: { organizationId: orgId, replaces: null },
        orderBy: { createdAt: 'desc' },
        select: BATCH_SELECT,
      })
    );
  }

  // newest first. piles: without the answers to a question
  async latest(orgId: string, take: number, piles = false) {
    const rows = await this._batch.model.oursPhotoBatch.findMany({
      where: { organizationId: orgId, ...(piles && { replaces: null }) },
      orderBy: { createdAt: 'desc' },
      take,
      select: BATCH_SELECT,
    });
    return rows.map((row) => stored(row)!);
  }

  // Every batch with one of these files, however long ago, newest first.
  async withFiles(orgId: string, sums: string[]) {
    if (!sums.length) return [];
    const rows = await this._batch.model.oursPhotoBatch.findMany({
      where: { organizationId: orgId, OR: sums.map((sum) => ({ media: { array_contains: [{ sum }] } })) },
      orderBy: { createdAt: 'desc' },
      select: BATCH_SELECT,
    });
    return rows.map((row) => stored(row)!);
  }

  // null: the id is taken, by the same request sent twice at once or another
  async create(
    orgId: string,
    body: Pick<StoredBatch, 'id' | 'request' | 'timezone' | 'note' | 'about' | 'everyDays' | 'askPeople' | 'askAll' | 'channels' | 'media' | 'replaces' | 'runId'> & {
      approvedBy: string;
    }
  ) {
    try {
      return stored(
        await this._batch.model.oursPhotoBatch.create({
          data: { ...body, organizationId: orgId, channels: json(body.channels), media: json(body.media) },
          select: BATCH_SELECT,
        })
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null;
      throw e;
    }
  }

  // Batches whose run stopped, across businesses: it runs as a system sweep.
  stopped(before: Date) {
    return this._batch.model.oursPhotoBatch.findMany({
      where: { state: { in: RUNNING }, runAt: { lt: before } },
      orderBy: { runAt: 'asc' },
      take: 50,
      select: { id: true, organizationId: true, runId: true },
    });
  }

  // Batches undone a moment ago, across businesses, for the same sweep. The
  // newest first, so that each gets its turn however many there are.
  undone(since: Date) {
    return this._batch.model.oursPhotoBatch.findMany({
      where: { state: OursPhotoBatchState.UNDONE, finishedAt: { gte: since } },
      orderBy: { finishedAt: 'desc' },
      take: 50,
      select: BATCH_SELECT,
    }) as unknown as Promise<StoredBatch[]>;
  }

  // Only one worker takes over a run that stopped.
  async takeOver(orgId: string, id: string, stoppedRun: string, runId: string) {
    const { count } = await this._batch.model.oursPhotoBatch.updateMany({
      where: { organizationId: orgId, id, runId: stoppedRun, state: { in: RUNNING } },
      data: { runId, runAt: new Date(), attempts: { increment: 1 } },
    });
    return count === 1;
  }

  // Still ours, and still wanted? False once undone or taken over.
  async beat(orgId: string, id: string, runId: string) {
    const { count } = await this._batch.model.oursPhotoBatch.updateMany({
      where: { organizationId: orgId, id, runId, state: { in: RUNNING } },
      data: { runAt: new Date() },
    });
    return count === 1;
  }

  // What the run did, only while the batch is still its own.
  async saveRun(orgId: string, id: string, runId: string, change: BatchChange) {
    const { count } = await this._batch.model.oursPhotoBatch.updateMany({
      where: { organizationId: orgId, id, runId, state: { in: RUNNING } },
      data: { ...data(change), runAt: new Date() },
    });
    return count === 1;
  }

  // A change to a finished batch, only if nothing else changed it meanwhile.
  async save(orgId: string, { id, version }: Pick<StoredBatch, 'id' | 'version'>, change: BatchChange) {
    const { count } = await this._batch.model.oursPhotoBatch.updateMany({
      where: { organizationId: orgId, id, version },
      data: data(change),
    });
    return count === 1;
  }

  // With those undone since then whose writing hasn't ended: the AI is still
  // at work on them, and paid.
  async running(orgId: string, undoneSince: Date) {
    const running = await this._batch.model.oursPhotoBatch.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { state: { in: RUNNING } },
          { state: OursPhotoBatchState.UNDONE, writer: null, finishedAt: { gte: undoneSince } },
        ],
      },
      select: { replaces: true },
    });
    const answers = running.filter((b) => b.replaces).length;
    return { piles: running.length - answers, answers };
  }

  async spentUsd(orgId: string, features: string[], since: Date) {
    const { _sum } = await this._upstream.model.oursAiUsage.aggregate({
      where: { organizationId: orgId, feature: { in: features }, createdAt: { gte: since } },
      _sum: { costUsd: true },
    });
    return Number(_sum.costUsd || 0);
  }

  photos(orgId: string, ids: string[]) {
    return this._upstream.model.media.findMany({
      where: { organizationId: orgId, id: { in: ids }, deletedAt: null, status: 'ready' },
      select: { id: true, path: true },
    });
  }

  // The calendar's own copy of the posts, as it stands now.
  calendarPosts(orgId: string, ids: string[]) {
    return this._upstream.model.post.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select: { id: true, group: true, state: true, publishDate: true, intervalInDays: true, content: true, image: true, deletedAt: true, createdAt: true, updatedAt: true },
      orderBy: { publishDate: 'asc' },
    });
  }

  // The photos of the last batches that are in a post in the calendar, sent,
  // waiting or a draft, and what those posts say.
  async photosInCalendar(orgId: string, take: number) {
    const batches = await this.latest(orgId, take);
    const ids = batches.flatMap((b) => b.posts.flatMap((p) => p.channels.flatMap((c) => (c.postId ? [c.postId] : []))));
    const inCalendar = new Map((await this.calendarPosts(orgId, ids)).filter((p) => !p.deletedAt).map((p) => [p.id, p.content]));
    return batches.flatMap((batch) =>
      batch.posts.flatMap((post) => {
        const contents = post.channels.flatMap((c) => inCalendar.get(c.postId!) ?? []);
        if (!contents.length) return [];
        return batch.media.filter((m) => post.photos.includes(m.id)).map(({ path, sum }) => ({ batchId: batch.id, path, sum, contents }));
      })
    );
  }

  // The copies of one post, one for each channel, as the calendar keeps those
  // of a post made there, so changing one asks about the others.
  joinCopies(orgId: string, ids: string[], batchId: string) {
    return this._upstream.model.post.updateMany({ where: { organizationId: orgId, id: { in: ids } }, data: { batchId } });
  }

  // Which of these saves the calendar took.
  async savedAlready(orgId: string, saveIds: string[]) {
    const saves = await this._upstream.model.oursCalendarSave.findMany({
      where: { organizationId: orgId, saveId: { in: saveIds } },
      select: { saveId: true },
    });
    return saves.map((s) => s.saveId);
  }

  // What a channel's calendar holds since then, oldest first and deleted ones
  // too. Nothing unless the calendar did take this save: a post with the same
  // words is then the owner's own.
  async savedPosts(orgId: string, integrationId: string, saveId: string, since: Date, not: string[]) {
    const taken = await this._upstream.model.oursCalendarSave.count({ where: { organizationId: orgId, integrationId, saveId } });
    if (!taken) return [];
    return this._upstream.model.post.findMany({
      where: { organizationId: orgId, integrationId, createdAt: { gte: since }, id: { notIn: not }, parentPostId: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, content: true, image: true, deletedAt: true },
    });
  }

  // When these channels already have something waiting to go out, with the
  // posts that go out again every few days.
  queued(orgId: string, channelIds: string[], from: Date) {
    return this._upstream.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId: { in: channelIds },
        deletedAt: null,
        parentPostId: null,
        OR: [
          { state: 'QUEUE', publishDate: { gte: from } },
          { state: { in: ['QUEUE', 'PUBLISHED', 'ERROR'] }, intervalInDays: { gt: 0 } },
        ],
      },
      select: { publishDate: true, intervalInDays: true },
    });
  }
}
