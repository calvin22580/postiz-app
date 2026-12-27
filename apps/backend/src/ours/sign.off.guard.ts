// OURS (2026-12-27): someone whose posts wait for the owner's yes
// (libraries/nestjs-libraries/src/ours/sign-off) can't put words out another
// way either: approve the week's written posts, set up an automatic comment or
// reply, or invite somebody whose posts wouldn't wait. Saving a post is checked
// in the save itself (sign.off.ts). Registered as a global guard in
// ours.module.ts, so upstream's routes don't change.
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Organization, User } from '@prisma/client';
import { OWNER_CHECKS_MESSAGE, signOffOn, signOffRefusal } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off';
import { SignOffRepository } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.repository';

// Method, controller and route, matched on Nest's route metadata, as
// TeamRolesGuard does, so the URL's casing, prefix or trailing slash makes no
// difference. A new route that lets someone publish belongs here too.
export const OWNER_ONLY = [
  'POST /ours/captions /:id/approve',
  'POST /integrations /:id/plugs',
  'PUT /integrations /plugs/:id/activate',
  'POST /automations /',
  'PUT /automations /:id',
  'PUT /automations /:id/activate',
  'POST /ours/team-invites /',
];

@Injectable()
export class SignOffGuard implements CanActivate {
  constructor(private _reflector: Reflector, private _repository: SignOffRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || !signOffOn()) {
      return true;
    }
    const request: Request & { org?: Organization; user?: User } = context.switchToHttp().getRequest();
    const route = [
      request.method,
      this._reflector.get(PATH_METADATA, context.getClass()),
      this._reflector.get(PATH_METADATA, context.getHandler()),
    ].join(' ');
    if (!OWNER_ONLY.includes(route) || !request.org?.id || !request.user?.id) {
      return true;
    }
    if ((await this._repository.member(request.org.id, request.user.id))?.waits) {
      throw signOffRefusal(OWNER_CHECKS_MESSAGE);
    }
    return true;
  }
}
