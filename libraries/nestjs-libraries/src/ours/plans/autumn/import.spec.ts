// OURS (2026-12-21): bringing workspaces from before the move into Autumn
// (step 8): a free trial keeps the days it had left, one that is over gets
// none, and anything else is left for a person. No network: fake replies.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { autumn } from './client';
import { AutumnCustomers, trialFingerprint } from './customers';
import { AutumnOutbox } from './outbox';
import { AutumnRepository, carriedTrial } from './autumn.repository';
import { autumnPlan, autumnStopped } from './access';
import { PlanService } from '../plan.service';

const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const reply = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const now = Date.UTC(2026, 11, 21, 12);
const day = 86_400_000;
const at = (offset: number) => new Date(now + offset);
const org = 'org-1';

const trial = (over: Record<string, unknown> = {}) => ({
  plan: 'trial', trialEndsAt: at(5 * day), paymentProvider: 'none', hostedScope: null, closedAt: null,
  externalId: null, billingRevision: 0, closingBy: null, ...over,
});
const customer = (subscriptions: unknown[] = [], trials_used: unknown[] = []) => ({
  id: org, env: 'sandbox', currency: 'gbp', subscriptions, balances: {}, trials_used,
});
const standard = (trialEndsAt: number) => ({
  plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null,
  trial_ends_at: trialEndsAt, started_at: now, current_period_end: trialEndsAt,
});

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_x');
  vi.stubEnv('JWT_SECRET', 'secret');
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.useFakeTimers({ now, toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('carriedTrial', () => {
  it('carries a plain free trial and leaves anything else for a person', () => {
    expect(carriedTrial(null)).toBeNull();
    expect(carriedTrial(trial())).toEqual(at(5 * day));
    expect(carriedTrial(trial({ trialEndsAt: at(-day) }))).toEqual(at(-day));
    // still running, with no end on record: a person decides
    expect(carriedTrial(trial({ trialEndsAt: null }))).toBeUndefined();
    for (const over of [
      { plan: 'scheduler-standard' }, { paymentProvider: 'stripe' }, { hostedScope: 'pilot' }, { closedAt: at(-day) },
      { externalId: 'sub_1' }, { billingRevision: 1 }, { closingBy: 'attempt' },
    ]) {
      expect(carriedTrial(trial(over))).toBeUndefined();
    }
  });
});

describe('AutumnRepository import', () => {
  const setup = () => {
    const customers = { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) };
    const plans = { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) };
    const repository = new AutumnRepository(
      { model: { oursAutumnCustomer: customers } } as never, {} as never, {} as never, {} as never,
      { model: { oursPlanSubscription: plans } } as never);
    return { repository, customers, plans };
  };

  it('adds a pending row carrying the trial, and leaves a paid plan alone', async () => {
    const { repository, customers, plans } = setup();
    plans.findUnique.mockResolvedValueOnce(trial());
    customers.findUnique.mockResolvedValueOnce({ organizationId: org, state: 'pending' });
    expect(await repository.importLegacy(org)).toEqual({ organizationId: org, state: 'pending' });
    expect(plans.findUnique.mock.calls[0][0].where).toEqual({ organizationId: org });
    expect(customers.create).toHaveBeenCalledWith({
      data: { organizationId: org, carriedTrialEndsAt: at(5 * day) }, select: { id: true },
    });
    plans.findUnique.mockResolvedValueOnce(trial({ paymentProvider: 'stripe', plan: 'scheduler-standard' }));
    expect(await repository.importLegacy(org)).toBeNull();
    expect(customers.create).toHaveBeenCalledTimes(1);
  });

  // OURS (2026-12-23): asked on every page, so it must only read
  it('says which workspaces it would bring over, without doing it', async () => {
    const { repository, customers, plans } = setup();
    const importable = async (row: unknown) => {
      plans.findUnique.mockResolvedValueOnce(row);
      return repository.importable(org);
    };
    expect(await importable(null)).toBe(true);
    expect(await importable(trial())).toBe(true);
    for (const left of [{ trialEndsAt: null }, { billingRevision: 1 }, { externalId: 'x' }, { closingBy: 'x' }, { plan: 'growth' }]) {
      expect(await importable(trial(left))).toBe(false);
    }
    expect(customers.create).not.toHaveBeenCalled();
  });

  it('never brings in the scheduler sandbox workspace', async () => {
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', org);
    const { repository, customers, plans } = setup();
    expect(await repository.importLegacy(org)).toBeNull();
    expect(await repository.importable(org)).toBe(false);
    expect(plans.findUnique).not.toHaveBeenCalled();
    expect(customers.create).not.toHaveBeenCalled();
  });

  it('gives a workspace with no plan yet Standard’s own trial, and is safe to run twice', async () => {
    const { repository, customers, plans } = setup();
    plans.findUnique.mockResolvedValueOnce(null);
    customers.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('clash', { code: 'P2002', clientVersion: 'test' }));
    customers.findUnique.mockResolvedValueOnce({ organizationId: org, state: 'ready' });
    expect(await repository.importLegacy(org)).toEqual({ organizationId: org, state: 'ready' });
    expect(customers.create.mock.calls[0][0].data).toEqual({ organizationId: org, carriedTrialEndsAt: null });
  });

  it('reports what is still to come, naming only the workspaces left for a person', async () => {
    const { repository, customers, plans } = setup();
    plans.findMany.mockResolvedValueOnce([
      { organizationId: 'a', ...trial() },
      { organizationId: 'b', ...trial({ trialEndsAt: at(-day) }) },
      { organizationId: 'c', ...trial({ paymentProvider: 'stripe' }) },
      { organizationId: 'e', ...trial() },
    ]);
    customers.findMany.mockResolvedValueOnce([{ organizationId: 'e' }]);
    expect(await repository.importReport(at(0))).toEqual({ inTrial: 1, trialOver: 1, forAPerson: ['c'], more: false });
    expect(plans.findMany.mock.calls[0][0]).toMatchObject({ where: { closedAt: null }, take: 5001 });
    expect(customers.findMany.mock.calls[0][0].where).toEqual({ organizationId: { in: ['a', 'b', 'c', 'e'] } });
  });

  it('says when there were more workspaces than it read', async () => {
    const { repository, plans } = setup();
    plans.findMany.mockResolvedValueOnce([{ organizationId: 'a', ...trial() }, { organizationId: 'b', ...trial() }]);
    expect(await repository.importReport(at(0), 1)).toEqual({ inTrial: 1, trialOver: 0, forAPerson: [], more: true });
  });

  it('hands the carried trial to the worker that claims the row', async () => {
    const { repository, customers } = setup();
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    Object.assign(customers, { updateMany });
    customers.findUnique.mockResolvedValueOnce({ attempts: 1, carriedTrialEndsAt: at(5 * day) });
    expect(await repository.claimPending(org, at(0))).toMatchObject({ attempts: 1, carriedTrialEndsAt: at(5 * day) });
  });
});

