// OURS: exercise the signed-in API and real claim consumers with a fictional
// workspace, in-memory stores, demo writers and no external clients.
import 'reflect-metadata';
import { HttpException, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autumnSandbox, type AutumnSnapshot } from '@gitroom/nestjs-libraries/ours/plans/autumn';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { CalendarService } from '@gitroom/nestjs-libraries/ours/plans/calendar.service';
import { AI_METRICS, billingMode, METRICS, TRIAL_PLAN } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { BusinessProfileService } from '@gitroom/nestjs-libraries/ours/profile/business.profile.service';
import { emptyFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { factsFromProfile } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { CaptionRepository } from '@gitroom/nestjs-libraries/ours/captions/caption.repository';
import { CaptionService, captionVersion } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { DemoCaptionWriter } from '@gitroom/nestjs-libraries/ours/captions/writers/demo.caption.writer';
import { CaptionWriterWithUsageError } from '@gitroom/nestjs-libraries/ours/captions/writers/caption.writer';
import { BlogPostService } from '@gitroom/nestjs-libraries/ours/blog/blog.post.service';
import { DemoBlogWriter } from '@gitroom/nestjs-libraries/ours/blog/writers/demo.blog.writer';
import { PlanController } from './plan.controller';

vi.mock('@gitroom/nestjs-libraries/ours/plans/autumn', () => ({ autumnSandbox: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));

const org = 'fictional-shop';
const member = (role: string) => ({ id: org, users: [{ role }] }) as never;
const admin = member('ADMIN');
const start = new Date('2026-11-17T15:30:00Z');
const snapshot = (status: AutumnSnapshot['status']): AutumnSnapshot => ({
  status, planKey: status === 'active' ? 'growth' : 'trial',
  startedAt: new Date('2026-11-01'), periodStart: start,
  trialEndsAt: status === 'trial' ? new Date('2099-01-01') : status === 'trial-ended' ? start : null,
  periodEnd: status === 'active' ? new Date('2026-12-17T15:30:00Z') : null,
  usage: status === 'unstarted' ? {} : { rewrites: 4, blogPosts: 1 },
  credits: status === 'unstarted' ? { used: 0, limit: 0 } : { used: 3, limit: 7 },
  limits: { ...TRIAL_PLAN.limits, rewrites: 6, blogPosts: 2, channels: 1, platforms: 1, trackedSearches: 2, aiSpendUsd: 1 },
});

function setup(status: AutumnSnapshot['status'] = 'trial') {
  let serial = 0;
  const provider = {
    read: vi.fn(async () => snapshot(status)),
    startTrial: vi.fn(async () => snapshot('trial')),
    simulatePaid: vi.fn(async () => snapshot('active')),
    reserve: vi.fn(async (metric: string) => ({ metric, serial: ++serial, private: 'server-only' })),
    settle: vi.fn(async (_hold: unknown, _action: string) => undefined),
  };
  vi.mocked(autumnSandbox).mockReturnValue(provider as never);
  const repo = {
    canUseAutumnSandbox: vi.fn(async () => true),
    aiSpendUsd: vi.fn(async () => 0),
    getPlan: vi.fn(), startTrial: vi.fn(), setPlan: vi.fn(), openCheckout: vi.fn(), applyBillingUpdate: vi.fn(),
    getUsage: vi.fn(), claim: vi.fn(), giveBack: vi.fn(),
  };
  const channels = { getIntegrationsList: async () => [{ id: 'sbx', providerIdentifier: 'sandbox' }] };
  const plans = new PlanService(repo as never, channels as never);
  return { plans, controller: new PlanController(plans, {} as never), repo, provider, channels };
}

beforeEach(() => {
  vi.stubEnv('OURS_AUTUMN_ORG_ID', org);
  vi.stubEnv('OURS_BILLING_MODE', 'autumn-sandbox');
  vi.stubEnv('OURS_TRIAL_ONLY', 'false');
  vi.stubEnv('OURS_BLOG_POSTS', 'true');
  vi.stubEnv('SANDBOX_CHANNEL_ENABLED', 'true');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(autumnSandbox).mockReset();
});

describe('Autumn test workspace', () => {
  it('keeps the default local trial, counters and billing untouched outside explicit sandbox mode', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'off');
    const { plans, controller, repo } = setup();
    repo.startTrial.mockResolvedValue({ plan: 'trial', startedAt: start, trialEndsAt: null, paymentProvider: 'none' });
    repo.getUsage.mockResolvedValue({ postsScheduled: 1 });
    repo.claim.mockResolvedValue(true);
    const view = await controller.getOverview(admin);
    expect(view).toMatchObject({ organizationId: org, billing: { mode: 'off', canChange: false } });
    expect(view).not.toHaveProperty('autumn');
    const ticket = await plans.claim(org, 'postsScheduled');
    await plans.giveBack(org, ticket);
    expect(repo.giveBack).toHaveBeenCalledWith(org, 'trial', 'postsScheduled');
    await expect(controller.startAutumnTrial(admin)).rejects.toMatchObject({ status: 404 });
    expect(autumnSandbox).not.toHaveBeenCalled();
  });

  it('requires a session and admin and never sends personal details or body organisation IDs', async () => {
    const { plans, provider, controller, repo } = setup('unstarted');
    expect(() => controller.getOverview(undefined)).toThrow('Unauthorized');
    expect(() => controller.startAutumnTrial(undefined)).toThrow('Unauthorized');
    await expect(controller.startAutumnTrial(member('USER'))).rejects.toMatchObject({ status: 403 });
    await expect(controller.changeAutumnPlan(member('USER'), { plan: 'growth' })).rejects.toMatchObject({ status: 403 });
    await expect(plans.changePlan(org, 'trial', true)).rejects.toMatchObject({ status: 400 });
    expect(provider.read).not.toHaveBeenCalled();
    const view = await controller.getOverview(member('USER'));
    expect(view).toMatchObject({
      organizationId: org, plan: { key: 'trial', status: 'trial-ended', trialEndsAt: null },
      autumn: { unstarted: true, credits: { used: 0, limit: 0 } },
      billing: { mode: 'autumn-sandbox', canChange: false, canManage: false, testPayments: true, trialOnly: false },
    });
    await expect(plans.changePlan(org, 'growth', true)).rejects.toMatchObject({ status: 409 });
    expect(provider.simulatePaid).not.toHaveBeenCalled();
    expect(provider.startTrial).not.toHaveBeenCalled();
    const starting = controller.startAutumnTrial(member('SUPERADMIN'));
    await expect(controller.startAutumnTrial(admin)).rejects.toMatchObject({ status: 409 });
    expect(await starting).toMatchObject({ billing: { canChange: true }, plan: { status: 'trial' }, autumn: { unstarted: false } });
    expect(provider.startTrial).toHaveBeenCalledExactlyOnceWith();
    provider.read.mockResolvedValue(snapshot('trial-ended'));
    const change = vi.spyOn(plans, 'changePlan');
    const paid = await controller.changeAutumnPlan(admin,
      { plan: 'growth', organizationId: 'wrong' } as never);
    expect(change).toHaveBeenCalledExactlyOnceWith(org, 'growth', true);
    expect(provider.simulatePaid).toHaveBeenCalledExactlyOnceWith('growth');
    expect(paid).toMatchObject({ organizationId: org, plan: { key: 'growth', status: 'active' } });
    expect(paid).not.toHaveProperty('redirect');
    for (const method of [repo.getPlan, repo.getUsage, repo.startTrial, repo.setPlan, repo.openCheckout]) {
      expect(method).not.toHaveBeenCalled();
    }
  });

  it('keeps a stale test page out of the regular purchase route and vice versa', async () => {
    const { controller, plans } = setup();
    const change = vi.spyOn(plans, 'changePlan');
    await expect(controller.changePlan(admin, null, { plan: 'growth' })).rejects.toMatchObject({ status: 409 });
    for (const mode of ['off', 'test', 'stripe']) {
      vi.stubEnv('OURS_BILLING_MODE', mode);
      await expect(controller.changeAutumnPlan(admin, { plan: 'pro' })).rejects.toMatchObject({ status: 404 });
    }
    expect(change).not.toHaveBeenCalled();
  });

  it('excludes plan changes until every open reservation has finished settling', async () => {
    const { plans, provider } = setup();
    const change = () => plans.changePlan(org, 'growth', true);
    const first = plans.claim(org, 'rewrites');
    await expect(change()).rejects.toMatchObject({ status: 409 });
    const second = await plans.claim(org, 'postsScheduled');
    await plans.confirm(org, await first);
    await expect(change()).rejects.toMatchObject({ status: 409 });
    const release = plans.giveBack(org, second);
    const blocked = change();
    await release;
    await expect(blocked).rejects.toMatchObject({ status: 409 });
    expect(provider.simulatePaid).not.toHaveBeenCalled();
    const switching = change();
    await expect(plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 409 });
    await expect(switching).resolves.toMatchObject({ plan: { key: 'growth' } });
    expect(provider.reserve).toHaveBeenCalledTimes(2);
  });

  it('allows a plan change after a refused claim or a failed attempt to read the plan', async () => {
    const { plans, provider } = setup();
    provider.reserve.mockRejectedValueOnce(new Error('unavailable'));
    await expect(plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 503 });
    provider.read.mockRejectedValueOnce(new Error('unavailable'));
    await expect(plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 503 });
    await expect(plans.changePlan(org, 'growth', true)).resolves.toMatchObject({ plan: { key: 'growth' } });
  });

  it.each(['trial', 'trial-ended', 'active'] as const)('never reattaches a trial from %s', async (status) => {
    const { controller, provider } = setup(status);
    await expect(controller.startAutumnTrial(admin)).rejects.toMatchObject({ status: 409 });
    expect(provider.startTrial).not.toHaveBeenCalled();
  });

  it.each(['unstarted', 'trial-ended'] as const)('blocks all new metered work when %s', async (status) => {
    const { plans, provider, repo } = setup(status);
    for (const { key } of METRICS) await expect(plans.claim(org, key)).rejects.toMatchObject({ status: 403 });
    await expect(plans.assertActive(org)).rejects.toMatchObject({ status: 403 });
    await expect(plans.assertCanTrackSearches(org)).rejects.toMatchObject({ status: 403 });
    await expect(plans.assertCanAddChannel(org)).rejects.toMatchObject({ status: 403 });
    expect(provider.reserve).not.toHaveBeenCalled();
    expect(repo.claim).not.toHaveBeenCalled();
  });

  it('uses provider balances, limits and dates but keeps local AI cost enforcement', async () => {
    const { plans, provider, repo } = setup('active');
    repo.aiSpendUsd.mockResolvedValue(1);
    const view = await plans.overview(org, true);
    expect(view).toMatchObject({
      fairUseReached: true, channels: { used: 1, limit: 1 }, autumn: { credits: { used: 3, limit: 7 } },
      period: { start: '2026-11-17', resetsOn: '2026-12-17' },
    });
    expect(view.usage).toContainEqual(expect.objectContaining({ key: 'rewrites', used: 4, limit: 6 }));
    expect(await plans.allowance(org, 'blogPosts')).toEqual({ used: 1, limit: 2, resetsOn: '2026-12-17' });
    expect((await plans.assertCanTrackSearches(org)).limit).toBe(2);
    await expect(plans.assertCanAddChannel(org)).rejects.toMatchObject({ status: 403 });
    for (const key of AI_METRICS) await expect(plans.claim(org, key)).rejects.toThrow('fair-use limit');
    await expect(plans.assertCanSpendOnSearchData(org)).rejects.toThrow('fair-use limit');
    expect(repo.aiSpendUsd).toHaveBeenCalledWith(org, start, expect.any(Date));
    const ticket = await plans.claim(org, 'postsScheduled');
    expect(provider.reserve).toHaveBeenCalledExactlyOnceWith('postsScheduled');
    expect(JSON.stringify(ticket)).toBe('{"metric":"postsScheduled","period":null}');
    await plans.giveBack('wrong', ticket);
    expect(provider.settle).not.toHaveBeenCalled();
    await Promise.all([plans.confirm(org, ticket), plans.giveBack(org, ticket)]);
    expect(provider.settle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ serial: 1 }), 'confirm');
    expect(repo.getUsage).not.toHaveBeenCalled();
    expect(repo.claim).not.toHaveBeenCalled();
    expect(repo.giveBack).not.toHaveBeenCalled();
  });

  it('denies expired or exhausted snapshots before reserving a hold', async () => {
    const { plans, provider } = setup();
    provider.read.mockResolvedValueOnce({ ...snapshot('trial'), trialEndsAt: start });
    await expect(plans.claim(org, 'postsScheduled', start)).rejects.toMatchObject({ status: 403 });
    provider.read.mockResolvedValueOnce({ ...snapshot('active'), usage: { rewrites: 6 } });
    await expect(plans.claim(org, 'rewrites')).rejects.toThrow('used all 6');
    expect(provider.reserve).not.toHaveBeenCalled();
  });

  it('refuses mixed, wrong or changed workspaces and never falls back on provider errors', async () => {
    const { plans, repo, provider } = setup();
    await expect(plans.claim('wrong', 'rewrites')).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    await expect(plans.overview(org, true)).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_TRIAL_ONLY', 'false');
    expect(autumnSandbox).not.toHaveBeenCalled();
    repo.canUseAutumnSandbox.mockResolvedValueOnce(false);
    await expect(plans.overview(org, true)).rejects.toMatchObject({ status: 403 });
    expect(provider.read).not.toHaveBeenCalled();
    repo.canUseAutumnSandbox.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 403 });
    expect(provider.reserve).not.toHaveBeenCalled();
    vi.mocked(autumnSandbox).mockReturnValueOnce(null).mockImplementationOnce(() => { throw new Error('private'); });
    provider.read.mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce({ ...snapshot('active'), planKey: 'unknown' });
    for (let i = 0; i < 4; i++) {
      await expect(plans.overview(org, true)).rejects.toMatchObject({ status: 503, message: expect.not.stringContaining('private') });
    }
    provider.reserve.mockRejectedValueOnce(new HttpException('private', 403));
    await expect(plans.claim(org, 'rewrites')).rejects.toMatchObject({ status: 403, message: expect.not.stringContaining('private') });
    expect(repo.getPlan).not.toHaveBeenCalled();
    expect(repo.startTrial).not.toHaveBeenCalled();
    expect(repo.claim).not.toHaveBeenCalled();
  });

  it('cannot open the portal or accept a signed payment update in this mode', async () => {
    const { plans, repo, provider } = setup();
    expect(billingMode()).toBe('off');
    await expect(plans.manageBilling(org, true)).rejects.toMatchObject({ status: 400 });
    expect(await plans.paymentWebhook('stripe', undefined, undefined)).toEqual({ ok: false, retry: false });
    expect(await plans.applyBillingUpdate('stripe', { state: 'live', orgId: org, planKey: 'growth', externalId: 'ignored' })).toBeNull();
    expect(repo.applyBillingUpdate).not.toHaveBeenCalled();
    expect(provider.read).not.toHaveBeenCalled();
  });

  it('checks for a local-only workspace in a read-only, organisation-scoped snapshot', async () => {
    const tx = {
      organization: { findFirst: vi.fn().mockResolvedValue({ id: org }) },
      oursPlanSubscription: { findUnique: vi.fn().mockResolvedValue(null) },
      oursBillingSubscription: { count: vi.fn().mockResolvedValue(0) },
      oursCheckoutReservation: { count: vi.fn().mockResolvedValue(0) },
    };
    const db = { model: { $transaction: (run: (x: typeof tx) => unknown) => run(tx) } };
    const check = () => new PlanRepository(null, null, null, db as never).canUseAutumnSandbox(org);
    expect(await check()).toBe(true);
    expect(tx.organization.findFirst).toHaveBeenCalledWith({
      where: { id: org, deletedAt: null, paymentId: null, subscription: null }, select: { id: true },
    });
    const trial = { plan: 'trial', paymentProvider: 'none', externalId: null as string | null, billingRevision: 0 };
    tx.oursPlanSubscription.findUnique.mockResolvedValue(trial);
    expect(await check()).toBe(true);
    for (const unsafe of [{ plan: 'pro' }, { closedAt: start }, { closingBy: 'hold' }, { paymentProvider: 'stripe' },
      { externalId: 'sub' }, { billingRevision: 1 }]) {
      tx.oursPlanSubscription.findUnique.mockResolvedValueOnce({ ...trial, ...unsafe });
      expect(await check()).toBe(false);
    }
    for (const table of [tx.oursCheckoutReservation, tx.oursBillingSubscription]) {
      table.count.mockResolvedValueOnce(1);
      expect(await check()).toBe(false);
      expect(table.count).toHaveBeenCalledWith({ where: { organizationId: org } });
    }
    tx.organization.findFirst.mockResolvedValueOnce(null);
    expect(await check()).toBe(false);
  });
});

