// OURS (2026-12-24): while team members are on (OURS_TEAM_INVITES), turning a
// channel off or on, and deleting it, are for the owner and admins. Someone
// with the User role connects channels and works on posts. Registered as a
// global guard in ours.module.ts, so upstream's routes don't change; the
// channel menu leaves the same choices out (OursIfManagesChannels,
// apps/frontend/src/ours/team/team.invites.tsx).
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { teamInvitesOn } from '@gitroom/nestjs-libraries/ours/team/team.invites';

// Method, controller and route, matched on Nest's route metadata, as
// DirectPostingGuard does, so the URL's casing, prefix or trailing slash makes
// no difference.
const MANAGES_CHANNELS = [
  'POST /integrations /disable',
  'POST /integrations /enable',
  'DELETE /integrations /',
  'DELETE /public/v1 /integrations/:id',
];

// Signed in (AuthMiddleware), or through an app they approved
// (PublicAuthMiddleware puts the role one level deeper).
type Member = { role?: string; users?: { role?: string } };

@Injectable()
export class TeamRolesGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http' || !teamInvitesOn()) {
      return true;
    }
    const request: Request & { org?: { users?: Member[] } } = context.switchToHttp().getRequest();
    const route = [
      request.method,
      this._reflector.get(PATH_METADATA, context.getClass()),
      this._reflector.get(PATH_METADATA, context.getHandler()),
    ].join(' ');
    const member = request.org?.users?.[0];
    if (MANAGES_CHANNELS.includes(route) && (member?.role ?? member?.users?.role) === 'USER') {
      throw new ForbiddenException('Only the owner or an admin can turn off or delete a channel.');
    }
    return true;
  }
}
