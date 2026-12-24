// OURS (2026-12-24): upstream's own way to make a team invitation is always
// refused: ours replace it (ours/team/team.invites.ts, team.invite.controller.ts).
// Registered as a global guard in ours.module.ts, so upstream's settings
// routes don't change. The routes that show the team, change a role and remove
// someone still answer.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import {
  TEAM_INVITES_OFF_MESSAGE,
  upstreamInvitesOn,
} from '@gitroom/nestjs-libraries/ours/team/team.invites';

@Injectable()
export class TeamInvitesGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  // Matched on Nest's route metadata, as OpenAiHelpersGuard does, so the
  // URL's casing, prefix or trailing slash makes no difference.
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    const invites =
      request.method === 'POST' &&
      this._reflector.get(PATH_METADATA, context.getClass()) === '/settings' &&
      this._reflector.get(PATH_METADATA, context.getHandler()) === '/team';
    if (invites && !upstreamInvitesOn()) {
      throw new ServiceUnavailableException(TEAM_INVITES_OFF_MESSAGE);
    }
    return true;
  }
}
