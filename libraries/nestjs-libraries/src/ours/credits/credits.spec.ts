// OURS: AI credits (22/12/2026): the pot, the daily limit across every
// business, holds that are confirmed or released once, and credits that
// scheduled work is charged. The balance itself, and the limits under real
// concurrency, are in credits.db.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import { CreditService } from '@gitroom/nestjs-libraries/ours/credits/credit.service';
import { CREDIT_TOOLS, creditSalesOpen, creditsOn, creditUses, dailyLimitUsd, HOLD_EXPIRES_MS, includedCredits } from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { SCHEDULER_PLANS } from '@gitroom/nestjs-libraries/ours/plans/scheduler.plans';
import { EDIT_STALE_AFTER_MS } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

const NOW = new Date('2026-12-22T00:30:00Z');

const SELLING = {
  OURS_BILLING_MODE: 'autumn', OURS_CREDIT_SALES: 'true',
  OURS_PHOTO_EDITS: 'true', OURS_PHOTO_WORDS: 'true', OURS_PHOTO_ADVERTS: 'true',
};
const sell = () => Object.entries(SELLING).forEach(([name, value]) => vi.stubEnv(name, value));

describe('AI credit settings', () => {
  it('gives no credits and allows no spending until amounts are set', () => {
    for (const env of [{}, { OURS_AI_CREDITS: '150', OURS_CREDIT_SALES: 'yes', OURS_AI_TOOLS_DAILY_USD: '-5' }, { OURS_AI_CREDITS: 'false', OURS_AI_TOOLS_DAILY_USD: '' }]) {
      expect([includedCredits('scheduler_ultimate', env), creditSalesOpen(env), dailyLimitUsd(env)]).toEqual([0, false, 0]);
    }
    expect(dailyLimitUsd({ OURS_AI_TOOLS_DAILY_USD: '2.50' })).toBe(2.5);
  });

  // Agreed with Calvin, 25/12/2026
  it('includes the agreed amount with each plan', () => {
    const env = { OURS_AI_CREDITS: 'true' };
    expect(['trial', ...SCHEDULER_PLANS.map((p) => p.key)].map((key) => includedCredits(key, env))).toEqual([100, 600, 1200, 2000, 4500]);
    expect(includedCredits('starter', env)).toBe(600);
  });

  it('lists what credits buy only for tools that are on', () => {
    expect(creditUses({})).toEqual([]);
    expect(creditUses({ OURS_PHOTO_EDITS: 'true', OURS_PHOTO_WORDS: 'true', OURS_PHOTO_ADVERTS: 'true' }).map((use) => use.credits)).toEqual([5, 20, 20]);
  });

  it('sells credits only through Autumn, and never with nothing to spend them on', () => {
    expect(creditSalesOpen(SELLING)).toBe(true);
    for (const off of [{ OURS_BILLING_MODE: 'stripe' }, { OURS_TRIAL_ONLY: 'true' }, { OURS_PHOTO_ADVERTS: '' }, { OURS_CREDIT_SALES: 'paused' }]) {
      expect(creditSalesOpen({ ...SELLING, ...off })).toBe(false);
      // what was bought can still be seen and used
      expect(creditsOn({ ...SELLING, ...off })).toBe(true);
    }
    expect(creditsOn({ ...SELLING, OURS_CREDIT_SALES: '' })).toBe(false);
  });

  it('holds credits for longer than the slowest job may take', () => {
    expect(HOLD_EXPIRES_MS).toBeGreaterThan(EDIT_STALE_AFTER_MS);
  });
});