function features() {
  const app = setup();
  const { provider, plans, channels } = app;
  const fields = emptyFields();
  const claim = (value: string) => ({ value, origin: 'owner' as const, sources: [] as never[] });
  fields.businessName.claims = [claim('Example Bakery')];
  fields.whatTheyDo.claims = [claim('We bake bread and cakes in Exampletown.')];
  fields.services.claims = [claim('Sourdough loaves'), claim('Birthday cakes')];
  const profiles = { getProfile: async () => ({ profile: { status: 'READY', fields } }) };
  const week = { id: 'week', status: 'WRITING', weekStart: '2026-12-21', timezone: 'Europe/London', startedAt: new Date(0) };
  const draft = {
    id: 'draft', weekId: week.id, status: 'PENDING_APPROVAL', platform: 'facebook',
    theme: 'Introducing the business', text: 'Hello', facts: [] as never[], scheduledFor: new Date('2099-01-01'),
    rewriteCount: 0, title: 'Original', description: 'About us', body: 'Welcome.',
    updatedAt: new Date('2026-12-20T09:00:00.000Z'),
  };
  const store = {
    latestWeek: vi.fn().mockResolvedValue(null), claimWeek: vi.fn().mockResolvedValue(week),
    finishWeek: vi.fn().mockResolvedValue(true), failWeek: vi.fn().mockResolvedValue({ count: 1 }),
    getDraft: async () => draft, getWeek: vi.fn(), claimForApproval: vi.fn().mockResolvedValue(true),
    releaseApproval: vi.fn().mockResolvedValue({ count: 1 }), setPostId: vi.fn(), getPost: async () => draft, latest: vi.fn().mockResolvedValue([]),
    finish: vi.fn().mockResolvedValue(true), fail: vi.fn(), claimRewrite: vi.fn().mockResolvedValue(true),
    saveRewrite: vi.fn().mockResolvedValue(true), giveBackRewrite: vi.fn().mockResolvedValue(true),
  };
  const signals = { record: vi.fn() };
  const memory = { learn: vi.fn(), brief: vi.fn() };
  const performance = { writerPreferences: vi.fn(), calendarPosts: vi.fn().mockResolvedValue(new Map()) };
  const posts = {
    mapTypeToPost: async (body: unknown) => body,
    validatePosts: async () => [{ valid: true, errors: true }],
    createPost: vi.fn(), changeDate: vi.fn(),
  };
  const calendar = { existing: async () => new Map(), assertNotSending: vi.fn(), pages: async () => new Map(), save: vi.fn() };
  const captions = new CaptionService(
    store as never, profiles as never, null, channels as never, posts as never,
    { render: vi.fn(), brandKitUpdatedAt: async () => null } as never,
    { factsForWeek: async (): Promise<never[]> => [] } as never, plans, performance as never,
    signals as never, memory as never,
    { summary: async (): Promise<null> => null, summaries: async (): Promise<never[]> => [], photoForPost: async (): Promise<null> => null } as never,
    calendar as never
  );
  const blog = new BlogPostService(store as never, profiles as never, null, plans, signals as never, memory as never);
  const settled = () => provider.settle.mock.calls.map(([hold, action]) => [(hold as { serial: number }).serial, action]);
  return { ...app, captions, blog, store, week, draft, performance, signals, posts, calendar, settled, facts: factsFromProfile(fields) };
}

