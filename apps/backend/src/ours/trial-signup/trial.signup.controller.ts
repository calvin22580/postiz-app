// OURS: the public trial sign-up, registered only while publicTrialsOn().
// Same-origin JSON with exactly company, email and password, from a
// signed-out browser without a team invitation. No sign-in on success.
import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { RealIP } from 'nestjs-real-ip';
import { UserAgent } from '@gitroom/nestjs-libraries/user/user.agent';
import { LocalOwnerDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { checkRequest, checkSignedOut } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { TrialSignupService } from './trial.signup.service';

// Cloudflare sets CF-Connecting-IP itself. The forwarded headers RealIP
// reads first can come from the client.
const source = (req: Request, ip: string) => {
  const edge = req.headers['cf-connecting-ip'];
  return typeof edge === 'string' && edge ? edge : ip;
};

@Controller('/auth/trial')
export class TrialSignupController {
  constructor(private service: TrialSignupService) {}

  // One status and body whether or not the address already has an account.
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  register(
    @Req() req: Request, @Body() body: LocalOwnerDto,
    @RealIP() ip: string, @UserAgent() userAgent: string
  ) {
    checkRequest(req, ['email', 'company', 'password']);
    checkSignedOut(req);
    return this.service.register(body, source(req, ip), ip, userAgent);
  }
}
