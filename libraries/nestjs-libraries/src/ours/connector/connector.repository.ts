// OURS: what the "Use Kanosena in Claude and ChatGPT" screen reads. Every query is scoped
// by organizationId. Reads upstream's Post and OAuthAuthorization tables with
// a select of only the fields the screen needs (no tokens, no secrets).
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const WAITING_SELECT = {
  id: true,
  group: true,
  content: true,
  image: true,
  publishDate: true,
  createdAt: true,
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
    private _oauthAuth: PrismaRepository<'oAuthAuthorization'>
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
        integration: { deletedAt: null },
      },
      orderBy: { publishDate: 'asc' },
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
        integration: { deletedAt: null },
      },
    });
  }

  // The main post of a group, to check what it is before acting on it.
  mainPost(orgId: string, group: string) {
    return this._post.model.post.findFirst({
      where: { organizationId: orgId, group, deletedAt: null, parentPostId: null },
      select: { id: true, group: true, state: true, creationMethod: true, publishDate: true },
    });
  }

  // How many posts of a group are not drafts (a group is one post and its
  // comments on one channel).
  countNotDraftInGroup(orgId: string, group: string) {
    return this._post.model.post.count({
      where: { organizationId: orgId, group, deletedAt: null, state: { not: 'DRAFT' } },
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
