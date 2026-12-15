// OURS (2026-12-12): assistant drafts and connections, scoped by organisation.
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const WAITING_SELECT = {
  id: true,
  group: true,
  content: true,
  image: true,
  publishDate: true,
  createdAt: true,
  updatedAt: true,
  integration: {
    select: {
      id: true,
      name: true,
      picture: true,
      providerIdentifier: true,
      disabled: true,
    },
  },
} satisfies Prisma.PostSelect;

export type WaitingPost = Prisma.PostGetPayload<{ select: typeof WAITING_SELECT }>;

// The most the screen lists at once.
export const WAITING_LIMIT = 50;

@Injectable()
export class ConnectorRepository {
  constructor(
    private _post: PrismaRepository<'post'>,
    private _oauthAuth: PrismaRepository<'oAuthAuthorization'>,
    private _transaction: PrismaTransaction
  ) {}

  // Posts an assistant saved that still wait for the owner: drafts created
  // through MCP, on a channel that still exists. Soonest first.
  waitingPosts(orgId: string) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        creationMethod: 'MCP',
        state: 'DRAFT',
        deletedAt: null,
        parentPostId: null,
        integration: { organizationId: orgId, deletedAt: null },
      },
      // OURS (2026-12-15): keep tied drafts stable at the list boundary.
      orderBy: [{ publishDate: 'asc' }, { id: 'asc' }],
      take: WAITING_LIMIT,
      select: WAITING_SELECT,
    });
  }

  countWaiting(orgId: string) {
    return this._post.model.post.count({
      where: {
        organizationId: orgId,
        creationMethod: 'MCP',
        state: 'DRAFT',
        deletedAt: null,
        parentPostId: null,
        integration: { organizationId: orgId, deletedAt: null },
      },
    });
  }

  // The calendar's general delete also cancels workflows. Here we can only
  // soft-delete unchanged drafts, including replies on older groups. Check
  // state again at the write and roll back if any part changed in between.
  async deleteDraft(orgId: string, group: string, expected?: { id: string; updatedAt: string }) {
    if (!orgId || !group) return null;
    const scope: Prisma.PostWhereInput = { organizationId: orgId, group, deletedAt: null };
    return this._transaction.model.$transaction(async (tx) => {
      const rows = await tx.post.findMany({
        where: scope,
        select: { id: true, parentPostId: true, creationMethod: true, state: true, updatedAt: true },
      });
      const roots = rows.filter((p) => p.parentPostId === null);
      if (roots.length !== 1 || roots[0].creationMethod !== 'MCP' || rows.some((p) => p.state !== 'DRAFT')) {
        return null;
      }
      // OURS (2026-12-14): the calendar may have edited or replaced the
      // root since this owner saw the preview.
      if (expected && (roots[0].id !== expected.id || roots[0].updatedAt.toISOString() !== expected.updatedAt)) {
        return null;
      }
      const { count } = await tx.post.updateMany({
        where: {
          ...scope,
          state: 'DRAFT',
          OR: rows.map(({ id, parentPostId, creationMethod, updatedAt }) => ({
            id, parentPostId, creationMethod, updatedAt,
          })),
        },
        data: { deletedAt: new Date() },
      });
      if (count !== rows.length) {
        throw new ConflictException('This draft changed. Check the calendar before deleting it.');
      }
      return { id: roots[0].id };
    });
  }

  // Apps this person connected to this organisation with upstream's OAuth
  // server (the assistant connections), newest first.
  connections(orgId: string, userId: string) {
    return this._oauthAuth.model.oAuthAuthorization.findMany({
      where: {
        organizationId: orgId,
        userId,
        revokedAt: null,
        accessToken: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        oauthApp: { select: { name: true } },
      },
    });
  }

  // One of those connections, by id.
  connection(orgId: string, userId: string, id: string) {
    return this._oauthAuth.model.oAuthAuthorization.findFirst({
      where: {
        id,
        organizationId: orgId,
        userId,
        revokedAt: null,
        accessToken: { not: null },
      },
      select: { id: true },
    });
  }
}
