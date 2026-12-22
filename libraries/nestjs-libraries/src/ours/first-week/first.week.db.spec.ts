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
    expect(await repository.enrol(await signUp(null))).toBeNull();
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
    const yes = { reminders: true, remindersUserId: 'owner-1', remindersAt: new Date() };
    await repositories[0].update(org, yes);
    expect((await race((repository) => repository.claimReminder(org, 'owner-1', 0, 1))).filter(Boolean)).toHaveLength(1);
    expect(await row()).toMatchObject({ remindersSent: 1, lastReminderAt: expect.any(Date) });
    expect(await repositories[0].claimReminder(org, 'owner-2', 1, 2)).toBe(false);
    for (const change of ['remindersStoppedAt', 'dismissedAt', 'publishedAt', 'leftAt']) {
      await repositories[0].update(org, { [change]: new Date() });
      expect(await repositories[1].claimReminder(org, 'owner-1', 1, 2)).toBe(false);
      await repositories[0].update(org, { [change]: null });
    }
    expect(await repositories[1].claimReminder(org, 'owner-1', 1, 2)).toBe(true);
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
