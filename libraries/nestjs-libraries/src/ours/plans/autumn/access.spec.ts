// OURS (2026-12-21): access and limits for a workspace billed by Autumn
// (step 7): read from the local copy, usage counted with the post, and
// nothing that waits on Autumn itself.
import { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanService, PLAN_LIMIT_STATUS } from '../plan.service';
import { CalendarRepository } from '../calendar.repository';

const org = 'org-1';
const now = Date.UTC(2026, 11, 21, 12);
const day = 24 * 60 * 60_000;
const at = (offset: number) => new Date(now + offset);

const copy = (over: Record<string, unknown> = {}) => ({
  organizationId: org, state: 'ready', planId: 'standard', status: 'trialing',
  trialEndsAt: at(10 * day), periodEnd: at(10 * day), currency: 'gbp', createdAt: at(-4 * day),
  balances: {
    channels: { granted: 5, remaining: 5, resetsAt: null },
    posts_scheduled: { granted: 1_000_000, remaining: 999_990, resetsAt: +at(10 * day) },
  },
  ...over,
});

const setup = (row: ReturnType<typeof copy> | null = copy(), channels = 0) => {
  const plans = { getPlan: vi.fn(), getUsage: vi.fn().mockResolvedValue({}), startTrial: vi.fn(), claim: vi.fn(), giveBack: vi.fn(), aiSpendUsd: vi.fn() };
  const integrations = {
    getIntegrationsList: vi.fn().mockResolvedValue(Array.from({ length: channels }, (_, i) => ({ id: `c${i}` }))),
    getIntegrationByInternalId: vi.fn(), getIntegrationById: vi.fn(),
  };
  const autumn = { find: vi.fn().mockResolvedValue(row), recordUsage: vi.fn().mockResolvedValue(undefined) };
  const service = new PlanService(plans as never, integrations as never, undefined, autumn as never);
  return { service, plans, autumn };
};

const refusal = async (work: Promise<unknown>) => {
  const error = await work.then(() => null, (e) => e);
  expect(error).toBeInstanceOf(HttpException);
  expect((error as HttpException).getStatus()).toBe(PLAN_LIMIT_STATUS);
  return (error as HttpException).message;
};

