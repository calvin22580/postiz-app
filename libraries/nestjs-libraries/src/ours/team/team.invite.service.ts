// OURS (2026-12-24): inviting people into a business, and joining one.
//
// An invitation is for one address. Its link goes only to that address, never
// to the person inviting, so opening it shows who it reached. Nothing happens
// until they press Join, and the account that joins is always the invited
// address's own. The invitation stays good while the person who sent it could
// still send it, the plan has team members and nobody has withdrawn it.
import { HttpException, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Prisma, User } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { oursEmailLayout } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { businessLabel, inviteEmail, joinedEmail } from './team.invite.email';
import type { TeamInviteDto } from './team.invite.dto';
import { InviteGone, TeamInviteRepository } from './team.invite.repository';
import { INVITE_DAYS, INVITES_WAITING, LEFT_DAYS, mayInvite, TEAM_INVITES_OFF_MESSAGE, teamInvitesOn, TeamRole } from './team.invites';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SEND_TIMEOUT = 10_000;

export const NOT_INCLUDED = 'Your plan doesn’t include team members.';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

type Role = 'USER' | 'ADMIN' | 'SUPERADMIN';
type Inviter = { id: string; email: string; role: Role };

@Injectable()
export class TeamInviteService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly _logger = new Logger('TeamInvites');
  private _timer?: NodeJS.Timeout;
  private _running?: Promise<void>;

  constructor(
    private _repository: TeamInviteRepository,
    private _plans: PlanService,
    private _users: UsersService,
    private _usersRepository: UsersRepository,
    private _mail: EmailService
  ) {}

  onApplicationBootstrap() {
    this._timer = setInterval(() => void this.sweep(), MINUTE);
    this._timer.unref();
  }

  onModuleDestroy() {
    if (this._timer) clearInterval(this._timer);
  }

  private async included(orgId: string) {
    const { plan, status } = await this._plans.current(orgId);
    return status !== 'ended' && status !== 'trial-ended' && plan.teamMembers === true;
  }

  // For Settings, Teams. Never says more than whether the plan has a team to
  // someone who doesn't manage it.
  async overview(orgId: string, me: Inviter) {
    if (!teamInvitesOn()) return { included: false, waiting: [], paused: [] };
    const included = await this.included(orgId);
    if (me.role === 'USER') return { included, waiting: [], paused: [] };
    const [members, waiting] = await Promise.all([this._repository.members(orgId), this._repository.waiting(orgId)]);
    return {
      included,
      waiting: this.standing(members, waiting)
        .map(({ id, email, role, sentAt, expiresAt }) => ({
          id, email, role, sentAt, expiresAt, canManage: mayInvite(me.role, role),
        })),
      paused: members.filter((m) => m.disabled).map((m) => m.userId),
    };
  }

  // The ones whose sender could still send them. The rest can't be used, so
  // they aren't shown and don't take up a place.
  private standing<T extends { invitedBy: string; role: TeamRole }>(members: { userId: string; role: Role; disabled: boolean }[], waiting: T[]) {
    const roles = new Map(members.filter((m) => !m.disabled).map((m) => [m.userId, m.role]));
    return waiting.filter((invite) => mayInvite(roles.get(invite.invitedBy), invite.role));
  }

  // A first invitation, or the same one sent again with a new link.
  async invite(orgId: string, me: Inviter, { email, role, organizationId }: TeamInviteDto) {
    this.assertOn();
    if (organizationId !== orgId) throw new HttpException('You’ve switched to another business. Refresh this page and try again.', 409);
    if (!mayInvite(me.role, role)) {
      throw new HttpException(me.role === 'ADMIN' ? 'Only the owner can invite an admin.' : 'Only an admin of your team can invite people.', 403);
    }
    if (!(await this.included(orgId))) throw new HttpException(NOT_INCLUDED, 403);
    if (process.env.DISALLOW_PLUS && email.includes('+')) throw new HttpException('Use an email address without a plus sign.', 400);
    if (!this._mail.hasProvider()) throw new HttpException('We can’t send invitations right now. Please try again later.', 503);
    const [business, members, waiting] = await Promise.all([
      this._repository.business(orgId), this._repository.members(orgId), this._repository.waiting(orgId),
    ]);
    if (!business) throw new HttpException('Not found', 404);
    if (members.some((member) => sameAddress(member.user.email, email))) {
      throw new HttpException('They’re already in your team.', 409);
    }
    const standing = this.standing(members, waiting);
    const before = standing.find((invite) => invite.email === email);
    if (before && !mayInvite(me.role, before.role)) {
      throw new HttpException('The owner has already invited them as an admin.', 409);
    }
    if (!before && standing.length >= INVITES_WAITING) {
      throw new HttpException(`You already have ${INVITES_WAITING} invitations waiting. Withdraw one first.`, 409);
    }
    if (!(await this._repository.attempt(orgId, email))) {
      throw new HttpException('That’s a lot of invitations in a short time. Please try again later.', 429);
    }
    const token = randomBytes(32).toString('base64url');
    // after the #, so it never reaches a server log or another site
    const url = `${process.env.FRONTEND_URL}/join-team#${token}`;
    // Sent first: when it doesn't go, an earlier invitation still stands.
    if (!(await this.send(email, inviteEmail({ business: business.name, inviter: me.email, email, role, url })))) {
      throw new HttpException('We couldn’t send the email. Please try again.', 503);
    }
    const sentAt = new Date();
    const saved = await this._repository.save(orgId, email, waiting.find((invite) => invite.email === email), {
      role, tokenHash: hash(token), invitedBy: me.id, sentAt, expiresAt: new Date(+sentAt + INVITE_DAYS * DAY),
    });
    if (saved === 'joined') throw new HttpException('They’ve just joined your team.', 409);
    if (saved === 'changed') throw new HttpException('This invitation has just been changed, so the link in the email we sent now doesn’t work. Check the list, then send it again if you need to.', 409);
    return { sent: true };
  }

  async withdraw(orgId: string, me: Inviter, id: string) {
    this.assertOn();
    const invite = (await this._repository.waiting(orgId)).find((row) => row.id === id);
    if (invite && !mayInvite(me.role, invite.role)) {
      throw new HttpException('Only the owner can withdraw this invitation.', 403);
    }
    // accepted, replaced or withdrawn a moment ago: the list is read again
    return { withdrawn: !!invite && (await this._repository.withdraw(orgId, invite)) };
  }

  // What the link is for, before anything happens.
  async open(token: string, session?: string) {
    this.assertOn();
    const found = await this.find(token);
    if (found.state !== 'open') return { state: found.state };
    const { invite, business } = found;
    const [viewer, account] = await Promise.all([this.viewer(session), this._users.getUserByEmail(invite.email)]);
    const mine = !!viewer && sameAddress(viewer.email, invite.email);
    return {
      state: !mine && account && !account.activated ? ('inactive' as const) : ('open' as const),
      business: businessLabel(business.name),
      email: invite.email,
      role: invite.role,
      hasAccount: mine || !!account,
      // the address signed in here, when it isn't the invited one
      signedInAs: viewer && !mine ? viewer.email : null,
      signedIn: mine,
    };
  }

  async accept(token: string, password: string | undefined, session: string | undefined, ip: string, agent: string) {
    this.assertOn();
    const found = await this.find(token);
    if (found.state !== 'open') return { state: found.state };
    const { invite, business } = found;
    const viewer = await this.viewer(session);
    const mine = !!viewer && sameAddress(viewer.email, invite.email);
    const account = mine ? viewer : await this._users.getUserByEmail(invite.email);
    // Someone made this account without proving the address. Joining never
    // activates it: they use the activation email first.
    if (account && !account.activated) return { state: 'inactive' as const };
    if (!account && !password) return { state: 'password' as const };
    try {
      await this._repository.accept(invite, account ? { userId: account.id } : { password: password!, ip, agent });
    } catch (err) {
      if (err instanceof InviteGone) return { state: 'gone' as const };
      // the account was made at the same moment, by the same person twice
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { state: 'again' as const };
      throw err;
    }
    void this.tellInviter(invite, business.name);
    return {
      state: 'joined' as const, organizationId: invite.organizationId,
      signedIn: mine, signedInAs: viewer && !mine ? viewer.email : null,
    };
  }

  private async find(token: string) {
    const invite = await this._repository.byToken(hash(token));
    if (!invite) return { state: 'gone' as const };
    if (invite.email === null) return { state: 'used' as const };
    if (+invite.expiresAt <= Date.now()) return { state: 'expired' as const };
    const [business, inviter] = await Promise.all([
      this._repository.business(invite.organizationId), this._repository.member(invite.organizationId, invite.invitedBy),
    ]);
    if (!business || !mayInvite(inviter?.role, invite.role)) return { state: 'gone' as const };
    if (!(await this.included(invite.organizationId))) return { state: 'paused' as const };
    return { state: 'open' as const, invite: { ...invite, email: invite.email }, business };
  }

  // Who is signed in here, by the same checks as AuthMiddleware. Anything
  // else is nobody.
  private async viewer(session?: string): Promise<User | null> {
    if (!session) return null;
    let payload: { id?: unknown; type?: string; activated?: boolean };
    try {
      payload = AuthService.verifyJWT(session) as typeof payload;
    } catch {
      return null;
    }
    if (typeof payload?.id !== 'string' || payload.type === 'forgot' || payload.type === 'delete-account' || payload.activated === false) return null;
    const user = await this._users.getUserById(payload.id);
    return user?.activated && !AuthService.issuedBefore(payload, user.sessionsValidAfter) ? user : null;
  }

  private assertOn() {
    if (!teamInvitesOn()) throw new HttpException(TEAM_INVITES_OFF_MESSAGE, 503);
  }

  private async tellInviter(invite: { organizationId: string; invitedBy: string; email: string; role: TeamRole }, business: string) {
    try {
      const inviter = await this._repository.member(invite.organizationId, invite.invitedBy);
      if (inviter) await this.send(inviter.user.email, joinedEmail({ business, email: invite.email, role: invite.role }));
    } catch {
      this._logger.warn('Could not tell someone that their invitation was accepted.');
    }
  }

  // One attempt with a time limit, as the sign-up code is sent, so the person
  // inviting hears when it didn't go. Provider errors can include the address.
  private async send(to: string, email: { subject: string; html: string; footer: string }) {
    const { FRONTEND_URL, EMAIL_FROM_NAME, EMAIL_FROM_ADDRESS } = process.env;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this._mail.emailService.sendEmail(
          to, email.subject, oursEmailLayout({ ...email, settingsUrl: `${FRONTEND_URL}/settings` }) ?? email.html + `<p>${email.footer}</p>`,
          EMAIL_FROM_NAME!, EMAIL_FROM_ADDRESS!
        ),
        new Promise<never>((_, reject) => { timer = setTimeout(reject, SEND_TIMEOUT); }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // Never throws. One sweep at a time in this process.
  sweep(): Promise<void> {
    if (!this._running) {
      this._running = this.run().finally(() => (this._running = undefined));
    }
    return this._running;
  }

  // A plan without team members pauses the people who joined by invitation,
  // and one with them brings them back. Pausing needs a running plan that is
  // plainly known: a trial, an ended plan or a key we don't recognise (billing
  // away or changed over, say) leaves everyone as they are. With the setting
  // off nobody is paused or brought back, but what we said we would delete still
  // goes on time.
  private async run() {
    try {
      const now = Date.now();
      await this._repository.forgetExpired(new Date(now - 30 * DAY));
      for (const orgId of teamInvitesOn() ? await this._repository.joinedBusinesses() : []) {
        try {
          const { row, plan, status } = await this._plans.current(orgId);
          if (status === 'ended' || status === 'trial-ended') continue;
          if (plan.teamMembers) await this._repository.pause(orgId, false);
          else if (status === 'active' && row.plan === plan.key) await this._repository.pause(orgId, true);
        } catch {
          this._logger.warn(`Team members: could not check the plan of ${orgId}.`);
        }
      }
      // Someone left in no business can't sign in to delete their account, so
      // it is deleted for them, as Settings would. No business is left to deal with.
      const before = new Date(now - LEFT_DAYS * DAY);
      for (const userId of await this._repository.leftSince(before)) {
        try {
          await this._repository.closeLeft(userId, before, (tx) => this._usersRepository.deleteAccount(userId, tx));
        } catch {
          this._logger.warn(`Team members: could not delete the account ${userId}, which is in no business.`);
        }
      }
    } catch {
      this._logger.warn('Team members: the check stopped early; it runs again in a minute.');
    }
  }
}
