// OURS (2026-12-17): two inert scheduler definitions share the sandbox.
import { schedulerPlans } from './scheduler.fixture';
// OURS (2026-12-14): no credentials, customer data or network. Fake Autumn 2.6.0 responses.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAID_PLANS, TRIAL_PLAN } from '../plans.config';
import { autumnSandbox } from './index';

const org = 'fictional-workspace';
const now = Date.UTC(2026, 10, 30);
const day = 86400000;
const api = 'https://api.useautumn.com/v1/';
const request = vi.fn<typeof fetch>();
const sandbox = () => autumnSandbox(org)!;
const calls = () => request.mock.calls.map(([url, options]) => ({
  method: String(url).slice(api.length), body: JSON.parse(String(options?.body)),
}));
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const missing = () => reply({ code: 'customer_not_found', message: 'private' }, 404);
const ok = () => reply({ success: true });

function plans() {
  return [TRIAL_PLAN, ...PAID_PLANS].map((plan, index) => {
    const trial = index === 0;
    const amount = (plan.monthlyPence ?? 0) / 100;
    const limits = plan.limits;
    const grants = {
      caption_weeks: limits.captionWeeks, posts_scheduled: limits.postsScheduled,
      rewrites: limits.rewrites, profile_builds: limits.profileBuilds, blog_posts: limits.blogPosts,
      channels: limits.channels, platforms: limits.platforms, tracked_searches: limits.trackedSearches,
      ai_credits: [300, 800, 1500, 3000][index],
    };
    return {
      id: plan.key, group: 'kanosena', env: 'sandbox', auto_enable: false,
      price: trial ? null : { amount, interval: 'month', display: { primary_text: '£' + amount } },
      free_trial: trial ? { duration_length: 14, duration_type: 'day', card_required: false, on_end: null } : null,
      items: Object.entries(grants).map(([feature_id, included]) => ({
        feature_id, included, unlimited: false, price: null,
        reset: ['channels', 'platforms', 'tracked_searches'].includes(feature_id)
          ? null : { interval: trial ? 'one_off' : 'month' },
      })),
    };
  });
}

function customer(id: string, key = 'trial') {
  const plan = plans().find((p) => p.id === key);
  const trial = key === 'trial';
  const balances = Object.fromEntries((plan?.items ?? []).map(({ feature_id, included }) => {
    const usage = feature_id === 'ai_credits' ? 20 : feature_id === 'caption_weeks' ? 1 : 0;
    return [feature_id, {
      feature_id, granted: included, usage, remaining: included - usage, unlimited: false, overage_allowed: false,
      next_reset_at: null as number | null,
    }];
  }));
  return {
    id, env: 'sandbox', metadata: { fictional: true }, config: { disable_overage_billing: true },
    send_email_receipts: false, stripe_id: null as string | null, email: null as string | null,
    balances, subscriptions: !plan ? [] : [{
      plan_id: key, scope: 'customer', quantity: 1, add_on: false, status: 'active', past_due: false,
      started_at: now - day, current_period_start: trial ? null : now - day,
      current_period_end: trial ? null : now + 29 * day, trial_ends_at: trial ? now + 13 * day : null,
    }],
  };
}

function simulated(id: string, key = 'starter', start = now - day, reset = now + 29 * day) {
  const row = customer(id, key);
  Object.assign(row.subscriptions[0], { started_at: start, current_period_start: null, current_period_end: null });
  for (const feature of ['ai_credits', 'caption_weeks', 'posts_scheduled', 'rewrites', 'profile_builds', 'blog_posts']) {
    row.balances[feature].next_reset_at = reset;
  }
  return row;
}

