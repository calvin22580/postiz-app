// OURS (2026-12-20): posts already in a channel's slot, and the parts of listed posts.
// OURS (2026-12-12): assistant drafts and connections, scoped by organisation.
import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { connectorGrant, type ConnectorCatalogue, isLookup } from './connector.grant';
import { bindMembership, enabledMember } from './connector.membership';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

// OURS (2026-12-15): keep the stored value and membership inside the
// repository. A receipt describes only a matching, current assistant choice.
function receiptGrant(encrypted: string | null, member: string | undefined, catalogue?: ConnectorCatalogue) {
  if (!catalogue || !encrypted || !member) return null;
  try {
    const value = AuthService.fixedDecryption(encrypted);
    const grant = connectorGrant(value, catalogue);
    if (!grant || AuthService.fixedEncryption(value) !== encrypted) return null;
    const separator = value.indexOf('.');
    return separator > 0 && bindMembership(value.slice(0, separator), member) === value ? grant : null;
  } catch {
    // An unreadable entry must still be listed and individually removable.
    return null;
  }
}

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
      customName: true,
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

  // Main posts on this channel at this exact time: assistant drafts, and
  // anything scheduled or published. A failed post can be saved again.
  sameSlot(orgId: string, integrationId: string, publishDate: Date) {
    return this._post.model.post.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        publishDate,
        OR: [{ state: 'DRAFT', creationMethod: 'MCP' }, { state: { in: ['QUEUE', 'PUBLISHED'] } }],
        deletedAt: null,
        parentPostId: null,
        integration: { organizationId: orgId, deletedAt: null },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, content: true, image: true, settings: true, state: true },
    });
  }

  // Every remaining part (main post and replies) of these calendar groups.
  groupParts(orgId: string, groups: string[]) {
    return this._post.model.post.findMany({
      where: { organizationId: orgId, group: { in: groups }, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, parentPostId: true, content: true, image: true },
    });
  }

  // The calendar's general delete also cancels workflows. Here we can only
  // delete unchanged drafts, including replies on older groups. Check state
  // again at the write and roll back if any part changed in between.
  // OURS (2026-12-27): we tell the owner this is permanent, so the words,
  // links and settings go too. The empty row stays, as other rows point at it.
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
        data: {
          deletedAt: new Date(), content: '', title: null, description: null, settings: null, image: null, note: null, error: null,
        },
      });
      if (count !== rows.length) {
        throw new ConflictException('This draft changed. Check the calendar before deleting it.');
      }
      // Comments can quote the draft. A draft that was once scheduled and
      // failed also has a copy of its words in the error log.
      const about = { organizationId: orgId, postId: { in: rows.map(({ id }) => id) } };
      await tx.comments.updateMany({
        where: about, data: { deletedAt: new Date(), content: '', displayName: null, anchorQuote: null },
      });
      await tx.errors.deleteMany({ where: about });
      return { id: roots[0].id };
    });
  }

  // Apps this person connected to this organisation with upstream's OAuth
  // server (the assistant connections), newest first.
  async connections(orgId: string, userId: string, catalogue?: ConnectorCatalogue) {
    const rows = await this._oauthAuth.model.oAuthAuthorization.findMany({
      where: {
        organizationId: orgId,
        userId,
        revokedAt: null,
        accessToken: { not: null },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        createdAt: true,
        oauthApp: { select: { name: true } },
        ...(catalogue && {
          accessToken: true,
          organization: {
            select: { users: { where: enabledMember(userId, orgId), select: { id: true } } },
          },
        }),
      },
    });
    return rows.map(row => {
      const grant = receiptGrant(row.accessToken, row.organization?.users?.[0]?.id, catalogue);
      return {
        id: row.id,
        createdAt: row.createdAt,
        name: row.oauthApp?.name?.trim() || 'Unnamed app',
        choice: grant?.access ?? null,
        destinationLookups: !!grant?.tools.some(isLookup),
      };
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
