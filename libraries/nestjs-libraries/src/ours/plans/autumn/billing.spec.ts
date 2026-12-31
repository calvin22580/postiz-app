// OURS (2026-12-20): Autumn billing client, customers, local copy and usage
// outbox. No credentials, customer data or network: fake Autumn replies in the
// shape read from Autumn's test side on 20/12/2026.
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autumn, autumnKey, AutumnUnavailable } from './client';
import { AutumnCustomers, AutumnPlanState, planState, trialFingerprint } from './customers';
import { AutumnOutbox } from './outbox';
import { AutumnRepository, nextCheck, reminderPayment, retryDelay, USAGE_WINDOW } from './autumn.repository';
import { Prisma } from '@prisma/client';
import { TrialChannelRepository } from '../../trial-channels/trial.channel.repository';

const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const now = Date.UTC(2026, 11, 20, 12);
const day = 86_400_000;
const org = 'org-1';

function standard(overrides: Record<string, unknown> = {}) {
  return {
    plan_id: 'standard', status: 'active', add_on: false, scope: 'customer', past_due: false, canceled_at: null,
    trial_ends_at: now + 14 * day, started_at: now, current_period_end: now + 14 * day, ...overrides,
  };
}
function customer(subscriptions: unknown[] = [], extra: Record<string, unknown> = {}) {
  return {
    id: org, env: 'sandbox', currency: 'gbp', subscriptions,
    balances: subscriptions.length ? {
      channels: { feature_id: 'channels', granted: 5, remaining: 4, usage: 1, unlimited: false, next_reset_at: null },
      posts_scheduled: {
        feature_id: 'posts_scheduled', granted: 1_000_000, remaining: 999_990, usage: 10,
        unlimited: false, next_reset_at: now + 14 * day,
      },
    } : {},
    trials_used: [], ...extra,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('OURS_BILLING_MODE', 'autumn');
  vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_test_fake');
  vi.stubEnv('OURS_AUTUMN_ALLOW_LIVE', '');
  vi.stubEnv('JWT_SECRET', 'test-secret');
  vi.useFakeTimers({ now, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('autumnKey', () => {
  it('takes a test key in Autumn mode only', () => {
    expect(autumnKey().env).toBe('sandbox');
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    expect(() => autumnKey()).toThrow(AutumnUnavailable);
  });

  it('takes a live key only with the explicit flag', () => {
    vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_live_fake');
    expect(() => autumnKey()).toThrow(AutumnUnavailable);
    vi.stubEnv('OURS_AUTUMN_ALLOW_LIVE', 'yes');
    expect(() => autumnKey()).toThrow(AutumnUnavailable);
    vi.stubEnv('OURS_AUTUMN_ALLOW_LIVE', 'true');
    expect(autumnKey().env).toBe('live');
  });

  // OURS (2026-12-21): a test key left in place when the settings say live
  it('refuses a test key once the settings say live', () => {
    vi.stubEnv('OURS_AUTUMN_ALLOW_LIVE', 'true');
    expect(() => autumnKey()).toThrow(AutumnUnavailable);
  });

  it('refuses a missing or malformed key', () => {
    for (const key of ['', 'sk_test_x', 'am_sk_test_', 'am_sk_test_a b']) {
      vi.stubEnv('AUTUMN_SECRET_KEY', key);
      expect(() => autumnKey()).toThrow(AutumnUnavailable);
    }
  });
});

describe('Autumn client', () => {
  it('creates customers with the business name, address and fingerprint', async () => {
    request.mockResolvedValueOnce(reply(customer()));
    await autumn.getOrCreateCustomer({ customerId: org, name: 'Bakery', email: 'a@b.test', fingerprint: 'kt1_x' });
    const [url, options] = request.mock.calls[0];
    expect(url).toBe(api + 'customers.get_or_create');
    expect(options?.headers).toMatchObject({ Authorization: 'Bearer am_sk_test_fake', 'x-api-version': '2.6.0' });
    expect(calls()[0].body).toEqual({
      customer_id: org, name: 'Bakery', email: 'a@b.test', fingerprint: 'kt1_x', expand: ['trials_used'],
    });
  });

  // OURS (2026-12-22)
  it('logs why a call failed: Autumn’s status and error code, and nothing else', async () => {
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      request.mockResolvedValueOnce(reply({ code: 'rate_limit_exceeded', message: 'private detail for jo@bakery.test' }, 429))
        .mockResolvedValueOnce(reply({ code: 'Private: jo@bakery.test' }, 400))
        .mockResolvedValueOnce(reply({ private: 'detail' }))
        .mockRejectedValueOnce(new Error('private network detail'))
        .mockResolvedValueOnce(reply({ ...customer(), id: 'someone-else' }));
      for (let i = 0; i < 5; i++) await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
      vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_live_wrong_side');
      await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
      expect(request).toHaveBeenCalledTimes(5);
      expect(warn.mock.calls.map(([line]) => line)).toEqual([
        'Autumn customers.get failed: 429 rate_limit_exceeded',
        'Autumn customers.get failed: 400',
        'Autumn customers.get failed: a reply we don’t recognise',
        'Autumn customers.get failed: no answer',
        'Autumn customers.get failed: a reply we don’t recognise',
        'Autumn customers.get failed: no usable key',
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('never uses a customer from the other side', async () => {
    request.mockResolvedValueOnce(reply({ ...customer(), env: 'live' }));
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
  });

  it('hides what Autumn or the network says when a call fails', async () => {
    request.mockResolvedValueOnce(reply({ message: 'private detail' }, 500));
    const error = await autumn.getCustomer(org).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AutumnUnavailable);
    expect(JSON.stringify((error as AutumnUnavailable).getResponse())).not.toContain('private');
    request.mockRejectedValueOnce(new Error('private network detail'));
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockResolvedValueOnce(reply({ id: org }));
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    // a reply without the trials used is not read as "none used"
    const { trials_used: _, ...withoutTrials } = customer();
    request.mockResolvedValueOnce(reply(withoutTrials));
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
  });

  it('refuses a reply about another customer', async () => {
    request.mockResolvedValueOnce(reply({ ...customer(), id: 'org-2' }));
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
  });

  it('makes no call without a usable key', async () => {
    vi.stubEnv('AUTUMN_SECRET_KEY', 'am_sk_live_fake');
    await expect(autumn.getCustomer(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    expect(request).not.toHaveBeenCalled();
  });

  it('tracks usage once: a repeated key counts as sent', async () => {
    request.mockResolvedValueOnce(reply({}, 202));
    await autumn.track({ customerId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: 'post:1' });
    expect(calls()[0]).toEqual({ method: 'balances.track', body: {
      customer_id: org, feature_id: 'posts_scheduled', value: 1, idempotency_key: 'post:1', overage_behavior: 'overflow',
    } });
    request.mockResolvedValueOnce(reply({ code: 'duplicate_idempotency_key' }, 409));
    await expect(autumn.track({ customerId: org, featureId: 'x', value: 1, idempotencyKey: 'k' })).resolves.toBeUndefined();
    request.mockResolvedValueOnce(reply({ code: 'something_else' }, 409));
    await expect(autumn.track({ customerId: org, featureId: 'x', value: 1, idempotencyKey: 'k' }))
      .rejects.toBeInstanceOf(AutumnUnavailable);
  });

  it('reserves with a lock and finalises it', async () => {
    request.mockResolvedValueOnce(reply({ allowed: false })).mockResolvedValueOnce(reply({ success: true }));
    const expiresAt = new Date(now + 600_000);
    expect(await autumn.reserve({ customerId: org, featureId: 'ai_credits', value: 5, lockId: 'l1', expiresAt })).toBe(false);
    await autumn.finalize({ customerId: org, lockId: 'l1', action: 'release' });
    request.mockResolvedValueOnce(reply({ success: false }));
    await expect(autumn.finalize({ customerId: org, lockId: 'l1', action: 'confirm' }))
      .rejects.toBeInstanceOf(AutumnUnavailable);
    expect(calls().slice(0, 2)).toEqual([
      { method: 'balances.check', body: {
        customer_id: org, feature_id: 'ai_credits', required_balance: 5, send_event: true,
        lock: { enabled: true, lock_id: 'l1', expires_at: +expiresAt },
      } },
      { method: 'balances.finalize', body: { customer_id: org, lock_id: 'l1', action: 'release' } },
    ]);
  });
});

describe('trialFingerprint', () => {
  it('treats one person\'s address variants as one', () => {
    const base = trialFingerprint('jo.smith@gmail.com');
    for (const variant of ['JoSmith@gmail.com', 'jo.smith+shop@googlemail.com', ' j.o.smith@Gmail.com ']) {
      expect(trialFingerprint(variant)).toBe(base);
    }
    expect(trialFingerprint('jo.smith+a@bakery.test')).toBe(trialFingerprint('jo.smith@bakery.test'));
    expect(trialFingerprint('jo.smith@bakery.test')).not.toBe(trialFingerprint('josmith@bakery.test'));
    expect(base).toMatch(/^kt1_[0-9a-f]{64}$/);
    expect(base).not.toContain('smith');
    // keyed: another secret gives another hash, and no secret gives none
    expect(trialFingerprint('jo.smith@gmail.com', 'other')).not.toBe(base);
    vi.stubEnv('JWT_SECRET', '');
    expect(() => trialFingerprint('jo@bakery.test')).toThrow(AutumnUnavailable);
  });
});

describe('planState', () => {
  it('reads a currency that isn’t a code as none', async () => {
    for (const [currency, expected] of [['gbp', 'gbp'], ['pounds', null], [null, null]] as const) {
      request.mockResolvedValueOnce(reply({ ...customer(), currency }));
      expect((await autumn.getCustomer(org)).currency).toBe(expected);
    }
  });

  it('reads trial, paid, unpaid, cancelling and no plan', () => {
    const parse = (sub?: Record<string, unknown>) => planState(customer(sub ? [standard(sub)] : []) as never, now);
    expect(parse({})).toMatchObject({
      planId: 'standard', status: 'trialing', trialEndsAt: new Date(now + 14 * day), currency: 'gbp',
      balances: { channels: { granted: 5, remaining: 4, resetsAt: null } },
    });
    expect(parse({ trial_ends_at: null }).status).toBe('active');
    expect(parse({ trial_ends_at: now - day }).status).toBe('active');
    expect(parse({ trial_ends_at: null, past_due: true }).status).toBe('past_due');
    expect(parse({ trial_ends_at: null, canceled_at: now }).status).toBe('canceling');
    // cancelled or unpaid during the trial shows as that, not as "in trial"
    expect(parse({ canceled_at: now }).status).toBe('canceling');
    expect(parse({ past_due: true }).status).toBe('past_due');
    expect(parse()).toMatchObject({ planId: null, status: 'none', trialEndsAt: null });
    expect(parse({ status: 'scheduled', started_at: now + 14 * day }).status).toBe('none');
    expect(parse({ plan_id: 'ks_scheduler_standard_v1' }).status).toBe('none');
  });

  it('refuses to guess between two Standard subscriptions', () => {
    expect(() => planState(customer([standard(), standard()]) as never, now)).toThrow(AutumnUnavailable);
  });
});

const lease = (attempts: number) => ({ attempts, lease: new Date(now + 120_000) });

function fakeRepository() {
  return {
    claimPending: vi.fn().mockResolvedValue(lease(1)),
    claimTrial: vi.fn().mockResolvedValue(true),
    owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo+x@bakery.test' }),
    save: vi.fn().mockResolvedValue(undefined),
    retryPending: vi.fn().mockResolvedValue(undefined),
    duePending: vi.fn().mockResolvedValue([]),
    dueUsage: vi.fn().mockResolvedValue([]),
    claimUsage: vi.fn().mockResolvedValue(lease(1)),
    usageSent: vi.fn().mockResolvedValue(undefined),
    retryUsage: vi.fn().mockResolvedValue(undefined),
    stuckUsage: vi.fn().mockResolvedValue(0),
    dueReminders: vi.fn().mockResolvedValue([]),
    claimReminder: vi.fn().mockResolvedValue(true),
    staleReady: vi.fn().mockResolvedValue([]),
    claimStale: vi.fn().mockResolvedValue(lease(1)),
    retryStale: vi.fn().mockResolvedValue(undefined),
    importReport: vi.fn().mockResolvedValue({ inTrial: 0, trialOver: 0, forAPerson: [], more: false }),
    closure: vi.fn().mockResolvedValue(null),
    find: vi.fn().mockResolvedValue(null),
    setAsideClosed: vi.fn().mockResolvedValue(undefined),
  };
}

describe('AutumnCustomers', () => {
  const setup = () => {
    const repository = fakeRepository();
    const outbox = new AutumnOutbox(repository as never);
    const notices = { changed: vi.fn().mockResolvedValue(undefined) };
    const plans = { remindLateRefunds: vi.fn().mockResolvedValue(undefined), closeRefunded: vi.fn().mockResolvedValue(undefined), noteReview: vi.fn().mockResolvedValue(undefined) };
    const adResults = { planChanged: vi.fn().mockResolvedValue(undefined) };
    return { repository, notices, adResults, plans, customers: new AutumnCustomers(repository as never, outbox, notices as never, plans as never, adResults as never) };
  };

  // OURS (2026-12-23)
  it('emails support about a customer with Standard twice, and still guesses nothing', async () => {
    const { repository, plans, customers } = setup();
    request.mockImplementation(async () => reply(customer([standard({ started_at: now - 1000 }), standard({ started_at: now })])));
    await expect(customers.sync(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    expect(plans.noteReview).toHaveBeenCalledWith('autumn', expect.objectContaining({
      orgId: org, kind: 'two-plans', advice: 'two-plans', reference: `two_${org}_${now}`,
    }));
    // the same entry whatever order they come in, and a new one for a third
    const references = () => plans.noteReview.mock.calls.map(([, note]) => note.reference);
    request.mockImplementation(async () => reply(customer([standard({ started_at: now }), standard({ started_at: now - 1000 })])));
    await expect(customers.sync(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    request.mockImplementation(async () => reply(customer([0, 1000, -1000].map((ms) => standard({ started_at: now + ms })))));
    await expect(customers.sync(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    expect(references()).toEqual([`two_${org}_${now}`, `two_${org}_${now}`, `two_${org}_${now + 1000}`]);
    // also while the workspace is still being set up
    plans.noteReview.mockClear();
    expect(await customers.create(org)).toBe(false);
    expect(references()).toEqual([`two_${org}_${now + 1000}`]);
    expect(repository.save).not.toHaveBeenCalled();
    // an old one that has ended doesn't count
    plans.noteReview.mockClear();
    request.mockImplementation(async () => reply(customer([standard({ status: 'expired' }), standard()])));
    await customers.sync(org);
    expect(plans.noteReview).not.toHaveBeenCalled();
  });

  it('creates the customer with no plan, and neither starts nor claims the free trial', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply(customer()));
    expect(await customers.create(org)).toBe(true);
    // the owner starts it on the plan screen, with a card
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
    expect(calls()[0].body.fingerprint).toBe(trialFingerprint('jo@bakery.test'));
    expect(repository.claimTrial).not.toHaveBeenCalled();
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'none', planId: null }), new Date(now));
  });

  // OURS (2026-12-23)
  it('looks for refunds asked for a week ago on every sweep, and carries on when that fails', async () => {
    const { plans, customers } = setup();
    vi.spyOn((customers as unknown as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
    await customers.sweep();
    expect(plans.remindLateRefunds).toHaveBeenCalledWith('autumn', new Date(now - 7 * day));
    plans.remindLateRefunds.mockRejectedValueOnce(new Error('database'));
    await expect(customers.sweep()).resolves.toBeUndefined();
    // and closes the ones that are finished, whatever happened to those
    expect(plans.closeRefunded.mock.calls).toEqual([['autumn'], ['autumn']]);
    plans.closeRefunded.mockRejectedValueOnce(new Error('database'));
    await expect(customers.sweep()).resolves.toBeUndefined();
  });

  it('keeps a workspace pending when a retry finds a plan that started without a trial', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null })])));
    expect(await customers.create(org)).toBe(false);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('does not attach again when the plan is already there', async () => {
    const { customers } = setup();
    request.mockResolvedValueOnce(reply(customer([standard()], { trials_used: [{ plan_id: 'standard' }] })));
    await customers.create(org);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
  });

  it('leaves the workspace pending for a retry when Autumn fails', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply({}, 503));
    expect(await customers.create(org)).toBe(false);
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.retryPending).toHaveBeenCalledWith(org, lease(1), new Date(now));
  });

  it('waits for the owner, and for another worker that holds the claim', async () => {
    const { repository, customers } = setup();
    repository.owner.mockResolvedValueOnce(null);
    expect(await customers.create(org)).toBe(false);
    repository.claimPending.mockResolvedValueOnce(null);
    expect(await customers.create(org)).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('sweeps pending workspaces, then usage, and never throws', async () => {
    const { repository, customers } = setup();
    repository.duePending.mockResolvedValueOnce([org]);
    request.mockResolvedValueOnce(reply({}, 500));
    await expect(customers.sweep()).resolves.toBeUndefined();
    expect(repository.retryPending).toHaveBeenCalled();
    expect(repository.dueUsage).toHaveBeenCalled();
    // a failure on customers still sends usage
    repository.duePending.mockRejectedValueOnce(new Error('db down'));
    await expect(customers.sweep()).resolves.toBeUndefined();
    expect(repository.dueUsage).toHaveBeenCalledTimes(2);
  });

  it('reads again each claimed workspace that is due', async () => {
    const { repository, customers } = setup();
    repository.staleReady.mockResolvedValueOnce(['org-a', 'org-b', 'org-c']);
    repository.claimStale.mockResolvedValueOnce(lease(1)).mockResolvedValueOnce(null).mockResolvedValueOnce(lease(1));
    request.mockResolvedValueOnce(reply(customer([standard()], { id: 'org-a' })))
      .mockResolvedValueOnce(reply(customer([], { id: 'org-c' })));
    await expect(customers.sweep()).resolves.toBeUndefined();
    expect(repository.staleReady).toHaveBeenCalledWith(new Date(now));
    expect(repository.claimStale).toHaveBeenCalledWith('org-b', new Date(now));
    // org-b is being checked elsewhere
    expect(calls().map((c) => c.body.customer_id)).toEqual(['org-a', 'org-c']);
    expect(repository.save).toHaveBeenCalledWith('org-a', expect.objectContaining({ status: 'trialing' }), new Date(now));
    expect(repository.retryStale).not.toHaveBeenCalled();
  });

  it('backs off a failed check and ends the batch there, never throwing', async () => {
    const { repository, customers } = setup();
    repository.staleReady.mockResolvedValueOnce(['org-a', 'org-b']);
    request.mockResolvedValueOnce(reply({}, 500));
    await expect(customers.sweep()).resolves.toBeUndefined();
    expect(repository.retryStale).toHaveBeenCalledWith('org-a', lease(1), new Date(now));
    expect(repository.claimStale).toHaveBeenCalledTimes(1);
    expect(repository.save).not.toHaveBeenCalled();
    repository.staleReady.mockRejectedValueOnce(new Error('db down'));
    await expect(customers.sweep()).resolves.toBeUndefined();
  });

  it('records when Autumn was read, not when the copy was saved', async () => {
    const { repository, customers } = setup();
    request.mockImplementationOnce(async () => {
      vi.setSystemTime(now + 5_000);
      return reply(customer([standard()]));
    });
    await customers.sync(org);
    expect(repository.save).toHaveBeenCalledWith(org, expect.anything(), new Date(now));
  });

  it('runs one sweep at a time', async () => {
    const { repository, customers } = setup();
    let release!: (ids: string[]) => void;
    repository.duePending.mockReturnValueOnce(new Promise((r) => (release = r)));
    const first = customers.sweep();
    expect(customers.sweep()).toBe(first);
    release([]);
    await first;
    expect(repository.duePending).toHaveBeenCalledTimes(1);
  });

  it('starts the sweep only in Autumn mode', () => {
    const spy = vi.spyOn(global, 'setInterval');
    try {
      vi.stubEnv('OURS_BILLING_MODE', 'stripe');
      setup().customers.onApplicationBootstrap();
      expect(spy).not.toHaveBeenCalled();
      vi.stubEnv('OURS_BILLING_MODE', 'autumn');
      const { customers } = setup();
      customers.onApplicationBootstrap();
      expect(spy).toHaveBeenCalledWith(expect.any(Function), 60_000);
      customers.onModuleDestroy();
    } finally {
      spy.mockRestore();
    }
  });

  // OURS (2026-12-23)
  it('reads each plan again before its reminder, and carries on in a minute when one fails', async () => {
    const { repository, notices, customers } = setup();
    const warn = vi.spyOn(customers['logger'], 'warn').mockImplementation(() => undefined);
    const remind = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('private'));
    Object.assign(notices, { remind });
    // org-x: another worker has it
    repository.claimReminder.mockImplementation(async (id: string) => id !== 'org-x');
    repository.dueReminders.mockResolvedValueOnce(['org-x', 'org-a', 'org-b', 'org-c']).mockResolvedValueOnce(['org-d', 'org-e']);
    request.mockImplementation(async (_, options) => {
      const { customer_id } = JSON.parse(String(options?.body));
      return customer_id === 'org-d' ? reply({}, 500) : reply({ ...customer([standard()]), id: customer_id });
    });
    await customers.sweep();
    expect(repository.save.mock.calls.map(([id]) => id)).toEqual(['org-a', 'org-b']);
    expect(remind.mock.calls).toEqual([['org-a'], ['org-b']]);
    // Autumn doesn't answer: nothing is sent on an old read
    await customers.sweep();
    expect(repository.claimReminder.mock.calls.map(([id]) => id)).toEqual(['org-x', 'org-a', 'org-b', 'org-d']);
    expect(remind).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('private');
  });

  it('syncs the local copy from Autumn', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null })])));
    expect((await customers.sync(org)).status).toBe('active');
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'active' }), expect.any(Date));
    request.mockResolvedValueOnce(reply({}, 500));
    await expect(customers.sync(org)).rejects.toBeInstanceOf(AutumnUnavailable);
  });
});

