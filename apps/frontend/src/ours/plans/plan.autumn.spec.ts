// @vitest-environment jsdom
// OURS (2026-12-14): exercise the page and real SWR cache with offline plan responses.
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { PlanPage } from './plan.page';
import type { PlanOverview } from './plans.hooks';

const request = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({
  orgId: 'a' as string | undefined,
  search: '',
  router: { replace: vi.fn() },
}));
// OURS (2026-12-20): the screen first asks whether billing goes through
// Autumn; here it never does, and that question isn't one of the requests.
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => (url: string, init?: RequestInit) =>
    url === '/ours/plan/subscription'
      ? Promise.resolve(new Response(JSON.stringify({ mode: 'other' })))
      : request(url, init),
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => session }));
vi.mock('next/navigation', () => ({
  useRouter: () => session.router,
  useSearchParams: () => new URLSearchParams(session.search),
}));

const plans = ['Starter', 'Growth', 'Pro'].map((name, i) => ({
  key: name.toLowerCase(), name, summary: '', monthlyPence: [7900, 14900, 29900][i],
  limits: { channels: 2, captionWeeks: 5 },
}));

const overview = (unstarted = false, canChange = true, organizationId = 'a'): PlanOverview => ({
  organizationId,
  plan: {
    key: 'trial', name: 'Free trial', summary: '', monthlyPence: null,
    status: unstarted ? 'trial-ended' : 'trial', trialEndsAt: '2027-01-02',
  },
  period: { start: '2026-12-19', resetsOn: null },
  usage: [{ key: 'captionWeeks', title: 'Weeks of posts written', used: 1, limit: 2 }],
  channels: { used: 1, limit: 3 },
  fairUseReached: false,
  plans,
  metrics: [{ key: 'captionWeeks', title: 'Weeks of posts written' }],
  pricing: { currency: 'GBP', locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
  billing: { mode: 'autumn-sandbox', canChange, canManage: false, trialOnly: false, testPayments: true },
  autumn: { unstarted, credits: { used: unstarted ? 0 : 21, limit: 50 } },
});

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const pendingReply = () => {
  let resolve!: (response: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>((done) => { resolve = done; }));
  return (body: unknown) => act(async () => { resolve(reply(body)); });
};

const mount = () => {
  const cache = new Map();
  const page = () => createElement(SWRConfig, { value: { provider: () => cache } }, createElement(PlanPage));
  const view = render(page());
  return (orgId: string) => {
    session.orgId = orgId;
    view.rerender(page());
  };
};

beforeEach(() => {
  request.mockReset();
  session.router.replace.mockReset();
  session.search = '';
  session.orgId = 'a';
  window.location.hash = '';
  setUserTimezone('Europe/London');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setUserTimezone(null);
});

describe('Autumn sandbox', () => {
  it('starts once without a body, then simulates a plan change and displays the returned allowances', async () => {
    request.mockResolvedValueOnce(reply(overview(true)));
    const start = pendingReply();
    const change = pendingReply();
    mount();
    const button = await screen.findByRole('button', { name: 'Start test trial' });
    expect(screen.getByTestId('plan-autumn-sandbox').textContent).toContain('No card is needed');
    expect(document.body.textContent).not.toMatch(/trial ended|Stripe|blog post/i);
    expect(screen.queryByTestId('plan-options')).toBeNull();
    fireEvent.click(button);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(request).toHaveBeenNthCalledWith(2, '/ours/plan/autumn/trial', { method: 'POST' });

    const trial = overview();
    trial.metrics.push({ key: 'blogPosts', title: 'Blog posts written' });
    await start(trial);
    expect(screen.getByRole('status').textContent).toContain('Your test trial ends on 02/01/2027');
    const credits = screen.getByTestId('plan-credits').textContent;
    expect(credits).toContain('21 of 50');
    expect(credits).toMatch(/week of drafts uses 20 credits.*rewrite uses 1.*website read uses 5.*blog post uses 10 credits/);
    expect(screen.getByTestId('plan-meter-captionWeeks').textContent).toContain('1 of 2');
    expect(screen.getByTestId('plan-options').textContent).toMatch(/£79 a month.*£149 a month.*£299 a month/);
    fireEvent.click(screen.getByRole('button', { name: 'Test Growth' }));
    for (const option of screen.getAllByRole('button')) expect((option as HTMLButtonElement).disabled).toBe(true);
    expect(request).toHaveBeenNthCalledWith(3, '/ours/plan/autumn', { method: 'PUT', body: '{"plan":"growth"}' });

    await change({
      ...trial,
      plan: { ...plans[1], status: 'active', trialEndsAt: null },
      period: { start: '2027-01-01', resetsOn: '2027-02-01' },
      autumn: { unstarted: false, credits: { used: 21, limit: 200 } },
      redirect: '#unexpected',
    });
    expect(screen.getByTestId('plan-current-name').textContent).toBe('Growth');
    expect(screen.getByRole('status').textContent).toContain('01/02/2027');
    expect(screen.getByTestId('plan-meter-credits').textContent).toContain('21 of 200');
    expect(screen.queryByRole('button', { name: 'Test Growth' })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(window.location.hash).toBe('');
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each([true, false])('keeps non-admin access read-only (unstarted=%s)', async (unstarted) => {
    const data = overview(unstarted, false);
    data.plan.status = 'trial-ended';
    data.billing.canManage = true; // even a stray portal flag must not expose Stripe
    request.mockResolvedValueOnce(reply(data));
    mount();
    await screen.findByTestId('plan-autumn-sandbox');
    expect(document.body.textContent).toContain('team admin');
    expect(screen.queryByRole('button')).toBeNull();
    if (!unstarted) {
      expect(screen.getByRole('status').textContent).toContain('Your test trial ended on 02/01/2027');
      expect(screen.getByTestId('plan-usage')).toBeTruthy();
      expect(screen.getByTestId('plan-meter-credits')).toBeTruthy();
    }
  });

  it('does not invent an expiry date or show empty meters for an interrupted trial', async () => {
    const data = overview();
    data.plan.status = 'trial-ended';
    data.plan.trialEndsAt = null;
    data.autumn.credits = { used: 0, limit: 0 };
    request.mockResolvedValueOnce(reply(data));
    mount();
    expect((await screen.findByTestId('plan-current')).textContent).toContain('No active test trial');
    expect(screen.queryByTestId('plan-meter-credits')).toBeNull();
    expect(screen.queryByTestId('plan-usage')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start test trial' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Test Starter' })).toBeTruthy();
  });

  it.each(['?checkout=success', '?checkout=cancelled', '?billing=updated'])(
    'ignores a stale %s link without polling, locking changes or navigating', async (search) => {
      vi.useFakeTimers();
      session.search = search;
      const loaded = pendingReply();
      mount();
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      await loaded(overview());
      await act(async () => { await vi.advanceTimersByTimeAsync(65000); });
      expect(request).toHaveBeenCalledTimes(1);
      expect(session.router.replace).not.toHaveBeenCalled();
      expect(document.body.textContent).not.toMatch(/Stripe|payment|billing is up to date/i);
      expect((screen.getByRole('button', { name: 'Test Starter' }) as HTMLButtonElement).disabled).toBe(false);
    }
  );

  it('shows a failed start, allows a retry and keeps the trial if a switch fails', async () => {
    request.mockResolvedValueOnce(reply(overview(true)))
      .mockResolvedValueOnce(reply({ message: 'Try again shortly.' }, 503))
      .mockResolvedValueOnce(reply(overview()))
      .mockRejectedValueOnce(new Error('offline'));
    mount();
    const start = await screen.findByRole('button', { name: 'Start test trial' });
    fireEvent.click(start);
    expect((await screen.findByRole('alert')).textContent).toBe('Try again shortly.');
    fireEvent.click(start);
    const pro = await screen.findByRole('button', { name: 'Test Pro' });
    fireEvent.click(pro);
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t change your test plan');
    expect((pro as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByTestId('plan-current-name').textContent).toBe('Free trial');
  });

  it('fails closed for an incomplete sandbox response and can retry', async () => {
    request.mockResolvedValueOnce(reply({ ...overview(), autumn: undefined }))
      .mockResolvedValueOnce(reply(overview()));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('plan-credits')).toBeTruthy();
  });
});

describe('Plan business scope', () => {
  it('waits for an organisation and rejects a mismatched read', async () => {
    session.orgId = undefined;
    request.mockResolvedValueOnce(reply(overview()));
    const switchTo = mount();
    expect(request).not.toHaveBeenCalled();
    switchTo('b');
    expect(await screen.findByTestId('plan-switched')).toBeTruthy();
    expect(screen.queryByTestId('plan-usage')).toBeNull();
    expect(screen.queryByTestId('plan-options')).toBeNull();
  });

  it('rejects a mismatched write and removes the stale controls', async () => {
    request.mockResolvedValueOnce(reply(overview(true))).mockResolvedValueOnce(reply(overview(false, true, 'b')));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Start test trial' }));
    expect(await screen.findByTestId('plan-switched')).toBeTruthy();
    expect(screen.queryByTestId('plan-options')).toBeNull();
    expect(screen.queryByTestId('plan-autumn-unstarted')).toBeNull();
  });

  it('drops a late response across a business switch and keeps each cache separate', async () => {
    request.mockResolvedValueOnce(reply(overview(true)));
    const complete = pendingReply();
    const loadB = pendingReply();
    const switchTo = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Start test trial' }));
    switchTo('b');
    expect(screen.queryByTestId('plan-autumn-unstarted')).toBeNull();
    await loadB(overview(false, false, 'b'));
    await complete(overview());
    expect(screen.getByTestId('plan-usage')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    switchTo('a');
    expect(screen.getByRole('button', { name: 'Start test trial' })).toBeTruthy();
  });

  it.each(['checkout', 'portal'])('discards a pending Stripe %s redirect after switching to a sandbox', async (action) => {
    const stripe = overview();
    stripe.billing.mode = 'stripe';
    stripe.billing.canManage = true;
    request.mockResolvedValueOnce(reply(stripe));
    const complete = pendingReply();
    request.mockResolvedValueOnce(reply(overview(true, true, 'b')));
    const switchTo = mount();
    const name = action === 'checkout' ? 'Choose Pro' : 'Card, invoices and cancelling';
    fireEvent.click(await screen.findByRole('button', { name }));
    switchTo('b');
    await screen.findByTestId('plan-autumn-unstarted');
    await complete({ ...stripe, redirect: '#checkout', url: '#portal' });
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('button', { name: 'Start test trial' })).toBeTruthy();
  });
});

describe('Other billing modes', () => {
  it.each(['test', 'stripe'] as const)('preserves %s plan changes even if stray Autumn fields are present', async (mode) => {
    const data = overview();
    data.billing.mode = mode;
    data.billing.testPayments = mode === 'stripe';
    request.mockResolvedValueOnce(reply(data));
    const complete = pendingReply();
    mount();
    const name = mode === 'stripe' ? 'Choose Starter' : 'Switch to Starter';
    fireEvent.click(await screen.findByRole('button', { name }));
    expect(screen.queryByTestId('plan-autumn-sandbox')).toBeNull();
    expect(screen.queryByTestId('plan-meter-credits')).toBeNull();
    expect(request).toHaveBeenLastCalledWith('/ours/plan', { method: 'PUT', body: '{"plan":"starter"}' });
    if (mode === 'stripe') {
      await complete({ ...data, redirect: '#checkout' });
      expect(window.location.hash).toBe('#checkout');
    } else {
      await complete({ ...data, plan: { ...plans[0], status: 'active', trialEndsAt: null } });
      expect(screen.getByTestId('plan-current-name').textContent).toBe('Starter');
      expect(window.location.hash).toBe('');
    }
  });

  it('still polls after a Stripe checkout until the current business is active', async () => {
    vi.useFakeTimers();
    session.search = '?checkout=success';
    const data = overview();
    data.billing.mode = 'stripe';
    delete data.autumn;
    const load = pendingReply();
    const confirm = pendingReply();
    mount();
    await load(data);
    expect(session.router.replace).toHaveBeenCalledWith('/plan');
    expect(screen.getByTestId('plan-checkout-waiting')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Choose Pro' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(request).toHaveBeenCalledTimes(2);
    await confirm({ ...data, plan: { ...plans[2], status: 'active', trialEndsAt: null } });
    expect(screen.getByTestId('plan-checkout-done')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(request).toHaveBeenCalledTimes(2);
  });
});
