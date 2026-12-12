// OURS: the public trial sign-up, registered only while publicTrialsOn().
// Same-origin JSON from a signed-out browser without a team invitation:
// first only the address, then the emailed code with the business name and
// password. No session or cookie on success.
import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { OwnerEmailDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { TrialCompleteDto } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.dto';
import { checkRequest, checkSignedOut } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { TrialSignupService } from './trial.signup.service';

// Cloudflare sets CF-Connecting-IP itself. The forwarded headers RealIP
// reads first can come from the client.
export const trialSourceOf = (req: Request, ip: string | undefined) => {
  const edge = req.headers['cf-connecting-ip'];
  return typeof edge === 'string' && edge ? edge : ip || '';
};

@Controller('/auth/trial')
export class TrialSignupController {
  constructor(private service: TrialSignupService) {}

  // Sends a code to a new address, and again on each resend. The same
  // status and body whether or not the address already has an account.
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  request(@Req() req: Request, @Body() body: OwnerEmailDto, @RealIP() ip: string) {
    checkRequest(req, ['email']);
    checkSignedOut(req);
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
    checkSignedOut(req);
    return this.service.complete(body, ip, userAgent);
  }
}