describe('AutumnOutbox', () => {
  const row = (id: string, attempts = 0) => ({
    id, organizationId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: 'post:' + id, attempts,
  });

  it('sends each due count with its key, and retries failures later', async () => {
    const repository = fakeRepository();
    repository.dueUsage.mockResolvedValueOnce([row('a'), row('b', 2), row('c')]);
    repository.claimUsage.mockImplementation(async (id: string) => (id === 'c' ? null : lease(id === 'b' ? 3 : 1)));
    request.mockResolvedValueOnce(reply({}, 202)).mockResolvedValueOnce(reply({}, 500));
    await new AutumnOutbox(repository as never).flush();
    expect(calls().map((c) => c.body.idempotency_key)).toEqual(['post:a', 'post:b']);
    expect(repository.usageSent).toHaveBeenCalledTimes(1);
    expect(repository.usageSent).toHaveBeenCalledWith('a', expect.any(Date));
    expect(repository.retryUsage).toHaveBeenCalledWith('b', lease(3), new Date(now));
  });

  it('never throws when the database fails', async () => {
    const repository = fakeRepository();
    repository.dueUsage.mockRejectedValueOnce(new Error('db down'));
    await expect(new AutumnOutbox(repository as never).flush()).resolves.toBeUndefined();
  });

  it('records usage in the caller\'s transaction', async () => {
    const repository = { recordUsage: vi.fn() };
    const tx = {} as never;
    await new AutumnOutbox(repository as never).record(tx, org, 'posts_scheduled', 1, 'post:1');
    expect(repository.recordUsage).toHaveBeenCalledWith(tx, {
      organizationId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: 'post:1',
    });
  });

  it('backs off 1, 2, 4 … minutes, at most an hour', () => {
    expect([1, 2, 3, 7, 8, 30].map((n) => retryDelay(n) / 60_000)).toEqual([1, 2, 4, 60, 60, 60]);
  });
});

