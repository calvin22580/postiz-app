// OURS (2026-12-22): the promises of the guided first week that only a real
// PostgreSQL can show: an email is claimed once however many containers ask,
// the first answer stands, and erasing a business takes its rows too.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ErasureRepository } from '../erasure/erasure.repository';
import { FirstWeekRepository } from './first.week.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe.skipIf(!onThisMachine(url))('the guided first week on PostgreSQL', () => {
  // two containers, each on its own connections
  const clients: PrismaClient[] = [];
  const repositories: FirstWeekRepository[] = [];
  const orgs: string[] = [];
  let db: PrismaClient;
  let org: string;

  // a new sign-up, with or without its place in Autumn
  const signUp = async (plan: object | null = { status: 'trialing', trialEndsAt: new Date(Date.now() + 14 * DAY) }) => {
    const { id } = await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } });
    orgs.push(id);
    await db.oursUsageCounter.create({ data: { organizationId: id, period: 'lifetime', metric: 'publicTrialSignups', used: 1 } });
    if (plan) await db.oursAutumnCustomer.create({ data: { organizationId: id, ...plan } });
    return id;
  };
  // the same call from both containers, several times over, all at once
  const race = (call: (repository: FirstWeekRepository) => Promise<boolean>) =>
    Promise.all(Array.from({ length: 8 }, (_, i) => call(repositories[i % 2])));
  const row = () => db.oursFirstWeek.findUnique({ where: { organizationId: org } });

  beforeAll(async () => {
    for (let i = 0; i < 2; i++) {
      const client = new PrismaClient({ datasources: { db: { url } } });
      await client.$connect();
      clients.push(client);
      const model = { model: client } as never;
      repositories.push(new FirstWeekRepository(model, model, model, model, model, model, model));
    }
    db = clients[0];
  });
  beforeEach(async () => {
    org = await signUp();
    await repositories[0].enrol(org);
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.oursFirstWeekAnswer.deleteMany({ where });
    await db?.oursFirstWeek.deleteMany({ where });
    await db?.oursAutumnCustomer.deleteMany({ where });
    await db?.oursUsageCounter.deleteMany({ where });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it('finds new sign-ups without a row and makes one each', async () => {
    const [repository] = repositories;
    const fresh = await signUp();
    const since = new Date(Date.now() - MINUTE);
    expect(await repository.notEnrolled(since)).toContain(fresh);
    expect(await repository.notEnrolled(since)).not.toContain(org);
    await Promise.all([repositories[0].enrol(fresh), repositories[1].enrol(fresh)]);
    expect(await db.oursFirstWeek.count({ where: { organizationId: fresh } })).toBe(1);
    // two that never get a row don't hide the ones behind them
    const [first, second, last] = [await signUp(null), await signUp(null), await signUp()];
    expect(await repository.notEnrolled(since, 1)).toEqual(expect.arrayContaining([first, second, last]));
    expect(await repository.enrol(first)).toBeNull();
    expect(await repository.enrol(await signUp({ status: 'trialing', carriedTrialEndsAt: new Date() }))).toBeNull();
  });

  it('lets one container look at a workspace at a time', async () => {
    expect(await repositories[0].due(new Date(Date.now() + MINUTE), 500)).toContain(org);
    const until = new Date(Date.now() + 30 * MINUTE);
    const claims = await race((repository) => repository.claim(org, until, new Date(Date.now() + MINUTE)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect((await row())?.checkAt).toEqual(until);
  });

  it('hands out the welcome once, and never after they left', async () => {
    expect((await race((repository) => repository.claimWelcome(org))).filter(Boolean)).toHaveLength(1);
    await repositories[0].update(org, { welcomeSentAt: null, leftAt: new Date() });
    expect(await repositories[0].claimWelcome(org)).toBe(false);
  });

  it('hands out each reminder once, and none after the owner changed their mind', async () => {
    const askedAt = new Date();
    const yes = { reminders: true, remindersUserId: 'owner-1', remindersAt: askedAt };
    await repositories[0].update(org, yes);
    expect((await race((repository) => repository.claimReminder(org, 'owner-1', askedAt, 0, 1))).filter(Boolean)).toHaveLength(1);
    expect(await row()).toMatchObject({ remindersSent: 1, lastReminderAt: expect.any(Date) });
    expect(await repositories[0].claimReminder(org, 'owner-2', askedAt, 1, 2)).toBe(false);
    // stopped and asked for again since the sweep looked: a day's wait first
    expect(await repositories[0].claimReminder(org, 'owner-1', new Date(+askedAt - MINUTE), 1, 2)).toBe(false);
    for (const change of ['remindersStoppedAt', 'dismissedAt', 'publishedAt', 'leftAt']) {
      await repositories[0].update(org, { [change]: new Date() });
      expect(await repositories[1].claimReminder(org, 'owner-1', askedAt, 1, 2)).toBe(false);
      await repositories[0].update(org, { [change]: null });
    }
    expect(await repositories[1].claimReminder(org, 'owner-1', askedAt, 1, 2)).toBe(true);
  });

  it('stops reminders for that row alone, and keeps the first time', async () => {
    const other = await signUp();
    await repositories[0].enrol(other);
    const { id } = (await row())!;
    await repositories[0].stopReminders(id);
    const first = (await row())!.remindersStoppedAt;
    expect(first).toBeInstanceOf(Date);
    await repositories[0].stopReminders(id);
    await repositories[0].stopReminders(randomUUID());
    expect((await row())!.remindersStoppedAt).toEqual(first);
    expect(await db.oursFirstWeek.findUnique({ where: { organizationId: other } })).toMatchObject({ remindersStoppedAt: null });
  });

  it('keeps the first answer to a question', async () => {
    await repositories[0].answer(org, { question: 'start', choice: 'ideas', note: null });
    await race((repository) => repository.answer(org, { question: 'start', choice: 'price', note: 'second tab' }).then(() => true));
    expect(await repositories[0].answered(org)).toEqual(['start']);
    expect(await db.oursFirstWeekAnswer.findMany({ where: { organizationId: org } })).toMatchObject([{ choice: 'ideas', note: null }]);
  });

  it('keeps one answer about staying or leaving, whichever tab is first', async () => {
    let i = 0;
    await race((repository) => {
      const question = i++ % 2 ? 'stay' : 'leave';
      return repository.answer(org, { question, choice: null, note: null }).then(() => true);
    });
    await repositories[0].answer(org, { question: 'start', choice: null, note: null });
    expect((await repositories[0].answered(org)).filter((question) => question !== 'start')).toHaveLength(1);
    expect(await repositories[0].answered(org)).toHaveLength(2);
  });

  it('keeps how they heard of us beside why they left', async () => {
    await repositories[0].answer(org, { question: 'leave', choice: null, note: null });
    await repositories[0].answer(org, { question: 'heard', choice: 'friend', note: null });
    expect((await repositories[0].answered(org)).sort()).toEqual(['heard', 'leave']);
  });

  it('sees the post that is out, and the days, behind a long list of others', async () => {
    const { id: integrationId } = await db.integration.create({
      data: { internalId: randomUUID(), organizationId: org, name: 'Shop', providerIdentifier: 'facebook', type: 'social', token: 't' },
      select: { id: true },
    });
    const add = (state: 'ERROR' | 'QUEUE' | 'PUBLISHED', at: number, count = 1) => db.post.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        organizationId: org, integrationId, state, content: '', group: randomUUID(), publishDate: new Date(at + i),
      })),
    });
    const start = Date.parse('2027-07-01T10:00:00Z');
    await add('ERROR', start, 120);
    await add('PUBLISHED', start + DAY, 120);
    const [repository] = repositories;
    expect((await repository.posts(org)).map((post) => post.state)).toEqual(['PUBLISHED', 'ERROR']);
    expect(+(await repository.nextPlanned(org))!).toBe(start + DAY);
    expect(await repository.nextPlanned(org, new Date(start + 2 * DAY))).toBeNull();
    await add('QUEUE', start + 3 * DAY);
    expect(+(await repository.nextPlanned(org, new Date(start + 2 * DAY)))!).toBe(start + 3 * DAY);
    await db.post.deleteMany({ where: { organizationId: org } });
    await db.integration.deleteMany({ where: { organizationId: org } });
  });

  it('finds the channels one post was written for', async () => {
    const other = await signUp();
    const channel = async (organizationId: string) => (await db.integration.create({
      data: { internalId: randomUUID(), organizationId, name: 'Shop', providerIdentifier: 'facebook', type: 'social', token: 't' },
      select: { id: true },
    })).id;
    const [page, second, third, theirs] = [await channel(org), await channel(org), await channel(org), await channel(other)];
    const batchId = randomUUID();
    const publishDate = new Date('2027-07-01T10:00:00Z');
    const row = (over = {}) => ({ organizationId: org, integrationId: page, state: 'QUEUE' as const, content: '', group: randomUUID(), batchId, publishDate, ...over });
    await db.post.createMany({ data: [
      row({ group: 'alone' }), row({ integrationId: second, state: 'ERROR' }), row({ integrationId: second, state: 'ERROR' }),
      row({ integrationId: third, deletedAt: new Date() }), row({ integrationId: third, publishDate: new Date(+publishDate + DAY) }),
      row({ integrationId: third, batchId: randomUUID() }), row({ integrationId: third, batchId: null }),
      row({ organizationId: other, integrationId: theirs }),
    ] });
    expect(await repositories[0].sentTogether(org, { batchId, group: 'alone', publishDate, state: 'QUEUE' }))
      .toEqual([{ integrationId: page, state: 'QUEUE', publishDate }, { integrationId: second, state: 'ERROR', publishDate }]);
    // out somewhere: the copy that was tried again later counts too
    expect((await repositories[0].sentTogether(org, { batchId, group: 'alone', publishDate, state: 'PUBLISHED' }))
      .map(({ integrationId }) => integrationId)).toEqual([page, second, third]);
    // from before posts had a batch
    expect(await repositories[0].sentTogether(org, { batchId: null, group: 'alone', publishDate, state: 'PUBLISHED' }))
      .toEqual([{ integrationId: page, state: 'QUEUE', publishDate }]);
    for (const organizationId of [org, other]) {
      await db.post.deleteMany({ where: { organizationId } });
      await db.integration.deleteMany({ where: { organizationId } });
    }
  });

  it('writes nothing for a business that closes at the same moment', async () => {
    const model = { model: db } as never;
    for (let i = 0; i < 5; i++) {
      const id = await signUp();
      const close = async () => {
        await db.organization.update({ where: { id }, data: { deletedAt: new Date() } });
        await new ErasureRepository(model, model, model).eraseOrganisation(id);
      };
      await Promise.all([
        repositories[1].enrol(id), repositories[1].answer(id, { question: 'start', choice: null, note: 'A private note' }), close(),
      ]);
      expect(await repositories[0].enrol(id)).toBeNull();
      await repositories[0].answer(id, { question: 'leave', choice: null, note: 'A private note' });
      expect(await db.oursFirstWeek.count({ where: { organizationId: id } })).toBe(0);
      expect(await db.oursFirstWeekAnswer.count({ where: { organizationId: id } })).toBe(0);
    }
  });

  it('goes when the business is erased, and only that business’s', async () => {
    const other = await signUp();
    for (const id of [org, other]) {
      await repositories[0].enrol(id);
      await repositories[0].answer(id, { question: 'start', choice: 'other', note: 'A private note' });
    }
    const model = { model: db } as never;
    await new ErasureRepository(model, model, model).eraseOrganisation(org);
    const left = { where: { organizationId: { in: [org, other] } }, select: { organizationId: true } };
    expect(await db.oursFirstWeek.findMany(left)).toEqual([{ organizationId: other }]);
    expect(await db.oursFirstWeekAnswer.findMany(left)).toEqual([{ organizationId: other }]);
  });
});