type Body = { customer_id: string; metadata?: Record<string, unknown>; feature_id: string };
function respond(handler: (method: string, body: Body) => Response) {
  request.mockImplementation(async (url, options) => {
    if (url === api + 'plans.list') return reply({ list: plans() });
    return handler(String(url).slice(api.length), JSON.parse(String(options?.body)));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', undefined);
  for (const [key, value] of Object.entries({
    OURS_BILLING_MODE: 'autumn-sandbox', NODE_ENV: 'test', FRONTEND_URL: 'http://localhost:4200',
    OURS_AUTUMN_ORG_ID: org, AUTUMN_SECRET_KEY: 'am_sk_test_fictional',
    OURS_STRIPE_ALLOW_LIVE: 'false', OURS_PUBLIC_TRIALS: 'false', OURS_TRIAL_ONLY: 'false',
    STRIPE_SECRET_KEY: '', STRIPE_PUBLISHABLE_KEY: '', OURS_STRIPE_SECRET_KEY: '', OURS_STRIPE_WEBHOOK_SECRET: '',
    OURS_REAL_CHANNEL_POSTS: 'false', OURS_ALLOW_DIRECT_POSTING: 'false',
    ANTHROPIC_API_KEY: '', OURS_DATAFORSEO_LOGIN: '', OURS_DATAFORSEO_PASSWORD: ' ',
    OURS_CURRENCY: 'GBP', OURS_VAT_REGISTERED: 'false', OURS_TRIAL_DAYS: '14',
  })) vi.stubEnv(key, value);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('explicit local sandbox only', () => {
  it.each([undefined, 'test', 'stripe', 'autumn-sandbox '])('stays inert for %s', (mode) => {
    vi.stubEnv('OURS_BILLING_MODE', mode);
    expect(autumnSandbox(org)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ['NODE_ENV', 'production'], ['NODE_ENV', undefined], ['OURS_AUTUMN_ORG_ID', ' '],
    ['AUTUMN_SECRET_KEY', 'am_sk_live_fake'], ['AUTUMN_SECRET_KEY', 'am_sk_test_'],
    ['AUTUMN_SECRET_KEY', 'am_sk_test_x\n'], ['AUTUMN_SECRET_KEY', undefined],
    ['OURS_STRIPE_ALLOW_LIVE', 'true'], ['OURS_PUBLIC_TRIALS', 'true'], ['OURS_TRIAL_ONLY', 'true'],
    ['STRIPE_SECRET_KEY', 'fake'], ['STRIPE_PUBLISHABLE_KEY', 'fake'],
    ['OURS_STRIPE_SECRET_KEY', 'fake'], ['OURS_STRIPE_WEBHOOK_SECRET', 'fake'],
    ['OURS_REAL_CHANNEL_POSTS', 'true'], ['OURS_ALLOW_DIRECT_POSTING', 'true'],
    ['ANTHROPIC_API_KEY', ' '], ['ANTHROPIC_API_KEY', ' fake '],
    ['OURS_DATAFORSEO_LOGIN', 'fake'], ['OURS_DATAFORSEO_PASSWORD', 'fake'],
    ['OURS_CURRENCY', 'USD'], ['OURS_VAT_REGISTERED', 'true'], ['OURS_TRIAL_DAYS', '30'],
  ])('rejects unsafe %s (%s)', (key, value) => {
    vi.stubEnv(key, value);
    expect(sandbox).toThrow(expect.objectContaining({ status: 503 }));
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    'http://localhost:65536', 'localhost', 'https://localhost.evil', 'http://foo@localhost',
    'http://@localhost', 'https://127.1', 'https://2130706433', 'http://localhost/.',
    'http://localhost/a/..', 'https://localhost//', 'ftp://localhost', 'http://localhost?',
    'http://localhost#', 'https://localhost\\', 'http://[::1]:', 'http:///localhost',
  ])('rejects %s', (url) => {
    vi.stubEnv('FRONTEND_URL', url);
    expect(sandbox).toThrow();
  });

  it.each(['http://localhost', 'https://127.0.0.1:443/', 'http://[::1]:8000'])('permits %s', (url) => {
    vi.stubEnv('FRONTEND_URL', url);
    vi.stubEnv('NODE_ENV', 'development');
    expect(sandbox()).toBeTruthy();
    expect(() => autumnSandbox('other')).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('revalidates settings before calling Autumn', async () => {
    const client = sandbox();
    vi.stubEnv('NODE_ENV', 'production');
    await expect(client.read()).rejects.toMatchObject({ status: 503 });
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['', '  ', 'invalid', `${org}@2026-12-07`])('rejects any defined caption budget (%s) before contacting Autumn', async (value) => {
    const client = sandbox();
    vi.stubEnv('OURS_CAPTION_WEEK_BUDGET', value);
    expect(sandbox).toThrow(expect.objectContaining({ status: 503 }));
    await expect(client.read()).rejects.toMatchObject({ status: 503 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('read and enrolment', () => {
  it.each([{}, { code: 'route_not_found' }, { message: 'customer_not_found' }])(
    'never creates after an unrelated customer 404 (%j)', async (error) => {
      respond(() => reply(error, 404));
      await expect(sandbox().startTrial()).rejects.toMatchObject({ status: 503 });
      expect(calls().map((c) => c.method)).toEqual(['plans.list', 'customers.get']);
    }
  );

  it.each([{ send_email_receipts: true }, { send_email_receipts: undefined }, { stripe_id: 'cus_fake' },
    { email: 'private@example.invalid' }])('refuses an unsafe existing customer (%j)', async (extra) => {
    respond((_, { customer_id }) => reply({ ...customer(customer_id), ...extra }));
    await expect(sandbox().simulatePaid('starter')).rejects.toMatchObject({
      status: 503, message: 'Sandbox billing is unavailable.',
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('reads only, sends a stable opaque customer id and never grants a missing customer anything', async () => {
    respond(missing);
    const state = await sandbox().read();
    expect(state).toMatchObject({ status: 'unstarted', planKey: 'trial', credits: { used: 0, limit: 0 } });
    expect(Object.values(state.limits).every((value) => value === 0)).toBe(true);
    await expect(sandbox().simulatePaid('pro')).rejects.toMatchObject({ status: 403 });
    const id = calls()[1].body.customer_id;
    expect(id).toMatch(/^qa_[a-f0-9]{64}$/);
    expect(calls()).toEqual(Array(2).fill([
      { method: 'plans.list', body: {} }, { method: 'customers.get', body: { customer_id: id } },
    ]).flat());
    for (const [url, options] of request.mock.calls) {
      expect([api + 'plans.list', api + 'customers.get']).toContain(url);
      expect(options).toMatchObject({
        method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
        headers: { Authorization: 'Bearer am_sk_test_fictional', 'x-api-version': '2.6.0' },
      });
      expect(String(options?.body)).not.toContain(org);
    }
  });

  it('creates explicitly, attaches once and re-reads the resulting trial', async () => {
    let created = false;
    let attached = false;
    respond((method, { customer_id: id, metadata }) => {
      if (method === 'customers.get') return created ? reply(customer(id, attached ? 'trial' : 'expired')) : missing();
      if (method === 'customers.get_or_create') {
        created = true;
        return reply({ ...customer(id, 'expired'), metadata });
      }
      attached = method === 'billing.attach';
      return reply({ customer_id: id, payment_url: null });
    });
    const state = await sandbox().startTrial();
    expect(state).toMatchObject({
      status: 'trial', planKey: 'trial', usage: { captionWeeks: 1 }, limits: TRIAL_PLAN.limits,
      credits: { used: 20, limit: 300 }, trialEndsAt: new Date(now + 13 * day),
    });
    await sandbox().startTrial();
    const id = calls()[1].body.customer_id;
    expect(calls().filter(({ method }) => !['plans.list', 'customers.get'].includes(method))).toEqual([
      { method: 'customers.get_or_create', body: {
        customer_id: id, create_in_stripe: false, send_email_receipts: false,
        metadata: { fictional: true, creation_id: expect.any(String) }, config: { disable_overage_billing: true },
      } },
      { method: 'billing.attach', body: {
        customer_id: id, plan_id: 'trial', no_billing_changes: true, redirect_mode: 'never',
      } },
    ]);
  });

  it('refuses an acknowledged attach that granted no trial', async () => {
    let created = false;
    respond((method, { customer_id, metadata }) => {
      if (method === 'customers.get') return created ? reply(customer(customer_id, 'expired')) : missing();
      if (method === 'customers.get_or_create') {
        created = true;
        return reply({ ...customer(customer_id, 'expired'), metadata });
      }
      return reply({ customer_id, payment_url: null });
    });
    await expect(sandbox().startTrial()).rejects.toMatchObject({ status: 503 });
    expect(calls().map((c) => c.method).slice(-3)).toEqual(['billing.attach', 'plans.list', 'customers.get']);
  });

  it('does not attach on a creation race', async () => {
    respond((method, body) => method === 'customers.get' ? missing() : reply(customer(body.customer_id, 'expired')));
    await expect(sandbox().startTrial()).rejects.toMatchObject({ status: 503 });
    expect(calls().map((c) => c.method)).toEqual(['plans.list', 'customers.get', 'customers.get_or_create']);
  });

  it('checks receipt settings on the newly created customer before attaching', async () => {
    respond((method, { customer_id, metadata }) => method === 'customers.get' ? missing()
      : reply({ ...customer(customer_id, 'expired'), metadata, send_email_receipts: true }));
    await expect(sandbox().startTrial()).rejects.toMatchObject({ status: 503 });
    expect(calls().map((c) => c.method)).toEqual(['plans.list', 'customers.get', 'customers.get_or_create']);
  });

  it.each(['empty', 'stale'])('never reattaches or reserves on an expired trial (%s)', async (kind) => {
    respond((_, body) => {
      const data = customer(body.customer_id, kind === 'empty' ? 'expired' : 'trial');
      if (kind === 'stale') data.subscriptions[0].trial_ends_at = now - 3600000;
      return reply(data);
    });
    expect(await sandbox().startTrial()).toMatchObject({
      status: 'trial-ended', credits: { used: 0, limit: 0 },
      trialEndsAt: kind === 'stale' ? new Date(now - 3600000) : null,
    });
    await expect(sandbox().reserve('rewrites')).rejects.toMatchObject({ status: 403 });
    expect(calls().every((c) => ['plans.list', 'customers.get'].includes(c.method))).toBe(true);
  });

  it('keeps the GBP catalogue isolated beside both scheduler references', async () => {
    const scheduler = schedulerPlans();
    const list = [...plans(), ...scheduler];
    request.mockResolvedValueOnce(reply({ list })).mockResolvedValueOnce(missing());
    expect(await sandbox().read()).toMatchObject({ status: 'unstarted' });
    scheduler[1].auto_enable = true;
    request.mockResolvedValueOnce(reply({ list }));
    await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
    expect(calls().map(c => c.method)).toEqual(['plans.list', 'customers.get', 'plans.list']);
  });

  it('skips the Standard plan from the Autumn billing move, unless it would attach itself', async () => {
    const moved = { id: 'standard', group: 'kanosena', env: 'sandbox', auto_enable: false, price: { amount: 29, interval: 'month' }, items: [] };
    request.mockResolvedValueOnce(reply({ list: [...plans(), moved] })).mockResolvedValueOnce(missing());
    expect(await sandbox().read()).toMatchObject({ status: 'unstarted' });
    request.mockResolvedValueOnce(reply({ list: [...plans(), { ...moved, auto_enable: true }] }));
    await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
  });

  it.each(['price', 'display', 'trial', 'unlimited', 'interval', 'credits', 'duplicate', 'env', 'auto'])(
    'rejects catalogue drift in %s before touching the customer', async (field) => {
      const list = plans();
      const [trial, paid] = list;
      if (field === 'price') paid.price!.amount *= 100;
      if (field === 'display') paid.price!.display.primary_text = '$79';
      if (field === 'trial') trial.free_trial!.card_required = true;
      if (field === 'unlimited') trial.items[0].unlimited = true;
      if (field === 'interval') paid.items[0].reset!.interval = 'year';
      if (field === 'credits') trial.items[8].included++;
      if (field === 'duplicate') list[2] = paid;
      if (field === 'env') paid.env = 'live';
      if (field === 'auto') paid.auto_enable = true;
      request.mockResolvedValueOnce(reply({ list }));
      await expect(sandbox().startTrial()).rejects.toMatchObject({ status: 503 });
      expect(request).toHaveBeenCalledTimes(1);
    }
  );

  it('accepts a customer subscription without a scope field', async () => {
    respond((_, { customer_id }) => {
      const row = customer(customer_id);
      Object.assign(row.subscriptions[0], { scope: undefined });
      return reply(row);
    });
    expect(await sandbox().read()).toMatchObject({ status: 'trial', credits: { limit: 300 } });
  });

  it.each(['env', 'id', 'metadata', 'config', 'overage', 'grant', 'remaining', 'duplicate', 'due', 'period', 'scope', 'entity'])(
    'refuses invalid customer %s', async (field) => {
      respond((_, body) => {
        const row = customer(body.customer_id);
        if (field === 'env') row.env = 'live';
        if (field === 'scope') row.subscriptions[0].scope = 'entity';
        if (field === 'entity') Object.assign(row.subscriptions[0], { scope: undefined, entity_id: 'other' });
        if (field === 'id') row.id = 'another';
        if (field === 'metadata') row.metadata.fictional = false;
        if (field === 'config') row.config.disable_overage_billing = false;
        if (field === 'overage') row.balances.ai_credits.overage_allowed = true;
        if (field === 'grant') row.balances.channels.granted++;
        if (field === 'remaining') row.balances.caption_weeks.remaining = -1;
        if (field === 'duplicate') row.subscriptions.push(row.subscriptions[0]);
        if (field === 'due') row.subscriptions[0].past_due = true;
        if (field === 'period') row.subscriptions[0].current_period_end = now;
        return reply(row);
      });
      await expect(sandbox().reserve('captionWeeks')).rejects.toMatchObject({ status: 503 });
      expect(request).toHaveBeenCalledTimes(2);
    }
  );

  it.each(['network', 'http', 'json'])('sanitises %s failures without retry or fallback', async (kind) => {
    const sensitive = 'private am_sk_test_fictional';
    if (kind === 'network') request.mockRejectedValueOnce(new Error(sensitive));
    if (kind === 'http') request.mockResolvedValueOnce(reply({ message: sensitive }, 404));
    if (kind === 'json') request.mockResolvedValueOnce(new Response(sensitive));
    await expect(sandbox().startTrial()).rejects.toMatchObject({
      status: 503, message: 'Sandbox billing is unavailable.',
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('monthly periods', () => {
  it('keeps explicit subscription dates without balance resets', async () => {
    respond((_, { customer_id }) => reply(customer(customer_id, 'growth')));
    await expect(sandbox().read()).resolves.toMatchObject({
      periodStart: new Date(now - day), periodEnd: new Date(now + 29 * day),
    });
  });

  it.each([
    ['2028-01-31', '2028-02-29'], ['2028-02-29', '2028-03-31'],
    ['2028-03-31', '2028-04-30'], ['2029-02-28', '2029-03-31'],
  ])('uses the UTC anchor for %s to %s', async (start, end) => {
    const at = (date: string) => Date.parse(date + 'T23:58:01.123Z');
    vi.setSystemTime(at(start));
    respond((_, { customer_id }) => reply(simulated(customer_id, 'pro', at('2028-01-31'), at(end))));
    await expect(sandbox().read()).resolves.toMatchObject({
      periodStart: new Date(at(start)), periodEnd: new Date(at(end)), startedAt: new Date(at('2028-01-31')),
    });
  });

  it.each(['ai_credits', 'caption_weeks', 'posts_scheduled', 'rewrites', 'profile_builds', 'blog_posts'])(
    'requires a matching reset for %s', async (feature) => {
      respond((_, { customer_id }) => {
        const row = simulated(customer_id);
        row.balances[feature].next_reset_at = feature === 'rewrites' ? now + 29 * day + 1 : null;
        return reply(row);
      });
      await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
    }
  );

  it.each([now, now + 30 * day, Date.UTC(2027, 0, 29)])(
    'rejects a stale, off-anchor or skipped reset (%s)', async (reset) => {
      respond((_, { customer_id }) => reply(simulated(customer_id, 'starter', now - day, reset)));
      await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
    }
  );

  it.each([
    { current_period_start: now }, { current_period_end: now + 29 * day },
    { current_period_start: now - 2 * day, current_period_end: now + 29 * day },
    { current_period_start: now, current_period_end: now + 29 * day + 1 },
    { started_at: now + 1 }, { trial_ends_at: now + 29 * day },
  ])('rejects inconsistent subscription dates (%j)', async (dates) => {
    respond((_, { customer_id }) => {
      const row = simulated(customer_id);
      Object.assign(row.subscriptions[0], dates);
      return reply(row);
    });
    await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
  });

  it('rejects monthly resets on capacity balances', async () => {
    respond((_, { customer_id }) => {
      const row = simulated(customer_id);
      row.balances.channels.next_reset_at = now + 29 * day;
      return reply(row);
    });
    await expect(sandbox().read()).rejects.toMatchObject({ status: 503 });
  });
});

describe('simulated paid plans', () => {
  const quote = (customer_id: string, plan_id = 'starter', price = 79) => ({
    customer_id, currency: 'gbp', total: 0, subtotal: 0, redirect_to_checkout: false,
    plan_activates: 'now', incoming: [{ plan_id }], next_cycle: { total: price, subtotal: price },
  });

  it.each([
    ['trial', 'starter', 79, false], ['expired', 'pro', 299, false],
    ['starter', 'growth', 149, true], ['growth', 'starter', 79, true],
  ] as const)('previews and immediately attaches %s to %s', async (from, to, price, carry) => {
    let attached = false;
    respond((method, { customer_id }) => {
      if (method === 'billing.preview_attach') return reply(quote(customer_id, to, price));
      if (method === 'billing.attach') {
        attached = true;
        return reply({ customer_id, payment_url: null });
      }
      if (!attached) return reply(carry ? simulated(customer_id, from) : customer(customer_id, from));
      const row = simulated(customer_id, to);
      if (!carry) {
        for (const b of Object.values(row.balances)) Object.assign(b, { usage: 0, remaining: b.granted });
      }
      return reply(row);
    });
    await expect(sandbox().simulatePaid(to)).resolves.toMatchObject({
      planKey: to, status: 'active', limits: PAID_PLANS.find((p) => p.key === to)!.limits,
      usage: { captionWeeks: carry ? 1 : 0 }, credits: { used: carry ? 20 : 0 },
      trialEndsAt: null, periodStart: new Date(now - day), periodEnd: new Date(now + 29 * day),
    });
    const body = {
      customer_id: calls()[1].body.customer_id, plan_id: to, redirect_mode: 'never', no_billing_changes: true,
      plan_schedule: 'immediate', carry_over_usages: { enabled: carry },
    };
    expect(calls().slice(2, 4)).toEqual([
      { method: 'billing.preview_attach', body }, { method: 'billing.attach', body },
    ]);
  });

  it.each([
    { customer_id: 'other' }, { currency: 'usd' }, { incoming: [{ plan_id: 'pro' }] },
    { incoming: [{ plan_id: 'growth' }, { plan_id: 'starter' }] },
    { total: 79, subtotal: 79 }, { total: -1, subtotal: -1 }, { subtotal: 1 }, { subtotal: undefined },
    { amount_due: 1 }, { discounts: [{ amount: 5 }] }, { payment_url: 'https://example.invalid' },
    { next_cycle: { total: 79, subtotal: 79, discounts: [{ amount: 5 }] } },
    { total: undefined }, { redirect_to_checkout: true }, { redirect_to_checkout: undefined },
    { plan_activates: 'end_of_cycle' }, { plan_activates: undefined },
    { next_cycle: null }, { next_cycle: undefined }, { next_cycle: { total: 79 } },
    { next_cycle: { total: 70, subtotal: 79 } }, { next_cycle: { total: 79, subtotal: 90 } },
    { next_cycle: { total: 7900, subtotal: 7900 } },
  ])('rejects unsafe previews before attach (%j)', async (extra) => {
    respond((method, { customer_id }) => method === 'customers.get'
      ? reply(simulated(customer_id, 'growth')) : reply({ ...quote(customer_id), ...extra }));
    await expect(sandbox().simulatePaid('starter')).rejects.toMatchObject({ status: 503 });
    expect(calls().map((c) => c.method)).toEqual(['plans.list', 'customers.get', 'billing.preview_attach']);
  });

  it.each([['ai_credits', 801], ['posts_scheduled', 26], ['channels', 3]] as const)(
    'refuses a downgrade below consumed %s', async (feature, usage) => {
      respond((_, { customer_id }) => {
        const row = simulated(customer_id, 'growth');
        const b = row.balances[feature];
        Object.assign(b, { usage, remaining: b.granted - usage });
        return reply(row);
      });
      await expect(sandbox().simulatePaid('starter')).rejects.toMatchObject({ status: 403 });
      expect(request).toHaveBeenCalledTimes(2);
    }
  );

  it.each(['stale', 'ai_credits', 'caption_weeks'])('rejects an incorrect switch readback (%s)', async (fault) => {
    let attached = false;
    respond((method, { customer_id }) => {
      if (method === 'billing.preview_attach') return reply(quote(customer_id));
      if (method === 'billing.attach') {
        attached = true;
        return reply({ customer_id });
      }
      const row = simulated(customer_id, attached && fault !== 'stale' ? 'starter' : 'growth');
      if (attached && fault !== 'stale') {
        const b = row.balances[fault];
        Object.assign(b, { usage: 0, remaining: b.granted });
      }
      return reply(row);
    });
    await expect(sandbox().simulatePaid('starter')).rejects.toMatchObject({ status: 503 });
  });

  it('cannot simulate another trial', async () => {
    await expect(sandbox().simulatePaid('trial')).rejects.toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('strict reservations', () => {
  const checks = () => calls().filter((c) => c.method === 'balances.check').map((c) => c.body);
  const finals = () => calls().filter((c) => c.method === 'balances.finalize').map((c) => c.body);
  const rates: Record<string, number> = { ai_caption_week: 20, ai_rewrite: 1, ai_profile_read: 5, ai_blog_post: 10 };

  function balances(fault?: string, finalize?: () => Response) {
    respond((method, { customer_id, feature_id }) => {
      const row = customer(customer_id);
      if (method === 'customers.get') {
        if (fault === 'empty') Object.assign(row.balances.ai_credits, { remaining: 19, usage: 281 });
        return reply(row);
      }
      if (method === 'balances.finalize') return finalize ? finalize() : ok();
      const cost = rates[feature_id];
      const balance = row.balances[cost ? 'ai_credits' : feature_id];
      if (cost) {
        if (fault === 'http') return reply({}, 503);
        if (fault === 'lost') throw new Error('lost reply');
        if (fault === 'denied') return reply({ allowed: false, customer_id });
        if (fault === 'pool') balance.feature_id = feature_id;
        if (fault === 'overage') balance.overage_allowed = true;
        if (fault === 'customer') customer_id = 'other';
      }
      return reply({
        allowed: true, customer_id, balance, required_balance: fault === 'weight' ? 1 : cost || 1,
      });
    });
  }

  it.each([
    ['captionWeeks', 'caption_weeks', 'ai_caption_week'],
    ['postsScheduled', 'posts_scheduled', null],
    ['rewrites', 'rewrites', 'ai_rewrite'],
    ['profileBuilds', 'profile_builds', 'ai_profile_read'],
    ['blogPosts', 'blog_posts', 'ai_blog_post'],
  ] as const)('reserves and confirms %s exactly once', async (metric, feature, weighted) => {
    balances();
    const hold = await sandbox().reserve(metric);
    const expected = weighted ? [feature, weighted] : [feature];
    const id = calls()[1].body.customer_id;
    expect(checks()).toEqual(expected.map((feature_id) => ({
      customer_id: id, feature_id, required_balance: 1, send_event: true,
      lock: { enabled: true, lock_id: expect.stringMatching(/^[a-f0-9-]{36}$/), expires_at: now + 900000 },
    })));
    const ids = checks().map((body) => body.lock.lock_id);
    expect(new Set(ids).size).toBe(expected.length);
    const confirm = sandbox().settle(hold, 'confirm');
    await expect(sandbox().settle(hold, 'release')).rejects.toMatchObject({ status: 403 });
    await confirm;
    expect(finals()).toEqual(ids.map((lock_id) => ({ customer_id: id, lock_id, action: 'confirm' })));
  });

  it.each(['denied', 'http', 'lost', 'weight', 'pool', 'overage', 'customer'])(
    'releases acquired locks if the weighted check fails (%s)', async (fault) => {
      balances(fault);
      await expect(sandbox().reserve('captionWeeks')).rejects.toMatchObject({ status: fault === 'denied' ? 403 : 503 });
      expect(checks()).toHaveLength(2);
      const acquired = checks().slice(0, fault === 'denied' ? 1 : 2);
      expect(finals()).toEqual(acquired.map(({ customer_id, lock }) => ({
        customer_id, lock_id: lock.lock_id, action: 'release',
      })));
    }
  );

  it('blocks insufficient credit without acquiring a partial hold', async () => {
    balances('empty');
    await expect(sandbox().reserve('captionWeeks')).rejects.toMatchObject({ status: 403 });
    expect(checks()).toHaveLength(0);
  });

  it('rejects another customer and forged tickets, and allows the original to release', async () => {
    balances();
    const hold = await sandbox().reserve('rewrites');
    await expect(sandbox().settle({ ...hold }, 'release')).rejects.toMatchObject({ status: 403 });
    vi.stubEnv('OURS_AUTUMN_ORG_ID', 'other');
    await expect(autumnSandbox('other')!.settle(hold, 'release')).rejects.toMatchObject({ status: 403 });
    expect(finals()).toHaveLength(0);
    vi.stubEnv('OURS_AUTUMN_ORG_ID', org);
    await sandbox().settle(hold, 'release');
    expect(finals().map((f) => f.action)).toEqual(['release', 'release']);
  });

  it('never allows a metric the sandbox catalogue has no feature for (photo touch-ups)', async () => {
    balances();
    await expect(sandbox().reserve('photoEdits')).rejects.toMatchObject({ status: 503 });
    expect(checks()).toHaveLength(0);
    expect((await sandbox().read()).usage.photoEdits).toBeUndefined();
  });

  it.each(['confirm', 'release'] as const)('retries only the unresolved lock with the original %s action', async (action) => {
    const finalize = vi.fn().mockReturnValueOnce(ok()).mockReturnValueOnce(reply({ success: false })).mockImplementation(ok);
    balances(undefined, finalize);
    const hold = await sandbox().reserve('blogPosts');
    const [feature, credit] = checks().map((body) => body.lock.lock_id);
    await expect(sandbox().settle(hold, action)).rejects.toMatchObject({ status: 503 });
    await expect(sandbox().settle(hold, action === 'confirm' ? 'release' : 'confirm')).rejects.toMatchObject({ status: 403 });
    const retry = sandbox().settle(hold, action);
    await expect(sandbox().settle(hold, action)).rejects.toMatchObject({ status: 403 });
    await retry;
    await expect(sandbox().settle(hold, action)).rejects.toMatchObject({ status: 403 });
    expect(finals().map((f) => [f.lock_id, f.action])).toEqual([[feature, action], [credit, action], [credit, action]]);
  });

  it('keeps reads passive and recovers only this customer’s unresolved confirmation before more work', async () => {
    const finalize = vi.fn().mockReturnValueOnce(ok()).mockReturnValueOnce(reply({}, 503)).mockImplementation(ok);
    balances(undefined, finalize);
    const first = await sandbox().reserve('rewrites');
    const credit = checks()[1].lock.lock_id;
    await expect(sandbox().settle(first, 'confirm')).rejects.toMatchObject({ status: 503 });
    await sandbox().read();
    vi.stubEnv('OURS_AUTUMN_ORG_ID', 'other');
    const other = autumnSandbox('other')!;
    const theirs = await other.reserve('postsScheduled');
    expect(finals()).toHaveLength(2);
    await other.settle(theirs, 'release');
    vi.stubEnv('OURS_AUTUMN_ORG_ID', org);
    const next = await sandbox().reserve('postsScheduled');
    expect(finals()[3]).toEqual({ customer_id: checks()[0].customer_id, lock_id: credit, action: 'confirm' });
    await sandbox().settle(next, 'release');
    expect(finalize).toHaveBeenCalledTimes(5);
  });

  it('stops a switch while settlement is uncertain and never retries an expired lock', async () => {
    balances(undefined, () => reply({}, 503));
    const first = await sandbox().reserve('postsScheduled');
    await expect(sandbox().settle(first, 'confirm')).rejects.toMatchObject({ status: 503 });
    await expect(sandbox().simulatePaid('starter')).rejects.toMatchObject({ status: 503 });
    expect(calls().some(c => c.method.startsWith('billing.'))).toBe(false);
    vi.setSystemTime(now + 900000);
    balances();
    const next = await sandbox().reserve('postsScheduled');
    expect(finals()).toHaveLength(2);
    await expect(sandbox().settle(first, 'confirm')).rejects.toMatchObject({ status: 403 });
    await sandbox().settle(next, 'release');
  });
});
