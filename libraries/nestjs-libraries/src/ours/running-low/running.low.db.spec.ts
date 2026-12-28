// OURS (2026-12-28): which businesses are running low, from real rows on a
// real PostgreSQL, and that what has been said is found again.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));

import { countPosts, RunningLowRepository, stillRepeats, TOLD } from './running.low.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const HOUR = 60 * 60_000;
const now = new Date();
const at = (hours: number) => new Date(+now + hours * HOUR);

describe.skipIf(!onThisMachine(url))('running low on PostgreSQL', () => {
  const orgs: string[] = [];
  const users: string[] = [];
  let db: PrismaClient;
  let repository: RunningLowRepository;
  let org: string;
  let facebook: string;
  let instagram: string;

  const business = async () => {
    const { id } = await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } });
    orgs.push(id);
    return id;
  };
  const channel = async (organizationId: string, providerIdentifier: string) => (await db.integration.create({
    data: { organizationId, internalId: randomUUID(), name: 'Towpath Cycles', providerIdentifier, type: 'social', token: 'test' },
    select: { id: true },
  })).id;
  const post = (fields: object = {}) => db.post.create({
    data: { organizationId: org, integrationId: facebook, publishDate: at(24), content: '', group: randomUUID(), createdAt: at(-72), updatedAt: at(-72), ...fields },
  });

  beforeAll(async () => {
    db = new PrismaClient({ datasources: { db: { url } } });
    await db.$connect();
    const model = { model: db } as never;
    repository = new RunningLowRepository(model, model, model);
  });
  beforeEach(async () => {
    org = await business();
    facebook = await channel(org, 'facebook');
    instagram = await channel(org, 'instagram');
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.post.deleteMany({ where: { ...where, parentPostId: { not: null } } });
    await db?.post.deleteMany({ where });
    await db?.notifications.deleteMany({ where });
    await db?.userOrganization.deleteMany({ where });
    await db?.user.deleteMany({ where: { id: { in: users } } });
    await db?.integration.deleteMany({ where });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await db?.$disconnect();
  });

  it('finds each business once with a post due in that time, a page at a time', async () => {
    await post();
    await post({ publishDate: at(30) });
    const other = await business();
    await post({ organizationId: other, integrationId: await channel(other, 'facebook') });
    const found: string[] = [];
    for (let after = '', ids = ['']; ids.length; after = ids[ids.length - 1]) found.push(...(ids = await repository.dueSoon(now, after, 1)));
    expect(found.filter((id) => id === org)).toHaveLength(1);
    expect(found).toContain(other);
    await db.organization.update({ where: { id: other }, data: { deletedAt: new Date() } });
    expect(await repository.dueSoon(now, '', 500)).not.toContain(other);
  });
  it.each([
    ['too soon', { publishDate: at(11) }], ['too far off', { publishDate: at(49) }], ['a draft', { state: 'DRAFT' }],
    ['deleted', { deletedAt: new Date() }], ['out already', { state: 'PUBLISHED' }],
  ])('leaves out a business whose only post is %s', async (_name, fields) => {
    await post(fields);
    expect(await repository.dueSoon(now, '', 500)).not.toContain(org);
  });

  it('takes the last moment and every channel due then, never a comment, a draft or another business’s', async () => {
    expect(await repository.last(org)).toBeNull();
    const root = await post({ batchId: 'a' });
    await post({ batchId: 'a', integrationId: instagram });
    await post({ publishDate: at(13) });
    await post({ publishDate: at(90), parentPostId: root.id });
    await post({ publishDate: at(90), state: 'DRAFT' });
    const other = await business();
    await post({ publishDate: at(90), organizationId: other, integrationId: await channel(other, 'facebook') });
    const last = await repository.last(org);
    expect(last?.at).toEqual(at(24));
    expect(last?.channels.map((c) => c.providerIdentifier).sort()).toEqual(['facebook', 'instagram']);
    expect(last?.channels[0]).not.toHaveProperty('token');
  });
  it.each([
    ['is off', { disabled: true }], ['needs signing in again', { refreshNeeded: true }],
    ['isn’t finished', { inBetweenSteps: true }], ['is gone', { deletedAt: new Date() }], ['is the Sandbox', { providerIdentifier: 'sandbox' }],
  ])('looks past a later post on a channel that %s', async (_name, data) => {
    await db.integration.update({ where: { id: instagram }, data });
    await post({ integrationId: instagram });
    expect(await repository.last(org)).toBeNull();
    expect(await repository.dueSoon(now, '', 500)).not.toContain(org);
    await post();
    await post({ integrationId: instagram });
    expect((await repository.last(org))?.channels).toEqual([{ name: 'Towpath Cycles', customName: null, providerIdentifier: 'facebook' }]);
    expect(await repository.anyLater(org, at(24), now)).toBe(false);
    const { id } = await post({ integrationId: instagram, publishDate: at(90) });
    expect((await repository.last(org))?.at).toEqual(at(24));
    expect(await repository.anyLater(org, at(24), now)).toBe(true);
    // or one that repeats there, with its first date long gone
    await db.post.update({ where: { id }, data: { state: 'PUBLISHED', publishDate: at(-90), intervalInDays: 7 } });
    expect(await repository.anyLater(org, at(24), now)).toBe(true);
    expect(await repository.looksAfterItself(org, now)).toBe(false);
  });

  it('stays out of the way of a repeating post and of someone who added one in the last day', async () => {
    await post();
    await post({ state: 'DRAFT', createdAt: at(-1) });
    await post({ state: 'DRAFT', intervalInDays: 7 });
    await post({ deletedAt: new Date(), createdAt: at(-1) });
    await post({ createdAt: at(-24.1) });
    expect(await repository.looksAfterItself(org, now)).toBe(false);
    const { id } = await post({ createdAt: at(-23.9) });
    expect(await repository.looksAfterItself(org, now)).toBe(true);
    await db.post.update({ where: { id }, data: { createdAt: at(-72), updatedAt: at(-72) } });
    expect(await repository.looksAfterItself(org, now)).toBe(false);
    // written as a draft days ago, scheduled just now
    await db.post.update({ where: { id }, data: { state: 'DRAFT', updatedAt: at(-1) } });
    expect(await repository.looksAfterItself(org, now)).toBe(false);
    await db.post.update({ where: { id }, data: { state: 'QUEUE' } });
    expect(await repository.looksAfterItself(org, now)).toBe(true);
    // going out isn't adding one
    await db.post.update({ where: { id }, data: { state: 'PUBLISHED', updatedAt: at(-1) } });
    expect(await repository.looksAfterItself(org, now)).toBe(false);
    // it went out last week and goes out again next week
    await db.post.update({ where: { id }, data: { state: 'PUBLISHED', publishDate: at(-168), updatedAt: at(-168), intervalInDays: 14 } });
    expect(await repository.looksAfterItself(org, now)).toBe(true);
    // failed, and tried again on its next date, until we stop it
    await db.post.update({ where: { id }, data: { state: 'ERROR', updatedAt: at(-24 * 14.9) } });
    expect(await repository.looksAfterItself(org, now)).toBe(true);
    await db.post.update({ where: { id }, data: { updatedAt: at(-24 * 15.1) } });
    expect(await repository.looksAfterItself(org, now)).toBe(false);
  });

  it('counts posts, not channels, and nothing from the Sandbox', async () => {
    const sandbox = await channel(org, 'sandbox');
    const gone = { state: 'PUBLISHED', publishDate: at(-48) };
    for (const integrationId of [facebook, instagram, sandbox]) await post({ ...gone, batchId: 'a', integrationId });
    await post({ ...gone, batchId: 'sandbox only', integrationId: sandbox });
    await post({ ...gone, publishDate: at(-24 * 40) });
    // written long ago, moved, and out this week
    await post({ ...gone, publishDate: at(-24 * 40), publishedAt: at(-24) });
    await post({ ...gone, state: 'ERROR' });
    for (const integrationId of [facebook, instagram]) await post({ batchId: 'b', integrationId });
    await post({ integrationId: sandbox });
    expect(countPosts(await repository.goneOut(org))).toBe(3);
    expect(countPosts(await repository.goneOut(org, at(-24 * 30)))).toBe(2);
    expect(new Set((await repository.goneOut(org)).map((p) => p.integrationId)).size).toBe(2);
    expect(countPosts(await repository.scheduled(org, now))).toBe(1);
  });

  it('has a repeating post in none of the counts, and says it is there', async () => {
    expect(await repository.repeats(org)).toEqual([]);
    await post({ state: 'PUBLISHED', publishDate: at(-24 * 40), publishedAt: at(-24), releaseId: 'r', intervalInDays: 7 });
    await post({ intervalInDays: 7 });
    await post({ intervalInDays: 7, integrationId: await channel(org, 'sandbox') });
    await post({ intervalInDays: 0 });
    await post({ state: 'PUBLISHED', publishDate: at(-48), intervalInDays: 0 });
    expect(await repository.goneOut(org)).toHaveLength(1);
    expect(await repository.goneOut(org, at(-24 * 30))).toHaveLength(1);
    expect(await repository.scheduled(org, now)).toHaveLength(1);
    const repeats = await repository.repeats(org);
    expect(repeats.map((row) => row.publishedAt).sort()).toEqual([at(-24), null]);
    expect(repeats.every((row) => stillRepeats(row, now))).toBe(true);
  });

  it('finds what it said, and nothing else in the bell', async () => {
    const other = await business();
    const note = (content: string, organizationId = org) => db.notifications.create({ data: { organizationId, content } });
    await note('Your post is out');
    await note(`${TOLD}14/01/2027`, other);
    expect(await repository.told(org, at(-1))).toBe(false);
    const { id } = await note(`${TOLD}14/01/2027 at 09:00`);
    expect(await repository.told(org, at(-1))).toBe(true);
    await db.notifications.update({ where: { id }, data: { createdAt: at(-24 * 7) } });
    expect(await repository.told(org, at(-24 * 6))).toBe(false);
  });

  it('asks the person’s own setting, in their own business', async () => {
    const { id } = await db.user.create({
      data: { email: `${randomUUID()}@example.test`, providerName: 'LOCAL', timezone: 0, organizations: { create: { organizationId: org, role: 'SUPERADMIN' } } },
      select: { id: true },
    });
    users.push(id);
    expect(await repository.wantsEmail(org, id)).toBe(true);
    expect(await repository.wantsEmail(await business(), id)).toBe(false);
    await db.user.update({ where: { id }, data: { sendSuccessEmails: false } });
    expect(await repository.wantsEmail(org, id)).toBe(false);
  });
});
