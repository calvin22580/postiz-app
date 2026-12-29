// OURS: drafted replies to comments and reviews, under /ours/replies. The
// organisation always comes from the signed-in session. Everything answers
// 404 unless OURS_REPLIES=true, except the status, which says it is off.
// Nothing is sent or saved from here: the owner copies the reply.
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { ReplyService } from '@gitroom/nestjs-libraries/ours/replies/reply.service';
import { DraftReplyDto } from '@gitroom/nestjs-libraries/ours/replies/dtos/reply.dto';

@ApiTags('Replies')
@Controller('/ours/replies')
export class RepliesController {
  constructor(private _replyService: ReplyService) {}

  @Get('/status')
  status() {
    return this._replyService.status();
  }

  @Get('/')
  overview(@GetOrgFromRequest() org: Organization) {
    return this._replyService.overview(org.id);
  }

  @Post('/')
  @HttpCode(200)
  draft(@GetOrgFromRequest() org: Organization, @Body() body: DraftReplyDto) {
    const { organizationId, ...ask } = body;
    return this._replyService.draft(org.id, organizationId, ask);
  }
}
