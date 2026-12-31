// OURS (2026-12-27): the promises of approval links that only a real
// PostgreSQL can show: a link works until it is stopped, runs out, is guessed
// at too often or its maker leaves, and one business never reaches another's.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient, Role } from '@prisma/client';
import { MAX_LINKS, MAX_WRONG_CODES } from './approval.link.config';
import { ApprovalLinkRepository } from './approval.link.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const DAY = 86_400_000;

describe.skipIf(!onThisMachine(url))('approval links on PostgreSQL', () => {
  const orgs: string[] = [];
  const users: string[] = [];
  let db: PrismaClient;
  let repository: ApprovalLinkRepository;
  let org: string;
  let owner: string;

  const business = async () => {
    const { id } = await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } });
    orgs.push(id);
    return id;
  };
  const person = async (role: Role) => {
    const { id } = await db.user.create({
      data: { email: `${randomUUID()}@example.test`, password: 'x', providerName: 'LOCAL', timezone: 0, activated: true }, select: { id: true },
    });
    users.push(id);
    await db.userOrganization.create({ data: { organizationId: org, userId: id, role } });
    return id;
  };
  const make = async (over: { expiresAt?: Date; weekId?: string } = {}) => {
    const link = { id: randomUUID(), weekId: 'week-1', userId: owner, name: 'Sam', tokenHash: randomUUID(), codeHash: 'x', expiresAt: new Date(Date.now() + DAY), ...over };
    const post = { draftId: 'a', integrationId: 'ch-1', choice: null, choiceName: null, sharedVersion: 'v1', sharedPhoto: null } as const;
    return { ...link, made: await repository.create(org, link, [post]) };
  };
  const works = async (tokenHash: string) => !!(await repository.byToken(tokenHash));
  const post = async (linkId: string) => (await repository.postsOf(org, [linkId]))[0];

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    const model = { model: db } as never;
    repository = new ApprovalLinkRepository(model, model, model, model);
  });
  beforeEach(async () => {
    org = await business();
    owner = await person('SUPERADMIN');
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.oursApprovalLinkPost.deleteMany({ where });
    await db?.oursApprovalLink.deleteMany({ where });
    await db?.userOrganization.deleteMany({ where });
    await db?.user.deleteMany({ where: { id: { in: users } } });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await db?.$disconnect();
  });

  it('works until it is stopped, runs out or is guessed at too often', async () => {
    const [stopped, guessed, over] = [await make(), await make(), await make({ expiresAt: new Date(Date.now() - 1000) })];
    expect([await works(stopped.tokenHash), await works(guessed.tokenHash), await works(over.tokenHash)]).toEqual([true, true, false]);
    // another business can't stop it, or use up its tries
    const other = await business();
    await repository.stop(other, stopped.id);
    await repository.wrongCode(other, guessed.id);
    expect(await works(stopped.tokenHash)).toBe(true);
    await repository.stop(org, stopped.id);
    await Promise.all(Array.from({ length: MAX_WRONG_CODES }, () => repository.wrongCode(org, guessed.id)));
    expect([await works(stopped.tokenHash), await works(guessed.tokenHash)]).toEqual([false, false]);
    expect((await repository.ofWeek(org, 'week-1')).find((link) => link.id === guessed.id)?.wrongCodes).toBe(MAX_WRONG_CODES);
  });

  it('never goes over the number of links, even when they are made at once', async () => {
    const made = await Promise.all(Array.from({ length: MAX_LINKS + 3 }, () => make()));
    expect(made.map((link) => link.made).sort()).toEqual([...Array(3).fill('full'), ...Array(MAX_LINKS).fill('made')]);
    expect(await repository.ofWeek(org, 'week-1')).toHaveLength(MAX_LINKS);
    // another week, or one switched off, leaves room
    expect((await make({ weekId: 'week-2' })).made).toBe('made');
    await repository.stop(org, made.find((link) => link.made === 'made')!.id);
    expect((await make()).made).toBe('made');
    await db.organization.update({ where: { id: org }, data: { deletedAt: new Date() }, select: { id: true } });
    expect((await make({ weekId: 'week-3' })).made).toBe('closed');
  });

  it('follows whoever made it', async () => {
    const admin = await person('ADMIN');
    expect(await repository.maker(org, admin)).toMatchObject({ id: org, users: [{ role: 'ADMIN' }] });
    expect(await repository.maker(await business(), admin)).toBeNull();
    const member = { where: { organizationId: org, userId: admin } };
    await db.userOrganization.updateMany({ ...member, data: { role: 'USER' } });
    expect(await repository.maker(org, admin)).toBeNull();
    await db.userOrganization.updateMany({ ...member, data: { role: 'ADMIN', disabled: true } });
    expect(await repository.maker(org, admin)).toBeNull();
  });

  it('keeps answers to its own business, and one that came in meanwhile', async () => {
    const { id } = await make();
    const other = await business();
    const ask = (orgId: string, since: Date | null, note: string) =>
      repository.askForChange(orgId, id, 'a', since, { answeredBy: 'Sam', version: 'v1', photo: null, note });
    expect(await ask(other, null, 'No')).toBe(false);
    await repository.approved(other, id, 'a', { answeredBy: 'Sam', version: 'v1', photo: null });
    await repository.shareAgain(other, id, [{ draftId: 'a', sharedVersion: 'v9', sharedPhoto: null }]);
    expect(await repository.postsOf(other, [id])).toEqual([]);
    expect(await post(id)).toMatchObject({ answer: null, note: null, sharedVersion: 'v1' });
    // two at once: one is saved, the other is asked to look again
    expect((await Promise.all([ask(org, null, 'One'), ask(org, null, 'Two')])).sort()).toEqual([false, true]);
    const { answeredAt, note } = await post(id);
    expect(await ask(org, answeredAt, 'Three')).toBe(true);
    expect(note).toMatch(/^(One|Two)$/);
    await repository.approved(org, id, 'a', { answeredBy: 'Alex', version: 'v1', photo: null });
    expect(await post(id)).toMatchObject({ answer: 'APPROVED', answeredBy: 'Alex', note: 'Three' });
    expect(await ask(org, answeredAt, 'Late')).toBe(false);
  });
});
