// OURS (2026-12-22): the guided first week, under /ours/first-week.
// The organisation and the owner always come from the signed-in session.
import { Body, Controller, Get, HttpCode, Post, Query, Redirect } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { FirstWeekAnswerDto, FirstWeekDto, RemindersDto } from '@gitroom/nestjs-libraries/ours/first-week/dtos/first.week.dto';
import { FirstWeekService } from '@gitroom/nestjs-libraries/ours/first-week/first.week.service';

// The signed-in user's role in this organisation is users[0], as in
// plan.controller.ts. The first week is for the business's owner only.
const isOwner = (org: Organization) =>
  // @ts-ignore
  org?.users?.[0]?.role === 'SUPERADMIN';

@ApiTags('First week')
@Controller('/ours/first-week')
export class FirstWeekController {
  constructor(private _firstWeekService: FirstWeekService) {}

  @Get('/')
  getOverview(@GetOrgFromRequest() org: Organization) {
    return this._firstWeekService.overview(org.id, isOwner(org));
  }

  @Post('/dismiss')
  dismiss(@GetOrgFromRequest() org: Organization, @Body() body: FirstWeekDto) {
    return this._firstWeekService.dismiss(org.id, isOwner(org), body.organizationId);
  }

  @Post('/reminders')
  setReminders(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Body() body: RemindersDto
  ) {
    return this._firstWeekService.setReminders(org.id, isOwner(org), user.id, body);
  }

  @Post('/answers')
  answer(@GetOrgFromRequest() org: Organization, @Body() body: FirstWeekAnswerDto) {
    return this._firstWeekService.answer(org.id, isOwner(org), body);
  }
}

// No sign-in: the signed link in a reminder says which one to stop. Mail apps
// post here themselves for their own "Unsubscribe" button (RFC 8058). Kept on
// while the feature is off, so a link in an old email always works.
@ApiTags('First week')
@Controller('/ours/stop-reminders')
export class StopRemindersController {
  constructor(private _firstWeekService: FirstWeekService) {}

  // Some mail apps open the address in a browser instead. That only shows the
  // page with the button, because scanners open links too.
  @Get('/')
  @Redirect()
  page(@Query('t') token: string) {
    return { url: `${process.env.FRONTEND_URL}/stop-reminders.html?t=${encodeURIComponent(String(token ?? ''))}` };
  }

  @Post('/')
  @HttpCode(200)
  stop(@Query('t') token: string) {
    return this._firstWeekService.stopReminders(token);
  }
}