const PAID = { plan: 'starter', startedAt: new Date('2026-12-10T09:00:00Z'), trialEndsAt: null };
const makeService = (row: Record<string, unknown> = PAID, aiSpendUsd = 8, status = 'active') => {
  const repo = {
    bought: vi.fn(async () => 0),
    charge: vi.fn(async () => true),
    giveBack: vi.fn(async () => ({ count: 1 })),
    taken: vi.fn(async () => [{ reference: 'post-1', credits: 45 }]),
    used: vi.fn(async () => 20),
    spentUsd: vi.fn(async () => 0),
    hold: vi.fn(async (): Promise<any> => ({ id: 'hold-1' })),
    settle: vi.fn(async (): Promise<any> => ({ tool: 'photo-advert', estimateUsd: 0.09 })),
    expired: vi.fn(async () => [{ id: 'hold-1' }, { id: 'hold-2' }]),
  };
  const plans = {
    current: vi.fn(async (): Promise<any> => ({ row, status, plan: { key: row.plan, limits: { aiSpendUsd } } })),
    assertCanUseCredits: vi.fn(async () => undefined),
  };
  const usage = { logDataCall: vi.fn(async () => null) };
  return { service: new CreditService(repo as never, plans as never, usage as never), repo, plans, usage };
};

const refusal = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e) => (e instanceof HttpException ? [e.getStatus(), e.message] : e)
  );

