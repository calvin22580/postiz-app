// OURS: this path only creates a new local account with its own organisation.
// It has no access to a team invitation or a destination organisation ID.
import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import { Provider } from '@prisma/client';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { ownerInvitesOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { OwnerRegistrationDto } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.dto';
import { OwnerInviteRepository } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';

@Injectable()
export class OwnerInviteService {
  constructor(
    private invites: OwnerInviteRepository,
    private auth: AuthService,
    private users: UsersService,
    private organisations: OrganizationService,
    private mail: EmailService
  ) {}

  private check(email: string) {
    if (!ownerInvitesOn()) throw new NotFoundException();
    const env = process.env;
    if (
      !this.mail.hasProvider() ||
      !this.mail.emailService.validateEnvKeys.every(key => env[key]?.trim()) ||
      !env.EMAIL_FROM_NAME?.trim() || !isEmail(env.EMAIL_FROM_ADDRESS || '') ||
      !env.FRONTEND_URL?.startsWith('https://') || env.NOT_SECURED ||
      !env.JWT_SECRET?.trim() || env.POSTIZ_GENERIC_OAUTH || env.POSTIZ_OAUTH_CLIENT_ID
    ) throw new ServiceUnavailableException();
    if (env.DISALLOW_PLUS && email.includes('+')) throw new BadRequestException();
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
      const created = await this.organisations.createOrgAndUser(
        { email, company, password, provider: Provider.LOCAL, datafast_visitor_id: '' },
        ip,
        userAgent
      );
      if (created.users[0].user.activated !== false) throw new BadRequestException();
      await this.auth.resendActivationEmail(email);
      return { activate: true };
    } catch {
      // Never expose provider errors, database inputs, account state or a JWT.
      throw new BadRequestException();
    }
  }
}
