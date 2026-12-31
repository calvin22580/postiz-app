// OURS (2026-12-27): who a business's notices reach, on a real PostgreSQL.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ErasureRepository } from '../erasure/erasure.repository';
import { PHONES_EACH, PhoneRepository, SIGNED_IN_MS } from './phone.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('phones on PostgreSQL', () => {
  let db: PrismaClient;
  let phones: PhoneRepository;
  let model: never;
  let org: string;
  const orgs: string[] = [];
  const users: string[] = [];

  const person = async (orgId?: string, disabled = false) => {
    const { id } = await db.user.create({
      data: { email: `${randomUUID()}@example.test`, providerName: 'LOCAL', timezone: 0 }, select: { id: true },
    });
    users.push(id);
    if (orgId) await db.userOrganization.create({ data: { userId: id, organizationId: orgId, disabled } });
    return id;
  };
  const phone = (token = randomUUID()) => ({ token, platform: 'IPHONE' as const, onSuccess: true, onFail: true, onInfo: false });
  const reached = async (type: 'success' | 'fail' | 'info' = 'fail') => (await phones.phonesOf(org, type)).map(({ token }) => token).sort();

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    model = { model: db } as never;
    phones = new PhoneRepository(model, model);
  });
  beforeEach(async () => {
    org = (await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } })).id;
    orgs.push(org);
  });
  afterAll(async () => {
    await db?.oursPhone.deleteMany({ where: { userId: { in: users } } });
    await db?.userOrganization.deleteMany({ where: { organizationId: { in: orgs } } });
    await db?.user.deleteMany({ where: { id: { in: users } } });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await db?.$disconnect();
  });

  it('reaches the people of that business and nobody else', async () => {
    const [owner, paused, stranger] = [await person(org), await person(org, true), await person()];
    const mine = phone();
    await phones.save(owner, mine);
    await phones.save(paused, phone());
    await phones.save(stranger, phone());
    expect(await reached()).toEqual([mine.token]);
    expect(await reached('info')).toEqual([]);
    await db.organization.update({ where: { id: org }, data: { deletedAt: new Date() } });
    expect(await reached()).toEqual([]);
  });

  it('gives a phone to whoever signed in on it last, and only they can stop it', async () => {
    const [first, second] = [await person(org), await person(org)];
    const shared = phone();
    await phones.save(first, shared);
    await phones.save(second, shared);
    expect((await db.oursPhone.findUnique({ where: { token: shared.token } }))?.userId).toBe(second);
    await phones.remove(first, shared.token);
    expect(await reached()).toEqual([shared.token]);
    await phones.remove(second, shared.token);
    expect(await reached()).toEqual([]);
  });

  it('goes quiet after a new password until someone signs in on it again', async () => {
    const owner = await person(org);
    const mine = phone();
    await phones.save(owner, mine);
    await db.user.update({ where: { id: owner }, data: { sessionsValidAfter: new Date(Date.now() + 1000) } });
    expect(await reached()).toEqual([]);
    await db.user.update({ where: { id: owner }, data: { sessionsValidAfter: new Date(Date.now() - 1000) } });
    await phones.save(owner, mine);
    expect(await reached()).toEqual([mine.token]);
  });

  it('goes quiet once the sign-in on it has run out', async () => {
    const owner = await person(org);
    const mine = phone();
    await phones.save(owner, mine);
    await db.oursPhone.update({ where: { token: mine.token }, data: { seenAt: new Date(Date.now() - SIGNED_IN_MS - 1000) } });
    expect(await reached()).toEqual([]);
    await phones.save(owner, mine);
    expect(await reached()).toEqual([mine.token]);
  });

  it('keeps each person’s latest phones', async () => {
    const owner = await person(org);
    const list = Array.from({ length: PHONES_EACH + 2 }, () => phone());
    for (const one of list) await phones.save(owner, one);
    expect(await reached()).toEqual(list.slice(2).map(({ token }) => token).sort());
  });

  it('erases the phones of a deleted account and those left for a year, and leaves the others', async () => {
    const [gone, stays] = [await person(org), await person(org)];
    const kept = phone();
    await phones.save(gone, phone());
    await phones.save(stays, kept);
    const left = phone();
    await phones.save(stays, left);
    await db.oursPhone.update({ where: { token: left.token }, data: { seenAt: new Date(Date.now() - SIGNED_IN_MS - 1000) } });
    await db.user.update({ where: { id: gone }, data: { deletedAt: new Date() } });
    await new ErasureRepository(model, model, model).erasePhones();
    expect(await db.oursPhone.findMany({ where: { userId: { in: [gone, stays] } }, select: { token: true } })).toEqual([{ token: kept.token }]);
  });
});
