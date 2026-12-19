// OURS: the administration controller alone is behind AuthMiddleware.
// Only accept JSON from our app. In particular, never take a code from a URL.
import {
  BadRequestException, Body, Controller, ForbiddenException, Header, Post, Req,
} from '@nestjs/common';
import { Request } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { User } from '@prisma/client';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { OwnerEmailDto, OwnerRegistrationDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { OwnerInviteService } from './owner.invite.service';

export function checkRequest(req: Request, fields: string[]) {
  if (
    !req.is('application/json') || !req.headers.origin ||
    req.headers.origin !== process.env.FRONTEND_URL ||
    !req.body || Array.isArray(req.body) || Object.keys(req.query).length ||
    Object.keys(req.body).some(key => !fields.includes(key))
  ) throw new BadRequestException();
}

// A new workspace never comes with a session, a team invitation or an
// organisation selection.
export function checkSignedOut(req: Request) {
  if (['auth', 'org', 'showorg', 'impersonate'].some(key => req.cookies[key] || req.headers[key])) {
    throw new BadRequestException();
  }
}

function checkAdmin(req: Request, user: User) {
  // AuthMiddleware also sets isSuperAdmin on impersonated users.
  if (user?.isSuperAdmin !== true || req.cookies.impersonate || req.headers.impersonate) {
    throw new ForbiddenException();
  }
}

@Controller('/ours/owner-invite')
export class OwnerInviteAdminController {
  constructor(private service: OwnerInviteService) {}

  @Post('issue')
  @Header('Cache-Control', 'no-store')
  issue(@Req() req: Request, @GetUserFromRequest() user: User, @Body() body: OwnerEmailDto) {
    checkAdmin(req, user);
    checkRequest(req, ['email']);
    return this.service.issue(body.email);
  }

  @Post('revoke')
  revoke(@Req() req: Request, @GetUserFromRequest() user: User) {
    checkAdmin(req, user);
    checkRequest(req, []);
    return this.service.revoke();
  }
}

@Controller('/auth/owner-invite')
export class OwnerRegistrationController {
  constructor(private service: OwnerInviteService) {}

  @Post()
  register(
    @Req() req: Request, @Body() body: OwnerRegistrationDto,
    @RealIP() ip: string, @UserAgent() userAgent: string
  ) {
    checkRequest(req, ['email', 'company', 'password', 'code']);
    checkSignedOut(req);
    return this.service.register(body, ip, userAgent);
  }
}
