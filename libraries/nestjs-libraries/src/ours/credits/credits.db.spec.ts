// OURS: AI credits on a real PostgreSQL (22/12/2026): several requests at the
// same moment can't spend more than the pot, or more than the day's limit
// across every business, and each hold is settled once.
//
// Skipped unless OURS_PLAN_TEST_DATABASE_URL names a throwaway database on
// this machine (localhost) with this schema pushed and the Prisma client
// generated from it. Never point it at a shared or production database. It
// writes ours_credit_hold, ours_credit_purchase, ours_credit_account and ours_ai_usage
// rows for organisation ids and a feature name it makes up, dated now, and removes
// them all afterwards. Rows
// other work holds in the same minute would count in the day's limit, so
// nothing else should be using the database meanwhile.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { CreditRepository } from '@gitroom/nestjs-libraries/ours/credits/credit.repository';
import { ErasureRepository } from '@gitroom/nestjs-libraries/ours/erasure/erasure.repository';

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
    for (const table of [db.oursCreditHold, db.oursCreditPurchase, db.oursCreditAccount] as { deleteMany(args: object): Promise<unknown> }[]) {
      await table.deleteMany({ where: { organizationId: { in: orgs } } });
    }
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

  // OURS (2026-12-27): bought credits
  const buy = (id: string, over: Partial<{ credits: number; minor: number; paidAt: Date }> = {}) => {
    const invoiceId = `in_test_${randomUUID()}`;
    return repo.addPurchase(id, { credits: 100, minor: 100, currency: 'gbp', refundedMinor: 0, paidAt: NOW, ...over, invoiceId }).then(() => invoiceId);
  };
  const charge = (id: string, reference: string, credits: number, isolationLevel?: 'RepeatableRead') =>
    db.$transaction((tx) => repo.charge(tx, id, { tool: 'post', reference, credits }, NOW), { isolationLevel });

  it('spends what the plan includes first, then bought credits, and stops at nothing', async () => {
    const id = org();
    await buy(id);
    const take = (credits: number) => repo.hold(id, { ...request(randomUUID()), credits }, limits({ pot: 30 }), NOW);
    const first: any = await take(20);
    expect(first.id).toBeTruthy();
    const across: any = await take(20);
    expect(await db.oursCreditHold.findUnique({ where: { id: across.id }, select: { credits: true, bought: true } })).toEqual({ credits: 20, bought: 10 });
    expect([await repo.used(id, 'test', NOW), await repo.bought(id, NOW)]).toEqual([30, 90]);
    // a new month includes its own again, and the bought ones carry over
    expect(await repo.used(id, 'next', NOW)).toBe(0);
    expect(await take(91)).toEqual({ refused: 'pot' });
    // a job that failed gives back both kinds
    await repo.settle(id, across.id, 'RELEASED');
    expect([await repo.used(id, 'test', NOW), await repo.bought(id, NOW)]).toEqual([20, 100]);
  });

  it('charges a piece of scheduled work once, moves only the difference, and gives it back once', async () => {
    const id = org();
    await buy(id);
    for (const credits of [4, 4, 45, 4]) expect(await charge(id, 'post-1', credits)).toBe(true);
    expect(await repo.bought(id, NOW)).toBe(96);
    expect(await repo.taken(id, 'post', ['post-1', 'post-2'])).toEqual([{ reference: 'post-1', credits: 4 }]);
    // it never counts against what the plan includes
    expect(await repo.used(id, 'bought', NOW)).toBe(0);
    expect(await charge(id, 'post-1', 0)).toBe(true);
    expect([await repo.bought(id, NOW), (await repo.taken(id, 'post', ['post-1'])).length]).toEqual([100, 0]);
    // scheduled again, then it fails to go out
    await charge(id, 'post-1', 45);
    expect((await repo.giveBack('someone-else', 'post', 'post-1')).count).toBe(0);
    expect((await repo.giveBack(id, 'post', 'post-1')).count).toBe(1);
    expect((await repo.giveBack(id, 'post', 'post-1')).count).toBe(0);
    expect(await repo.bought(id, NOW)).toBe(100);
    // nothing to pay, and nothing on record
    expect(await charge(id, 'post-3', 0)).toBe(true);
    expect(await charge(org(), 'post-1', 4)).toBe(false);
  });

  it('takes nothing when the post it is for isn’t saved', async () => {
    const id = org();
    await buy(id);
    await expect(db.$transaction(async (tx) => {
      await repo.charge(tx, id, { tool: 'post', reference: 'post-1', credits: 45 }, NOW);
      throw new Error('not saved');
    })).rejects.toThrow('not saved');
    expect(await repo.bought(id, NOW)).toBe(100);
  });

  // the calendar saves in RepeatableRead (plans/calendar.repository.ts), where
  // the later one fails and is saved again
  it.each([undefined, 'RepeatableRead'] as const)('never spends the last credits twice, however many posts are saved together (%s)', async (isolation) => {
    const id = org();
    await buy(id, { credits: 100 });
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => charge(id, `post-${i}`, 45, isolation)));
    const saved = results.filter((r) => r.status === 'fulfilled' && r.value).length;
    expect(saved).toBeGreaterThan(0);
    expect(saved).toBeLessThanOrEqual(2);
    expect(await repo.bought(id, NOW)).toBe(100 - 45 * saved);
    for (const r of results) if (r.status === 'rejected') expect(r.reason.code).toBe('P2034');
    if (!isolation) expect(saved).toBe(2);
  });

  it('never lets a job and a post have the same credits', async () => {
    const id = org();
    await buy(id, { credits: 60 });
    const [job, post] = await Promise.all([
      repo.hold(id, { ...request('advert'), credits: 40 }, limits({ pot: 0 }), NOW), charge(id, 'post-1', 40),
    ]);
    expect(granted([job]) + Number(post)).toBe(1);
    expect(await repo.bought(id, NOW)).toBe(20);
  });

  it('adds a payment once, whoever finds it, and takes off what goes back', async () => {
    const id = org();
    const payment = { credits: 1000, minor: 1000, currency: 'gbp', invoiceId: `in_test_${randomUUID()}`, refundedMinor: 0, paidAt: NOW };
    const added = await Promise.all(Array.from({ length: 5 }, () => repo.addPurchase(id, payment)));
    expect(added.filter(Boolean).length).toBe(1);
    expect(await repo.bought(id, NOW)).toBe(1000);
    await repo.setRefunded('someone-else', payment.invoiceId, 1000);
    await repo.setRefunded(id, payment.invoiceId, 333);
    await repo.setRefunded(id, payment.invoiceId, 100);
    expect(await repo.bought(id, NOW)).toBe(667);
    await repo.setDisputed(id, payment.invoiceId, 667);
    await charge(org(), 'x', 0);
    expect(await repo.bought(id, NOW)).toBe(0);
    await repo.setDisputed(id, payment.invoiceId, 0);
    expect(await repo.bought(id, NOW)).toBe(667);
    expect(await repo.spentMinor(id, NOW)).toBe(667);
    expect(await repo.spentMinor(id, new Date(NOW.getTime() + 1))).toBe(0);
  });

  it('says what is left of each payment, oldest spent first', async () => {
    const id = org();
    // 12p of VAT on top still refunds in proportion
    const newer = await buy(id, { credits: 100, minor: 120 });
    await buy(id, { credits: 100, minor: 100, paidAt: new Date(NOW.getTime() - 60_000) });
    await charge(id, 'post-1', 130);
    expect(await repo.unused(id, NOW)).toEqual([{ invoiceId: newer, currency: 'gbp', credits: 70, minor: 84 }]);
    await charge(id, 'post-1', 0);
    expect((await repo.unused(id, NOW)).map((p) => p.minor)).toEqual([100, 120]);
  });

  it('is told the same by the refund script', async () => {
    const id = org();
    await buy(id, { credits: 100, minor: 120 });
    const older = await buy(id, { credits: 100, minor: 100, paidAt: new Date(NOW.getTime() - 60_000) });
    await repo.setRefunded(id, older, 30);
    await charge(id, 'post-1', 45);
    const table = execFileSync('node', ['ours/scripts/credit-refunds.mjs', '--org', id], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
    const left = await repo.unused(id, NOW);
    expect(left.map((p) => [p.credits, p.minor])).toEqual([[25, 25], [100, 120]]);
    for (const { invoiceId, credits, minor } of left) {
      expect(table.split('\n').find((line) => line.includes(invoiceId))).toMatch(new RegExp(` ${credits} .*'${(minor / 100).toFixed(2)} GBP'`));
    }
  });

  it('never goes below nothing when a job says it worked after its time ran out', async () => {
    const id = org();
    await buy(id);
    const late: any = await repo.hold(id, { ...request('advert'), credits: 60 }, limits({ pot: 0 }), NOW);
    const after = new Date(NOW.getTime() + 61_000);
    // its credits came back, and most of them were spent on something else
    expect(await db.$transaction((tx) => repo.charge(tx, id, { tool: 'post', reference: 'post-1', credits: 90 }, after))).toBe(true);
    expect(await repo.settle(id, late.id, 'CONFIRMED', after)).toMatchObject({ tool: 'advert' });
    expect(await db.oursCreditHold.findUnique({ where: { id: late.id }, select: { credits: true, bought: true } })).toEqual({ credits: 10, bought: 10 });
    expect(await repo.bought(id, after)).toBe(0);
    expect(await repo.settle(id, late.id, 'CONFIRMED', after)).toBeNull();
  });

  it('keeps the book right when a post is changed and deleted at the same moment', async () => {
    const id = org();
    await buy(id);
    await charge(id, 'post-1', 4);
    await Promise.all([charge(id, 'post-1', 45), repo.giveBack(id, 'post', 'post-1')]);
    const [paid] = await repo.taken(id, 'post', ['post-1']);
    expect(await repo.bought(id, NOW)).toBe(100 - (paid?.credits ?? 0));
    expect([undefined, 45]).toContain(paid?.credits);
  });

  it('keeps the monthly limit, and hands each payment to look for to one container', async () => {
    const id = org();
    expect(await repo.account(id)).toBeNull();
    await repo.setCap(id, 2000);
    const due = new Date(NOW.getTime() - 60_000);
    await repo.startBuying(id, due, due);
    expect(await repo.account(id)).toMatchObject({ monthlyCapMinor: 2000, buyingAt: due });
    expect((await repo.dueChecks(NOW, 100)).map((row) => row.organizationId)).toContain(id);
    const claims = await Promise.all([1, 2, 3].map(() => repo.claimCheck(id, due, NOW)));
    expect(claims.filter(Boolean).length).toBe(1);
    // they have gone to buy again since
    await repo.lookNext(id, new Date(due.getTime() - 1), new Date(NOW.getTime() + 60_000));
    expect((await repo.dueChecks(NOW, 100)).map((row) => row.organizationId)).toContain(id);
    await repo.lookNext(id, due, new Date(NOW.getTime() + 60_000));
    expect((await repo.dueChecks(NOW, 100)).map((row) => row.organizationId)).not.toContain(id);
  });

  it('keeps what a closed business bought, or may just have paid for, and looks once more', async () => {
    const erasure = new ErasureRepository({ model: db } as never, { model: db } as never, { model: db } as never);
    const [bought, buying, never] = [org(), org(), org()];
    await buy(bought);
    await repo.setCap(bought, 2000);
    await charge(bought, 'post-1', 4);
    await repo.hold(bought, request('advert'), limits(), NOW);
    await repo.startBuying(buying, NOW, new Date(NOW.getTime() + 60_000));
    await repo.setCap(never, 2000);
    for (const id of [bought, buying, never]) await erasure.eraseOrganisation(id);
    expect((await db.oursCreditHold.findMany({ where: { organizationId: bought }, select: { credits: true } }))).toEqual([{ credits: 4 }]);
    expect((await repo.unused(bought, NOW)).map((p) => p.credits)).toEqual([96]);
    const due = (await repo.dueChecks(new Date(), 100)).map((row) => row.organizationId);
    expect([bought, buying, never].map((id) => due.includes(id))).toEqual([true, true, false]);
    expect(await repo.account(never)).toBeNull();
  });
});
