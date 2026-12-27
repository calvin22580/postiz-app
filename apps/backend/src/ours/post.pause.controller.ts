// OURS (2026-12-27): pausing posts, under /ours/post-pause. The organisation
// and the person's role always come from the signed-in session.
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { PostPauseDto, WaitingPostsDto } from '@gitroom/nestjs-libraries/ours/publishing/dtos/post.pause.dto';
import { PostPauseService } from '@gitroom/nestjs-libraries/ours/publishing/post.pause.service';

// The owner and admins. users[0] is the signed-in person, as in plan.controller.ts.
const managesPosts = (org: Organization) =>
  // @ts-ignore
  ['SUPERADMIN', 'ADMIN'].includes(org?.users?.[0]?.role);

@ApiTags('Pause posts')
@Controller('/ours/post-pause')
export class PostPauseController {
  constructor(private _postPauseService: PostPauseService) {}

  @Get('/')
  getOverview(@GetOrgFromRequest() org: Organization) {
    return this._postPauseService.overview(org.id, managesPosts(org));
  }

  @Post('/pause')
  @HttpCode(200)
  pause(@GetOrgFromRequest() org: Organization, @Body() body: PostPauseDto) {
    return this._postPauseService.pause(org.id, managesPosts(org), body);
  }

  @Post('/start')
  @HttpCode(200)
  start(@GetOrgFromRequest() org: Organization, @Body() body: PostPauseDto) {
    return this._postPauseService.start(org.id, managesPosts(org), body);
  }

  @Post('/waiting')
  @HttpCode(200)
  settle(@GetOrgFromRequest() org: Organization, @Body() body: WaitingPostsDto) {
    return this._postPauseService.settle(org.id, managesPosts(org), body);
  }
}
