// OURS (2026-12-24): inviting people into a business. The organisation always
// comes from the signed-in session. The person joining may have no account or
// session yet: the link's secret says which invitation it is, always in the
// body, never in an address.
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Organization, User } from '@prisma/client';
import { RealIP } from 'nestjs-real-ip';
import { getCookieUrlFromDomain } from '@gitroom/helpers/subdomain/subdomain.management';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { TeamInviteAcceptDto, TeamInviteDto, TeamInviteTokenDto } from '@gitroom/nestjs-libraries/ours/team/team.invite.dto';
import { TeamInviteService } from '@gitroom/nestjs-libraries/ours/team/team.invite.service';
import { checkRequest } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

const signedIn = (org: Organization, user: User) => {
  // @ts-ignore the signed-in user's role in this organisation (see users.controller.ts)
  const role = org?.users?.[0]?.role as 'USER' | 'ADMIN' | 'SUPERADMIN' | undefined;
  if (!org?.id || !user?.id || !role) throw new UnauthorizedException();
  return { orgId: org.id, me: { id: user.id, email: user.email, role } };
};

@ApiTags('Team')
@Controller('/ours/team-invites')
export class TeamInvitesController {
  constructor(private _service: TeamInviteService) {}

  @Get('/')
  async overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User) {
    const { orgId, me } = signedIn(org, user);
    return { organizationId: orgId, ...(await this._service.overview(orgId, me)) };
  }

  @Post('/')
  @HttpCode(200)
  invite(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Body() body: TeamInviteDto) {
    const { orgId, me } = signedIn(org, user);
    return this._service.invite(orgId, me, body.email, body.role);
  }

  @Delete('/:id')
  withdraw(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Param('id') id: string) {
    const { orgId, me } = signedIn(org, user);
    return this._service.withdraw(orgId, me, id);
  }
}

const session = (req: Request) => {
  const auth = req.cookies?.auth || req.headers.auth;
  return typeof auth === 'string' ? auth : undefined;
};

@Controller('/ours/join-team')
export class JoinTeamController {
  constructor(private _service: TeamInviteService) {}

  @Post('/')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  open(@Req() req: Request, @Body() body: TeamInviteTokenDto) {
    checkRequest(req, ['token']);
    return this._service.open(body.token, session(req));
  }

  @Post('/accept')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async accept(
    @Req() req: Request, @Res({ passthrough: true }) response: Response, @Body() body: TeamInviteAcceptDto,
    @RealIP() ip: string, @UserAgent() userAgent: string
  ) {
    checkRequest(req, ['token', 'password']);
    const { organizationId, ...answer } = {
      organizationId: undefined as string | undefined,
      ...(await this._service.accept(body.token, body.password, session(req), trialSourceOf(req, ip), userAgent)),
    };
    // Open the business they joined, now or when they sign in here next, as
    // upstream's change-org does. Not while someone else is signed in.
    if (organizationId && !('signedInAs' in answer && answer.signedInAs)) {
      response.cookie('showorg', organizationId, {
        domain: getCookieUrlFromDomain(process.env.FRONTEND_URL!),
        ...(!process.env.NOT_SECURED ? { secure: true, httpOnly: true, sameSite: 'none' as const } : {}),
        expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
      });
      if (process.env.NOT_SECURED) response.header('showorg', organizationId);
    }
    return answer;
  }
}