describe('PlanService with Autumn', () => {
  const fetch = vi.fn().mockRejectedValue(new Error('Autumn is unreachable'));

  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    vi.stubEnv('OURS_TRIAL_ONLY', '');
    vi.stubGlobal('fetch', fetch);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetch.mockClear();
  });

  it('counts a scheduled post through the outbox, in the save’s own transaction', async () => {
    const { service, plans, autumn } = setup();
    const ticket = await service.claim(org, 'postsScheduled');
    expect(ticket).toMatchObject({ metric: 'postsScheduled', period: null });
    expect(plans.getPlan).not.toHaveBeenCalled();
    expect(plans.claim).not.toHaveBeenCalled();
    const tx = {};
    await ticket.track!(tx as never);
    expect(autumn.recordUsage).toHaveBeenCalledWith(tx, {
      organizationId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: expect.stringMatching(/^posts_scheduled:[0-9a-f-]{36}$/),
    });
    // a key per use, so two posts are never taken for one
    await ticket.track!(tx as never);
    expect(autumn.recordUsage.mock.calls[0][1].idempotencyKey).not.toBe(autumn.recordUsage.mock.calls[1][1].idempotencyKey);
    // nothing is held, so confirming or giving back does nothing
    await service.confirm(org, ticket);
    await service.giveBack(org, ticket);
    expect(plans.giveBack).not.toHaveBeenCalled();
  });

  it('never asks Autumn itself, so posting carries on while it is away', async () => {
    const { service } = setup();
    await service.assertActive(org);
    await service.claim(org, 'postsScheduled');
    await service.assertCanAddChannel(org);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps AI work off Standard, which is scheduling only', async () => {
    const { service, plans } = setup();
    for (const metric of ['captionWeeks', 'rewrites', 'profileBuilds', 'blogPosts'] as const) {
      expect(await refusal(service.claim(org, metric))).toBe('This plan covers scheduling your own posts only.');
    }
    expect(await refusal(service.assertCanSpendOnSearchData(org))).toBe('Search data isn’t included in this plan.');
    expect((await service.trackedSearchLimit(org)).limit).toBe(0);
    expect(plans.aiSpendUsd).not.toHaveBeenCalled();
  });

  it('stops scheduling once Autumn says the month’s posts are used', async () => {
    const { service } = setup(copy({
      status: 'active', trialEndsAt: null,
      balances: { posts_scheduled: { granted: 1_000_000, remaining: 0, resetsAt: Date.UTC(2027, 0, 5) } },
    }));
    expect(await refusal(service.claim(org, 'postsScheduled'))).toBe(
      'You’ve used all 1000000 scheduled posts included in your Standard plan this month. It resets on 05/01/2027.'
    );
  });

  it('shows the allowance Autumn holds', async () => {
    const { service } = setup();
    expect(await service.allowance(org, 'postsScheduled')).toEqual({ used: 10, limit: 1_000_000, resetsOn: '2026-12-31' });
    expect(await service.allowance(org, 'blogPosts')).toEqual({ used: 0, limit: 0, resetsOn: null });
  });

  it('holds channels to what Autumn grants, with no other plan to move to', async () => {
    const { service } = setup(copy({ balances: { channels: { granted: 2, remaining: 0, resetsAt: null } } }), 2);
    const error = await service.assertCanAddChannel(org).then(() => null, (e) => e as HttpException);
    expect(error?.getStatus()).toBe(PLAN_LIMIT_STATUS);
    expect(error?.getResponse()).toEqual({
      statusCode: PLAN_LIMIT_STATUS, planLimit: 'channels',
      message: 'Your Standard plan includes 2 connected channels, and you’re using 2. Remove one to connect another.',
    });
    // Standard's own number until Autumn has sent one
    await expect(setup(copy({ balances: {} }), 4).service.assertCanAddChannel(org)).resolves.toBeUndefined();
    await expect(setup(copy({ balances: {} }), 5).service.assertCanAddChannel(org)).rejects.toThrow(HttpException);
  });

  it('lets work go on in a trial, a paid plan, a plan set to end and a sign-up still being set up', async () => {
    for (const row of [
      copy(),
      copy({ status: 'active', trialEndsAt: null }),
      // the renewal is due: carries on until Autumn is read again just after
      copy({ status: 'active', trialEndsAt: null, periodEnd: at(-60_000) }),
      copy({ status: 'trialing', trialEndsAt: at(-60_000), periodEnd: at(-60_000) }),
      copy({ status: 'canceling', periodEnd: at(day) }),
      copy({ state: 'pending', planId: null, status: 'none', trialEndsAt: null, periodEnd: null, balances: null, createdAt: at(-60_000) }),
    ]) {
      await expect(setup(row).service.assertActive(org)).resolves.toBeUndefined();
    }
  });

  it('pauses new work when the plan has ended, is unpaid or was never set up, saying why', async () => {
    const ended = 'Your free trial or plan has ended. Choose Standard on Plan and usage to keep going.';
    expect(await refusal(setup(copy({ planId: null, status: 'none', trialEndsAt: null, periodEnd: null, balances: {} })).service.assertActive(org)))
      .toBe(ended);
    expect(await refusal(setup(copy({ status: 'canceling', trialEndsAt: null, periodEnd: at(-1) })).service.claim(org, 'postsScheduled')))
      .toBe(ended);
    expect(await refusal(setup(copy({ status: 'past_due', trialEndsAt: null })).service.assertActive(org))).toBe(
      'Your last payment didn’t go through, so new work is paused. Update your card from the billing page on Plan and usage.'
    );
    expect(await refusal(setup(copy({ state: 'pending', status: 'none', createdAt: at(-15 * day) })).service.assertActive(org))).toBe(
      'We couldn’t finish setting up your free trial. Please get in touch and we’ll sort it out.'
    );
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expect(await refusal(setup(copy({ planId: null, status: 'none' })).service.assertCanAddChannel(org))).toBe(
      'Your free trial or plan has ended. New paid plans aren’t available right now, so new work is paused.'
    );
  });

  it('uses the plan from before the move for a workspace not yet in Autumn, and outside autumn mode', async () => {
    const legacy = { plan: 'trial', trialEndsAt: at(day), startedAt: at(-day), paymentProvider: 'none', externalId: null };
    const first = setup(null);
    first.plans.getPlan.mockResolvedValue(legacy);
    await first.service.current(org);
    expect(first.plans.getPlan).toHaveBeenCalledWith(org);
    vi.stubEnv('OURS_BILLING_MODE', '');
    const second = setup();
    second.plans.getPlan.mockResolvedValue(legacy);
    await second.service.current(org);
    expect(second.autumn.find).not.toHaveBeenCalled();
    expect(second.plans.getPlan).toHaveBeenCalledWith(org);
  });
});

describe('CalendarRepository.save', () => {
  it('records the usage inside the transaction that saves the post', async () => {
    const tx = { marker: true };
    const order: string[] = [];
    const repo = new CalendarRepository(null as never, { model: { $transaction: (work: (t: unknown) => unknown) => work(tx) } } as never);
    const write = vi.fn(async (t: unknown) => { order.push('write'); expect(t).toBe(tx); return { posts: [{ id: 'p1' }] }; });
    const track = vi.fn(async (t: unknown) => { order.push('track'); expect(t).toBe(tx); });
    await repo.save(org, undefined, write, undefined, undefined, undefined, undefined, track);
    expect(order).toEqual(['write', 'track']);
    // a failed write records nothing
    const failing = vi.fn().mockRejectedValue(new Error('no'));
    await expect(repo.save(org, undefined, failing, undefined, undefined, undefined, undefined, track)).rejects.toThrow('no');
    expect(track).toHaveBeenCalledTimes(1);
  });
});
