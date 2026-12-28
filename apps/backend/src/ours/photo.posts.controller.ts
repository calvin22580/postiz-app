// OURS: photos into scheduled posts, under /ours/photo-posts. The website and
// the phone apps make the same calls (ours/docs/photo-posts.md). The
// organisation always comes from the signed-in session.
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { CheckPolicies } from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { PhotoPostsDto } from '@gitroom/nestjs-libraries/ours/photo-posts/dtos/photo.posts.dto';
import { PhotoPostsService } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.service';

@ApiTags('Photo posts')
@Controller('/ours/photo-posts')
export class PhotoPostsController {
  constructor(private _photoPostsService: PhotoPostsService) {}

  // what the button needs: channels, the usual choices and the last batches
  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._photoPostsService.overview(org.id);
  }

  // "Create and schedule", the owner's yes. Posts count towards the plan as
  // any others do.
  @Post('/')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  start(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: PhotoPostsDto) {
    return this._photoPostsService.start(org.id, user.id, body);
  }

  @Get('/:id')
  get(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._photoPostsService.get(org.id, id);
  }

  @Post('/:id/undo')
  undo(@GetOrgFromRequest() org: Organization, @Param('id') id: string) {
    return this._photoPostsService.undo(org.id, id);
  }

  @Post('/:id/posts/:key/schedule')
  @CheckPolicies([AuthorizationActions.Create, Sections.POSTS_PER_MONTH])
  schedule(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Param('key') key: string) {
    return this._photoPostsService.schedule(org.id, id, key);
  }

  @Post('/:id/posts/:key/leave')
  leave(@GetOrgFromRequest() org: Organization, @Param('id') id: string, @Param('key') key: string) {
    return this._photoPostsService.leave(org.id, id, key);
  }
}
