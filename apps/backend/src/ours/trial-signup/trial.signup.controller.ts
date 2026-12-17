// OURS: the public trial sign-up, registered only while publicTrialsOn().
// Same-origin JSON from a signed-out browser without a team invitation:
// first only the address, then the emailed code with the business name and
// password. No session or cookie on success.
import { BadRequestException, Body, Controller, Get, Header, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { OwnerEmailDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import { checkRequest } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { TrialSignupService } from './trial.signup.service';

// Cloudflare sets CF-Connecting-IP itself. The forwarded headers RealIP
// reads first can come from the client.
export const trialSourceOf = (req: Request, ip: string | undefined) => {
  const edge = req.headers['cf-connecting-ip'];
  return typeof edge === 'string' && edge ? edge : ip || '';
};

// No session, and no team invitation that upstream's sign-in would still
// accept, as cookie or header. An organisation choice (showorg) or an
// impersonation (impersonate) means something only with a session: left
// behind after signing out, where the page cannot clear httpOnly cookies,
// they are ignored here, never used, honoured or cleared. An invitation
// that has expired or does not verify is ignored, as upstream's sign-in
// ignores it. Nothing here joins a team. The owner invitation keeps the
// stricter checkSignedOut.
export function checkTrialSignedOut(req: Request, auth: AuthService) {
  if (
    req.cookies?.auth || req.headers.auth ||
    [req.cookies?.org, req.headers.org].some(org => typeof org === 'string' && auth.getOrgFromCookie(org))
  ) throw new BadRequestException();
}

@Controller('/auth/trial')
export class TrialSignupController {
  constructor(private service: TrialSignupService, private auth: AuthService) {}

  @Get('admission')
  @Header('Cache-Control', 'no-store')
  async admission() {
    return { open: await this.service.available() };
  }

  // Sends a code to a new address, and again on each resend. The same
  // status and body whether or not the address already has an account.
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  request(@Req() req: Request, @Body() body: OwnerEmailDto, @RealIP() ip: string) {
    checkRequest(req, ['email']);
    checkTrialSignedOut(req, this.auth);
    return this.service.request(body.email, trialSourceOf(req, ip));
  }

  @Post('complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  complete(
    @Req() req: Request, @Body() body: TrialCompleteDto,
    @RealIP() ip: string, @UserAgent() userAgent: string
  ) {
    checkRequest(req, ['email', 'code', 'company', 'password']);
    checkTrialSignedOut(req, this.auth);
    return this.service.complete(body, ip, userAgent);
  }
}
