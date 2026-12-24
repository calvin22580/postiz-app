// OURS (2026-12-24): the promises of team invitations that only a real
// PostgreSQL can show: one link joins one person once however often it is
// pressed, a withdrawn one joins nobody, and pausing touches only the people
// who joined by invitation.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient, Role } from '@prisma/client';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));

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
    await repository.save(org, email, { role, tokenHash, invitedBy, sentAt: new Date(), expiresAt: new Date(Date.now() + DAY) });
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
      repositories.push(new TeamInviteRepository(model, model, model, model));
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
    expect(await repository.withdraw(randomUUID(), withdrawn.id)).toBe(false);
    expect(await repository.withdraw(org, withdrawn.id)).toBe(true);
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
