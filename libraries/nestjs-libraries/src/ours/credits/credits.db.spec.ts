// OURS: AI credits on a real PostgreSQL (22/12/2026): several requests at the
// same moment can't spend more than the pot, or more than the day's limit
// across every business, and each hold is settled once.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine (localhost) with this schema pushed and the Prisma client
// generated from it. Never point it at a shared or production database. It
// writes ours_credit_hold and ours_ai_usage rows for organisation ids and a
// feature name it makes up, dated now, and removes them all afterwards. Rows
// other work holds in the same minute would count in the day's limit, so
// nothing else should be using the database meanwhile.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { CreditRepository } from '@gitroom/nestjs-libraries/ours/credits/credit.repository';

const url = process.env.OURS_PLAN_TEST_DATABASE_URL;
const onThisMachine = (value?: string) => {
  try {
    return !!value && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
};

describe.skipIf(!onThisMachine(url))('AI credits on PostgreSQL', () => {
  let db: PrismaClient;
  let repo: CreditRepository;
  const orgs: string[] = [];
  const org = () => {
    orgs.push(`credit-test-${randomUUID()}`);
    return orgs.at(-1)!;
  };
  const NOW = new Date();
  const FEATURE = `credit-test-${randomUUID()}`;
  const request = (tool: string, estimateUsd = 0) => ({
    tool, credits: 5, period: 'test', estimateUsd, expiresAt: new Date(NOW.getTime() + 60_000),
  });
  const limits = (over = {}) => ({ pot: 150, dailyUsd: 1000, dayStart: new Date(NOW.getTime() - 60_000), features: [FEATURE], ...over });
  const granted = (results: any[]) => results.filter((r) => 'id' in r).length;

  beforeAll(() => {
    db = new PrismaClient({ datasources: { db: { url: url! } } });
    repo = new CreditRepository({ model: db } as never, { model: db } as never, { model: db } as never);
  });
  afterAll(async () => {
    await db.oursCreditHold.deleteMany({ where: { organizationId: { in: orgs } } });
    await db.oursAiUsage.deleteMany({ where: { feature: FEATURE } });
    await db.$disconnect();
  });

  it('runs one job of a tool at a time for a business, however many clicks arrive together', async () => {
    const id = org();
    const results = await Promise.all(Array.from({ length: 6 }, () => repo.hold(id, request('advert'), limits(), NOW)));
    expect(granted(results)).toBe(1);
    expect(await repo.used(id, 'test', NOW)).toBe(5);
  });

  it('never gives out more than the pot', async () => {
    const id = org();
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => repo.hold(id, request(`tool-${i}`), limits({ pot: 12 }), NOW)));
    expect(granted(results)).toBeLessThanOrEqual(2);
    expect(await repo.used(id, 'test', NOW)).toBeLessThanOrEqual(12);
    // alone, the last of it is refused for the right reason
    while (granted([await repo.hold(id, request(randomUUID()), limits({ pot: 12 }), NOW)]));
    expect(await repo.hold(id, request('one-more'), limits({ pot: 12 }), NOW)).toEqual({ refused: 'pot' });
  });

  it('stops every business at the day’s limit together', async () => {
    const id = org();
    await db.oursAiUsage.create({
      data: { organizationId: id, feature: FEATURE, provider: 'fal', model: 'm', inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.5 },
    });
    const already = await repo.spentUsd(limits());
    expect(already).toBeGreaterThanOrEqual(0.5);
    // room for two more tries of 0.10
    const dailyUsd = already + 0.25;
    const results = await Promise.all(Array.from({ length: 6 }, () => repo.hold(org(), request('advert', 0.1), limits({ dailyUsd }), NOW)));
    expect(granted(results)).toBeLessThanOrEqual(2);
    expect(await repo.spentUsd(limits())).toBeLessThanOrEqual(dailyUsd);
    while (granted([await repo.hold(org(), request('advert', 0.1), limits({ dailyUsd }), NOW)]));
    expect(await repo.hold(org(), request('advert', 0.1), limits({ dailyUsd }), NOW)).toEqual({ refused: 'daily' });
    // a demo costs nothing, so it carries on
    expect(granted([await repo.hold(org(), request('advert', 0), limits({ dailyUsd }), NOW)])).toBe(1);
  });

  it('lets a tool that takes no credits run side by side, stopped only by the day’s limit', async () => {
    const id = org();
    const free = { ...request('touch-up', 0.1), credits: 0 };
    const dailyUsd = (await repo.spentUsd(limits())) + 0.25;
    expect(granted([await repo.hold(id, free, limits({ pot: 0, dailyUsd }), NOW)])).toBe(1);
    expect(granted([await repo.hold(id, free, limits({ pot: 0, dailyUsd }), NOW)])).toBe(1);
    expect(await repo.hold(id, free, limits({ pot: 0, dailyUsd }), NOW)).toEqual({ refused: 'daily' });
    expect(await repo.used(id, 'test', NOW)).toBe(0);
  });

  it('settles a hold once, gives released credits back, and lets an expired one go', async () => {
    const id = org();
    const held: any = await repo.hold(id, request('advert', 0.09), limits(), NOW);
    expect(await repo.settle('someone-else', held.id, 'RELEASED')).toBeNull();
    const both = await Promise.all([repo.settle(id, held.id, 'RELEASED'), repo.settle(id, held.id, 'CONFIRMED')]);
    expect(both.filter(Boolean)).toEqual([{ tool: 'advert', estimateUsd: 0.09 }]);
    const later: any = await repo.hold(org(), request('advert'), limits(), NOW);
    const lost = orgs.at(-1)!;
    expect(later.id).toBeTruthy();
    const expired = new Date(NOW.getTime() + 61_000);
    expect(await repo.used(lost, 'test', expired)).toBe(0);
    expect(await repo.expired(lost, NOW)).toEqual([]);
    expect(await repo.expired(lost, expired)).toEqual([{ id: later.id }]);
    expect(await repo.expired(id, expired)).toEqual([]);
    expect(granted([await repo.hold(lost, request('advert'), limits(), expired)])).toBe(1);
  });
});
