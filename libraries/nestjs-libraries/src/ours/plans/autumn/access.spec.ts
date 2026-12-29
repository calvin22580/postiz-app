// OURS (2026-12-21): access and limits for a workspace billed by Autumn
// (step 7): read from the local copy, usage counted with the post, and
// nothing that waits on Autumn itself.
import { HttpException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanService, PLAN_LIMIT_STATUS } from '../plan.service';
import { CalendarRepository } from '../calendar.repository';
import { CalendarService } from '../calendar.service';
import { standardConnection, standardSchedule } from '../standard.write';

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
  const autumn = {
    find: vi.fn().mockResolvedValue(row), importLegacy: vi.fn().mockResolvedValue(null),
    recordUsage: vi.fn().mockResolvedValue(undefined), usedSince: vi.fn().mockResolvedValue(0),
    giveBackUndone: vi.fn().mockResolvedValue(2),
  };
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
    await ticket.track!(tx as never, 'p1');
    expect(autumn.recordUsage).toHaveBeenCalledWith(tx, {
      organizationId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: expect.stringMatching(/^posts_scheduled:[0-9a-f-]{36}$/), postId: 'p1',
    });
    // a key per use, so two posts are never taken for one
    await ticket.track!(tx as never);
    expect(autumn.recordUsage.mock.calls[0][1].idempotencyKey).not.toBe(autumn.recordUsage.mock.calls[1][1].idempotencyKey);
    // nothing is held, so confirming or giving back does nothing
    await service.confirm(org, ticket);
    await service.giveBack(org, ticket);
    expect(plans.giveBack).not.toHaveBeenCalled();
  });

  // OURS (2026-12-27): 30 posts for each channel the plan includes
  describe('the limit on posts in a free trial', () => {
    const limited = (over: Record<string, unknown> = {}) =>
      copy({ trialPostsPerChannel: 30, planStartedAt: at(-4 * day), ...over });

    it('counts everything recorded since the trial started, whatever Autumn last said', async () => {
      const { service, autumn } = setup(limited());
      autumn.usedSince.mockResolvedValue(149);
      await service.claim(org, 'postsScheduled');
      expect(autumn.usedSince).toHaveBeenCalledWith(org, 'posts_scheduled', at(-4 * day), undefined);
      autumn.usedSince.mockResolvedValue(150);
      expect(await refusal(service.claim(org, 'postsScheduled'))).toBe(
        'You’ve used all 150 scheduled posts in your free trial. You can schedule more from 31/12/2026, when your paid plan starts.');
    });

    it('counts the places the same request already holds', async () => {
      const { service, autumn } = setup(limited());
      autumn.usedSince.mockResolvedValue(148);
      await service.claim(org, 'postsScheduled', undefined, 1);
      expect(await refusal(service.claim(org, 'postsScheduled', undefined, 2))).toContain('all 150 scheduled posts');
    });

    it('looks again as the post saves, so requests at once can’t share the last place', async () => {
      const { service, autumn } = setup(limited());
      autumn.usedSince.mockResolvedValue(149);
      const ticket = await service.claim(org, 'postsScheduled');
      autumn.usedSince.mockResolvedValue(150);
      const tx = {};
      expect(await refusal(ticket.track!(tx as never))).toContain('all 150 scheduled posts');
      expect(autumn.usedSince).toHaveBeenLastCalledWith(org, 'posts_scheduled', at(-4 * day), tx);
      expect(autumn.recordUsage).not.toHaveBeenCalled();
    });

    it('follows the plan’s channels', async () => {
      const { service, autumn } = setup(limited({ planId: 'ultimate_year' }));
      autumn.usedSince.mockResolvedValue(3000);
      expect(await refusal(service.claim(org, 'postsScheduled'))).toContain('all 3,000 scheduled posts');
    });

    it('stays on a cancelled trial, with no promise of a paid plan', async () => {
      const { service, autumn } = setup(limited({ status: 'canceling' }));
      autumn.usedSince.mockResolvedValue(150);
      expect(await refusal(service.claim(org, 'postsScheduled'))).toBe('You’ve used all 150 scheduled posts in your free trial.');
    });

    it.each([
      ['a trial from before the limit', { trialPostsPerChannel: null }],
      ['a trial at its end, before Autumn is read again', { trialEndsAt: at(-1), periodEnd: at(-1) }],
      ['the paid plan', { status: 'active', trialEndsAt: at(-day), periodEnd: at(29 * day) }],
      ['a paid plan set to end', { status: 'canceling', trialEndsAt: at(-day), periodEnd: at(29 * day) }],
    ])('never holds back %s', async (_, over) => {
      const { service, autumn } = setup(limited(over));
      autumn.usedSince.mockResolvedValue(5000);
      const ticket = await service.claim(org, 'postsScheduled', undefined, 40);
      await ticket.track!({} as never);
      expect(autumn.usedSince).not.toHaveBeenCalled();
      expect(autumn.recordUsage).toHaveBeenCalledOnce();
      // and so has nothing to give back
      expect(await service.giveBackUndone(org, ['p1'])).toBe(0);
      expect(autumn.giveBackUndone).not.toHaveBeenCalled();
    });

    it('is the allowance the screens show, until the trial ends', async () => {
      const { service, autumn } = setup(limited());
      autumn.usedSince.mockResolvedValue(140);
      expect(await service.allowance(org, 'postsScheduled')).toEqual({ used: 140, limit: 150, resetsOn: '2026-12-31' });
      expect(autumn.usedSince).toHaveBeenCalledWith(org, 'posts_scheduled', at(-4 * day));
      const cancelled = setup(limited({ status: 'canceling' }));
      expect(await cancelled.service.allowance(org, 'postsScheduled')).toMatchObject({ limit: 150, resetsOn: null });
      const paid = setup(limited({ status: 'active', trialEndsAt: at(-day), periodEnd: at(29 * day) }));
      expect(await paid.service.allowance(org, 'postsScheduled')).toMatchObject({ limit: 1_000_000 });
    });

    it('gives undone posts back, and a failure there never fails the undo', async () => {
      const { service, autumn } = setup(limited());
      expect(await service.giveBackUndone(org, ['p1', 'p2'])).toBe(2);
      expect(autumn.giveBackUndone).toHaveBeenCalledWith(org, 'posts_scheduled', ['p1', 'p2'],
        { since: at(-4 * day), endsAt: at(10 * day) }, at(0));
      expect(await service.giveBackUndone(org, [])).toBe(0);
      expect(autumn.giveBackUndone).toHaveBeenCalledOnce();
      autumn.giveBackUndone.mockRejectedValue(new Error('database away'));
      expect(await service.giveBackUndone(org, ['p1'])).toBe(0);
    });

    it('gives nothing back, and starts nothing, for a business that isn’t in Autumn', async () => {
      const { service, plans, autumn } = setup(null);
      expect(await service.giveBackUndone(org, ['p1'])).toBe(0);
      vi.stubEnv('OURS_BILLING_MODE', '');
      expect(await service.giveBackUndone(org, ['p1'])).toBe(0);
      expect(autumn.importLegacy).not.toHaveBeenCalled();
      expect(plans.startTrial).not.toHaveBeenCalled();
    });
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

  it('lets work go on in a trial, a paid plan, a plan set to end and a carried trial still being set up', async () => {
    for (const row of [
      copy(),
      copy({ status: 'active', trialEndsAt: null }),
      // the renewal is due: carries on until Autumn is read again just after
      copy({ status: 'active', trialEndsAt: null, periodEnd: at(-60_000) }),
      copy({ status: 'trialing', trialEndsAt: at(-60_000), periodEnd: at(-60_000) }),
      copy({ status: 'canceling', periodEnd: at(day) }),
      copy({ state: 'pending', planId: null, status: 'none', trialEndsAt: null, periodEnd: null, balances: null, createdAt: at(-60_000), carriedTrialEndsAt: at(day) }),
    ]) {
      await expect(setup(row).service.assertActive(org)).resolves.toBeUndefined();
    }
  });

  it('pauses new work when the plan has ended, is unpaid or was never set up, saying why', async () => {
    const ended = 'You don’t have a plan at the moment. Start one on Plan and usage to schedule posts and connect channels.';
    // a trial from before the move ends by itself, without waiting for Autumn
    expect(await refusal(setup(copy({ status: 'trialing', trialEndsAt: at(-1), periodEnd: at(-1), carriedTrialEndsAt: at(-1) })).service.assertActive(org)))
      .toBe(ended);
    expect(await refusal(setup(copy({ planId: null, status: 'none', trialEndsAt: null, periodEnd: null, balances: {} })).service.assertActive(org)))
      .toBe(ended);
    expect(await refusal(setup(copy({ status: 'canceling', trialEndsAt: null, periodEnd: at(-1) })).service.claim(org, 'postsScheduled')))
      .toBe(ended);
    // a no-card trial set to end, with no paid period: ends with the trial
    expect(await refusal(setup(copy({ status: 'canceling', trialEndsAt: at(-1), periodEnd: null })).service.assertActive(org)))
      .toBe(ended);
    expect(await refusal(setup(copy({ status: 'past_due', trialEndsAt: null })).service.assertActive(org))).toBe(
      'Your last payment didn’t go through, so new work is paused. Update your card from the billing page on Plan and usage.'
    );
    // unpaid either way until the period of a cancelled one is over
    for (const unpaid of [{ ending: false, periodEnd: at(-1) }, { ending: true, periodEnd: at(1) }]) {
      expect(await refusal(setup(copy({ status: 'past_due', trialEndsAt: null, ...unpaid })).service.assertActive(org)))
        .toContain('Your last payment didn’t go through');
    }
    // cancelled for a full refund: over at once
    expect(await refusal(setup(copy({ status: 'canceling', refundAskedAt: at(-1), paidFrom: at(-1) })).service.assertActive(org)))
      .toBe('You’ve cancelled for a full refund, so new work is paused. You can choose a plan again once the refund is done.');
    expect(await refusal(setup(copy({ status: 'none', refundAskedAt: at(-1) })).service.assertActive(org))).toBe(ended);
    // cancelled while unpaid, and its period is over
    expect(await refusal(setup(copy({ status: 'past_due', ending: true, trialEndsAt: null, periodEnd: at(-1) })).service.assertActive(org)))
      .toBe(ended);
    expect(await refusal(setup(copy({ state: 'pending', status: 'none', createdAt: at(-60_000) })).service.assertActive(org))).toBe(
      'We’re still setting up your account. Please try again in a minute, or get in touch if this doesn’t change.'
    );
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    expect(await refusal(setup(copy({ planId: null, status: 'none' })).service.assertCanAddChannel(org))).toBe(
      'You don’t have a plan at the moment and new ones aren’t available right now, so new work is paused.'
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
  const repoWith = (tx: object) =>
    new CalendarRepository(null as never, { model: { $transaction: (work: (t: unknown) => unknown) => work(tx) } } as never);

  it('records the usage inside the transaction that saves the post', async () => {
    const tx = { marker: true };
    const order: string[] = [];
    const repo = repoWith(tx);
    const write = vi.fn(async (t: unknown) => { order.push('write'); expect(t).toBe(tx); return { posts: [{ id: 'p1' }] }; });
    const track = vi.fn(async (t: unknown) => { order.push('track'); expect(t).toBe(tx); });
    await repo.save(org, undefined, write, undefined, undefined, undefined, undefined, track);
    expect(order).toEqual(['write', 'track']);
    // with the post it was for
    expect(track).toHaveBeenCalledWith(tx, 'p1');
    // a failed write records nothing
    const failing = vi.fn().mockRejectedValue(new Error('no'));
    await expect(repo.save(org, undefined, failing, undefined, undefined, undefined, undefined, track)).rejects.toThrow('no');
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('never counts a new post that wasn’t saved, and counts a post given a new date', async () => {
    const repo = repoWith({});
    const track = vi.fn().mockResolvedValue(undefined);
    await expect(repo.save(org, undefined, async () => ({ posts: [] }), undefined, undefined, undefined, undefined, track))
      .rejects.toThrow('This post changed');
    expect(track).not.toHaveBeenCalled();
    // a date change saves an existing post, whose write returns no list
    const before = { id: 'p1', state: 'ERROR', integrationId: 'c1', parentPostId: null, updatedAt: at(-1), creationMethod: 'WEB' };
    const tx = { post: { findUnique: vi.fn().mockResolvedValue({ id: 'p1' }) } };
    await repoWith(tx).save(org, before as never, async () => ({ id: 'p1' }), undefined, undefined, undefined, undefined, track);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(tx, 'p1');
  });

  it('counts nothing when a save without a member clashes, and doesn’t replay it', async () => {
    const { Prisma } = await import('@prisma/client');
    const clash = new Prisma.PrismaClientKnownRequestError('retry', { code: 'P2034', clientVersion: 'test' });
    // the count is written in the rolled-back transaction, so it goes with it
    let runs = 0;
    const repo = new CalendarRepository(null as never, {
      model: { $transaction: async (work: (t: unknown) => unknown) => { runs++; await work({}); throw clash; } },
    } as never);
    const track = vi.fn().mockResolvedValue(undefined);
    await expect(repo.save(org, undefined, async () => ({ posts: [{ id: 'p1' }] }), undefined, undefined, undefined, undefined, track))
      .rejects.toThrow('This post changed');
    expect(runs).toBe(1);
  });
});

describe('CalendarService with Autumn', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const ticket = { metric: 'postsScheduled', period: null, track: vi.fn() };
  const make = () => {
    const posts = {
      createPost: vi.fn(async (_org: string, body: { posts: unknown[] }, _m: unknown, _f: unknown, each: (p: unknown, w: unknown) => unknown) =>
        Promise.all(body.posts.map((p) => each(p, vi.fn())))),
      changeDate: vi.fn(async (_o: string, _i: string, _d: string, _a: string, each: (p: unknown, w: unknown) => unknown) =>
        each({ id: 'p1', state: 'ERROR', parentPostId: null, integrationId: 'c1', creationMethod: 'WEB', integration: { disabled: false } }, vi.fn())),
    };
    const calendar = {
      existing: vi.fn().mockResolvedValue(new Map()), assertNotSending: vi.fn(), assertUnsaved: vi.fn(), pages: vi.fn().mockResolvedValue(new Map()),
      member: vi.fn(), save: vi.fn().mockResolvedValue({ posts: [{ id: 'p1' }] }),
    };
    const plans = {
      claim: vi.fn().mockResolvedValue(ticket), retry: vi.fn().mockResolvedValue(undefined), confirm: vi.fn(), giveBack: vi.fn(),
    };
    return { posts, calendar, plans, service: new CalendarService(posts as never, calendar as never, plans as never) };
  };
  const body = (type: string) => ({
    type, date: '2099-08-01T10:00:00', tags: [], shortLink: false,
    posts: [{ integration: { id: 'c1' }, group: 'g1', settings: {}, value: [{ id: 'v1', content: 'Hi', image: [] }] }],
  });

  // OURS (2026-12-27): the limit in a free trial needs room for all of them
  it('claims each channel of one request with the places it already holds, and saves none when one is refused', async () => {
    const { service, posts, plans } = make();
    const one = body('schedule');
    const three = { ...one, posts: ['c1', 'c2', 'c3'].map((id, i) => ({ ...one.posts[0], integration: { id }, value: [{ id: `v${i}`, content: 'Hi', image: [] as [] }] })) };
    plans.claim.mockImplementation(async (_org: string, _metric: string, _now: unknown, held: number) => {
      if (held >= 2) throw new HttpException('all used', PLAN_LIMIT_STATUS);
      return { ...ticket };
    });
    expect(await refusal(service.createPost(org, three as never))).toContain('enough scheduled posts left for all these channels');
    expect(plans.claim.mock.calls.map((call) => call[3])).toEqual([0, 1, 2]);
    expect(posts.createPost).not.toHaveBeenCalled();
  });

  it('hands the ticket’s count to the save of a new post, and never claims for a draft', async () => {
    const { service, calendar, plans } = make();
    await service.createPost(org, body('schedule') as never);
    expect(plans.claim).toHaveBeenCalledWith(org, 'postsScheduled', undefined, 0);
    expect(calendar.save.mock.calls[0][7]).toBe(ticket.track);
    calendar.save.mockClear();
    plans.claim.mockClear();
    await service.createPost(org, body('draft') as never);
    expect(plans.claim).not.toHaveBeenCalled();
    expect(calendar.save.mock.calls[0][7]).toBeUndefined();
  });

  it('counts a published post given a new date, and not a retry of a failed one or a move of a queued one', async () => {
    const { service, calendar, plans, posts } = make();
    const stored = (state: string) => async (_o: string, _i: string, _d: string, _a: string, each: (p: unknown, w: unknown) => unknown) =>
      each({ id: 'p1', state, parentPostId: null, integrationId: 'c1', creationMethod: 'WEB', integration: { disabled: false } }, vi.fn());
    posts.changeDate.mockImplementationOnce(stored('PUBLISHED'));
    await service.changeDate(org, 'p1', '2026-12-23T10:00:00', 'schedule');
    expect(calendar.save.mock.calls[0][7]).toBe(ticket.track);
    plans.claim.mockClear();
    // A failed post used its place when it was first scheduled.
    await service.changeDate(org, 'p1', '2026-12-23T10:00:00', 'schedule');
    expect(plans.retry).toHaveBeenCalledExactlyOnceWith(org);
    expect(calendar.save.mock.calls[1][7]).toBeUndefined();
    posts.changeDate.mockImplementationOnce(stored('QUEUE'));
    await service.changeDate(org, 'p1', '2026-12-24T10:00:00', 'schedule');
    expect(plans.claim).not.toHaveBeenCalled();
    expect(plans.retry).toHaveBeenCalledOnce();
  });
});

describe('Writes checked again as they commit, with Autumn', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] });
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const db = (row: ReturnType<typeof copy> | null, channels = 0) => {
    const tx = {
      oursAutumnCustomer: {
        findUnique: vi.fn().mockResolvedValue(row && { id: 'x' }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(row),
        update: vi.fn().mockResolvedValue(row),
      },
      oursPlanSubscription: { findUnique: vi.fn().mockResolvedValue(null) },
      integration: {
        count: vi.fn().mockResolvedValue(channels), findFirst: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      post: { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (work: (t: unknown) => unknown) => work(tx)),
    };
    return tx;
  };
  const schedule = { state: 'schedule', body: { integration: { id: 'c1' }, value: [{ id: 'v1' }] } };

  it('refuses a new schedule once the plan has ended, reading the copy without locking it', async () => {
    const store = db(copy({ planId: null, status: 'none' }));
    const write = vi.fn();
    await expect(standardSchedule(store as never, store as never, org, schedule as never, write)).rejects.toThrow(
      'You don’t have a plan at the moment.'
    );
    expect(write).not.toHaveBeenCalled();
    expect(store.oursAutumnCustomer.update).not.toHaveBeenCalled();
    const running = db(copy());
    await standardSchedule(running as never, running as never, org, schedule as never, write);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('still lets a paused workspace move a queued post', async () => {
    const store = db(copy({ planId: null, status: 'none' }));
    store.post.findFirst.mockResolvedValue({ id: 'p1' });
    const write = vi.fn().mockResolvedValue('saved');
    expect(await standardSchedule(store as never, store as never, org, { id: 'p1' }, write)).toBe('saved');
  });

  it('holds channel connections to Autumn’s grant as they commit, locking the copy', async () => {
    const store = db(copy({ balances: { channels: { granted: 2, remaining: 0, resetsAt: null } } }), 3);
    await expect(standardConnection(store as never, org, null, vi.fn())).rejects.toThrow('Your plan allows 2 channel connections.');
    expect(store.oursAutumnCustomer.update).toHaveBeenCalled();
    const room = db(copy({ balances: { channels: { granted: 2, remaining: 0, resetsAt: null } } }), 2);
    await expect(standardConnection(room as never, org, null, vi.fn().mockResolvedValue('ok'))).resolves.toBe('ok');
  });

  it('runs its own transaction when given none: Repeatable Read for a schedule, the default for a connection', async () => {
    const store = db(copy());
    await standardSchedule(store as never, undefined, org, schedule as never, vi.fn());
    expect(store.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: 'RepeatableRead' });
    await standardConnection(store as never, org, null, vi.fn());
    expect(store.$transaction).toHaveBeenLastCalledWith(expect.any(Function));
  });

  it('refuses a new channel for a paused plan, in the shape the connect buttons show', async () => {
    for (const row of [copy({ planId: null, status: 'none' }), copy({ status: 'past_due', trialEndsAt: null })]) {
      const store = db(row);
      const write = vi.fn();
      const error = await standardConnection(store as never, org, null, write).then(() => null, (e) => e as HttpException);
      expect(error?.getStatus()).toBe(403);
      expect(error?.getResponse()).toMatchObject({ statusCode: 403, planLimit: 'channels' });
      expect(write).not.toHaveBeenCalled();
    }
  });

  it('lets a paused plan reconnect a channel it still has, and nothing else', async () => {
    const existing = { internalId: 'acc-1', providerIdentifier: 'x' };
    const store = db(copy({ planId: null, status: 'none' }), 9);
    store.integration.findFirst.mockResolvedValue({ id: 'c1', updatedAt: at(-1) });
    await expect(standardConnection(store as never, org, existing, vi.fn().mockResolvedValue('ok'))).resolves.toBe('ok');
    // deleted or never there: refused
    const gone = db(copy({ planId: null, status: 'none' }));
    await expect(standardConnection(gone as never, org, existing, vi.fn())).rejects.toThrow(HttpException);
    // there, but changed by someone else meanwhile: refused
    const moved = db(copy({ planId: null, status: 'none' }));
    moved.integration.findFirst.mockResolvedValue({ id: 'c1', updatedAt: at(-1) });
    moved.integration.updateMany.mockResolvedValue({ count: 0 });
    await expect(standardConnection(moved as never, org, existing, vi.fn())).rejects.toThrow(HttpException);
  });

  it('leaves a workspace not yet in Autumn to the check from before the move', async () => {
    const store = db(null);
    const write = vi.fn().mockResolvedValue('saved');
    expect(await standardSchedule(store as never, store as never, org, schedule as never, write)).toBe('saved');
    expect(store.oursPlanSubscription.findUnique).toHaveBeenCalled();
  });
});
