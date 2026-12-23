// OURS: TeamInvitesGuard against the real NestJS route metadata of upstream's
// SettingsController. Offline only: no database, email or network calls.
import 'reflect-metadata';
import { HttpException, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({
  OrganizationService: class {},
}));
vi.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({
  PermissionsService: class {},
}));

import { SettingsController } from '@gitroom/backend/api/routes/settings.controller';
import {
  TEAM_INVITES_OFF_MESSAGE,
  teamInvitesOn,
} from '@gitroom/nestjs-libraries/ours/team/team.invites';
import { TeamInvitesGuard } from './team.invites.guard';

const guard = new TeamInvitesGuard(new Reflector());
const settings = SettingsController.prototype;

const ctx = (
  handler: (...args: any[]) => unknown,
  method: string,
  controller: Type<unknown> = SettingsController
) => new ExecutionContextHost([{ method }], controller, handler);

const refusal = (context: ExecutionContextHost) => {
  try {
    guard.canActivate(context);
  } catch (e) {
    return e;
  }
  return undefined;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('teamInvitesOn', () => {
  it('is on only with OURS_TEAM_INVITES=true', () => {
    for (const value of [undefined, '', 'false', '1', 'yes']) {
      expect(teamInvitesOn({ OURS_TEAM_INVITES: value })).toBe(false);
    }
    for (const value of ['true', ' TRUE ']) {
      expect(teamInvitesOn({ OURS_TEAM_INVITES: value })).toBe(true);
    }
  });
});

describe('TeamInvitesGuard', () => {
  it('refuses to make an invitation by default', () => {
    vi.stubEnv('OURS_TEAM_INVITES', '');
    const error = refusal(ctx(settings.inviteTeamMember, 'POST'));
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toBe(TEAM_INVITES_OFF_MESSAGE);
  });

  it('leaves invitations to upstream once they are on', () => {
    vi.stubEnv('OURS_TEAM_INVITES', 'true');
    expect(guard.canActivate(ctx(settings.inviteTeamMember, 'POST'))).toBe(true);
  });

  it('still lets an owner see their team, change a role and remove someone', () => {
    vi.stubEnv('OURS_TEAM_INVITES', '');
    expect(guard.canActivate(ctx(settings.getTeam, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(settings.updateTeamMemberRole, 'PUT'))).toBe(true);
    expect(guard.canActivate(ctx(settings.deleteTeamMember, 'DELETE'))).toBe(true);
    // the operator adds someone by hand, super admins only
    expect(guard.canActivate(ctx(settings.addTeamMember, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(settings.updateShortlinkPreference, 'POST'))).toBe(true);
  });

  it('only looks at HTTP requests', () => {
    vi.stubEnv('OURS_TEAM_INVITES', '');
    const context = ctx(settings.inviteTeamMember, 'POST');
    context.setType('ws');
    expect(guard.canActivate(context)).toBe(true);
  });
});
