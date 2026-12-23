// OURS: AI credits (22/12/2026): the pot, the daily limit across every
// business, and holds that are confirmed or released once. The two limits
// under real concurrency are in credits.db.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, Logger } from '@nestjs/common';
import { CreditService } from '@gitroom/nestjs-libraries/ours/credits/credit.service';
import { CREDIT_TOOLS, dailyLimitUsd, HOLD_EXPIRES_MS, monthlyCredits } from '@gitroom/nestjs-libraries/ours/credits/credit.config';
import { EDIT_STALE_AFTER_MS } from '@gitroom/nestjs-libraries/ours/photos/photo.config';

const NOW = new Date('2026-12-22T00:30:00Z');

describe('AI credit settings', () => {
  it('gives no credits and allows no spending until amounts are set', () => {
    for (const env of [{}, { OURS_AI_CREDITS: 'lots', OURS_AI_TOOLS_DAILY_USD: '-5' }, { OURS_AI_CREDITS: 'Infinity', OURS_AI_TOOLS_DAILY_USD: '' }]) {
      expect([monthlyCredits(env), dailyLimitUsd(env)]).toEqual([0, 0]);
    }
    expect(monthlyCredits({ OURS_AI_CREDITS: ' 150 ' })).toBe(150);
    expect(dailyLimitUsd({ OURS_AI_TOOLS_DAILY_USD: '2.50' })).toBe(2.5);
  });

  it('holds credits for longer than the slowest job may take', () => {
    expect(HOLD_EXPIRES_MS).toBeGreaterThan(EDIT_STALE_AFTER_MS);
  });
});

const PAID = { plan: 'starter', startedAt: new Date('2026-12-10T09:00:00Z'), trialEndsAt: null };
const makeService = (row: Record<string, unknown> = PAID, aiSpendUsd = 8) => {
  const repo = {
    used: vi.fn(async () => 20),
    spentUsd: vi.fn(async () => 0),
    hold: vi.fn(async (): Promise<any> => ({ id: 'hold-1' })),
    settle: vi.fn(async (): Promise<any> => ({ tool: 'photo-advert', estimateUsd: 0.09 })),
    expired: vi.fn(async () => [{ id: 'hold-1' }, { id: 'hold-2' }]),
  };
  const plans = {
    current: vi.fn(async (): Promise<any> => ({ row, plan: { limits: { aiSpendUsd } } })),
    assertCanSpend: vi.fn(async () => undefined),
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
    process.env.OURS_AI_CREDITS = '150';
    process.env.OURS_AI_TOOLS_DAILY_USD = '5';
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    delete process.env.OURS_AI_CREDITS;
    delete process.env.OURS_AI_TOOLS_DAILY_USD;
    vi.restoreAllMocks();
  });

  it('shows what is left and when it resets, never below nothing', async () => {
    const { service, repo } = makeService();
    expect(await service.balance('org-1', NOW)).toEqual({ used: 20, limit: 150, resetsOn: '2027-01-10' });
    expect(repo.used).toHaveBeenCalledWith('org-1', expect.any(String), NOW);
    repo.used.mockResolvedValue(155);
    expect((await service.balance('org-1', NOW)).used).toBe(150);
  });

  it('has nothing to spend without a pot, on a scheduling-only plan, or on a workspace Autumn bills until its catalogue has credits', async () => {
    delete process.env.OURS_AI_CREDITS;
    const none = makeService();
    expect(await none.service.balance('org-1', NOW)).toEqual({ used: 0, limit: 0, resetsOn: null });
    expect(await refusal(none.service.hold('org-1', 'photo-advert', 0.09, NOW))).toEqual([403, 'AI credits aren’t available on your plan yet.']);
    process.env.OURS_AI_CREDITS = '150';
    const autumn = makeService({ plan: 'standard', startedAt: NOW, trialEndsAt: null, billedBy: { balances: {} } });
    expect((await refusal(autumn.service.hold('org-1', 'photo-advert', 0.09, NOW)))?.[0]).toBe(403);
    const scheduling = makeService(PAID, 0);
    expect(await scheduling.service.balance('org-1', NOW)).toEqual({ used: 0, limit: 0, resetsOn: null });
    expect((await refusal(scheduling.service.hold('org-1', 'photo-advert', 0.09, NOW)))?.[0]).toBe(403);
    for (const { repo } of [none, autumn, scheduling]) expect(repo.hold).not.toHaveBeenCalled();
  });

  it('holds the tool’s credits against the pot and today’s limit, counted from midnight in London', async () => {
    const { service, repo, plans } = makeService();
    expect(await service.hold('org-1', 'photo-advert', 0.09, NOW)).toBe('hold-1');
    expect(plans.assertCanSpend).toHaveBeenCalledWith('org-1', 'AI credits aren’t available on your plan yet.', NOW);
    const [org, request, limits, now] = repo.hold.mock.calls[0] as any[];
    expect([org, now]).toEqual(['org-1', NOW]);
    expect(request).toEqual({
      tool: 'photo-advert', credits: CREDIT_TOOLS['photo-advert'].credits, period: expect.any(String), estimateUsd: 0.09,
      expiresAt: new Date(NOW.getTime() + HOLD_EXPIRES_MS),
    });
    expect(limits).toMatchObject({ pot: 150, dailyUsd: 5, dayStart: new Date('2026-12-22T00:00:00Z') });
    // summer time: midnight in London is 23:00 UTC the day before
    await service.hold('org-1', 'photo-advert', 0.09, new Date('2027-07-01T12:00:00Z'));
    expect((repo.hold.mock.calls[1] as any[])[2].dayStart).toEqual(new Date('2027-06-30T23:00:00Z'));
    expect(limits.features).toEqual(expect.arrayContaining(Object.keys(CREDIT_TOOLS)));
  });

  it('refuses in plain words, and an unusable plan or one over its fair-use limit before anything else', async () => {
    const { service, repo, plans } = makeService();
    const words = async (refused: string) => {
      repo.hold.mockResolvedValueOnce({ refused });
      return refusal(service.hold('org-1', 'photo-advert', 0.09, NOW));
    };
    expect(await words('pot')).toEqual([403, 'You don’t have enough AI credits left. You get more on 10/01/2027.']);
    expect(await words('running')).toEqual([409, expect.stringContaining('still working on your last one')]);
    expect(await words('daily')).toEqual([503, expect.stringContaining('Your posts aren’t affected.')]);
    expect(await words('busy')).toEqual([503, expect.stringContaining('try again')]);
    repo.hold.mockClear();
    plans.assertCanSpend.mockRejectedValueOnce(new HttpException('Your plan has ended.', 403));
    expect(await refusal(service.hold('org-1', 'photo-advert', 0.09, NOW))).toEqual([403, 'Your plan has ended.']);
    expect(repo.hold).not.toHaveBeenCalled();
    const trial = makeService({ plan: 'trial', startedAt: NOW, trialEndsAt: new Date('2027-01-05T00:00:00Z') });
    trial.repo.hold.mockResolvedValueOnce({ refused: 'pot' });
    expect(await refusal(trial.service.hold('org-1', 'photo-advert', 0.09, NOW))).toEqual([
      403,
      'You don’t have enough AI credits left in your free trial.',
    ]);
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
    expect(plans.assertCanSpend).not.toHaveBeenCalled();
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
