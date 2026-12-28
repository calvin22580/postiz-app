// OURS (2026-12-24): invitations to join a business. Every signed-in read and
// write is scoped to the organisation, and the two by link to that one
// invitation; only the sweep's look across businesses. Redis only sees keyed digests, never an address.
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { Prisma, Provider, Role } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { strictRedis } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.invite.repository';
import { TRIAL_ATTEMPT } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { mayInvite, TeamRole } from './team.invites';

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
const PREFIX = 'ours:team-invite:v1';

// Emails sent, whatever happens to the invitation: per business, to one
// address from anyone, and from the whole service.
export const INVITE_LIMITS = [
  { name: 'business', limit: 20, seconds: DAY },
  { name: 'address', limit: 3, seconds: DAY },
  { name: 'all', limit: 100, seconds: HOUR },
] as const;

const digest = (purpose: string, value: string) => {
  if (!process.env.JWT_SECRET?.trim()) throw new ServiceUnavailableException();
  return createHmac('sha256', process.env.JWT_SECRET).update(`kanosena-team-invite-${purpose}-v1\0${value}`).digest('hex');
};

// The invitation stopped being good while it was being accepted.
export class InviteGone extends Error {}
class AlreadyMember extends Error {}

type NewMember = { password: string; ip: string; agent: string };

@Injectable()
export class TeamInviteRepository {
  constructor(
    private _invites: PrismaRepository<'oursTeamInvite'>,
    private _members: PrismaRepository<'userOrganization'>,
    private _organisations: PrismaRepository<'organization'>,
    private _accounts: PrismaRepository<'oursInvitedAccount'>,
    private _users: PrismaRepository<'user'>,
    private _transaction: PrismaTransaction
  ) {}

  // True when the email may go, and then it counts. Fails closed without Redis.
  async attempt(organizationId: string, email: string) {
    const keys = [
      `${PREFIX}:business:${digest('business', organizationId)}`,
      `${PREFIX}:address:${digest('address', email)}`,
      `${PREFIX}:all`,
    ];
    return (await strictRedis(() => ioRedis.eval(
      TRIAL_ATTEMPT, keys.length, ...keys,
      ...INVITE_LIMITS.map((l) => l.limit), ...INVITE_LIMITS.map((l) => l.seconds)
    ))) === 1;
  }

  members(organizationId: string) {
    return this._members.model.userOrganization.findMany({
      where: { organizationId, user: { deletedAt: null } },
      select: { userId: true, role: true, disabled: true, user: { select: { email: true } } },
    });
  }

