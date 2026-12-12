// OURS: the public trial sign-up only creates a new local owner with a new
// organisation. Its ordinary free trial starts when the plan is first read.
// No codes, invitations, campaigns, payment, tracking or newsletter, and it
// never reads into, changes or joins an existing account.
import {
  BadRequestException, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Provider } from '@prisma/client';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { localOwnerReady, publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { LocalOwnerDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { TrialSignupRepository } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';

@Injectable()
export class TrialSignupService {
  constructor(
    private attempts: TrialSignupRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationService,
    private mail: EmailService
  ) {}

  async register(body: LocalOwnerDto, source: string, ip: string, userAgent: string) {
    if (!publicTrialsOn()) throw new NotFoundException();
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    const { email, company, password } = body;
    if (process.env.DISALLOW_PLUS && email.includes('+')) throw new BadRequestException();
    if (!(await this.attempts.attempt(source, email))) throw new ThrottlerException();

    // The same answer as a new account, so the form cannot be used to find
    // out who has one. The page suggests signing in instead.
    if (await this.taken(email)) return { activate: true };

    let created: Awaited<ReturnType<OrganizationService['createOrgAndUser']>>;
    try {
      // The existing nested create hashes the password and makes the owner
      // of the new organisation only.
      created = await this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        ip,
        userAgent
      );
    } catch {
      // A simultaneous request for the same address won the unique
      // constraint. Database errors can include the address: never pass them on.
      if (await this.taken(email)) return { activate: true };
      throw new ServiceUnavailableException();
    }
    // Upstream activates at once without an email provider (checked above).
    if (created.users[0].user.activated !== false) throw new ServiceUnavailableException();

    // The account stays inactive until its owner follows the link. Say so if
    // it was not sent: the existing resend form sends another.
    const sent = await this.auth.resendActivationEmail(email).catch(() => false);
    if (!sent) throw new ServiceUnavailableException();
    return { activate: true };
  }

  // Only once the first workspace exists and upstream registration is
  // closed. Database errors can include the address.
  private async taken(email: string) {
    try {
      if (await this.auth.canRegister(Provider.LOCAL)) throw new Error();
      return !!(await this.users.getUserByEmail(email));
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