describe('sign-up', () => {
  function fakeTx() {
    return {
      organization: { update: vi.fn() },
      oursUsageCounter: { create: vi.fn() },
      oursAutumnCustomer: { create: vi.fn() },
    };
  }
  const signups = (tx: ReturnType<typeof fakeTx>) => new TrialChannelRepository(
    {} as never, { model: { $transaction: (fn: (t: unknown) => unknown) => fn(tx) } } as never);

  it('marks a new workspace for an Autumn customer in the same transaction', async () => {
    const tx = fakeTx();
    await signups(tx).createWorkspace(async () => ({ id: org }));
    expect(tx.oursAutumnCustomer.create).toHaveBeenCalledWith({ data: { organizationId: org }, select: { id: true } });
  });

  it('leaves other billing modes alone', async () => {
    vi.stubEnv('OURS_BILLING_MODE', 'stripe');
    const tx = fakeTx();
    await signups(tx).createWorkspace(async () => ({ id: org }));
    expect(tx.oursAutumnCustomer.create).not.toHaveBeenCalled();
  });
});

describe('AutumnRepository', () => {
  const at = new Date(now);
  function setup() {
    const customers = {
      upsert: vi.fn(), create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }), update: vi.fn(),
    };
    const outbox = {
      groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }), count: vi.fn().mockResolvedValue(0), aggregate: vi.fn(),
      createMany: vi.fn(async ({ data }: { data: unknown[] }) => ({ count: data.length })),
    };
    const post = { findMany: vi.fn().mockResolvedValue([]) };
    const sends = { findMany: vi.fn().mockResolvedValue([]) };
    const organization = { findFirst: vi.fn() };
    const reviews = { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) };
    const repository = new AutumnRepository(
      { model: { oursAutumnCustomer: customers } } as never,
      { model: { oursUsageOutbox: outbox, post, oursPostSend: sends } } as never,
      { model: { organization } } as never,
      { model: { oursBillingReview: reviews } } as never,
      { model: { oursPlanSubscription: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]) } } } as never);
    return { repository, customers, outbox, post, sends, organization, reviews };
  }

  // OURS (2026-12-27): the limit on posts in a free trial
  it('adds up every use recorded since the trial started, sent or not, in the save’s own transaction when there is one', async () => {
    const { repository, outbox } = setup();
    outbox.aggregate.mockResolvedValue({ _sum: { value: 149 } });
    expect(await repository.usedSince(org, 'posts_scheduled', at)).toBe(149);
    expect(outbox.aggregate).toHaveBeenCalledWith({
      where: { organizationId: org, featureId: 'posts_scheduled', createdAt: { gte: at } }, _sum: { value: true },
    });
    const tx = { oursUsageOutbox: { aggregate: vi.fn().mockResolvedValue({ _sum: { value: null } }) } };
    expect(await repository.usedSince(org, 'posts_scheduled', null, tx as never)).toBe(0);
    expect(outbox.aggregate).toHaveBeenCalledOnce();
  });

  // OURS (2026-12-27): "Undo all" in a free trial
  describe('giving back undone posts', () => {
    const minute = 60_000;
    const trial = { since: at, endsAt: new Date(+at + 7 * 86_400_000) };
    const removed = (id: string, dueIn = 60 * minute) => ({ id, publishDate: new Date(+at + dueIn), deletedAt: at });

    it('takes away the last use of each post removed well before its time', async () => {
      const { repository, outbox, post } = setup();
      // p3 was about to go out
      post.findMany.mockResolvedValue([removed('p1'), removed('p2'), removed('p3', 5 * minute)]);
      // p1 moved to another channel, so it was counted twice; p2 was never counted
      outbox.findMany.mockResolvedValue([{ id: 'u1', postId: 'p1', sentAt: at, createdAt: at }, { id: 'u2', postId: 'p1', sentAt: at, createdAt: at }]);
      expect(await repository.giveBackUndone(org, 'posts_scheduled', ['p1', 'p2', 'p3', 'p4'], trial, at)).toBe(1);
      // never one that was sent or failed, or another business's
      expect(post.findMany.mock.calls[0][0].where).toEqual({
        id: { in: ['p1', 'p2', 'p3', 'p4'] }, organizationId: org, parentPostId: null, state: 'QUEUE', deletedAt: { not: null },
        publishedAt: null, releaseId: null, error: null, errors: { none: {} },
      });
      expect(outbox.findMany.mock.calls[0][0]).toMatchObject({
        where: { organizationId: org, featureId: 'posts_scheduled', value: 1, postId: { in: ['p1', 'p2'] }, createdAt: { gte: at } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      // the key is the use's own, so a second undo adds nothing
      expect(outbox.createMany).toHaveBeenCalledWith({
        data: [{ organizationId: org, featureId: 'posts_scheduled', value: -1, idempotencyKey: 'undo:u2', postId: 'p1', sentAt: null }], skipDuplicates: true,
      });
    });

    it('leaves out a post whose sending has started', async () => {
      const { repository, outbox, post, sends } = setup();
      post.findMany.mockResolvedValue([removed('p1'), removed('p2')]);
      sends.findMany.mockResolvedValue([{ rootId: 'p1' }]);
      await repository.giveBackUndone(org, 'posts_scheduled', ['p1', 'p2'], trial, at);
      expect(sends.findMany.mock.calls[0][0].where).toEqual({ organizationId: org, rootId: { in: ['p1', 'p2'] } });
      expect(outbox.findMany.mock.calls[0][0].where.postId).toEqual({ in: ['p2'] });
    });

    it.each([
      ['tells Autumn about a use it is about to get', null, 1, trial.endsAt, null],
      ['doesn’t tell Autumn about a use it may never get', null, 60, trial.endsAt, at],
      ['tells Autumn about an old use that it has', at, 5000, trial.endsAt, null],
      ['doesn’t tell Autumn in the trial’s last day', at, 1, new Date(+at + 1440 * minute), at],
    ])('%s', async (_, sentAt, minutesAgo, endsAt, saved) => {
      const { repository, outbox, post } = setup();
      post.findMany.mockResolvedValue([removed('p1')]);
      outbox.findMany.mockResolvedValue([{ id: 'u1', postId: 'p1', sentAt, createdAt: new Date(+at - minutesAgo * minute) }]);
      expect(await repository.giveBackUndone(org, 'posts_scheduled', ['p1'], { since: at, endsAt }, at)).toBe(1);
      expect(outbox.createMany.mock.calls[0][0].data).toMatchObject([{ value: -1, sentAt: saved }]);
    });

    it('gives nothing back when no post qualifies', async () => {
      const { repository, outbox } = setup();
      expect(await repository.giveBackUndone(org, 'posts_scheduled', ['p1'], trial, at)).toBe(0);
      expect(outbox.createMany).not.toHaveBeenCalled();
    });
  });

  // OURS (2026-12-22): one free trial per sign-up address
  it('offers the free trial to one workspace per address, and never after a carried one', async () => {
    const { repository, customers } = setup();
    const open = async (row: object | null, holder: object | null) => {
      customers.findUnique.mockReset().mockImplementation(async ({ where }: { where: { organizationId?: string } }) =>
        where.organizationId ? row : holder);
      return repository.trialOpen(org, 'kt1_a');
    };
    const own = { organizationId: org, trialFingerprint: null, carriedTrialEndsAt: null };
    expect(await open(own, null)).toBe(true);
    // it opened Stripe's page and left
    expect(await open({ ...own, trialFingerprint: 'kt1_a' }, { organizationId: org })).toBe(true);
    expect(await open(own, { organizationId: 'org-2' })).toBe(false);
    expect(await open({ ...own, trialFingerprint: 'kt1_other' }, null)).toBe(false);
    expect(await open({ ...own, carriedTrialEndsAt: at }, null)).toBe(false);
    expect(await open(null, null)).toBe(false);
    expect(customers.updateMany).not.toHaveBeenCalled();
  });

  it('holds a plan set to end while a refund or dispute entry is open', async () => {
    const { repository, reviews } = setup();
    expect(await repository.reversalHold('org-1')).toBe(false);
    expect(reviews.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', paymentProvider: 'autumn', resolvedAt: null, kind: { in: ['refund', 'dispute'] } },
    });
    reviews.count.mockResolvedValueOnce(1);
    expect(await repository.reversalHold('org-1', at)).toBe(true);
    expect(reviews.count.mock.calls[1][0].where).toMatchObject({ createdAt: { gte: at } });
    expect(reviews.count.mock.calls[1][0].where).not.toHaveProperty('OR');
  });

  // OURS (2026-12-24): found in user testing. Refunded, bought again, and then
  // Stripe's notice of the first refund arrived
  it('doesn’t take a late refund of an earlier plan’s payment for one of this plan', async () => {
    const { repository, reviews } = setup();
    reviews.findMany.mockResolvedValue([{ invoiceId: 'in_first' }]);
    await repository.reversalHold('org-1', at);
    expect(reviews.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', paymentProvider: 'autumn', kind: 'refund-asked', invoiceId: { not: null }, createdAt: { lt: at } },
      select: { invoiceId: true },
    });
    // a dispute, a refund of this plan's payment, or one that names none still holds
    expect(reviews.count.mock.calls[0][0].where).toMatchObject({
      createdAt: { gte: at }, OR: [{ kind: 'dispute' }, { invoiceId: null }, { invoiceId: { notIn: ['in_first'] } }],
    });
    // "Keep my plan" and a change of plan also count what was noted before it, but
    // never the refund of a payment they asked back on an earlier plan
    await repository.reversalHold('org-1', at, true);
    const { where } = reviews.count.mock.calls[1][0];
    expect(where).not.toHaveProperty('createdAt');
    expect(where).toMatchObject({
      resolvedAt: null, kind: { in: ['refund', 'dispute'] }, OR: [{ kind: 'dispute' }, { invoiceId: null }, { invoiceId: { notIn: ['in_first'] } }],
    });
    // who stopped the renewal: also one that was only closed after it was stopped
    const stoppedAt = new Date(+at + 1000);
    await repository.reversalHold('org-1', at, stoppedAt);
    const stopped = reviews.count.mock.calls[2][0].where;
    expect(stopped).toMatchObject({ AND: [{ OR: [{ resolvedAt: null }, { resolvedAt: { gte: stoppedAt } }] }], OR: [{ kind: 'dispute' }, { invoiceId: null }, { invoiceId: { notIn: ['in_first'] } }] });
    expect(['resolvedAt' in stopped, 'createdAt' in stopped]).toEqual([false, false]);
    // with no start known, every open entry
    await repository.reversalHold('org-1', null, true);
    expect(reviews.findMany).toHaveBeenCalledTimes(3);
    expect(reviews.count.mock.calls[3][0].where).not.toHaveProperty('OR');
  });

  it('knows which payments support was asked to refund when they cancelled, and none from before', async () => {
    const { repository, reviews } = setup();
    reviews.findMany.mockResolvedValue([{ invoiceId: 'in_1' }, { invoiceId: null }]);
    expect(await repository.askedBack('org-1', at)).toEqual(['in_1', null]);
    expect(reviews.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', paymentProvider: 'autumn', kind: 'refund-asked', createdAt: { gte: new Date(+at - 5 * 60_000) } },
      select: { invoiceId: true },
    });
  });

  // a stand-in for the row: find reads it, and updateMany writes only where
  // the row still says what was read
  const table = (customers: ReturnType<typeof setup>['customers'], first: Record<string, unknown> | null) => {
    const held = { row: first, before: undefined as undefined | (() => void) };
    customers.findUnique.mockImplementation(async () => held.row && { ...held.row });
    customers.updateMany.mockImplementation(async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
      held.before?.();
      held.before = undefined;
      const same = (v: unknown) => (v instanceof Date ? +v : v ?? null);
      const { OR, ...all } = where as { OR?: Record<string, unknown>[] };
      const fits = (some: object) => Object.entries(some).every(([k, v]) => same(held.row![k]) === same(v));
      if (!held.row || !fits(all) || (OR && !OR.some(fits))) return { count: 0 };
      held.row = { ...held.row, ...data };
      return { count: 1 };
    });
    customers.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      held.before?.();
      held.before = undefined;
      if (held.row) throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });
      held.row = data;
    });
    return held;
  };
  const ready = (extra: Record<string, unknown> = {}) =>
    ({ organizationId: org, state: 'ready', status: 'trialing', ending: false, trialEndsAt: null, periodEnd: null, syncedAt: null, ...extra });
  const saved = (status: AutumnPlanState['status'], extra: Partial<AutumnPlanState> = {}): AutumnPlanState =>
    ({ planId: status === 'none' ? null : 'standard', status, ending: status === 'canceling', startedAt: null, trialEndsAt: null, periodEnd: null, currency: 'gbp', balances: {}, ...extra });

  it('never lets an older read of Autumn replace a newer one', async () => {
    const { repository, customers } = setup();
    // no row yet: a new one, read again a day on
    const held = table(customers, null);
    expect(await repository.save(org, saved('active'), at)).toBeNull();
    expect(held.row).toMatchObject({ organizationId: org, state: 'ready', status: 'active', syncedAt: at, nextAttemptAt: new Date(now + day) });
    expect(customers.create.mock.calls[0][0].select).toEqual({ id: true });
    // an older read changes nothing and tells nothing; a newer one is saved
    expect(await repository.save(org, saved('none'), new Date(now - 1))).toBeNull();
    expect(held.row).toMatchObject({ status: 'active', syncedAt: at });
    expect(await repository.save(org, saved('past_due'), new Date(now + 1))).toMatchObject({ status: 'active' });
    expect(held.row).toMatchObject({ status: 'past_due', syncedAt: new Date(now + 1) });
    // made by someone else a moment ago, from an older read
    held.row = null;
    held.before = () => { held.row = ready({ syncedAt: new Date(now - 1) }); };
    await repository.save(org, saved('active'), at);
    expect(held.row).toMatchObject({ status: 'active', syncedAt: at });
  });

  // OURS (2026-12-22): so a change is told once, whoever reads Autumn first
  it('says what the plan was before only to the save that changed it', async () => {
    const { repository, customers } = setup();
    const ends = new Date(now - 1000);
    const dates = { trialEndsAt: ends, periodEnd: ends };
    const held = table(customers, ready(dates));
    expect(await repository.save(org, saved('none'), at)).toEqual({ status: 'trialing', ending: false, ...dates });
    expect(await repository.save(org, saved('none'), at)).toBeNull();
    // another save told the same change first
    held.row = ready(dates);
    held.before = () => { held.row = ready({ status: 'none' }); };
    expect(await repository.save(org, saved('none'), at)).toBeNull();
    // another save moved it somewhere else first: this one tells the rest
    held.row = ready(dates);
    held.before = () => { held.row = ready({ ...dates, status: 'canceling', syncedAt: new Date(now - 1) }); };
    expect(await repository.save(org, saved('none'), at)).toEqual({ status: 'canceling', ending: true, ...dates });
    expect(held.row).toMatchObject({ status: 'none' });
    // a workspace only now being set up
    held.row = ready({ state: 'pending', status: 'none' });
    expect(await repository.save(org, saved('trialing'), at)).toBeNull();
    expect(held.row).toMatchObject({ state: 'ready', status: 'trialing' });
  });

  it('also says when a plan leaves its trial for its first paid month, once', async () => {
    const { repository, customers } = setup();
    const trial = { trialEndsAt: new Date(now - 1000), periodEnd: new Date(now - 1000) };
    const paid = { ...trial, periodEnd: new Date(now + 30 * day) };
    const held = table(customers, ready({ status: 'active', ...trial }));
    expect(await repository.save(org, saved('active', trial), at)).toBeNull();
    expect(await repository.save(org, saved('active', paid), at)).toMatchObject({ status: 'active', ending: false, ...trial });
    expect(await repository.save(org, saved('active', { ...paid, periodEnd: new Date(now + 60 * day) }), at)).toBeNull();
    // two saves that read the same row at the same moment: only one tells
    held.row = ready({ status: 'active', ...trial, syncedAt: at });
    expect(await repository.save(org, saved('active', paid), at)).toMatchObject(trial);
    const first = held.row;
    held.row = ready({ status: 'active', ...trial, syncedAt: at });
    held.before = () => { held.row = first; };
    expect(await repository.save(org, saved('active', paid), at)).toBeNull();
  });

  // OURS (2026-12-23)
  it('remembers when the latest plan started, also once it is gone', async () => {
    const { repository, customers } = setup();
    const held = table(customers, ready({ status: 'none' }));
    expect(await repository.save(org, saved('active', { startedAt: at }), at)).toMatchObject({ status: 'none' });
    expect(await repository.save(org, saved('none'), at)).toMatchObject({ status: 'active', startedAt: at });
    expect(held.row).toMatchObject({ status: 'none', planStartedAt: at });
    expect(await repository.save(org, saved('active', { startedAt: at }), at)).toMatchObject({ status: 'none', startedAt: at });
    // a second plan straight after the first
    const next = new Date(now + day);
    expect(await repository.save(org, saved('active', { startedAt: next }), next)).toMatchObject({ status: 'active', startedAt: at });
    expect(await repository.save(org, saved('active', { startedAt: next }), next)).toBeNull();
    // two saves of the same read: only one tells
    const third = new Date(now + 2 * day);
    held.row = ready({ status: 'active', planStartedAt: next, syncedAt: third, paidFrom: third });
    held.before = () => { held.row = { ...held.row!, planStartedAt: third }; };
    expect(await repository.save(org, saved('active', { startedAt: third }), third)).toBeNull();
    // read at the same moment as the save before it, but from before the third plan
    expect(await repository.save(org, saved('active', { startedAt: next }), third)).toBeNull();
    expect(held.row).toMatchObject({ planStartedAt: third });
  });

  it('also says when an unpaid plan is cancelled, though its status stays the same', async () => {
    const { repository, customers } = setup();
    const dates = { trialEndsAt: null, periodEnd: new Date(now + 20 * day) };
    const held = table(customers, ready({ status: 'past_due', ...dates }));
    const ending = saved('past_due', { ...dates, ending: true });
    expect(await repository.save(org, ending, at)).toEqual({ status: 'past_due', ending: false, ...dates });
    expect(held.row).toMatchObject({ status: 'past_due', ending: true });
    expect(await repository.save(org, ending, at)).toBeNull();
    // two saves that read the same row: only one tells
    held.row = ready({ status: 'past_due', ...dates, syncedAt: at });
    held.before = () => { held.row = ready({ status: 'past_due', ...dates, ending: true, syncedAt: at }); };
    expect(await repository.save(org, ending, at)).toBeNull();
    // left over from before an older version of the app ran: the status wins
    held.row = ready({ status: 'active', ...dates, ending: true });
    expect(await repository.save(org, saved('canceling', dates), at)).toMatchObject({ status: 'active', ending: false });
    // cancelled before the row kept "ending": nothing new to say
    held.row = ready({ status: 'canceling', ...dates, paidFrom: at });
    expect(await repository.save(org, saved('canceling', dates), at)).toBeNull();
    expect(held.row).toMatchObject({ ending: true });
  });

  // OURS (2026-12-23): two and a half years of a plan, day by day
  it('has a reminder due before the first payment, then before the last one in each six months', async () => {
    const { repository, customers } = setup();
    const month = (start: number, n: number) => {
      const d = new Date(start);
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes());
    };
    const run = async (start: number, trialDays: number, extra: object = {}) => {
      const first = start + trialDays * day;
      const held = table(customers, ready({ status: 'none', ...extra }));
      const sent: string[] = [];
      for (let t = start; t < start + 900 * day; t += day / 2) {
        let n = 0;
        while (month(first, n) <= t) n++;
        const trial = trialDays > 0 && t < first;
        await repository.save(org, saved(trial ? 'trialing' : 'active', {
          startedAt: new Date(start), trialEndsAt: trialDays ? new Date(first) : null, periodEnd: new Date(trial ? first : month(first, n)),
        }), new Date(t));
        const row = held.row as { reminderAt: Date | null; reminderFrom: Date | null; planStartedAt: Date | null; status: string; carriedTrialEndsAt: Date | null; ending: boolean; trialEndsAt: Date | null; periodEnd: Date };
        if (!row.reminderAt || +row.reminderAt > t) continue;
        const payment = reminderPayment(row, row)!;
        const ahead = (+payment - t) / day;
        // OURS (2026-12-25): nearer to the end of a 7-day trial
        const [least, most] = trial && trialDays === 7 ? [2, 4] : [5, 8];
        expect(ahead).toBeGreaterThanOrEqual(least);
        expect(ahead).toBeLessThanOrEqual(most);
        // only one worker sends it
        expect(await repository.claimReminder(org, new Date(t))).toBe(true);
        expect(await repository.claimReminder(org, new Date(t))).toBe(false);
        await repository.markReminded(org, payment, row.reminderFrom);
        sent.push(payment.toISOString().slice(0, 10));
      }
      return sent;
    };
    expect(await run(now, 7)).toEqual(['2026-12-27', '2027-06-27', '2027-12-27', '2028-06-27', '2028-12-27']);
    // one that started when it was 14 days
    expect(await run(now, 14)).toEqual(['2027-01-03', '2027-07-03', '2028-01-03', '2028-07-03', '2029-01-03']);
    // paying from the first day: the contract starts the six months
    expect(await run(now, 0)).toEqual(['2027-06-20', '2027-12-20', '2028-06-20', '2028-12-20']);
    expect(await run(Date.UTC(2027, 7, 31, 12), 0)).toEqual(['2028-02-29', '2028-08-31', '2029-02-28', '2029-08-31', '2030-02-28'].slice(0, 4));
    // a 23:30 winter start: the July payment is taken after midnight, a day too late for the six months
    expect((await run(Date.UTC(2027, 0, 1, 23, 30), 14)).slice(0, 2)).toEqual(['2027-01-15', '2027-06-15']);
    // the same on the last day of the month, though a month after 30 June looks like 30 July
    expect((await run(Date.UTC(2027, 0, 17, 23, 30), 14)).slice(0, 2)).toEqual(['2027-01-31', '2027-06-30']);
    // paid on the 30th: the July payment is inside the six months, so not a month early
    expect((await run(Date.UTC(2027, 0, 16, 12), 14)).slice(0, 3)).toEqual(['2027-01-30', '2027-07-30', '2028-01-30']);
    expect((await run(Date.UTC(2027, 0, 30, 12), 0)).slice(0, 2)).toEqual(['2027-07-30', '2028-01-30']);
    // the six months from 29 August end on 28 February
    expect((await run(Date.UTC(2027, 7, 29, 12), 0))[0]).toBe('2028-02-29');
    expect((await run(Date.UTC(2026, 7, 29, 12), 0))[0]).toBe('2027-02-28');
    // a trial from before the move never charges at its end
    expect((await run(now, 14, { carriedTrialEndsAt: new Date(now + 14 * day) }))[0]).toBe('2027-07-03');
  }, 30_000);

  // OURS (2026-12-23)
  it('keeps the day of the first payment, and tells it once, also when that payment came late', async () => {
    const { repository, customers } = setup();
    const ended = new Date(now - 60_000);
    const trial = { trialEndsAt: ended, periodEnd: ended };
    const month = { trialEndsAt: ended, periodEnd: new Date(now + 31 * day) };
    const held = table(customers, ready(trial));
    await repository.save(org, saved('active', trial), at);
    expect(held.row).toMatchObject({ paidFrom: null });
    expect(await repository.save(org, saved('active', month), at)).toBeTruthy();
    expect(held.row).toMatchObject({ paidFrom: ended });
    expect(await repository.save(org, saved('active', month), new Date(now + 40 * day))).toBeNull();
    expect(held.row).toMatchObject({ paidFrom: ended });
    // unpaid at first: the 14 days run from when it was paid
    held.row = ready(trial);
    await repository.save(org, saved('past_due', month), at);
    expect(held.row).toMatchObject({ paidFrom: null });
    // paid within the day: still from then, not from the trial's end
    const soon = new Date(now + 3_600_000);
    const unpaid = held.row;
    await repository.save(org, saved('active', month), soon);
    expect(held.row).toMatchObject({ paidFrom: soon });
    held.row = unpaid;
    const later = new Date(now + 5 * day);
    expect(await repository.save(org, saved('active', month), later)).toMatchObject({ status: 'past_due' });
    expect(held.row).toMatchObject({ paidFrom: later });
    // asked for a refund: one request counts
    expect(await repository.askRefund(org, ended, later)).toBe(false);
    expect(await repository.askRefund(org, later, later)).toBe(true);
    expect(await repository.askRefund(org, later, later)).toBe(false);
    // the renewal is still to be stopped: checked every few minutes, however often the plan is read
    const again = (t: Date) => new Date(+t + 5 * 60_000);
    expect(held.row).toMatchObject({ nextAttemptAt: again(later) });
    await repository.save(org, saved('active', month), later);
    expect(held.row).toMatchObject({ refundAskedAt: later, nextAttemptAt: again(later) });
    await repository.save(org, saved('active', month), new Date(+later + 20 * 60_000));
    expect(held.row).toMatchObject({ nextAttemptAt: new Date(+later + 40 * 60_000) });
    await repository.save(org, saved('active', month), new Date(+later + 5 * 3_600_000));
    expect(held.row).toMatchObject({ nextAttemptAt: new Date(+later + 6 * 3_600_000) });
    held.row = { ...held.row!, syncedAt: later };
    // asked for just as the plan was being saved: not lost
    held.row = { ...held.row!, refundAskedAt: null };
    held.before = () => { held.row = { ...held.row!, refundAskedAt: later }; };
    await repository.save(org, saved('active', month), later);
    expect(held.row).toMatchObject({ refundAskedAt: later });
    await repository.save(org, saved('canceling', month), later);
    expect(held.row).toMatchObject({ nextAttemptAt: new Date(+later + day) });
    expect(held.row).toMatchObject({ refundAskedAt: later });
    expect(await repository.save(org, saved('none'), later)).toMatchObject({ refundAskedAt: later });
    // the same plan listed again is still paid for and asked about; another isn't
    expect(held.row).toMatchObject({ paidFrom: later, refundAskedAt: later });
    held.row = { ...(held.row as object), planStartedAt: at };
    await repository.save(org, saved('active', { ...month, startedAt: at }), later);
    expect(held.row).toMatchObject({ paidFrom: later, refundAskedAt: later });
    await repository.save(org, saved('trialing', { startedAt: later, trialEndsAt: new Date(+later + 14 * day) }), later);
    expect(held.row).toMatchObject({ paidFrom: null, refundAskedAt: null });
  });

  it('has no reminder due for a plan that is ending, unpaid or gone, and starts afresh after that', async () => {
    const { repository, customers } = setup();
    const ends = new Date(now + 6 * day);
    const trial = { trialEndsAt: ends, periodEnd: ends };
    const held = table(customers, ready({ status: 'none' }));
    await repository.save(org, saved('trialing', trial), at);
    expect(held.row).toMatchObject({ reminderAt: new Date(+ends - 7.5 * day) });
    for (const plan of [saved('canceling', trial), saved('past_due', trial), saved('none')]) {
      await repository.save(org, plan, at);
      expect(held.row).toMatchObject({ reminderAt: null });
    }
    // over, or passed without being sent: nothing more is due
    await repository.save(org, saved('trialing', trial), new Date(+ends + 1));
    expect(held.row).toMatchObject({ reminderAt: null });
    // gone, or only not listed for a moment: the same plan carries on, another starts afresh
    const told = new Date(now - 5 * day);
    held.row = ready({ status: 'active', reminderFrom: told, planStartedAt: new Date(now - 30 * day) });
    await repository.save(org, saved('none'), at);
    expect(held.row).toMatchObject({ reminderFrom: told, reminderAt: null });
    await repository.save(org, saved('active', { startedAt: new Date(now - 30 * day) }), at);
    expect(held.row).toMatchObject({ reminderFrom: told });
    const next = new Date(now + 40 * day);
    await repository.save(org, saved('active', { startedAt: next }), next);
    expect(held.row).toMatchObject({ reminderFrom: next, planStartedAt: next });
  });

  it('remembers when the trial ended once Autumn stops listing it, for the same plan only', async () => {
    const { repository, customers } = setup();
    const ends = new Date(now - 60_000);
    const held = table(customers, ready({ trialEndsAt: ends, periodEnd: ends, planStartedAt: at }));
    await repository.save(org, saved('past_due', { startedAt: at, periodEnd: new Date(now + 30 * day) }), at);
    expect(held.row).toMatchObject({ status: 'past_due', trialEndsAt: ends });
    await repository.save(org, saved('active', { startedAt: new Date(now + day) }), new Date(now + day));
    expect(held.row).toMatchObject({ trialEndsAt: null });
    // over, but not paid yet: Stripe hasn't moved it on
    held.row = ready({ trialEndsAt: ends, periodEnd: ends, planStartedAt: at });
    await repository.save(org, saved('active', { startedAt: at, periodEnd: ends }), at);
    expect(held.row).toMatchObject({ trialEndsAt: ends, paidFrom: null, reminderFrom: null });
    // no plan listed for a moment, then the paid one
    await repository.save(org, saved('none'), at);
    expect(held.row).toMatchObject({ status: 'none', trialEndsAt: ends });
    expect(await repository.save(org, saved('none'), at)).toBeNull();
    await repository.save(org, saved('active', { startedAt: at, periodEnd: new Date(now + 30 * day) }), at);
    expect(held.row).toMatchObject({ trialEndsAt: ends, paidFrom: ends, reminderFrom: ends });
    // ended early in Stripe: over from then, not still in its trial
    held.row = ready({ trialEndsAt: new Date(now + 9 * day), periodEnd: new Date(now + 9 * day), planStartedAt: at, status: 'trialing' });
    await repository.save(org, saved('active', { startedAt: at, periodEnd: new Date(now + 31 * day) }), at);
    expect(held.row).toMatchObject({ trialEndsAt: at, paidFrom: at });
  });

  it('gives a reminder to one worker at a time, and again half an hour later until it is sent', async () => {
    const { repository, customers } = setup();
    const ends = new Date(now + 6 * day);
    const trial = { trialEndsAt: ends, periodEnd: ends };
    const later = new Date(now + 30 * 60_000);
    const held = table(customers, ready({ ...trial, reminderFrom: null, reminderAt: at }));
    // another worker took it a moment ago
    held.before = () => { held.row = { ...held.row, reminderAt: later }; };
    expect(await repository.claimReminder(org, at)).toBe(false);
    held.row = ready({ ...trial, reminderFrom: null, reminderAt: at });
    expect(await repository.claimReminder(org, at)).toBe(true);
    // reading the plan again meanwhile doesn't bring it forward
    await repository.save(org, saved('trialing', trial), new Date(now + 1000));
    expect(held.row).toMatchObject({ reminderFrom: null, reminderAt: later });
    expect(await repository.claimReminder(org, new Date(now + 1000))).toBe(false);
    expect(await repository.claimReminder(org, later)).toBe(true);
    // another plan started while it was being sent
    await repository.markReminded(org, ends, at);
    expect(held.row).toMatchObject({ reminderFrom: null });
    await repository.markReminded(org, ends, null);
    expect(held.row).toMatchObject({ reminderFrom: ends, reminderAt: null });
    // in the last half hour it is tried again sooner, and a read doesn't undo the claim
    const near = new Date(+ends - 20 * 60_000);
    held.row = ready({ ...trial, reminderFrom: null, reminderAt: at });
    expect(await repository.claimReminder(org, near)).toBe(true);
    await repository.save(org, saved('trialing', trial), near);
    expect(held.row).toMatchObject({ reminderAt: new Date(+ends - 10 * 60_000) });
    expect(await repository.claimReminder(org, new Date(+near + 60_000))).toBe(false);
    held.row = ready({ ...trial, reminderFrom: null, reminderAt: at });
    // its time has passed: due only so the plan is read again
    expect(await repository.claimReminder(org, new Date(+ends + 1))).toBe(true);
    expect(held.row).toMatchObject({ reminderAt: new Date(+ends + 1 + 30 * 60_000) });
    // never sooner than a send can take
    held.row = ready({ ...trial, reminderFrom: null, reminderAt: at });
    await repository.claimReminder(org, new Date(+ends - 20_000));
    expect(held.row).toMatchObject({ reminderAt: new Date(+ends + 40_000) });
    held.row = ready({ ...trial, state: 'closed', reminderFrom: null, reminderAt: at });
    expect(await repository.claimReminder(org, at)).toBe(false);
  });

  it('moves a waiting reminder with its payment, and says so when one never went', async () => {
    const { repository, customers } = setup();
    const warn = vi.spyOn(repository['logger'], 'warn').mockImplementation(() => undefined);
    const [ends, sooner] = [new Date(now + 20 * day), new Date(now + 16 * day)];
    const held = table(customers, ready({ status: 'none' }));
    await repository.save(org, saved('trialing', { trialEndsAt: ends, periodEnd: ends }), at);
    // the old time would be only 3 and a half days before the new payment
    await repository.save(org, saved('trialing', { trialEndsAt: sooner, periodEnd: sooner }), new Date(now + 1000));
    expect(held.row).toMatchObject({ reminderAt: new Date(+sooner - 7.5 * day) });
    expect(warn).not.toHaveBeenCalled();
    // one being tried again is left alone by a read, and moves with its payment too
    await repository.claimReminder(org, new Date(+sooner - 7 * day));
    const again = (held.row as { reminderAt: Date }).reminderAt;
    expect(+again).toBe(+sooner - 7 * day + 30 * 60_000);
    await repository.save(org, saved('trialing', { trialEndsAt: sooner, periodEnd: sooner }), new Date(+sooner - 7 * day + 1));
    expect(held.row).toMatchObject({ reminderAt: again });
    await repository.save(org, saved('trialing', { trialEndsAt: ends, periodEnd: ends }), new Date(+sooner - 7 * day + 2));
    expect(held.row).toMatchObject({ reminderAt: new Date(+ends - 7.5 * day) });
    // still waiting when the payment's time came: said once, and only when it was taken
    const waiting = { status: 'trialing', trialEndsAt: sooner, periodEnd: sooner, reminderFrom: null, reminderAt: at };
    const [after, next] = [new Date(+sooner + 1), new Date(+sooner + 30 * day)];
    for (const [extra, plan] of [
      [{}, saved('none')], [{}, saved('canceling', { trialEndsAt: sooner, periodEnd: sooner })],
      [{}, saved('past_due', { trialEndsAt: sooner, periodEnd: next })], [{}, saved('trialing', { trialEndsAt: ends, periodEnd: ends })],
      [{ paidFrom: at, refundAskedAt: at }, saved('active', { trialEndsAt: sooner, periodEnd: next })],
    ] as const) {
      held.row = ready({ ...waiting, ...extra });
      await repository.save(org, plan, after);
    }
    // changed to paying by the year first, so that payment never came
    held.row = ready({ ...waiting, status: 'active', trialEndsAt: null, reminderFrom: new Date(+sooner - 200 * day) });
    await repository.save(org, saved('active', { trialEndsAt: null, periodEnd: new Date(+sooner + 360 * day) }), new Date(+sooner - day));
    expect(warn).not.toHaveBeenCalled();
    held.row = ready(waiting);
    await repository.claimReminder(org, after);
    // Autumn hasn't moved on yet
    await repository.save(org, saved('trialing', { trialEndsAt: sooner, periodEnd: sooner }), after);
    expect(warn).not.toHaveBeenCalled();
    for (const later of [2, 3]) {
      await repository.save(org, saved('active', { trialEndsAt: sooner, periodEnd: next }), new Date(+sooner + later));
    }
    expect(warn.mock.calls).toEqual([[`Autumn notices: the payment reminder for ${org} never went out, and the payment has been taken.`]]);
    expect(held.row).toMatchObject({ reminderAt: null });
  });

  it('finds the reminders that are due, soonest first', async () => {
    const { repository, customers } = setup();
    customers.findMany.mockResolvedValueOnce([{ organizationId: org }]);
    expect(await repository.dueReminders(at)).toEqual([org]);
    expect(customers.findMany).toHaveBeenCalledWith({
      where: { state: 'ready', reminderAt: { lte: at } }, orderBy: { reminderAt: 'asc' }, take: 10, select: { organizationId: true },
    });
  });

  it('keeps a reminder sent while Autumn was being read', async () => {
    const { repository, customers } = setup();
    const ends = new Date(now + 6 * day);
    const held = table(customers, ready({ trialEndsAt: ends, periodEnd: ends, reminderFrom: null }));
    held.before = () => { held.row = { ...held.row, reminderFrom: ends, reminderAt: null }; };
    await repository.save(org, saved('trialing', { trialEndsAt: ends, periodEnd: ends }), at);
    expect(held.row).toMatchObject({ reminderFrom: ends, reminderAt: null, syncedAt: at });
  });

  it('fences a plan change on a ready row only, lets go of its own fence, and sets aside a pending row', async () => {
    const { repository, customers } = setup();
    const until = new Date(now + 120_000);
    expect(await repository.fenceChange(org, new Date(now))).toEqual(until);
    expect(customers.updateMany).toHaveBeenLastCalledWith({
      where: { organizationId: org, state: 'ready', OR: [{ changingUntil: null }, { changingUntil: { lte: new Date(now) } }] },
      data: { changingUntil: until },
    });
    customers.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repository.fenceChange(org, new Date(now))).toBeNull();
    await repository.clearChange(org, until);
    expect(customers.updateMany).toHaveBeenLastCalledWith({ where: { organizationId: org, changingUntil: until }, data: { changingUntil: null } });
    await repository.setAsideClosed(org);
    expect(customers.updateMany).toHaveBeenLastCalledWith({ where: { organizationId: org, state: 'pending' }, data: { state: 'closed' } });
  });

  it('never brings back a row set aside for a closed business', async () => {
    const { repository, customers } = setup();
    const held = table(customers, ready({ state: 'closed', status: 'none' }));
    expect(await repository.save(org, saved('trialing'), at)).toBeNull();
    // set aside just as it was being saved
    held.row = ready({ state: 'pending', status: 'none' });
    held.before = () => { held.row = ready({ state: 'closed', status: 'none' }); };
    expect(await repository.save(org, saved('trialing'), at)).toBeNull();
    expect(held.row).toMatchObject({ state: 'closed', status: 'none' });
    expect(customers.create).not.toHaveBeenCalled();
  });

  it('reads a plan again a day on, or a minute after its trial or period ends if sooner', () => {
    const plan = { planId: 'standard', status: 'trialing', ending: false, startedAt: null, trialEndsAt: null, periodEnd: null, currency: 'gbp', balances: {} } as const;
    const hour = 60 * 60_000;
    expect(nextCheck(plan, at)).toEqual(new Date(now + day));
    expect(nextCheck({ ...plan, trialEndsAt: new Date(now + hour) }, at)).toEqual(new Date(now + hour + 60_000));
    expect(nextCheck({ ...plan, trialEndsAt: new Date(now + 3 * hour), periodEnd: new Date(now + 2 * hour) }, at))
      .toEqual(new Date(now + 2 * hour + 60_000));
    // read in the minute after the end: still checked again just after it
    expect(nextCheck({ ...plan, trialEndsAt: new Date(now - 30_000) }, at)).toEqual(new Date(now + 30_000));
    // already over, or further than a day away: a day on
    expect(nextCheck({ ...plan, trialEndsAt: new Date(now - hour), periodEnd: new Date(now + 30 * day) }, at))
      .toEqual(new Date(now + day));
  });

  it('finds, claims and backs off the ready workspaces that are due', async () => {
    const { repository, customers } = setup();
    const stale = { state: 'ready', nextAttemptAt: { lte: at } };
    customers.findMany.mockResolvedValueOnce([{ organizationId: org }]);
    expect(await repository.staleReady(at)).toEqual([org]);
    expect(customers.findMany).toHaveBeenCalledWith({
      where: stale, orderBy: { nextAttemptAt: 'asc' }, take: 10, select: { organizationId: true },
    });
    customers.findUnique.mockResolvedValueOnce({ attempts: 3 });
    expect(await repository.claimStale(org, at)).toEqual({ attempts: 3, lease: new Date(now + 120_000) });
    expect(customers.updateMany).toHaveBeenLastCalledWith({
      where: { organizationId: org, ...stale }, data: { nextAttemptAt: new Date(now + 120_000), attempts: { increment: 1 } },
    });
    customers.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repository.claimStale(org, at)).toBeNull();
    await repository.retryStale(org, { attempts: 3, lease: new Date(now + 120_000) }, at);
    expect(customers.updateMany).toHaveBeenLastCalledWith({
      where: { organizationId: org, state: 'ready', nextAttemptAt: new Date(now + 120_000) },
      data: { nextAttemptAt: new Date(now + retryDelay(3)) },
    });
  });

  it('leaves usage of workspaces that are not ready out before the limit', async () => {
    const { repository, customers, outbox } = setup();
    outbox.groupBy.mockResolvedValueOnce([{ organizationId: 'waiting' }, { organizationId: org }]);
    customers.findMany.mockResolvedValueOnce([{ organizationId: org }]);
    await repository.dueUsage(at, 100);
    const due = { sentAt: null, nextAttemptAt: { lte: at }, createdAt: { gt: new Date(now - USAGE_WINDOW) } };
    expect(outbox.groupBy).toHaveBeenCalledWith({ by: ['organizationId'], where: due });
    expect(customers.findMany.mock.calls[0][0].where).toEqual({ organizationId: { in: ['waiting', org] }, state: 'ready' });
    expect(outbox.findMany).toHaveBeenCalledWith({
      where: { ...due, organizationId: { in: [org] } }, orderBy: { createdAt: 'asc' }, take: 100,
    });
  });

  it('claims usage only while it is still due and recent, and returns the lease', async () => {
    const { repository, outbox } = setup();
    outbox.findUnique.mockResolvedValueOnce({ attempts: 2 });
    expect(await repository.claimUsage('a', at)).toEqual({ attempts: 2, lease: new Date(now + 120_000) });
    expect(outbox.updateMany.mock.calls[0][0].where).toEqual({
      id: 'a', sentAt: null, nextAttemptAt: { lte: at }, createdAt: { gt: new Date(now - USAGE_WINDOW) },
    });
    outbox.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repository.claimUsage('a', at)).toBeNull();
  });

  it('reschedules only a row it still holds', async () => {
    const { repository, customers, outbox } = setup();
    const claim = lease(3);
    await repository.retryUsage('a', claim, at);
    expect(outbox.updateMany).toHaveBeenCalledWith({
      where: { id: 'a', sentAt: null, nextAttemptAt: claim.lease }, data: { nextAttemptAt: new Date(now + 4 * 60_000) },
    });
    await repository.retryPending(org, claim, at);
    expect(customers.updateMany).toHaveBeenCalledWith({
      where: { organizationId: org, state: 'pending', nextAttemptAt: claim.lease },
      data: { nextAttemptAt: new Date(now + 4 * 60_000) },
    });
  });

  it('claims a pending workspace for one worker', async () => {
    const { repository, customers } = setup();
    customers.findUnique.mockResolvedValueOnce({ attempts: 1 });
    expect(await repository.claimPending(org, at)).toEqual({ attempts: 1, lease: new Date(now + 120_000) });
    expect(customers.updateMany.mock.calls[0][0]).toEqual({
      where: { organizationId: org, state: 'pending', nextAttemptAt: { lte: at } },
      data: { nextAttemptAt: new Date(now + 120_000), attempts: { increment: 1 } },
    });
    customers.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await repository.claimPending(org, at)).toBeNull();
  });

  it('gives a fingerprint\'s trial to one workspace only', async () => {
    const { repository, customers } = setup();
    customers.findUnique.mockResolvedValueOnce({ trialFingerprint: null });
    expect(await repository.claimTrial(org, 'kt1_a')).toBe(true);
    expect(customers.updateMany).toHaveBeenCalledWith({
      where: { organizationId: org, trialFingerprint: null }, data: { trialFingerprint: 'kt1_a' },
    });
    // the same workspace, on a retry
    customers.findUnique.mockResolvedValueOnce({ trialFingerprint: 'kt1_a' });
    expect(await repository.claimTrial(org, 'kt1_a')).toBe(true);
    // another workspace already holds it (unique index)
    customers.findUnique.mockResolvedValueOnce({ trialFingerprint: null });
    customers.updateMany.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' }));
    expect(await repository.claimTrial(org, 'kt1_a')).toBe(false);
    // this workspace already had a different one
    customers.findUnique.mockResolvedValueOnce({ trialFingerprint: 'kt1_b' });
    expect(await repository.claimTrial(org, 'kt1_a')).toBe(false);
  });

  it('sends Autumn only an active, undeleted owner of an undeleted workspace', async () => {
    const { repository, organization } = setup();
    organization.findFirst.mockResolvedValueOnce({ name: 'Bakery', users: [{ user: { email: 'jo@bakery.test' } }] });
    expect(await repository.owner(org)).toEqual({ name: 'Bakery', email: 'jo@bakery.test' });
    const query = organization.findFirst.mock.calls[0][0];
    expect(query.where).toEqual({ id: org, deletedAt: null });
    expect(query.select.users.where).toEqual({
      role: 'SUPERADMIN', disabled: false, user: { deletedAt: null, activated: true },
    });
    organization.findFirst.mockResolvedValueOnce({ name: 'Bakery', users: [] });
    expect(await repository.owner(org)).toBeNull();
  });

  it('counts unsent usage older than Autumn remembers keys', async () => {
    const { repository, outbox } = setup();
    await repository.stuckUsage(at);
    expect(outbox.count).toHaveBeenCalledWith({ where: { sentAt: null, createdAt: { lte: new Date(now - USAGE_WINDOW) } } });
  });
});

