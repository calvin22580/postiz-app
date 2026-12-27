// OURS (2026-12-24): the promises of team invitations that only a real
// PostgreSQL can show: one link joins one person once however often it is
// pressed, a withdrawn one joins nobody, and pausing touches only the people
// who joined by invitation.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient, Role } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));

import { OrganizationRepository } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.repository';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { UsersRepository } from '@gitroom/nestjs-libraries/database/prisma/users/users.repository';
import { InviteGone, TeamInviteRepository } from './team.invite.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const DAY = 86_400_000;
const NEW = { password: 'a long enough password', ip: '192.0.2.1', agent: 'test' };

describe.skipIf(!onThisMachine(url))('team invitations on PostgreSQL', () => {
  const clients: PrismaClient[] = [];
  const repositories: TeamInviteRepository[] = [];
  const orgs: string[] = [];
  const users: string[] = [];
  let db: PrismaClient;
  let repository: TeamInviteRepository;
  let org: string;
  let owner: string;

  const person = async (role?: Role, email = `${randomUUID()}@example.test`) => {
    const { id } = await db.user.create({
      data: { email, password: 'x', providerName: 'LOCAL', timezone: 0, activated: true }, select: { id: true },
    });
    users.push(id);
    if (role) await db.userOrganization.create({ data: { organizationId: org, userId: id, role } });
    return { id, email };
  };
  const invite = async (email = `${randomUUID()}@example.test`, role: 'USER' | 'ADMIN' = 'USER', invitedBy = owner) => {
    const tokenHash = randomUUID();
    const seen = (await repository.waiting(org)).find((row) => row.email === email);
    expect(await repository.save(org, email, seen, { role, tokenHash, invitedBy, sentAt: new Date(), expiresAt: new Date(Date.now() + DAY) })).toBe('saved');
    return { ...(await repository.byToken(tokenHash))!, email };
  };
  const membership = (userId: string) => db.userOrganization.findMany({ where: { organizationId: org, userId }, select: { role: true, disabled: true } });
  const accounts = (email: string) => db.user.findMany({ where: { email }, include: { organizations: true } });

  beforeAll(async () => {
    for (let i = 0; i < 2; i++) {
      const client = new PrismaClient({ datasources: { db: { url } } });
      await client.$connect();
      clients.push(client);
      const model = { model: client } as never;
      repositories.push(new TeamInviteRepository(model, model, model, model, model, model));
    }
    [db] = clients;
    [repository] = repositories;
  });
  beforeEach(async () => {
    org = (await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } })).id;
    orgs.push(org);
    owner = (await person('SUPERADMIN')).id;
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.oursTeamInvite.deleteMany({ where });
    await db?.userOrganization.deleteMany({ where });
    await db?.oursInvitedAccount.deleteMany({ where: { userId: { in: users } } });
    await db?.user.deleteMany({ where: { id: { in: users } } });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it('makes one account and one membership however often the button is pressed', async () => {
    const one = await invite();
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => repositories[i % 2].accept(one, NEW)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(InviteGone);
    const [account, ...more] = await accounts(one.email);
    users.push(account.id);
    expect(more).toEqual([]);
    // signed in with the password they chose, in this business only
    expect(account.activated).toBe(true);
    expect(AuthService.comparePassword(NEW.password, account.password!)).toBe(true);
    expect(account.organizations.map((o) => [o.organizationId, o.role])).toEqual([[org, 'USER']]);
    // and the address is no longer kept with the invitation
    expect(await repository.byToken(one.tokenHash)).toMatchObject({ email: null, acceptedBy: account.id });
  });

  it('joins an existing account, leaving its password and other business alone', async () => {
    const friend = await person();
    await repository.accept(await invite(friend.email, 'ADMIN'), { userId: friend.id });
    expect(await membership(friend.id)).toEqual([{ role: 'ADMIN', disabled: false }]);
    expect((await accounts(friend.email))[0].password).toBe('x');
  });

  it('changes nothing for a withdrawn, replaced or lapsed invitation', async () => {
    const withdrawn = await invite();
    expect(await repository.withdraw(randomUUID(), withdrawn)).toBe(false);
    expect(await repository.withdraw(org, withdrawn)).toBe(true);
    const replaced = await invite();
    expect((await invite(replaced.email)).id).toBe(replaced.id);
    const admin = await person('ADMIN');
    const lapsed = await invite(undefined, 'USER', admin.id);
    await db.userOrganization.updateMany({ where: { userId: admin.id }, data: { role: 'USER' } });
    for (const one of [withdrawn, replaced, lapsed]) {
      await expect(repository.accept(one, NEW)).rejects.toBeInstanceOf(InviteGone);
      expect(await accounts(one.email)).toEqual([]);
    }
    // undone as a whole: the lapsed one still waits, should they be an admin again
    expect((await repository.byToken(lapsed.tokenHash))?.email).toBe(lapsed.email);
  });

  it('pauses and brings back only the people who joined by invitation', async () => {
    const before = await person('USER');
    const joined = await person();
    await repository.accept(await invite(joined.email), { userId: joined.id });
    expect(await repository.joinedBusinesses()).toContain(org);
    await repository.pause(org, true);
    const state = async () => (await Promise.all([owner, before.id, joined.id].map(membership))).map(([m]) => m.disabled);
    expect(await state()).toEqual([false, false, true]);
    await repository.pause(org, false);
    expect(await state()).toEqual([false, false, false]);
  });

  it('lists as paused only the people a bigger plan brings back', async () => {
    const other = await person('USER');
    await db.userOrganization.updateMany({ where: { userId: other.id }, data: { disabled: true } });
    const joined = await person();
    await repository.accept(await invite(joined.email), { userId: joined.id });
    expect(await repository.paused(org)).not.toContain(joined.id);
    await repository.pause(org, true);
    const paused = await repository.paused(org);
    expect(paused).toContain(joined.id);
    expect(paused).not.toContain(other.id);
    expect(await repository.paused(randomUUID())).toEqual([]);
    await repository.pause(org, false);
  });

  it('never pauses someone who was already in the business when they accepted', async () => {
    const waiting = await invite();
    const { id } = await person('ADMIN', waiting.email);
    await repository.accept(waiting, { userId: id });
    await repository.pause(org, true);
    expect(await membership(id)).toEqual([{ role: 'ADMIN', disabled: false }]);
    // nor someone removed and added back another way
    const again = await person();
    await repository.accept(await invite(again.email), { userId: again.id });
    await db.userOrganization.deleteMany({ where: { userId: again.id } });
    await db.userOrganization.create({ data: { organizationId: org, userId: again.id, role: 'USER' } });
    await repository.pause(org, true);
    expect(await membership(again.id)).toEqual([{ role: 'USER', disabled: false }]);
  });

  it('saves nothing for someone who joined while the email was going', async () => {
    const friend = await person('USER');
    const tokenHash = randomUUID();
    const fields = { role: 'USER' as const, tokenHash, invitedBy: owner, sentAt: new Date(), expiresAt: new Date(Date.now() + DAY) };
    expect(await repository.save(org, friend.email, undefined, fields)).toBe('joined');
    expect(await repository.byToken(tokenHash)).toBeNull();
  });

  it('never leaves a working link when sending again and accepting cross', async () => {
    for (let i = 0; i < 10; i++) {
      const one = await invite();
      const tokenHash = randomUUID();
      const fields = { role: 'USER' as const, tokenHash, invitedBy: owner, sentAt: new Date(), expiresAt: new Date(Date.now() + DAY) };
      const [accepted] = await Promise.allSettled([repositories[0].accept(one, NEW), repositories[1].save(org, one.email, one, fields)]);
      const waiting = (await repository.waiting(org)).some((row) => row.email === one.email);
      // either they joined and nothing waits, or only the new link does
      expect(waiting).toBe(accepted.status === 'rejected');
      for (const { id } of await accounts(one.email)) users.push(id);
    }
  });

  it('replaces or withdraws only the invitation that was checked', async () => {
    const fields = (role: 'USER' | 'ADMIN') => ({
      role, tokenHash: randomUUID(), invitedBy: owner, sentAt: new Date(), expiresAt: new Date(Date.now() + DAY),
    });
    const stands = async (email: string) => (await repository.waiting(org)).filter((row) => row.email === email).map((row) => row.role);
    // the owner makes it an admin's after someone else looked at it
    const seen = await invite();
    await invite(seen.email, 'ADMIN');
    // even when both were sent in the same millisecond
    await db.oursTeamInvite.updateMany({ where: { id: seen.id }, data: { sentAt: seen.sentAt } });
    expect(await repository.save(org, seen.email, seen, fields('USER'))).toBe('changed');
    expect(await repository.withdraw(org, seen)).toBe(false);
    expect(await stands(seen.email)).toEqual(['ADMIN']);
    // there was none, or there is none any more
    expect(await repository.save(org, seen.email, undefined, fields('USER'))).toBe('changed');
    const gone = await invite();
    await repository.withdraw(org, gone);
    expect(await repository.save(org, gone.email, gone, fields('USER'))).toBe('changed');
    // one that has run out is replaced
    await db.oursTeamInvite.updateMany({ where: { id: seen.id }, data: { expiresAt: new Date(Date.now() - DAY) } });
    expect(await repository.save(org, seen.email, undefined, fields('USER'))).toBe('saved');
    // sent again while it is being withdrawn or sent again: it waits, then sees it
    for (const change of ['withdrawn', 'sent again']) {
      const one = await invite();
      let saving: Promise<string> | undefined;
      await db.$transaction(async (tx) => {
        const { id } = one;
        if (change === 'withdrawn') await tx.oursTeamInvite.delete({ where: { id } });
        else await tx.oursTeamInvite.update({ where: { id }, data: { tokenHash: randomUUID() } });
        saving = repositories[1].save(org, one.email, one, fields('USER'));
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      expect(await saving).toBe('changed');
      expect(await stands(one.email)).toHaveLength(change === 'withdrawn' ? 0 : 1);
    }
    // two first invitations at the same moment: one stands
    for (let i = 0; i < 10; i++) {
      const email = `${randomUUID()}@example.test`;
      const results = await Promise.all([repositories[0].save(org, email, undefined, fields('ADMIN')), repositories[1].save(org, email, undefined, fields('USER'))]);
      expect(results.sort()).toEqual(['changed', 'saved']);
      expect(await stands(email)).toHaveLength(1);
    }
  });

  it('finds an account made by an invitation once it has been in no business for a month', async () => {
    const one = await invite();
    const { userId } = await repository.accept(one, NEW);
    users.push(userId);
    const month = new Date(Date.now() - 30 * DAY);
    const left = async (now?: Date) => (await repository.leftSince(month, now)).includes(userId);
    const longAgo = new Date(+month - DAY);
    expect(await left(longAgo)).toBe(false);
    // paused is still in it
    await repository.pause(org, true);
    expect(await left(longAgo)).toBe(false);
    // erasing the business's invitations doesn't lose the account
    await db.oursTeamInvite.deleteMany({ where: { organizationId: org } });
    await db.userOrganization.deleteMany({ where: { userId } });
    expect(await left()).toBe(false);
    // back in one, the month starts again
    await db.userOrganization.create({ data: { organizationId: org, userId } });
    expect(await left(longAgo)).toBe(false);
    await db.userOrganization.deleteMany({ where: { userId } });
    expect(await left(longAgo)).toBe(true);
    // a deletion that fails is tried again; one that works is done once
    await expect(repository.closeLeft(userId, month, async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(await left()).toBe(true);
    expect(await repository.closeLeft(userId, month, async () => {})).toBe(true);
    expect(await repository.closeLeft(userId, month, async () => {})).toBe(false);
    expect(await left()).toBe(false);
    // an account that existed before is never one of these
    const friend = await person();
    await repository.accept(await invite(friend.email), { userId: friend.id });
    await db.userOrganization.deleteMany({ where: { userId: friend.id } });
    expect(await repository.leftSince(new Date(), longAgo)).not.toContain(friend.id);
  });

  it('leaves paused people out of the business’s emails, and says so to the digests', async () => {
    const one = await invite();
    const { userId } = await repository.accept(one, NEW);
    users.push(userId);
    const organisations = new OrganizationRepository({ model: db } as never, { model: db } as never, { model: db } as never, { model: db } as never);
    const emailed = async () => (await organisations.getAllUsersOrgs(org))!.users.map((row) => row.user.id);
    const paused = async () => (await organisations.getTeam(org))!.users.find((row) => row.user.id === userId)!.disabled;
    expect([(await emailed()).includes(userId), await paused()]).toEqual([true, false]);
    await repository.pause(org, true);
    expect([(await emailed()).includes(userId), await paused()]).toEqual([false, true]);
    expect(await emailed()).toContain(owner);
  });

  it('never deletes an account that has just joined again, nor joins one being deleted', async () => {
    const longAgo = new Date(Date.now() - 31 * DAY);
    const month = new Date(Date.now() - 30 * DAY);
    const leftOne = async () => {
      const one = await invite();
      const { userId } = await repository.accept(one, NEW);
      users.push(userId);
      await db.userOrganization.deleteMany({ where: { userId } });
      expect(await repository.leftSince(month, longAgo)).toContain(userId);
      return { userId, again: await invite(one.email) };
    };
    const accountsOf = new UsersRepository({ model: db } as never);
    const close = (id: string) => vi.fn((tx: Prisma.TransactionClient) => accountsOf.deleteAccount(id, tx as never));
    const user = (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { email: true, deletedAt: true } });

    // joined after the list was read
    const joined = await leftOne();
    await repository.accept(joined.again, { userId: joined.userId });
    const never = close(joined.userId);
    expect(await repository.closeLeft(joined.userId, month, never)).toBe(false);
    expect(never).not.toHaveBeenCalled();

    // back in a business some other way, just before or while it is deleted:
    // the deletion is undone
    for (const when of ['before', 'during']) {
      const added = await leftOne();
      const { email } = await user(added.userId);
      const add = () => db.userOrganization.create({ data: { organizationId: org, userId: added.userId } });
      if (when === 'before') await add();
      await expect(repository.closeLeft(added.userId, month, async (tx) => {
        if (when === 'during') await add();
        await close(added.userId)(tx);
      })).rejects.toThrow('In a business again');
      expect(await user(added.userId)).toEqual({ email, deletedAt: null });
      expect(await membership(added.userId)).toHaveLength(1);
    }

    // pressed Join while the deletion was running
    const late = await leftOne();
    let joining: Promise<unknown> | undefined;
    await repositories[0].closeLeft(late.userId, month, async (tx) => {
      joining = repositories[1].accept(late.again, { userId: late.userId }).catch((err) => err);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await close(late.userId)(tx);
    });
    expect(await joining).toBeInstanceOf(InviteGone);
    expect((await user(late.userId)).deletedAt).not.toBeNull();
    expect(await membership(late.userId)).toEqual([]);
    expect((await repository.waiting(org)).some((row) => row.id === late.again.id)).toBe(true);

    // a deletion that takes too long changes nothing, and the person joins
    const slow = await leftOne();
    const before = await user(slow.userId);
    await expect(repositories[0].closeLeft(slow.userId, month, async (tx) => {
      await close(slow.userId)(tx);
      await new Promise((resolve) => setTimeout(resolve, 5500));
    })).rejects.toThrow();
    expect(await user(slow.userId)).toEqual(before);
    await repository.accept(slow.again, { userId: slow.userId });
    expect(await membership(slow.userId)).toHaveLength(1);
  }, 20_000);

  it('gives the API key to the owner alone, and never with another setting', async () => {
    const organisations = new OrganizationRepository({ model: db } as never, { model: db } as never, { model: db } as never, { model: db } as never);
    const service = new OrganizationService(organisations, {} as never);
    const sees = (role: Role) => service.canSeeApiKey(org, false, role);
    vi.stubEnv('OURS_TEAM_INVITES', 'true');
    expect([await sees('SUPERADMIN'), await sees('ADMIN'), await sees('USER')]).toEqual([true, false, false]);
    vi.stubEnv('OURS_TEAM_INVITES', '');
    expect([await sees('SUPERADMIN'), await sees('ADMIN'), await sees('USER')]).toEqual([true, true, false]);
    vi.unstubAllEnvs();
    expect(await service.updateShortlinkPreference(org, 'NO')).toEqual({ shortlink: 'NO' });
  });

  it('forgets an unanswered invitation, never who joined', async () => {
    const joined = await person();
    const accepted = await invite(joined.email);
    await repository.accept(accepted, { userId: joined.id });
    const unanswered = await invite();
    const old = { expiresAt: new Date(Date.now() - 31 * DAY) };
    await db.oursTeamInvite.updateMany({ where: { organizationId: org }, data: old });
    await repository.forgetExpired(new Date(Date.now() - 30 * DAY));
    expect(await repository.byToken(unanswered.tokenHash)).toBeNull();
    expect((await repository.byToken(accepted.tokenHash))?.acceptedBy).toBe(joined.id);
  });
});