describe('AutumnCustomers with a carried trial', () => {
  const setup = (carriedTrialEndsAt: Date, claimTrial = true) => {
    const repository = {
      claimPending: vi.fn().mockResolvedValue({ attempts: 1, lease: at(120_000), carriedTrialEndsAt }),
      claimTrial: vi.fn().mockResolvedValue(claimTrial),
      owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo@bakery.test' }),
      save: vi.fn(), retryPending: vi.fn().mockResolvedValue(undefined), closure: vi.fn().mockResolvedValue(null),
    };
    return { repository, customers: new AutumnCustomers(repository as never, new AutumnOutbox(repository as never), {} as never, {} as never, { planChanged: async () => {} } as never) };
  };

  it('carries the days it had left, rounded up and never more than it was given, and never charges at the end', async () => {
    // the length of a trial we give today has no say in it
    vi.stubEnv('OURS_TRIAL_DAYS', '7');
    for (const [ends, days] of [[5 * day - 3_600_000, 5], [30 * day, 14]] as const) {
      request.mockReset();
      const { repository, customers } = setup(at(ends));
      request.mockResolvedValueOnce(reply(customer()))
        .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
        .mockResolvedValueOnce(reply(customer([standard(now + days * day)])));
      expect(await customers.create(org)).toBe(true);
      expect(calls()[1].body).toEqual({
        customer_id: org, plan_id: 'standard', redirect_mode: 'if_required',
        customize: { free_trial: { duration_length: days, duration_type: 'day', card_required: false, on_end: 'revert' } },
      });
      expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'trialing' }), expect.any(Date));
    }
  });

  it('keeps a trial given before the move even when the address had another', async () => {
    const { repository, customers } = setup(at(3 * day), false);
    request.mockResolvedValueOnce(reply(customer([], [{ plan_id: 'standard', customer_id: 'org-2', fingerprint: 'kt1_x' }])))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(customer([standard(now + 3 * day)])));
    expect(await customers.create(org)).toBe(true);
    expect(calls()[1].body.customize.free_trial.duration_length).toBe(3);
  });

  it('records the address of a carried trial when it can', async () => {
    const { repository, customers } = setup(at(3 * day));
    request.mockResolvedValueOnce(reply(customer()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(customer([standard(now + 3 * day)])));
    expect(await customers.create(org)).toBe(true);
    expect(repository.claimTrial).toHaveBeenCalledWith(org, trialFingerprint('jo@bakery.test'));
  });

  it('starts no second trial when this workspace already had its own in Autumn', async () => {
    const { repository, customers } = setup(at(3 * day));
    request.mockResolvedValueOnce(reply(customer([], [{ plan_id: 'standard', customer_id: org }])));
    expect(await customers.create(org)).toBe(true);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'none' }), expect.any(Date));
  });

  it('treats a trial ending this very moment as over', async () => {
    const { customers } = setup(at(0));
    request.mockResolvedValueOnce(reply(customer()));
    expect(await customers.create(org)).toBe(true);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
  });

  it('gives a trial that is over no new one, and records its address', async () => {
    const { repository, customers } = setup(at(-day));
    request.mockResolvedValueOnce(reply(customer()));
    expect(await customers.create(org)).toBe(true);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
    expect(repository.claimTrial).toHaveBeenCalled();
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'none', planId: null }), expect.any(Date));
  });

  it('never saves a carried trial that asks for payment or does not start', async () => {
    for (const [attached, after] of [
      [{ customer_id: org, payment_url: 'https://checkout.stripe.com/x' }, null],
      [{ customer_id: org, payment_url: null }, customer()],
    ]) {
      const { repository, customers } = setup(at(3 * day));
      request.mockReset().mockResolvedValueOnce(reply(customer())).mockResolvedValueOnce(reply(attached));
      if (after) request.mockResolvedValueOnce(reply(after));
      expect(await customers.create(org)).toBe(false);
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.retryPending).toHaveBeenCalled();
    }
  });
});

