// OURS (2026-12-27): what the emails about account changes need to know
// (account.notices.service.ts). No tokens or keys are ever selected.
import { Injectable } from '@nestjs/common';
import { Provider } from '@prisma/client';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

@Injectable()
export class AccountNoticesRepository {
  constructor(
    private _users: PrismaRepository<'user'>,
    private _members: PrismaRepository<'userOrganization'>,
    private _organisations: PrismaRepository<'organization'>,
    private _channels: PrismaRepository<'integration'>,
    private _apps: PrismaRepository<'oAuthApp'>,
    private _assistants: PrismaRepository<'oAuthAuthorization'>
  ) {}

  // Someone who signs in with an email address and a password.
  account(id: string) {
    return this._users.model.user.findFirst({
      where: { id, deletedAt: null, providerName: Provider.LOCAL },
      select: { email: true },
    });
  }

  business(id: string) {
    return this._organisations.model.organization.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, createdAt: true },
    });
  }

  owners(organizationId: string) {
    return this._members.model.userOrganization.findMany({
      where: { organizationId, role: 'SUPERADMIN', disabled: false, user: { deletedAt: null, activated: true } },
      select: { user: { select: { email: true } } },
    });
  }

  channels(organizationId: string) {
    return this._channels.model.integration.findMany({
      where: { organizationId, deletedAt: null, type: 'social' },
      select: {
        id: true, name: true, customName: true, providerIdentifier: true,
        inBetweenSteps: true, internalId: true, rootInternalId: true,
      },
    });
  }

  app(clientId: string) {
    return this._apps.model.oAuthApp.findFirst({
      where: { clientId, deletedAt: null },
      select: { name: true },
    });
  }

  // The businesses this person owns.
  owned(userId: string) {
    return this._members.model.userOrganization.findMany({
      where: { userId, role: 'SUPERADMIN', disabled: false, organization: { deletedAt: null } },
      select: { organizationId: true },
    });
  }

  // Every assistant or app this person let in, whichever business it was for,
  // and any still on its way in. Answers how many were connected, which is
  // only for the email: they are disconnected even if it can't be counted.
  async disconnectApps(userId: string) {
    const connected = await this._assistants.model.oAuthAuthorization
      .count({ where: { userId, revokedAt: null, accessToken: { not: null } } })
      .catch(() => 0);
    await this._assistants.model.oAuthAuthorization.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return connected;
  }
}
