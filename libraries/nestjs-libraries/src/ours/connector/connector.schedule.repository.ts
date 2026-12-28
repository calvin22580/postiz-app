// OURS (2026-12-23): what an assistant connection saved and scheduled, scoped
// by organisation (connector.schedule.service.ts).
import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import type { ConnectorCaller } from './connector.caller';
import { enabledMember } from './connector.membership';

type Connection = Pick<ConnectorCaller, 'connectionId' | 'userId'>;

@Injectable()
export class ConnectorScheduleRepository {
  constructor(
    private _posts: PrismaRepository<'oursConnectorPost'>,
    private _oauthAuth: PrismaRepository<'oAuthAuthorization'>,
    private _members: PrismaRepository<'userOrganization'>,
    private _media: PrismaRepository<'media'>
  ) {}

  // The connection as it stands now: still approved, by someone who still
  // belongs to this business.
  connection(orgId: string, { connectionId, userId }: Connection) {
    return this._oauthAuth.model.oAuthAuthorization.findFirst({
      where: {
        id: connectionId, organizationId: orgId, userId, revokedAt: null, accessToken: { not: null },
        organization: { users: { some: enabledMember(userId, orgId) } },
      },
      select: {
        oauthApp: { select: { name: true } },
        user: { select: { id: true, email: true, sessionsValidAfter: true } },
      },
    });
  }

  // Who hears about a scheduled post: whoever connected the app, and the owner.
  async emails(orgId: string, userId: string) {
    const members = await this._members.model.userOrganization.findMany({
      where: {
        organizationId: orgId, disabled: false, OR: [{ userId }, { role: 'SUPERADMIN' }],
        user: { activated: true, deletedAt: null },
      },
      select: { user: { select: { email: true } } },
    });
    return [...new Set(members.map((m) => m.user.email).filter(Boolean))];
  }

  // The first connection to save a post keeps it.
  saved(orgId: string, { connectionId, userId }: Connection, app: string, postIds: string[]) {
    return this._posts.model.oursConnectorPost.createMany({
      data: postIds.map((postId) => ({ organizationId: orgId, postId, connectionId, userId, app })),
      skipDuplicates: true,
    });
  }

  post(orgId: string, postId: string) {
    return this._posts.model.oursConnectorPost.findFirst({
      where: { organizationId: orgId, postId },
      select: { connectionId: true, scheduledAt: true },
    });
  }

  // Taken before the post is scheduled, so two calls can't both schedule it
  // and a crash in between leaves it refused, never repeated.
  async claim(orgId: string, postId: string, connectionId: string, data: {
    scheduledAt: Date; publishDate: Date; shownAt: Date; shownHash: string;
  }) {
    const { count } = await this._posts.model.oursConnectorPost.updateMany({
      where: { organizationId: orgId, postId, connectionId, scheduledAt: null }, data,
    });
    return count === 1;
  }

  // Nothing was scheduled after all.
  release(orgId: string, postId: string, connectionId: string, scheduledAt: Date) {
    return this._posts.model.oursConnectorPost.updateMany({
      where: { organizationId: orgId, postId, connectionId, scheduledAt },
      data: { scheduledAt: null, publishDate: null, shownAt: null, shownHash: null },
    });
  }

  scheduledSince(orgId: string, since: Date) {
    return this._posts.model.oursConnectorPost.count({
      where: { organizationId: orgId, scheduledAt: { gte: since } },
    });
  }

  // Attachments whose file can no longer change: in this business's own
  // library and not still being processed.
  async settledMedia(orgId: string, paths: string[]) {
    const rows = paths.length ? await this._media.model.media.findMany({
      where: { organizationId: orgId, path: { in: paths }, status: 'ready', deletedAt: null },
      select: { path: true },
    }) : [];
    return new Set(rows.map((row) => row.path));
  }
}