  business(organizationId: string) {
    return this._organisations.model.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { id: true, name: true },
    });
  }

  waiting(organizationId: string, now = new Date()) {
    return this._invites.model.oursTeamInvite.findMany({
      where: { organizationId, email: { not: null }, expiresAt: { gt: now } },
      orderBy: { sentAt: 'asc' },
      select: { id: true, email: true, role: true, invitedBy: true, sentAt: true, expiresAt: true, tokenHash: true },
    });
  }

  // One row per person waiting, so a new link always replaces the last one,
  // and only the one that was checked (seen, told by its link; undefined for none). Nothing is
  // saved when someone else changed it while the email was going, or when the
  // person joined: the first write waits for an acceptance of the last link, so
  // the reads after it see the new member.
  save(
    organizationId: string, email: string, seen: { tokenHash: string } | undefined,
    invite: { role: TeamRole; tokenHash: string; invitedBy: string; sentAt: Date; expiresAt: Date }
  ): Promise<'saved' | 'joined' | 'changed'> {
    return this._transaction.model.$transaction(async (tx) => {
      const where = { organizationId, email };
      const joined = () => tx.userOrganization.findFirst({
        where: { organizationId, user: { email, deletedAt: null } }, select: { id: true },
      });
      await tx.oursTeamInvite.updateMany({ where, data: { email } });
      const last = await tx.oursTeamInvite.findFirst({ where, select: { id: true, tokenHash: true, expiresAt: true } });
      // one that has run out was not shown, and nobody can use it
      const unchanged = last ? last.tokenHash === seen?.tokenHash || last.expiresAt <= invite.sentAt : !seen;
      if (!unchanged) return (await joined()) ? 'joined' as const : 'changed' as const;
      if (last) await tx.oursTeamInvite.update({ where: { id: last.id }, data: invite, select: { id: true } });
      else await tx.oursTeamInvite.create({ data: { ...where, ...invite }, select: { id: true } });
      if (await joined()) throw new AlreadyMember();
      return 'saved' as const;
    }).catch((err) => {
      if (err instanceof AlreadyMember) return 'joined' as const;
      // someone else invited them first, at the same moment
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return 'changed' as const;
      throw err;
    });
  }

  // Only the one that was checked, not one that has replaced it since.
  async withdraw(organizationId: string, { id, tokenHash }: { id: string; tokenHash: string }) {
    const { count } = await this._invites.model.oursTeamInvite.deleteMany({
      where: { organizationId, id, tokenHash, email: { not: null } },
    });
    return count === 1;
  }

  byToken(tokenHash: string) {
    return this._invites.model.oursTeamInvite.findUnique({ where: { tokenHash } });
  }

  // Someone's place in a business, or null once they have left it.
  member(organizationId: string, userId: string) {
    return this._members.model.userOrganization.findFirst({
      where: { organizationId, userId, disabled: false, user: { deletedAt: null } },
      select: { role: true, user: { select: { email: true } } },
    });
  }

  // Uses the invitation and joins, or changes nothing. Only one of any
  // simultaneous requests gets past the first write.
  accept(invite: { id: string; organizationId: string; email: string; tokenHash: string }, joining: { userId: string } | NewMember, now = new Date()) {
    return this._transaction.model.$transaction(async (tx) => {
      const { id, organizationId, email, tokenHash } = invite;
      const { count } = await tx.oursTeamInvite.updateMany({
        where: { id, organizationId, email, tokenHash, expiresAt: { gt: now } },
        data: { email: null, acceptedAt: now },
      });
      if (count !== 1) throw new InviteGone();
      const { role, invitedBy } = await tx.oursTeamInvite.findUniqueOrThrow({ where: { id }, select: { role: true, invitedBy: true } });
      const inviter = await tx.userOrganization.findFirst({
        where: { organizationId, userId: invitedBy, disabled: false, organization: { deletedAt: null }, user: { deletedAt: null } },
        select: { role: true },
      });
      if (!mayInvite(inviter?.role, role)) throw new InviteGone();
      const userId = 'userId' in joining ? await this.keepUser(tx, joining.userId) : await this.createUser(tx, email, joining);
      const member = await tx.userOrganization.findFirst({ where: { organizationId, userId }, select: { id: true } });
      if (!member) {
        // as upstream does when someone joins: nothing allowed on an earlier
        // stay carries over
        await tx.oAuthAuthorization.updateMany({ where: { organizationId, userId, revokedAt: null }, data: { revokedAt: now } });
        await tx.userOrganization.create({ data: { organizationId, userId, role, createdAt: now }, select: { id: true } });
        await tx.oursTeamInvite.update({ where: { id }, data: { acceptedBy: userId }, select: { id: true } });
      }
      return { userId };
    });
  }

  // Joining again stops the account being deleted (closeLeft). The write waits
  // for a deletion already under way, so the read after it sees the result.
  private async keepUser(tx: Prisma.TransactionClient, userId: string) {
    await tx.oursInvitedAccount.updateMany({ where: { userId }, data: { leftAt: null } });
    const user = await tx.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } });
    if (!user) throw new InviteGone();
    return userId;
  }

  // The link reached this address, so it is proved, as a sign-up code proves
  // it. No business of their own: they only join this one.
  private async createUser(tx: Prisma.TransactionClient, email: string, { password, ip, agent }: NewMember) {
    const { id } = await tx.user.create({
      data: {
        email, password: AuthService.hashPassword(password), providerName: Provider.LOCAL, providerId: '',
        activated: true, timezone: 0, ip, agent,
      },
      select: { id: true },
    });
    await tx.oursInvitedAccount.create({ data: { userId: id }, select: { userId: true } });
    return id;
  }

  // Businesses someone joined by invitation.
  async joinedBusinesses() {
    const rows = await this._invites.model.oursTeamInvite.findMany({
      where: { acceptedBy: { not: null } }, distinct: ['organizationId'], select: { organizationId: true },
    });
    return rows.map((row) => row.organizationId);
  }

  // The people who joined by invitation, paused or not. Never the owner, or
  // anyone whose place in the business was made some other way: the two dates
  // are the same only when the invitation made it.
  private async joined(organizationId: string, disabled: boolean) {
    const joined = await this._invites.model.oursTeamInvite.findMany({
      where: { organizationId, acceptedBy: { not: null }, acceptedAt: { not: null } }, select: { acceptedBy: true, acceptedAt: true },
    });
    return joined.length ? {
      organizationId, disabled, role: { not: Role.SUPERADMIN },
      OR: joined.map((row) => ({ userId: row.acceptedBy!, createdAt: row.acceptedAt! })),
    } : null;
  }

  // The ones a plan with team members brings back.
  async paused(organizationId: string) {
    const where = await this.joined(organizationId, true);
    if (!where) return [];
    return (await this._members.model.userOrganization.findMany({ where, select: { userId: true } })).map((row) => row.userId);
  }

  // Pauses, or brings back, the people who joined by invitation.
  async pause(organizationId: string, disabled: boolean) {
    const where = await this.joined(organizationId, !disabled);
    if (where) await this._members.model.userOrganization.updateMany({ where, data: { disabled } });
  }

  // An invitation nobody answered holds an address: gone a month after it ran out.
  async forgetExpired(before: Date) {
    await this._invites.model.oursTeamInvite.deleteMany({ where: { email: { not: null }, expiresAt: { lt: before } } });
  }

  // Notes which accounts made by an invitation are in no business at all, not
  // even paused, and since when, then returns the ones left that way since
  // before the date. One that is back in a business starts again.
  async leftSince(before: Date, now = new Date()) {
    const accounts = await this._accounts.model.oursInvitedAccount.findMany({ select: { userId: true } });
    const ids = accounts.map((row) => row.userId);
    if (!ids.length) return [];
    const inNone = (await this._users.model.user.findMany({
      where: { id: { in: ids }, organizations: { none: { organization: { deletedAt: null } } } }, select: { id: true },
    })).map((user) => user.id);
    await this._accounts.model.oursInvitedAccount.updateMany({ where: { userId: { notIn: inNone }, leftAt: { not: null } }, data: { leftAt: null } });
    await this._accounts.model.oursInvitedAccount.updateMany({ where: { userId: { in: inNone }, leftAt: null }, data: { leftAt: now } });
    const left = await this._accounts.model.oursInvitedAccount.findMany({
      where: { userId: { in: inNone }, leftAt: { lt: before } }, select: { userId: true },
    });
    return left.map((row) => row.userId);
  }

  // Deletes the account in one transaction, or changes nothing. Taking its row
  // keeps anyone from joining with it meanwhile (keepUser). The look for a
  // business comes after the deletion, so one joined just before undoes it. If
  // it fails the row stays, for the next check.
  async closeLeft(userId: string, before: Date, close: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    return this._transaction.model.$transaction(async (tx) => {
      const { count } = await tx.oursInvitedAccount.deleteMany({ where: { userId, leftAt: { lt: before } } });
      if (count !== 1) return false;
      await close(tx);
      const member = await tx.userOrganization.findFirst({ where: { userId, organization: { deletedAt: null } }, select: { id: true } });
      if (member) throw new Error('In a business again.');
      return true;
    });
  }
}
