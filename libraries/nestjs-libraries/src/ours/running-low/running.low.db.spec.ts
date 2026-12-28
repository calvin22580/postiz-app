// OURS (2026-12-28): which businesses are running low, from real rows on a
// real PostgreSQL, and that what has been said is found again.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));

import { RunningLowRepository, stillRepeats, TOLD } from './running.low.repository';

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
    repository = new RunningLowRepository(model, model, model, model);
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
    expect(await repository.repeating(org, now)).toBe(false);
    expect(await repository.repeating(org, now, {})).toBe(true);
  });
  it('looks past a repeating post for the last new one', async () => {
    await post({ intervalInDays: 7 });
    expect(await repository.last(org)).toBeNull();
    expect(await repository.dueSoon(now, '', 500)).not.toContain(org);
    await post({ publishDate: at(20), intervalInDays: 0 });
    expect((await repository.last(org))?.at).toEqual(at(20));
    expect(await repository.dueSoon(now, '', 500)).toContain(org);
  });

  it('knows a repeating post and someone who added one in the last day', async () => {
    await post();
    await post({ state: 'DRAFT', createdAt: at(-1) });
    await post({ state: 'DRAFT', intervalInDays: 7 });
    await post({ deletedAt: new Date(), createdAt: at(-1) });
    await post({ createdAt: at(-24.1) });
    expect(await repository.justAdded(org, now)).toBe(false);
    const { id } = await post({ createdAt: at(-23.9) });
    expect(await repository.justAdded(org, now)).toBe(true);
    await db.post.update({ where: { id }, data: { createdAt: at(-72), updatedAt: at(-72) } });
    expect(await repository.justAdded(org, now)).toBe(false);
    // written as a draft days ago, scheduled just now
    await db.post.update({ where: { id }, data: { state: 'DRAFT', updatedAt: at(-1) } });
    expect(await repository.justAdded(org, now)).toBe(false);
    await db.post.update({ where: { id }, data: { state: 'QUEUE' } });
    expect(await repository.justAdded(org, now)).toBe(true);
    // going out isn't adding one
    await db.post.update({ where: { id }, data: { state: 'PUBLISHED', updatedAt: at(-1) } });
    expect(await repository.justAdded(org, now)).toBe(false);
    // it went out last week and goes out again next week
    await db.post.update({ where: { id }, data: { state: 'PUBLISHED', publishDate: at(-168), updatedAt: at(-168), intervalInDays: 14 } });
    expect(await repository.repeating(org, now)).toBe(true);
    // failed, and tried again on its next date, until we stop it
    await db.post.update({ where: { id }, data: { state: 'ERROR', updatedAt: at(-24 * 14.9) } });
    expect(await repository.repeating(org, now)).toBe(true);
    await db.post.update({ where: { id }, data: { updatedAt: at(-24 * 15.1) } });
    expect(await repository.repeating(org, now)).toBe(false);
  });

  describe('once the last one is out', () => {
    const days = (n: number) => at(-24 * n);
    const gone = (n: number, fields = {}) => post({ state: 'PUBLISHED', publishDate: days(n), publishedAt: days(n), createdAt: days(60), updatedAt: days(n), ...fields });
    const quiet = async () => (await repository.goneQuiet(now, '', 500)).includes(org);

    it.each([[6.9, false], [7.1, true], [8.9, true], [9.1, false], [20.9, false], [21.1, true], [22.9, true], [23.1, false], [90, false]])(
      '%s days ago: %s', async (ago, found) => {
        await gone(ago);
        expect(await quiet()).toBe(found);
      });
    it('goes by when it went out, or its date when that wasn’t kept', async () => {
      await gone(30, { publishedAt: days(8) });
      expect(await quiet()).toBe(true);
      expect(await repository.lastOut(org)).toEqual(days(8));
      await gone(7.5, { publishedAt: null });
      expect(await repository.lastOut(org)).toEqual(days(7.5));
    });
    it('leaves out one with a post waiting on any channel, never a draft', async () => {
      await gone(8);
      await post({ state: 'DRAFT' });
      expect(await quiet()).toBe(true);
      expect(await repository.scheduledSince(org, days(8), now)).toBe(false);
      await db.integration.update({ where: { id: instagram }, data: { disabled: true } });
      await post({ integrationId: instagram });
      expect(await quiet()).toBe(false);
      expect(await repository.scheduledSince(org, days(8), now)).toBe(true);
    });
    it('takes the last of all: a stopped repeat, or one deleted since, never the Sandbox’s', async () => {
      expect(await repository.lastOut(org)).toBeNull();
      await gone(8);
      await gone(1, { integrationId: await channel(org, 'sandbox') });
      expect(await repository.lastOut(org)).toEqual(days(8));
      await gone(40, { publishedAt: days(5), state: 'ERROR', intervalInDays: 7 });
      expect(await repository.lastOut(org)).toEqual(days(5));
      await gone(3, { deletedAt: days(2) });
      expect(await repository.lastOut(org)).toEqual(days(3));
    });
    it('sees whatever was scheduled since, and one that may be on its way', async () => {
      await gone(8);
      expect(await repository.scheduledSince(org, days(8), now)).toBe(false);
      // was waiting already, and failed after it: they did schedule that one
      const failed = await gone(7, { publishedAt: null, state: 'ERROR' });
      expect(await repository.scheduledSince(org, days(8), now)).toBe(true);
      await db.post.update({ where: { id: failed.id }, data: { publishDate: days(9) } });
      expect(await repository.scheduledSince(org, days(8), now)).toBe(false);
      const { id } = await post({ publishDate: at(-1), createdAt: days(60) });
      expect(await repository.scheduledSince(org, days(8), now)).toBe(true);
      await db.post.update({ where: { id }, data: { publishDate: days(2) } });
      expect(await repository.scheduledSince(org, days(8), now)).toBe(false);
      await db.post.update({ where: { id }, data: { createdAt: days(4), deletedAt: days(3) } });
      expect(await repository.scheduledSince(org, days(8), now)).toBe(true);
    });
    it('looks for a channel that works', async () => {
      expect(await repository.hasChannel(org)).toBe(true);
      await db.integration.updateMany({ where: { organizationId: org }, data: { refreshNeeded: true } });
      await channel(org, 'sandbox');
      expect(await repository.hasChannel(org)).toBe(false);
    });
  });

  it('counts a post to two channels as two, and nothing from the Sandbox', async () => {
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
    expect(await repository.goneOut(org)).toHaveLength(4);
    expect(await repository.goneOut(org, at(-24 * 30))).toHaveLength(3);
    expect(new Set((await repository.goneOut(org)).map((p) => p.integrationId)).size).toBe(2);
    expect(await repository.scheduled(org, now)).toBe(2);
    await db.integration.updateMany({ where: { organizationId: org }, data: { refreshNeeded: true } });
    expect(await repository.scheduled(org, now)).toBe(0);
    await db.integration.updateMany({ where: { organizationId: org }, data: { refreshNeeded: false } });
    // deleted here since, as all of a channel's are when the owner removes it
    await db.post.updateMany({ where: { organizationId: org }, data: { deletedAt: at(-1) } });
    expect(await repository.goneOut(org)).toHaveLength(4);
    expect(await repository.scheduled(org, now)).toBe(0);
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
    expect(await repository.scheduled(org, now)).toBe(1);
    const repeats = await repository.repeats(org);
    expect(repeats.map((row) => row.publishedAt).sort()).toEqual([at(-24), null]);
    expect(repeats.every((row) => stillRepeats(row, now))).toBe(true);
    // deleted here since: the one that went out is still known, and repeats no more
    await db.post.updateMany({ where: { organizationId: org }, data: { deletedAt: at(-1) } });
    expect((await repository.repeats(org)).map((row) => [row.publishedAt, stillRepeats(row, now)])).toEqual([[at(-24), false]]);
    expect(await repository.repeating(org, now)).toBe(false);
  });

  it('finds what it said, and nothing else in the bell', async () => {
    const other = await business();
    const note = (content: string, organizationId = org) => db.notifications.create({ data: { organizationId, content } });
    await note('Your post is out');
    await note(`${TOLD.last}14/01/2027`, other);
    expect(await repository.told(org, at(-1))).toBe(false);
    const { id } = await note(`${TOLD.last}14/01/2027 at 09:00`);
    expect(await repository.told(org, at(-1))).toBe(true);
    await db.notifications.update({ where: { id }, data: { createdAt: at(-24 * 7) } });
    expect(await repository.told(org, at(-24 * 6))).toBe(false);
    for (const start of [TOLD.lastNew, TOLD.empty]) {
      const { id } = await note(`${start} and so on`);
      expect(await repository.told(org, at(-1))).toBe(true);
      await db.notifications.delete({ where: { id } });
    }
    expect(await repository.toldOfLast(org, at(-24 * 6))).toBe(0);
    await note(`${TOLD.lastNew}15/01/2027 at 09:00`);
    await note(`${TOLD.empty}. And so on`);
    expect(await repository.toldOfLast(org, at(-24 * 28))).toBe(2);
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
