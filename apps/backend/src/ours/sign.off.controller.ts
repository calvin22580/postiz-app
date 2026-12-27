// OURS (2026-12-27): the owner's sign-off for a team member's posts
// (libraries/nestjs-libraries/src/ours/sign-off). The business and the person
// always come from the signed-in session.
import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Req, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { calendarSession, type CalendarRequest } from '@gitroom/nestjs-libraries/ours/plans/calendar.editor';
import { SignOffApproveDto, SignOffNoteDto, SignOffPersonDto } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.dto';
import { SignOffService } from '@gitroom/nestjs-libraries/ours/sign-off/sign.off.service';

@ApiTags('Sign-off')
@Controller('/ours/sign-off')
export class SignOffController {
  constructor(private _service: SignOffService) {}

  @Get('/')
  async overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return { organizationId: org.id, ...(await this._service.overview(org.id, user.id)) };
  }

  @Get('/posts')
  @Header('Cache-Control', 'private, no-store')
  async posts(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    return { organizationId: org.id, posts: await this._service.list(org.id, user.id) };
  }

  @Put('/people/:userId')
  choose(
    @GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User,
    @Param('userId') userId: string, @Body() body: SignOffPersonDto
  ) {
    return this._service.choose(org.id, user.id, userId, body.waits);
  }

  @Post('/posts/:postId/approve')
  @HttpCode(200)
  approve(
    @GetOrgFromRequest() org: Organization, @Param('postId') postId: string,
    @Body() body: SignOffApproveDto, @Req() req: CalendarRequest
  ) {
    const session = calendarSession(org.id, req);
    if (!session) throw new UnauthorizedException();
    return this._service.approve(org.id, session, postId, body);
  }

  @Post('/posts/:postId/notes')
  @HttpCode(200)
  note(
    @GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User,
    @Param('postId') postId: string, @Body() body: SignOffNoteDto
  ) {
    return this._service.note(org.id, user.id, postId, body);
  }

  @Post('/posts/:postId/take-back')
  @HttpCode(200)
  takeBack(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('postId') postId: string) {
    return this._service.takeBack(org.id, user.id, postId);
  }
}