describe('CreditService', () => {
  beforeEach(() => {
    // whatever a local .env switches on (Prisma's client reads it)
    for (const name of [...Object.keys(SELLING), 'OURS_TRIAL_ONLY']) vi.stubEnv(name, '');
    process.env.OURS_AI_CREDITS = 'true';
    process.env.OURS_AI_TOOLS_DAILY_USD = '5';
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete process.env.OURS_AI_CREDITS;
    delete process.env.OURS_AI_TOOLS_DAILY_USD;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shows what is left and when it resets, never below nothing', async () => {
    const { service, repo } = makeService();
    expect(await service.balance('org-1', NOW)).toEqual({ used: 20, limit: 600, resetsOn: '2027-01-10', bought: 0, left: 580, onSale: false });
    expect(repo.used).toHaveBeenCalledWith('org-1', expect.any(String), NOW);
    repo.used.mockResolvedValue(655);
    repo.bought.mockResolvedValue(70);
    expect(await service.balance('org-1', NOW)).toMatchObject({ used: 600, bought: 70, left: 70 });
    // money for credits already spent went back
    repo.bought.mockResolvedValue(-30);
    expect(await service.balance('org-1', NOW)).toMatchObject({ bought: 0, left: 0 });
  });

  it('counts a plan billed by Autumn from the day it is paid for, also by the year, and its trial as one amount', async () => {
    const autumn = (row: Record<string, unknown>, status = 'active') => {
      const made = makeService({ plan: 'scheduler_team', startedAt: new Date('2026-11-03T09:00:00Z'), trialEndsAt: null, billedBy: {}, ...row }, 0, status);
      return made.service.balance('org-1', NOW).then((balance) => [balance.limit, balance.resetsOn, (made.repo.used.mock.calls[0] as unknown[])?.[1]]);
    };
    expect(await autumn({ billedBy: { paidFor: { until: new Date('2027-01-17T10:00:00Z'), interval: 'month' } } })).toEqual([1200, '2027-01-17', 'month-2027-01']);
    // moved to paying for the year this month: that starts a new lot
    expect(await autumn({ billedBy: { paidFor: { until: new Date('2027-06-05T10:00:00Z'), interval: 'year' } } })).toEqual([1200, '2027-01-05', 'year-2027-01']);
    expect(await autumn({}, 'trial')).toEqual([100, null, 'trial']);
    // nothing is included once it has ended, and what was bought stays on record
    expect(await autumn({}, 'ended')).toEqual([0, null, undefined]);
  });

  it('has one amount for each month paid for, also when that is on the 31st', async () => {
    const month = async (paidUntil: string, now: string) => {
      const { service, repo } = makeService({ plan: 'scheduler_standard', startedAt: NOW, trialEndsAt: null, billedBy: { paidFor: { until: new Date(paidUntil), interval: 'month' } } });
      const { resetsOn } = await service.balance('org-1', new Date(now));
      return [(repo.used.mock.calls[0] as unknown[])[1], resetsOn];
    };
    // paid on 31 January until 28 February, then until 31 March
    expect(await month('2027-02-28T10:00:00Z', '2027-01-31T10:00:01Z')).toEqual(['month-2027-02', '2027-02-28']);
    expect(await month('2027-02-28T10:00:00Z', '2027-02-28T09:59:59Z')).toEqual(['month-2027-02', '2027-02-28']);
    expect(await month('2027-03-31T10:00:00Z', '2027-02-28T10:00:01Z')).toEqual(['month-2027-03', '2027-03-31']);
    // the renewal hasn't been read yet: the same month as once it has
    expect((await month('2027-02-28T10:00:00Z', '2027-02-28T10:00:00Z'))[0]).toBe('month-2027-03');
    expect((await month('2027-01-31T10:00:00Z', '2027-01-31T10:00:01Z'))[0]).toBe('month-2027-02');
    // a year paid for on 31 August
    expect(await month('2027-08-31T10:00:00Z', '2026-08-31T10:00:01Z')).toEqual(['month-2026-09', '2026-09-30']);
    expect(await month('2027-08-31T10:00:00Z', '2027-02-28T10:00:00Z')).toEqual(['month-2027-03', '2027-03-31']);
  });

  it('has nothing to spend until credits are switched on, and only bought ones while just those are', async () => {
    delete process.env.OURS_AI_CREDITS;
    const none = makeService({ ...PAID, plan: 'scheduler_standard', billedBy: {} });
    expect(await none.service.balance('org-1', NOW)).toEqual({ used: 0, limit: 0, resetsOn: null, bought: 0, left: 0, onSale: false });
    expect(await refusal(none.service.hold('org-1', 'photo-advert', 20, 0.09, NOW))).toEqual([403, 'Credits aren’t available on your plan yet.']);
    expect(none.repo.hold).not.toHaveBeenCalled();
    sell();
    none.repo.bought.mockResolvedValue(500);
    expect(await none.service.balance('org-1', NOW)).toEqual({ used: 0, limit: 0, resetsOn: null, bought: 500, left: 500, onSale: true });
    expect(await none.service.hold('org-1', 'photo-advert', 20, 0.09, NOW)).toBe('hold-1');
    expect((none.repo.hold.mock.calls[0] as any[])[2].pot).toBe(0);
    none.repo.hold.mockResolvedValueOnce({ refused: 'pot' });
    expect(await refusal(none.service.hold('org-1', 'photo-advert', 20, 0.09, NOW))).toEqual([
      403, 'You don’t have enough credits left. You can buy more on Plan and usage.',
    ]);
  });

  it('holds the tool’s credits against the pot and today’s limit, counted from midnight in London', async () => {
    const { service, repo, plans } = makeService();
    expect(await service.hold('org-1', 'photo-advert', 20, 0.09, NOW)).toBe('hold-1');
    expect(plans.assertCanUseCredits).toHaveBeenCalledWith('org-1', 'Credits aren’t available on your plan yet.', NOW);
    const [org, request, limits, now] = repo.hold.mock.calls[0] as any[];
    expect([org, now]).toEqual(['org-1', NOW]);
    expect(request).toEqual({
      tool: 'photo-advert', credits: 20, period: expect.any(String), estimateUsd: 0.09,
      expiresAt: new Date(NOW.getTime() + HOLD_EXPIRES_MS),
    });
    expect(limits).toMatchObject({ pot: 600, dailyUsd: 5, dayStart: new Date('2026-12-22T00:00:00Z') });
    // summer time: midnight in London is 23:00 UTC the day before
    await service.hold('org-1', 'photo-advert', 20, 0.09, new Date('2027-07-01T12:00:00Z'));
    expect((repo.hold.mock.calls[1] as any[])[2].dayStart).toEqual(new Date('2027-06-30T23:00:00Z'));
    expect(limits.features).toEqual(expect.arrayContaining([...CREDIT_TOOLS]));
    // a slower tool says so
    await service.hold('org-1', 'photo-advert', 500, 2, NOW, 60 * 60_000);
    expect((repo.hold.mock.calls[2] as any[])[1].expiresAt).toEqual(new Date('2026-12-22T01:30:00Z'));
  });

  it('charges scheduled work in the transaction it is saved in, and says what is missing', async () => {
    const { service, repo } = makeService();
    const tx = {} as never;
    const work = { tool: 'post', reference: 'post-1', credits: 45 };
    await service.charge(tx, 'org-1', work, NOW);
    expect(repo.charge).toHaveBeenCalledWith(tx, 'org-1', work, NOW);
    repo.charge.mockResolvedValue(false);
    repo.bought.mockResolvedValue(12);
    expect(await refusal(service.charge(tx, 'org-1', work, NOW))).toEqual([403, 'This needs 45 credits and you have 12 left to spend on it.']);
    sell();
    expect(await refusal(service.charge(tx, 'org-1', work, NOW))).toEqual([
      403, 'This needs 45 credits and you have 12 left to spend on it. You can buy more on Plan and usage.',
    ]);
    repo.charge.mockClear();
    for (const credits of [-1, 4.5, NaN]) await expect(service.charge(tx, 'org-1', { ...work, credits }, NOW)).rejects.toThrow('Not a number of credits');
    expect(repo.charge).not.toHaveBeenCalled();
  });

  it('gives scheduled work its credits back without ever throwing, and says what each piece has paid', async () => {
    const { service, repo } = makeService();
    await service.giveBack('org-1', 'post', 'post-1');
    expect(repo.giveBack).toHaveBeenCalledWith('org-1', 'post', 'post-1');
    repo.giveBack.mockRejectedValue(new Error('db down'));
    await service.giveBack('org-1', 'post', 'post-1');
    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.stringContaining('db down'));
    expect(await service.taken('org-1', 'post', ['post-1', 'post-2'])).toEqual(new Map([['post-1', 45]]));
    repo.taken.mockClear();
    expect(await service.taken('org-1', 'post', [])).toEqual(new Map());
    expect(repo.taken).not.toHaveBeenCalled();
  });

  it('refuses in plain words, and an unusable plan or one over its fair-use limit before anything else', async () => {
    const { service, repo, plans } = makeService();
    const words = async (refused: string) => {
      repo.hold.mockResolvedValueOnce({ refused });
      return refusal(service.hold('org-1', 'photo-advert', 20, 0.09, NOW));
    };
    expect(await words('pot')).toEqual([403, 'You don’t have enough credits left. You get more on 10/01/2027.']);
    expect(await words('running')).toEqual([409, expect.stringContaining('still working on your last one')]);
    expect(await words('daily')).toEqual([503, expect.stringContaining('Your posts aren’t affected.')]);
    expect(await words('busy')).toEqual([503, expect.stringContaining('try again')]);
    repo.hold.mockClear();
    plans.assertCanUseCredits.mockRejectedValueOnce(new HttpException('Your plan has ended.', 403));
    expect(await refusal(service.hold('org-1', 'photo-advert', 20, 0.09, NOW))).toEqual([403, 'Your plan has ended.']);
    expect(repo.hold).not.toHaveBeenCalled();
    const trial = makeService({ plan: 'trial', startedAt: NOW, trialEndsAt: new Date('2027-01-05T00:00:00Z') });
    trial.repo.hold.mockResolvedValueOnce({ refused: 'pot' });
    expect(await refusal(trial.service.hold('org-1', 'photo-advert', 20, 0.09, NOW))).toEqual([
      403,
      'You don’t have enough credits left in your free trial.',
    ]);
    // a trial can't buy any, nor be told to
    sell();
    vi.stubEnv('OURS_AI_CREDITS', '');
    const none = makeService({ plan: 'scheduler_standard', startedAt: NOW, trialEndsAt: NOW, billedBy: {} }, 0, 'trial');
    expect((await none.service.balance('org-1', NOW)).onSale).toBe(false);
    none.repo.hold.mockResolvedValueOnce({ refused: 'pot' });
    expect(await refusal(none.service.hold('org-1', 'photo-advert', 20, 0.09, NOW))).toEqual([403, 'Your free trial doesn’t include credits.']);
  });

  it('confirms and releases, never throwing at a job that has already ended', async () => {
    const { service, repo } = makeService();
    await service.confirm('org-1', 'hold-1');
    await service.release('org-1', 'hold-1');
    expect(repo.settle.mock.calls).toEqual([['org-1', 'hold-1', 'CONFIRMED'], ['org-1', 'hold-1', 'RELEASED']]);
    repo.settle.mockRejectedValue(new Error('db down'));
    await service.confirm('org-1', 'hold-1');
    await service.release('org-1', 'hold-1');
    // a look that takes no credits has no hold
    repo.settle.mockClear();
    await service.confirm('org-1', null);
    await service.release('org-1', null);
    expect(repo.settle).not.toHaveBeenCalled();
  });

  it('logs what a lost job may have cost us, once, and nothing for a demo', async () => {
    const { service, repo, usage } = makeService();
    await service.releaseLost('org-1', 'hold-1');
    expect(usage.logDataCall).toHaveBeenCalledWith('org-1', 'photo-advert', { provider: 'unknown', endpoint: 'cost-unknown', costUsd: 0.09 });
    repo.settle.mockResolvedValueOnce(null);
    await service.releaseLost('org-1', 'hold-1');
    repo.settle.mockResolvedValueOnce({ tool: 'photo-advert', estimateUsd: 0 });
    await service.releaseLost('org-1', 'hold-1');
    expect(usage.logDataCall).toHaveBeenCalledTimes(1);
  });

  it('settles lost jobs whose photo has been deleted', async () => {
    const { service, repo, usage } = makeService();
    await service.releaseExpired('org-1', NOW);
    expect(repo.expired).toHaveBeenCalledWith('org-1', NOW);
    expect(repo.settle.mock.calls).toEqual([['org-1', 'hold-1', 'RELEASED'], ['org-1', 'hold-2', 'RELEASED']]);
    expect(usage.logDataCall).toHaveBeenCalledTimes(2);
  });

  it('counts a tool that takes no credits towards the daily limit, whatever the plan or the pot', async () => {
    delete process.env.OURS_AI_CREDITS;
    const { service, repo, plans } = makeService(PAID, 0);
    expect(await service.holdCost('org-1', 'photo-edit', 0.09, NOW)).toBe('hold-1');
    expect(plans.assertCanUseCredits).not.toHaveBeenCalled();
    const [, request, limits] = repo.hold.mock.calls[0] as any[];
    expect(request).toMatchObject({ tool: 'photo-edit', credits: 0, estimateUsd: 0.09, period: '2026-12-22' });
    expect(limits).toMatchObject({ dailyUsd: 5, dayStart: new Date('2026-12-22T00:00:00Z') });
    repo.hold.mockResolvedValueOnce({ refused: 'daily' });
    expect((await refusal(service.holdCost('org-1', 'photo-edit', 0.09, NOW)))?.[0]).toBe(503);
  });

  it('doesn’t promise tomorrow when no daily limit has been set', async () => {
    delete process.env.OURS_AI_TOOLS_DAILY_USD;
    const { service, repo } = makeService();
    repo.hold.mockResolvedValueOnce({ refused: 'daily' });
    const [status, message] = (await refusal(service.holdCost('org-1', 'photo-edit', 0.09, NOW))) as [number, string];
    expect(status).toBe(503);
    expect(message).not.toContain('tomorrow');
    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.stringContaining('OURS_AI_TOOLS_DAILY_USD'));
  });
});
