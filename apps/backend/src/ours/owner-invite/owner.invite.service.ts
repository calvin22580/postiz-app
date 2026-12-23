// OURS: this path only creates a new local account with its own organisation.
// It has no access to a team invitation or a destination organisation ID.
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Provider } from '@prisma/client';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { localOwnerReady, ownerInvitesOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { OwnerRegistrationDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { OwnerInviteRepository } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TrialChannelRepository } from '@gitroom/nestjs-libraries/ours/trial-channels/trial.channel.repository';

@Injectable()
export class OwnerInviteService {
  constructor(
    private invites: OwnerInviteRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationRepository,
    private mail: EmailService,
    private channels: TrialChannelRepository
  ) {}

  private check(email: string) {
    if (!ownerInvitesOn()) throw new NotFoundException();
    if (!localOwnerReady(this.mail)) throw new ServiceUnavailableException();
    if (process.env.DISALLOW_PLUS && email.includes('+')) throw new BadRequestException();
  }

  private async canCreate(email: string) {
    try {
      return !(await this.auth.canRegister(Provider.LOCAL)) &&
        !(await this.users.getUserByEmail(email));
    } catch {
      // Database diagnostics may include the address.
      throw new ServiceUnavailableException();
    }
  }

  async issue(email: string) {
    this.check(email);
    if (!(await this.canCreate(email))) throw new ConflictException();
    const code = await this.invites.issue(email);
    if (!code) throw new ConflictException();
    return { code };
  }

  async revoke() {
    if (!ownerInvitesOn()) throw new NotFoundException();
    return { revoked: await this.invites.revoke() };
  }

  async register(body: OwnerRegistrationDto, ip: string, userAgent: string) {
    const { email, code, company, password } = body;
    this.check(email);
    if (!(await this.invites.spend(email, code))) throw new BadRequestException();

    // Spend first, never restore on ambiguous failures. The existing nested
    // create hashes the password and grants ownership of the new org only.
    try {
      if (!(await this.canCreate(email))) throw new BadRequestException();
      // OURS (2026-12-23): the same channels as a public sign-up, so never X.
      const created = await this.channels.createWorkspace(tx => this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        this.mail.hasProvider(),
        ip,
        userAgent,
        tx
      ), undefined, false, undefined, false);
      if (created.users[0].user.activated !== false) throw new BadRequestException();
      await this.auth.resendActivationEmail(email);
      return { activate: true };
    } catch {
      // Never expose provider errors, database inputs, account state or a JWT.
      throw new BadRequestException();
    }
  }
}