// OURS (2026-12-21): account closure (step 8)
describe('AutumnCustomers and a closed business', () => {
  const setup = () => {
    const repository = fakeRepository();
    const notices = { changed: vi.fn().mockResolvedValue(undefined) };
    const adResults = { planChanged: vi.fn().mockResolvedValue(undefined) };
    const plans = { noteReview: vi.fn().mockResolvedValue(undefined) };
    const customers = new AutumnCustomers(repository as never, new AutumnOutbox(repository as never), notices as never, plans as never, adResults as never);
    const warn = vi.spyOn((customers as unknown as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
    return { adResults, repository, notices, customers, warn, plans };
  };

  it('sends nothing to Autumn for a business that has closed, and sets it aside for good', async () => {
    const { repository, customers } = setup();
    repository.closure.mockResolvedValue('closed');
    expect(await customers.create(org)).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(repository.owner).not.toHaveBeenCalled();
    expect(repository.claimTrial).not.toHaveBeenCalled();
    expect(repository.setAsideClosed).toHaveBeenCalledWith(org);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('checks the closure again just before the trial, after asking Autumn', async () => {
    for (const late of ['closed', 'closing'] as const) {
      const { repository, customers } = setup();
      repository.closure.mockResolvedValueOnce(null).mockResolvedValueOnce(late);
      request.mockReset().mockResolvedValueOnce(reply(customer()));
      expect(await customers.create(org)).toBe(false);
      expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
      expect(repository.claimTrial).not.toHaveBeenCalled();
      expect(repository.setAsideClosed).toHaveBeenCalledTimes(late === 'closed' ? 1 : 0);
      expect(repository.retryPending).toHaveBeenCalledTimes(late === 'closing' ? 1 : 0);
    }
  });

  it('waits while a business is being closed, in case the closure stops', async () => {
    const { repository, customers } = setup();
    repository.closure.mockResolvedValue('closing');
    expect(await customers.create(org)).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(repository.retryPending).toHaveBeenCalledWith(org, lease(1), expect.any(Date));
    expect(repository.setAsideClosed).not.toHaveBeenCalled();
  });

  // OURS (2026-12-22): Stripe's page can be finished after the account closed
  it('sets a trial started after the business closed to end without charging', async () => {
    const { repository, customers, warn } = setup();
    repository.closure.mockResolvedValue('closed');
    request.mockResolvedValueOnce(reply(customer([standard()]))).mockResolvedValueOnce(reply({ customer_id: org }));
    await customers.sync(org);
    expect(calls()[1]).toEqual({ method: 'billing.update', body: { customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'canceling', ending: true }), expect.any(Date));
    // Not done: nothing is saved and it throws, so it is tried again soon
    repository.save.mockClear();
    request.mockResolvedValueOnce(reply(customer([standard()]))).mockRejectedValueOnce(new Error('offline'));
    await expect(customers.sync(org)).rejects.toBeInstanceOf(AutumnUnavailable);
    expect(repository.save).not.toHaveBeenCalled();
  });

  // OURS (2026-12-22): Autumn can list it for a moment longer, as if paid for
  it('saves a trial from before the move as no plan once it is over', async () => {
    const { repository, customers } = setup();
    repository.find.mockResolvedValue({ organizationId: org, carriedTrialEndsAt: new Date(now - 1000) });
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: now - 1000 })])));
    await expect(customers.sync(org)).resolves.toMatchObject({ status: 'none', planId: null });
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'none', planId: null }), expect.any(Date));
    // also when it was cancelled
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: now - 1000, canceled_at: now - 5000 })])));
    await expect(customers.sync(org)).resolves.toMatchObject({ status: 'none', planId: null, ending: false });
  });

  it('tells the business when a read changes its plan, and not otherwise', async () => {
    const { repository, customers, notices, adResults } = setup();
    const before = { status: 'active', ending: false, trialEndsAt: null, periodEnd: null };
    request.mockImplementation(async () => reply(customer([])));
    await customers.sync(org);
    expect(notices.changed).not.toHaveBeenCalled();
    expect(adResults.planChanged).not.toHaveBeenCalled();
    repository.save.mockResolvedValueOnce(before);
    await customers.sync(org);
    expect(notices.changed).toHaveBeenCalledTimes(1);
    // with when Autumn was read, so the days told are the days saved
    expect(notices.changed).toHaveBeenCalledWith(org, before, expect.objectContaining({ status: 'none' }), repository.save.mock.lastCall?.[2], expect.any(Function));
    // OURS (2026-12-28): so does what an advert led to
    expect(adResults.planChanged.mock.calls).toEqual(notices.changed.mock.calls.map((call) => call.slice(0, 4)));
  });

  // OURS (2026-12-23)
  it('stops the renewal of a plan cancelled for a refund while Autumn was away', async () => {
    const { repository, customers, warn } = setup();
    const row = { organizationId: org, planStartedAt: new Date(standard().started_at), refundAskedAt: new Date(now), paidFrom: new Date(now) };
    // and what they have paid or still owe is looked at each time
    const invoices = { ...customer([]), payment_methods: [], invoices: [] };
    Object.assign(repository, { askedBack: vi.fn().mockResolvedValue([]), refundedInvoices: vi.fn().mockResolvedValue([]), notedUnpaid: vi.fn().mockResolvedValue([]), noteUnpaid: vi.fn() });
    repository.find.mockResolvedValue(row);
    const sub = standard({ trial_ends_at: null });
    request.mockResolvedValueOnce(reply(customer([sub]))).mockResolvedValueOnce(reply({ customer_id: org })).mockResolvedValueOnce(reply(invoices));
    expect(await customers.sync(org)).toMatchObject({ status: 'canceling', ending: true });
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', cancel_action: 'cancel_end_of_cycle' });
    // can't be yet: saved as it is, and tried at the next read
    request.mockReset().mockResolvedValueOnce(reply(customer([sub]))).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reply(invoices));
    expect(await customers.sync(org)).toMatchObject({ status: 'active' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('still renews'));
    // already ending, or another plan since
    for (const [other, reads] of [[standard({ trial_ends_at: null, canceled_at: now }), 2], [standard({ trial_ends_at: null, started_at: now + 1 }), 1]] as const) {
      request.mockReset().mockResolvedValueOnce(reply(customer([other]))).mockResolvedValueOnce(reply(invoices));
      await customers.sync(org);
      expect(calls().map((call) => call.method)).toEqual(Array(reads).fill('customers.get'));
    }
  });

  it('flags a closed business that has a plan in Autumn, and only that', async () => {
    const { repository, customers, warn, plans } = setup();
    repository.closure.mockResolvedValue('closed');
    // support hears; it stays a person's to end and refund
    for (const past_due of [false, true]) {
      request.mockReset().mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null, past_due })])));
      await customers.sync(org);
      expect(plans.noteReview).toHaveBeenLastCalledWith('autumn', {
        orgId: org, externalId: org, kind: 'closed-account', advice: 'closed-account', reason: 'paid-after-closing',
        reference: `closed_${org}_${standard().started_at}`,
      });
      expect(calls().map((call) => call.method)).toEqual(['customers.get']);
    }
    expect(repository.save).toHaveBeenCalledTimes(2);
    // it couldn't be kept: thrown before the plan is saved, so it is read again soon
    plans.noteReview.mockRejectedValueOnce(new Error('database'));
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null })])));
    await expect(customers.sync(org)).rejects.toThrow('database');
    expect(repository.save).toHaveBeenCalledTimes(2);
    plans.noteReview.mockClear();
    // already ending when the account was deleted, then declined: nothing for a person to end
    request.mockResolvedValueOnce(reply(customer([standard({ trial_ends_at: null, past_due: true, canceled_at: now })])));
    await customers.sync(org).catch(() => undefined);
    expect(warn).toHaveBeenLastCalledWith('Autumn customers: closed business org-1 has a plan (past_due); a person should check it.');
    expect(plans.noteReview).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('Autumn customers: closed business org-1 has a plan (active); a person should check it.');
    warn.mockClear();
    request.mockResolvedValueOnce(reply(customer([standard({ canceled_at: now })])));
    await customers.sync(org);
    repository.closure.mockResolvedValue(null);
    request.mockResolvedValueOnce(reply(customer([standard()])));
    await customers.sync(org);
    expect(warn).not.toHaveBeenCalled();
    expect(plans.noteReview).not.toHaveBeenCalled();
  });
});
