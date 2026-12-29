import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { deliverEmail } from '../ours/email.delivery'; // OURS (2026-12-24): keep an email that could not be sent

@Injectable()
@Activity()
export class EmailActivity {
  constructor(
    private _emailService: EmailService,
    private _organizationService: OrganizationService,
    private _usersService: UsersService
  ) {}

  @ActivityMethod()
  async sendEmail(to: string, subject: string, html: string, replyTo?: string) {
    return deliverEmail(this._emailService, to, subject, html, replyTo); // OURS (2026-12-24): was sendEmailSync, which drops it after 1.4 seconds
  }

  @ActivityMethod()
  async sendEmailAsync(to: string, subject: string, html: string, sendTo: 'top' | 'bottom', replyTo?: string) {
    return await this._emailService.sendEmail(to, subject, html, sendTo, replyTo);
  }

  @ActivityMethod()
  async getUserOrgs(id: string) {
    const team = await this._organizationService.getTeam(id); // OURS (2026-12-24)
    return team && { ...team, users: team.users.filter((member) => !member.disabled) // OURS (2026-12-24): no emails to someone who can't open the business
      .map((member) => ({ ...member, user: { ...member.user, sendStreakEmails: false } })) }; // OURS (2026-12-27): no streak emails, nobody has to post every day
  }

  @ActivityMethod()
  async claimReviewAskEmail(userId: string) {
    return this._usersService.claimReviewAskEmail(userId);
  }

  @ActivityMethod()
  async setStreak(organizationId: string, type: 'start' | 'end') {
    return this._organizationService.setStreak(organizationId, type);
  }

  @ActivityMethod()
  async getLastPublishDate(organizationId: string) {
    return this._organizationService.getLastPublishDate(organizationId);
  }
}
