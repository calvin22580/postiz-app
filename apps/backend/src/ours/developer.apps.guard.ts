// OURS (2026-12-27): creating an OAuth app is one of upstream's developer
// tools, so it is refused while those are hidden
// (NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS, ours/README.md "Developer tools").
// Registered as a global guard in ours.module.ts, so upstream's routes don't
// change. An app that already exists can still be read, changed and deleted,
// and assistants connect as before (/oauth/register).
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';

export const DEVELOPER_APPS_OFF_MESSAGE = 'Creating apps isn’t available here.';

@Injectable()
export class DeveloperAppsGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  // Matched on Nest's route metadata, as TeamInvitesGuard does, so the URL's
  // casing, prefix or trailing slash makes no difference.
  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http' || process.env.NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS === 'true') {
      return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    const creates =
      request.method === 'POST' &&
      this._reflector.get(PATH_METADATA, context.getClass()) === '/user/oauth-app' &&
      this._reflector.get(PATH_METADATA, context.getHandler()) === '/';
    if (creates) {
      throw new ForbiddenException(DEVELOPER_APPS_OFF_MESSAGE);
    }
    return true;
  }
}