describe('Autumn holds at feature commit boundaries', () => {
  it('confirms the saved profile, releases replaced builds and redacts failed settlement', async () => {
    const { plans, provider, settled, repo } = features();
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    provider.settle.mockRejectedValue(new Error('private provider response'));
    const builds = {
      updateProgress: async () => ({ count: 1 }), failBuild: vi.fn(),
      finishBuild: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
    };
    const profile = new BusinessProfileService(builds as never, null, { crawl: async () => ({ pages: [] as never[] }) } as never, plans);
    for (let i = 0; i < 2; i++) {
      const ticket = await plans.claim(org, 'profileBuilds');
      await profile.runBuild(org, new URL('https://example.test/'), null,
        { name: 'demo', extract: async () => ({ raw: {}, usages: [] }) }, ticket);
      await plans.giveBack(org, ticket);
    }
    expect(settled()).toEqual([[1, 'confirm'], [2, 'release']]);
    expect(builds.finishBuild).toHaveBeenCalledBefore(provider.settle);
    expect(builds.failBuild).not.toHaveBeenCalled();
    expect(repo.giveBack).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|server-only/);
  });

  it('shows a retry that started while a stale hold was being released', async () => {
    const { captions, store, week, provider } = features();
    vi.spyOn(captions, 'runWriting').mockResolvedValue(undefined);
    await captions.startWriting(org);
    store.latestWeek.mockResolvedValueOnce(week);
    provider.settle.mockImplementationOnce(async () => {
      store.latestWeek.mockResolvedValueOnce({ ...week, startedAt: new Date() });
      return undefined;
    });
    expect((await captions.getWeek(org)).week?.status).toBe('WRITING');
    expect(store.latestWeek).toHaveBeenLastCalledWith(org);
  });

  it('stores no regular counter period and only the winning stale poll releases the old attempt', async () => {
    const { captions, store, week, settled, repo } = features();
    const decrement = vi.fn();
    const tx = {
      oursCaptionWeek: {
        findFirst: async () => ({ claimedPeriod: null as string | null }),
        updateMany: vi.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 }),
      },
      oursUsageCounter: { updateMany: decrement },
    };
    const database = { model: { $transaction: (run: (x: typeof tx) => unknown) => run(tx) } };
    const weeks = new CaptionRepository(null, null, database as never);
    store.failWeek.mockImplementation(weeks.failWeek.bind(weeks));
    const worker = vi.spyOn(captions, 'runWriting').mockResolvedValue(undefined);
    await captions.startWriting(org);
    expect(store.claimWeek).toHaveBeenCalledWith(org, expect.any(String), expect.any(String), null);
    expect(worker.mock.calls[0][6]).toHaveLength(1);
    expect(settled()).toEqual([]);
    store.latestWeek.mockResolvedValueOnce(week).mockResolvedValueOnce(week);
    await Promise.all([captions.getWeek(org), captions.getWeek(org)]);
    expect(settled()).toEqual([[1, 'release']]);
    store.claimWeek.mockResolvedValueOnce({ ...week, startedAt: new Date() });
    await captions.startWriting(org);
    const [old, retry] = worker.mock.calls;
    worker.mockRestore();
    store.finishWeek.mockResolvedValueOnce(false);
    await captions.runWriting(...old);
    await captions.runWriting(...retry);
    expect(settled()).toEqual([[1, 'release'], [2, 'confirm']]);
    expect(decrement).not.toHaveBeenCalled();
    expect(repo.giveBack).not.toHaveBeenCalled();
  });

  it('releases a lost week, preparation failure and failed writer without counting a saved week twice', async () => {
    const { plans, captions, store, performance, week, facts, settled } = features();
    store.claimWeek.mockResolvedValueOnce(null);
    await captions.startWriting(org);
    performance.writerPreferences.mockRejectedValueOnce(new Error('failed'));
    await expect(captions.startWriting(org)).rejects.toThrow('failed');
    const ticket = await plans.claim(org, 'captionWeeks');
    await captions.runWriting(org, week, [], '', new DemoCaptionWriter(), null, undefined, null, ticket);
    const next = await plans.claim(org, 'captionWeeks');
    await captions.runWriting(org, week, facts, '', new DemoCaptionWriter(), null, undefined, null, next);
    expect(store.finishWeek).toHaveBeenCalledTimes(1);
    expect(settled()).toEqual([[1, 'release'], [2, 'release'], [3, 'release'], [4, 'confirm']]);
  });

  it('releases an unsaved blog post and confirms only a committed post', async () => {
    const { plans, blog, facts, store, settled } = features();
    store.finish.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('rolled back'));
    for (const id of ['stale', 'failed', 'saved']) {
      await blog.runWriting(org, id, facts, '', [], await plans.claim(org, 'blogPosts'), new DemoBlogWriter(), null);
    }
    expect(settled()).toEqual([[1, 'release'], [2, 'release'], [3, 'confirm']]);
  });

  it.each(['caption', 'blog'])('settles %s rewrites on save, even with a billed refusal, race or later failure', async (feature) => {
    const { blog, captions, store, signals, settled } = features();
    const rewrite = () => feature === 'blog'
      ? blog.rewrite(org, 'draft', undefined, new DemoBlogWriter(), null)
      : captions.rewrite(org, 'draft', undefined, new DemoCaptionWriter(), null);
    store.claimRewrite.mockRejectedValueOnce(new Error('failed'));
    await expect(rewrite()).rejects.toThrow('failed');
    const writer = feature === 'blog' ? DemoBlogWriter.prototype : DemoCaptionWriter.prototype;
    vi.spyOn(writer, 'rewrite').mockRejectedValueOnce(new CaptionWriterWithUsageError('refused', []));
    await expect(rewrite()).rejects.toThrow('refused');
    store.saveRewrite.mockResolvedValueOnce(false);
    await expect(rewrite()).rejects.toMatchObject({ status: 409 });
    signals.record.mockRejectedValueOnce(new Error('after save'));
    await expect(rewrite()).rejects.toThrow('after save');
    await rewrite();
    expect(settled()).toEqual([[1, 'release'], [2, 'release'], [3, 'release'], [4, 'confirm'], [5, 'confirm']]);
  });

  it('does not refund or reopen a saved approved caption if follow-up work or linking fails', async () => {
    const { captions, posts, store, calendar, settled, draft } = features();
    // the version the screen showed (QA R11-003): with a graphic, no profile date and no brand kit
    const seen = captionVersion(draft, { profile: null, brandKit: null });
    posts.createPost.mockRejectedValueOnce(new Error('before save'));
    await expect(captions.approve(org, 'draft', 'sbx', undefined, seen)).rejects.toMatchObject({ status: 400 });
    calendar.save.mockResolvedValue({ posts: [{ id: 'saved' }] });
    posts.createPost.mockImplementationOnce(async (_org, body, _method, _keep, save) => {
      await save(body.posts[0], vi.fn());
      throw new Error('after save');
    });
    store.setPostId.mockRejectedValueOnce(new Error('link failed'));
    await captions.approve(org, 'draft', 'sbx', undefined, seen);
    expect(store.releaseApproval).toHaveBeenCalledTimes(1);
    expect(store.setPostId).toHaveBeenCalledWith(org, 'draft', 'saved', null, false, false);
    expect(settled()).toEqual([[1, 'release'], [2, 'confirm']]);
  });

  it('reserves all channels first, confirms only committed roots, then settles calendar republishing', async () => {
    const { plans, provider, posts, calendar, settled } = features();
    const service = new CalendarService(posts as never, calendar as never, plans);
    const body = { type: 'schedule', posts: ['a', 'b', 'c'].map((id) => ({ value: [{ id }], integration: { id } })) };
    calendar.save.mockResolvedValueOnce({ posts: [{ id: 'saved' }] }).mockRejectedValueOnce(new Error('rolled back'));
    posts.createPost.mockImplementation(async (_org, input, _method, _keep, save) => {
      expect(provider.reserve).toHaveBeenCalledTimes(3);
      for (const post of input.posts) await save(post, vi.fn());
    });
    await expect(service.createPost(org, body as never)).rejects.toThrow('rolled back');
    expect(settled()).toEqual([[1, 'confirm'], [2, 'release'], [3, 'release']]);
    let state = 'PUBLISHED';
    posts.changeDate.mockImplementation((_org, _id, _date, _action, save) => save({ state, integration: { disabled: false } }, vi.fn()));
    calendar.save.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(new Date());
    const retry = () => service.changeDate(org, 'post', '2099-08-01', 'schedule');
    await expect(retry()).rejects.toThrow('failed');
    await retry();
    expect(settled().slice(3)).toEqual([[4, 'release'], [5, 'confirm']]);
    // A failed post already used its place when it was first scheduled.
    state = 'ERROR';
    calendar.save.mockResolvedValueOnce(new Date());
    await retry();
    expect(provider.reserve).toHaveBeenCalledTimes(5);
    expect(settled()).toHaveLength(5);
  });

  it('releases earlier reservations without writing if a channel cannot be reserved', async () => {
    const { plans, provider, posts, calendar, settled } = features();
    const service = new CalendarService(posts as never, calendar as never, plans);
    provider.reserve.mockResolvedValueOnce({ serial: 1, metric: 'postsScheduled', private: 'server-only' })
      .mockRejectedValueOnce(new HttpException('private', 403));
    const body = { type: 'schedule', posts: ['a', 'b'].map((id) => ({ value: [{ id }], integration: { id } })) };
    await expect(service.createPost(org, body as never)).rejects.toThrow('fewer channels');
    expect(posts.createPost).not.toHaveBeenCalled();
    expect(settled()).toEqual([[1, 'release']]);
  });
});
