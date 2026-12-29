// OURS (2026-12-28): the promises only a real PostgreSQL can show: each result
// is kept and claimed once however many containers ask, nothing is kept for a
// business no advert brought, and withdrawing, 30 days or erasing the
// business takes it all away.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine with this schema pushed (see plan.billing.db.spec.ts).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ErasureRepository } from '../erasure/erasure.repository';
import { AdResultsRepository } from './ad.results.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

describe.skipIf(!onThisMachine(url))('advert results on PostgreSQL', () => {
  // two containers, each on its own connections
  const clients: PrismaClient[] = [];
  const repositories: AdResultsRepository[] = [];
  const orgs: string[] = [];
  let db: PrismaClient;
  let org: string;

  const signUp = async () => {
    const { id } = await db.organization.create({ data: { name: 'Fictional Bikes' }, select: { id: true } });
    orgs.push(id);
    return id;
  };
  const results = (organizationId = org) => db.oursAdResult.findMany({ where: { organizationId } });

  beforeAll(async () => {
    for (let i = 0; i < 2; i++) {
      const client = new PrismaClient({ datasources: { db: { url } } });
      await client.$connect();
      clients.push(client);
      const model = { model: client } as never;
      repositories.push(new AdResultsRepository(model, model, model, model));
    }
    db = clients[0];
  });
  beforeEach(async () => {
    org = await signUp();
    await repositories[0].remember(org, 'click-1');
  });
  afterAll(async () => {
    const where = { organizationId: { in: orgs } };
    await db?.oursAdResult.deleteMany({ where });
    await db?.oursAdClick.deleteMany({ where });
    await db?.oursAutumnCustomer.deleteMany({ where });
    await db?.organization.deleteMany({ where: { id: { in: orgs } } });
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it('keeps each result once, and none for a business no advert brought', async () => {
    const other = await signUp();
    const happenedAt = new Date();
    await Promise.all(Array.from({ length: 6 }, (_, i) => repositories[i % 2].record(org, { type: 'trial_started', happenedAt })));
    await repositories[0].record(other, { type: 'trial_started', happenedAt });
    expect(await results()).toHaveLength(1);
    expect(await results(other)).toHaveLength(0);
  });

  it('is claimed by one container, and again only after its lease', async () => {
    await repositories[0].record(org, { type: 'trial_started', happenedAt: new Date() });
    const [{ id }] = await results();
    const later = new Date(Date.now() + 1000);
    const claims = await Promise.all(Array.from({ length: 6 }, (_, i) => repositories[i % 2].claim(id, later)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repositories[1].claim(id, new Date(+later + 3 * 60_000))).not.toBeNull();
    await repositories[0].sent(org, id);
    expect(await repositories[1].claim(id, new Date(+later + HOUR))).toBeNull();
  });

  it('waits until a payment has settled, and gives up after 7 days', async () => {
    const now = new Date();
    await repositories[0].record(org, { type: 'subscription_created', happenedAt: now, sendAt: new Date(+now + 3 * HOUR) });
    const due = async (at: number) => (await repositories[0].due(new Date(+now + at), 500)).some((row) => row.organizationId === org);
    expect(await due(HOUR)).toBe(false);
    expect(await due(4 * HOUR)).toBe(true);
    expect(await due(7 * DAY)).toBe(false);
  });

  it('knows who is paying', async () => {
    expect(await repositories[0].paying(org, new Date())).toBe(false);
    await db.oursAutumnCustomer.create({ data: { organizationId: org, status: 'active' } });
    expect(await repositories[0].paying(org, new Date())).toBe(true);
    await db.oursAutumnCustomer.update({ where: { organizationId: org }, data: { status: 'past_due' } });
    expect(await repositories[0].paying(org, new Date())).toBe(false);
    // cancelled after a failed payment, or a refund on its way
    await db.oursAutumnCustomer.update({ where: { organizationId: org }, data: { status: 'canceling', refundAskedAt: new Date() } });
    expect(await repositories[0].paying(org, new Date())).toBe(false);
  });

  it('reports the plan they kept, not the one they were refunded', async () => {
    const type = 'subscription_created' as const;
    const [first, second] = [new Date(Date.now() - 2 * HOUR), new Date(Date.now() - HOUR)];
    await repositories[0].record(org, { type, happenedAt: first, amount: 2900, planSince: first });
    await db.oursAutumnCustomer.create({ data: { organizationId: org, status: 'active', planStartedAt: second } });
    expect(await repositories[0].paying(org, first)).toBe(false);
    expect(await repositories[0].paying(org, second)).toBe(true);
    for (let i = 0; i < 2; i++) await repositories[0].record(org, { type, happenedAt: second, amount: 5900, planSince: second });
    expect(await results()).toMatchObject([{ amount: 5900 }]);
  });

  it('forgets a business that withdraws, and records nothing after', async () => {
    await repositories[0].record(org, { type: 'trial_started', happenedAt: new Date() });
    await repositories[0].forget(org);
    await repositories[0].record(org, { type: 'subscription_created', happenedAt: new Date() });
    expect(await results()).toHaveLength(0);
    expect(await repositories[0].clickId(org)).toBeNull();
  });

  it('forgets everything after 30 days, and for a business that is erased', async () => {
    const erased = await signUp();
    for (const id of [org, erased]) {
      await repositories[0].remember(id, 'click-2');
      await repositories[0].record(id, { type: 'trial_started', happenedAt: new Date() });
    }
    await repositories[0].forgetOld();
    expect(await results()).toHaveLength(1);
    await db.oursAdClick.update({ where: { organizationId: org }, data: { createdAt: new Date(Date.now() - 30 * DAY) } });
    // too old to send with, even before the sweep gets to it
    expect(await repositories[0].clickId(org)).toBeNull();
    await repositories[0].record(org, { type: 'checkout_started', happenedAt: new Date() });
    await repositories[0].forgetOld();
    expect(await results()).toHaveLength(0);
    expect(await repositories[0].clickId(org)).toBeNull();

    const model = { model: db } as never;
    const erasure = new ErasureRepository(model, model, model);
    await db.organization.update({ where: { id: erased }, data: { deletedAt: new Date() } });
    await erasure.eraseOrganisation(erased);
    expect(await results(erased)).toHaveLength(0);
    expect(await repositories[0].clickId(erased)).toBeNull();
    // nothing new once it is deleted
    await repositories[0].remember(erased, 'click-3');
    expect(await repositories[0].clickId(erased)).toBeNull();
  });
});
