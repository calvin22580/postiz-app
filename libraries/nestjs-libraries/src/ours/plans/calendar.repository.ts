// OURS: the signed-in editor saves each channel before moving to the next.
import { ConflictException, Injectable } from '@nestjs/common';
import type { Post, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

export type CalendarWrite<P> = <T>(post: P, write: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>;

// PostsService's generic write callback returns createOrUpdatePost's result
// for a channel. It can still fail in follow-up work after this commit.
export const savedRootId = (result: unknown) =>
  (result as { posts?: { id: string }[] })?.posts?.[0]?.id;

const select = {
  id: true, state: true, integrationId: true, parentPostId: true, deletedAt: true, updatedAt: true,
} as const;
type SavedPost = Pick<Post, keyof typeof select>;

@Injectable()
export class CalendarRepository {
  constructor(
    private _post: PrismaRepository<'post'>,
    private _transaction: PrismaTransaction
  ) {}

  async existing(orgId: string, ids: string[]) {
    const rows = ids.length ? await this._post.model.post.findMany({
      where: { organizationId: orgId, id: { in: ids } },
      select,
    }) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  // A free queued edit must not turn into a retry or a draft approval while
  // we're reserving the other channels. Check the original row again in the
  // same snapshot as the upsert. A competing write then aborts this channel.
  async save<T>(orgId: string, before: SavedPost | undefined, write: (tx: Prisma.TransactionClient) => Promise<T>) {
    const conflict = () => new ConflictException('This post changed. Refresh your calendar and try again.');
    try {
      return await this._transaction.model.$transaction(async (tx) => {
        if (before) {
          const { id, state, integrationId, parentPostId, updatedAt } = before;
          const unchanged = await tx.post.findUnique({
            where: { id, organizationId: orgId, state, integrationId, parentPostId, updatedAt, deletedAt: null },
            select: { id: true },
          });
          if (!unchanged) throw conflict();
        }
        return write(tx);
      }, { isolationLevel: 'RepeatableRead' });
    } catch (error) {
      if ((error as Prisma.PrismaClientKnownRequestError)?.code === 'P2034') throw conflict();
      throw error;
    }
  }
}
