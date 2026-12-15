// OURS: the signed-in editor saves each channel before moving to the next.
import { calendarConflict, type CalendarSession } from './calendar.editor';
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
  group: true, creationMethod: true, content: true, publishDate: true,
} as const;
type SavedPost = Pick<Post, keyof typeof select>;

@Injectable()
export class CalendarRepository {
  constructor(
    private _post: PrismaRepository<'post' | 'userOrganization'>,
    private _transaction: PrismaTransaction
  ) {}

  // A new invitation creates a different membership, even for the same
  // account and business. Bind its identity and version to the opened post.
  async member(organizationId: string, session: CalendarSession) {
    if (!session) throw calendarConflict();
    const member = await this._post.model.userOrganization.findFirst({
      where: {
        organizationId, userId: session.userId, disabled: false,
        organization: { deletedAt: null },
        user: { activated: true, deletedAt: null, sessionsValidAfter: session.sessionsValidAfter },
      },
      select: {
        id: true, userId: true, updatedAt: true,
        user: { select: { updatedAt: true } },
        organization: { select: { updatedAt: true } },
      },
    });
    if (!member) throw calendarConflict();
    return { ...member, sessionsValidAfter: session.sessionsValidAfter };
  }

  async existing(orgId: string, ids: string[], groups: string[]) {
    const rows = ids.length || groups.length ? await this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        OR: [
          { id: { in: ids } },
          // A new editor ID can still sweep a saved thread by group.
          { group: { in: groups }, creationMethod: 'MCP', parentPostId: null, deletedAt: null },
        ],
      },
      select,
    }) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  // A free queued edit must not turn into a retry or a draft approval while
  // we're reserving the other channels. Check the original row again in the
  // same snapshot as the upsert. A competing write then aborts this channel.
  async save<T>(
    orgId: string, before: SavedPost | undefined, write: (tx: Prisma.TransactionClient) => Promise<T>,
    member?: CalendarMember
  ) {
    if (before?.creationMethod === 'MCP' && !member) throw calendarConflict();
    const conflict = member ? calendarConflict : () => new ConflictException('This post changed. Refresh your calendar and try again.');
    try {
      return await this._transaction.model.$transaction(async (tx) => {
        if (before) {
          const { id, state, integrationId, parentPostId, updatedAt } = before;
          const unchanged = await tx.post.findUnique({
            where: {
              id, organizationId: orgId, state, integrationId, parentPostId, updatedAt, deletedAt: null,
              ...(member && {
                group: before.group, creationMethod: 'MCP', content: before.content, publishDate: before.publishDate,
              }),
            },
            select: { id: true },
          });
          if (!unchanged) throw conflict();
        }
        const result = await write(tx);
        if (member) await lockCalendarAccess(tx, orgId, member);
        return result;
      }, { isolationLevel: 'RepeatableRead' });
    } catch (error) {
      if ((error as Prisma.PrismaClientKnownRequestError)?.code === 'P2034') throw conflict();
      throw error;
    }
  }
}

// A Repeatable Read snapshot alone does not conflict with revocation. Write
// the exact stored timestamps back under matching predicates before commit.
// PostgreSQL now serialises each row with removal/reset, without advancing
// @updatedAt, changing roles or undoing another writer's changes.
type CalendarMember = Awaited<ReturnType<CalendarRepository['member']>>;
async function lockCalendarAccess(tx: Prisma.TransactionClient, organizationId: string, member: CalendarMember) {
  const { id, userId, updatedAt, user, organization } = member;
  const membership = await tx.userOrganization.updateMany({
    where: { organizationId, userId, id, updatedAt, disabled: false },
    data: { updatedAt },
  });
  if (membership.count !== 1) throw calendarConflict();

  const account = await tx.user.updateMany({
    where: {
      id: userId, activated: true, deletedAt: null, sessionsValidAfter: member.sessionsValidAfter,
      updatedAt: user.updatedAt, organizations: { some: { id, organizationId } },
    },
    data: { updatedAt: user.updatedAt },
  });
  if (account.count !== 1) throw calendarConflict();

  const business = await tx.organization.updateMany({
    where: { id: organizationId, deletedAt: null, updatedAt: organization.updatedAt },
    data: { updatedAt: organization.updatedAt },
  });
  if (business.count !== 1) throw calendarConflict();
}
