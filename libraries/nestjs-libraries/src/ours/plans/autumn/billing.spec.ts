// OURS (2026-12-20): Autumn billing client, customers, local copy and usage
// outbox. No credentials, customer data or network: fake Autumn replies in the
// shape read from Autumn's test side on 20/12/2026.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autumn, autumnKey, AutumnUnavailable } from './client';
import { AutumnCustomers, planState, trialFingerprint } from './customers';
import { AutumnOutbox } from './outbox';
import { retryDelay } from './autumn.repository';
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
});
afterEach(() => {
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
    expect(calls()).toEqual([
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
  });
});

describe('planState', () => {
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
    expect(parse()).toMatchObject({ planId: null, status: 'none', trialEndsAt: null });
    expect(parse({ status: 'scheduled' }).status).toBe('none');
    expect(parse({ plan_id: 'ks_scheduler_standard_v1' }).status).toBe('none');
  });

  it('refuses to guess between two Standard subscriptions', () => {
    expect(() => planState(customer([standard(), standard()]) as never, now)).toThrow(AutumnUnavailable);
  });
});

function fakeRepository() {
  return {
    claimPending: vi.fn().mockResolvedValue(true),
    owner: vi.fn().mockResolvedValue({ name: 'Bakery', email: 'jo+x@bakery.test' }),
    save: vi.fn().mockResolvedValue(undefined),
    retryPending: vi.fn().mockResolvedValue(undefined),
    duePending: vi.fn().mockResolvedValue([]),
    dueUsage: vi.fn().mockResolvedValue([]),
    claimUsage: vi.fn().mockResolvedValue(true),
    usageSent: vi.fn().mockResolvedValue(undefined),
    retryUsage: vi.fn().mockResolvedValue(undefined),
    stuckUsage: vi.fn().mockResolvedValue(0),
  };
}

describe('AutumnCustomers', () => {
  const setup = () => {
    const repository = fakeRepository();
    const outbox = new AutumnOutbox(repository as never);
    return { repository, customers: new AutumnCustomers(repository as never, outbox) };
  };

  it('creates the customer and starts the free trial once', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply(customer()))
      .mockResolvedValueOnce(reply({ customer_id: org, payment_url: null }))
      .mockResolvedValueOnce(reply(customer([standard()])));
    expect(await customers.create(org, new Date(now))).toBe(true);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create', 'billing.attach', 'customers.get']);
    expect(calls()[0].body.fingerprint).toBe(trialFingerprint('jo@bakery.test'));
    expect(calls()[1].body).toEqual({ customer_id: org, plan_id: 'standard', redirect_mode: 'if_required' });
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'trialing' }), new Date(now));
  });

  it('gives no second trial to the same person, even though Autumn would', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply(customer([], { trials_used: [{ plan_id: 'standard' }] })));
    expect(await customers.create(org, new Date(now))).toBe(true);
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
    expect(repository.save).toHaveBeenCalledWith(org, expect.objectContaining({ status: 'none', planId: null }), expect.any(Date));
  });

  it('does not attach again when the plan is already there', async () => {
    const { customers } = setup();
    request.mockResolvedValueOnce(reply(customer([standard()], { trials_used: [{ plan_id: 'standard' }] })));
    await customers.create(org, new Date(now));
    expect(calls().map((c) => c.method)).toEqual(['customers.get_or_create']);
  });

  it('leaves the workspace pending for a retry when Autumn fails', async () => {
    const { repository, customers } = setup();
    request.mockResolvedValueOnce(reply({}, 503));
    expect(await customers.create(org, new Date(now))).toBe(false);
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.retryPending).toHaveBeenCalledWith(org, new Date(now));
  });

  it('waits for the owner, and for another worker that holds the claim', async () => {
    const { repository, customers } = setup();
    repository.owner.mockResolvedValueOnce(null);
    expect(await customers.create(org, new Date(now))).toBe(false);
    repository.claimPending.mockResolvedValueOnce(false);
    expect(await customers.create(org, new Date(now))).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('sweeps pending workspaces, then usage, and never throws', async () => {
    const { repository, customers } = setup();
    repository.duePending.mockResolvedValueOnce([org]);
    request.mockResolvedValueOnce(reply({}, 500));
    await expect(customers.sweep(new Date(now))).resolves.toBeUndefined();
    expect(repository.retryPending).toHaveBeenCalled();
    expect(repository.dueUsage).toHaveBeenCalled();
    repository.duePending.mockRejectedValueOnce(new Error('db down'));
    await expect(customers.sweep(new Date(now))).resolves.toBeUndefined();
  });
});

describe('AutumnOutbox', () => {
  const row = (id: string, attempts = 0) => ({
    id, organizationId: org, featureId: 'posts_scheduled', value: 1, idempotencyKey: 'post:' + id, attempts,
  });

  it('sends each due count with its key, and retries failures later', async () => {
    const repository = fakeRepository();
    repository.dueUsage.mockResolvedValueOnce([row('a'), row('b', 2), row('c')]);
    repository.claimUsage.mockImplementation(async (id: string) => id !== 'c');
    request.mockResolvedValueOnce(reply({}, 202)).mockResolvedValueOnce(reply({}, 500));
    await new AutumnOutbox(repository as never).flush(new Date(now));
    expect(calls().map((c) => c.body.idempotency_key)).toEqual(['post:a', 'post:b']);
    expect(repository.usageSent).toHaveBeenCalledTimes(1);
    expect(repository.usageSent).toHaveBeenCalledWith('a', expect.any(Date));
    expect(repository.retryUsage).toHaveBeenCalledWith('b', 3, new Date(now));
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
