// OURS (2026-12-27): two-step login (libs ours/two-step). The person's own
// account always comes from their session, never while an administrator is
// looking at it as them.
import { Body, Controller, Get, Header, HttpCode, HttpException, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { User } from '@prisma/client';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { TwoStepCodeDto, TwoStepPasswordDto, TwoStepSignInDto, TwoStepTicketDto } from '@gitroom/nestjs-libraries/ours/two-step/two.step.dto';
import { TwoStepService } from '@gitroom/nestjs-libraries/ours/two-step/two.step.service';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

const impersonating = (req: Request) => !!(req.cookies.impersonate || req.headers.impersonate);
const own = (req: Request, user: User) => {
  if (impersonating(req)) throw new HttpException('Only the owner of this account can change two-step login.', 403);
  return user.id;
};

// As upstream's sign-in sets it (auth.controller.ts).
const setSession = (response: Response, session: string) => {
  response.cookie('auth', session, {
    domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
    ...(!process.env.NOT_SECURED ? { secure: true, httpOnly: true, sameSite: 'none' as const } : {}),
    expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
  });
  if (process.env.NOT_SECURED) response.header('auth', session);
};

@ApiTags('Two-step login')
@Controller('/ours/two-step')
export class TwoStepController {
  constructor(private _service: TwoStepService) {}

  @Get('/')
  status(@Req() req: Request, @GetUserFromRequest() user: User) {
    return impersonating(req) ? { available: false } : this._service.status(user.id);
  }

  @Post('/start')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  start(@Req() req: Request, @GetUserFromRequest() user: User, @Body() body: TwoStepPasswordDto) {
    return this._service.start(own(req, user), body.password, trialSourceOf(req, req.ip));
  }

  @Post('/on')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async turnOn(
    @Req() req: Request, @GetUserFromRequest() user: User, @Body() body: TwoStepCodeDto,
    @Res({ passthrough: true }) response: Response
  ) {
    const { recoveryCodes, session } = await this._service.turnOn(
      own(req, user), body.code, req.cookies.auth || (req.headers.auth as string)
    );
    setSession(response, session);
    return { recoveryCodes };
  }

  @Post('/off')
  @HttpCode(200)
  async turnOff(@Req() req: Request, @GetUserFromRequest() user: User, @Body() body: TwoStepCodeDto) {
    await this._service.turnOff(own(req, user), body.code);
    return { on: false };
  }

  @Post('/recovery-codes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  newCodes(@Req() req: Request, @GetUserFromRequest() user: User, @Body() body: TwoStepCodeDto) {
    return this._service.newCodes(own(req, user), body.code);
  }

  @Post('/keep')
  @HttpCode(200)
  async keep(@Req() req: Request, @GetUserFromRequest() user: User) {
    await this._service.keep(own(req, user));
    return { offAt: null as null };
  }
}

// No session yet: the ticket says whose password was right a moment ago.
@ApiTags('Two-step login')
@Controller('/ours/two-step')
export class TwoStepSignInController {
  constructor(private _service: TwoStepService) {}

  @Post('/sign-in')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async signIn(@Body() body: TwoStepSignInDto, @Res({ passthrough: true }) response: Response) {
    setSession(response, await this._service.signIn(body.ticket, body.code));
    response.header('reload', 'true');
    return { login: true };
  }

  @Post('/lost')
  @HttpCode(200)
  lost(@Body() body: TwoStepTicketDto) {
    return this._service.lost(body.ticket);
  }
}
