// OURS: Milestone 8. Registered as a global guard in ours.module.ts, so no
// upstream file changes. Creating and changing posts is checked inside
// PostsService.createPost (see ours/approval/direct.posting.ts); this guard
// covers the one public API route that schedules an existing post without
// going through createPost: turning a draft into a scheduled post.
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { assertDirectPostingAllowed } from '@gitroom/nestjs-libraries/ours/approval/direct.posting';

// Matched on Nest's route metadata, as CalendarPlanGuard does, so the URL's
// casing, prefix or trailing slash makes no difference.
const PUBLIC_API = '/public/v1';
const STATUS_ROUTE = '/posts/:id/status';

@Injectable()
export class DirectPostingGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    if (
      request.method === 'PUT' &&
      this._reflector.get(PATH_METADATA, context.getClass()) === PUBLIC_API &&
      this._reflector.get(PATH_METADATA, context.getHandler()) === STATUS_ROUTE
    ) {
      assertDirectPostingAllowed('API', request.body?.status);
    }
    return true;
  }
}