describe('AutumnRepository.closure', () => {
  const setup = (row: unknown) => new AutumnRepository(
    {} as never, {} as never, {} as never, {} as never,
    { model: { oursPlanSubscription: { findUnique: vi.fn().mockResolvedValue(row) } } } as never);

  it('reads closed, held and lapsed holds from the plan row', async () => {
    expect(await setup(null).closure(org, at(0))).toBeNull();
    expect(await setup({ closedAt: at(-day), closingBy: null, closingUntil: null }).closure(org, at(0))).toBe('closed');
    expect(await setup({ closedAt: null, closingBy: 'a', closingUntil: null }).closure(org, at(0))).toBe('closing');
    expect(await setup({ closedAt: null, closingBy: 'a', closingUntil: at(60_000) }).closure(org, at(0))).toBe('closing');
    expect(await setup({ closedAt: null, closingBy: 'a', closingUntil: at(0) }).closure(org, at(0))).toBeNull();
  });
});

describe('the start-up report', () => {
  const setup = (report: unknown) => {
    const repository = { importReport: vi.fn().mockImplementation(report as never) };
    const customers = new AutumnCustomers(repository as never, {} as never, {} as never, {} as never, {} as never);
    const log = vi.spyOn((customers as unknown as { logger: { log: () => void } }).logger, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn((customers as unknown as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
    return { customers, log, warn };
  };

  it('logs counts and only the ids left for a person', async () => {
    const { customers, log } = setup(async () => ({ inTrial: 2, trialOver: 1, forAPerson: ['org-9'], more: true }));
    await customers.reportImport();
    expect(log.mock.calls[0][0]).toBe('Autumn import still to come: 2 in a free trial (days left carried over), ' +
      '1 with the trial over (no plan). Left for a person: org-9. Only the first 5,000 workspaces were read.');
  });

  it('never throws when the database can’t be read', async () => {
    const { customers, warn } = setup(async () => { throw new Error('down'); });
    await expect(customers.reportImport()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('Autumn import: the report could not be read.');
  });

  it('isn’t run outside autumn mode', () => {
    vi.stubEnv('OURS_BILLING_MODE', '');
    const { customers } = setup(async () => ({}));
    customers.onApplicationBootstrap();
    expect((customers as unknown as { repository: { importReport: () => void } }).repository.importReport).not.toHaveBeenCalled();
  });
});

describe('access while the import is under way', () => {
  const row = (over: Record<string, unknown>) => ({
    organizationId: org, state: 'pending', planId: null, status: 'none', trialEndsAt: null, periodEnd: null,
    currency: null, balances: null, createdAt: at(-day), carriedTrialEndsAt: null, ...over,
  }) as never;

  it('keeps a carried trial running and pauses one that is over, without waiting for Autumn', () => {
    expect(autumnPlan(row({ carriedTrialEndsAt: at(3 * day) }), at(0)).status).toBe('trial');
    expect(autumnPlan(row({ carriedTrialEndsAt: at(1) }), at(0)).status).toBe('trial');
    // Autumn still lists it just after its end, which reads as a paid plan: it never is
    const listed = { state: 'ready', planId: 'standard', status: 'active', carriedTrialEndsAt: at(-1), trialEndsAt: at(-1) };
    expect(autumnPlan(row(listed), at(0)).status).toBe('ended');
    // Standard bought afterwards has no trial end
    expect(autumnPlan(row({ ...listed, trialEndsAt: null }), at(0)).status).toBe('active');
    // a trial with a card does carry on into the paid plan
    expect(autumnPlan(row({ ...listed, carriedTrialEndsAt: null }), at(0)).status).toBe('active');
    expect(autumnPlan(row({ carriedTrialEndsAt: at(0) }), at(0)).status).toBe('ended');
    const over = autumnPlan(row({ carriedTrialEndsAt: at(-1) }), at(0));
    expect(over.status).toBe('ended');
    expect(autumnStopped(over.row.billedBy, false)).toMatch(/don’t have a plan at the moment/);
    // set aside after its business closed
    expect(autumnPlan(row({ state: 'closed' }), at(0)).status).toBe('ended');
  });

  it('brings a workspace in the first time its plan is read', async () => {
    const autumnRows = { find: vi.fn().mockResolvedValue(null), importLegacy: vi.fn().mockResolvedValue(row({ carriedTrialEndsAt: at(3 * day) })) };
    const plans = { getPlan: vi.fn() };
    const service = new PlanService(plans as never, {} as never, undefined, autumnRows as never);
    const current = await service.current(org);
    expect(autumnRows.importLegacy).toHaveBeenCalledWith(org);
    expect(current.status).toBe('trial');
    expect(plans.getPlan).not.toHaveBeenCalled();
  });
});
