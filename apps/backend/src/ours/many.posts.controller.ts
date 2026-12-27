// OURS: many posts at once, under /ours/many-posts. The organisation always
// comes from the signed-in session. Everything answers 404 unless
// OURS_MANY_POSTS=true, except the overview, which says it is off. Saving is
// the calendar's own POST /posts.
import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Organization } from '@prisma/client';
import { ThrottlerRealIpGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { ManyPostsService } from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.service';
import {
  ManyPostsCheckDto,
  ManyPostsFindDto,
  ManyPostsPictureDto,
  ManyPostsTimesDto,
  ManyPostsUndoDto,
} from '@gitroom/nestjs-libraries/ours/many-posts/dtos/many.posts.dto';

@ApiTags('Many posts')
@Controller('/ours/many-posts')
export class ManyPostsController {
  constructor(private _manyPostsService: ManyPostsService) {}

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._manyPostsService.overview(org.id);
  }

  @Post('/times')
  @HttpCode(200)
  times(@GetOrgFromRequest() org: Organization, @Body() body: ManyPostsTimesDto) {
    return this._manyPostsService.times(org.id, body);
  }

  @Post('/check')
  @HttpCode(200)
  check(@GetOrgFromRequest() org: Organization, @Body() body: ManyPostsCheckDto) {
    return this._manyPostsService.check(org.id, body);
  }

  // Capped, since each one has us fetch a file. Room for a few full lists
  @UseGuards(ThrottlerRealIpGuard)
  @Throttle({ default: { limit: 400, ttl: 3600000 } })
  @Post('/picture')
  @HttpCode(200)
  picture(@GetOrgFromRequest() org: Organization, @Body() body: ManyPostsPictureDto) {
    return this._manyPostsService.picture(org.id, body.url);
  }

  @Post('/find')
  @HttpCode(200)
  find(@GetOrgFromRequest() org: Organization, @Body() body: ManyPostsFindDto) {
    return this._manyPostsService.find(org.id, body);
  }

  @Post('/undo')
  @HttpCode(200)
  undo(@GetOrgFromRequest() org: Organization, @Body() body: ManyPostsUndoDto) {
    return this._manyPostsService.undo(org.id, body.posts);
  }
}
