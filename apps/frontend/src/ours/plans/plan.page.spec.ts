// @vitest-environment jsdom
// OURS (2026-12-16): Check trial schedules before and after expiry.
// OURS: PlanPage UI under trial-only mode vs default off. Verifies paid plan
// offers, test-mode/test-payment banners, checkout banners and email-to-change
// prompts stay hidden while trialOnly is on, plain British English trial/expiry
// copy renders cleanly, and existing subscribers keep billing management.
// OURS (2026-12-14): plan reads are scoped to the signed-in business.
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { PlanPage } from './plan.page';
import type { PlanOverview } from './plans.hooks';

const state = vi.hoisted(() => ({
  fetch: vi.fn(),
  replace: vi.fn(),
  mutate: vi.fn(),
  search: '',
  overview: null as PlanOverview | null,
  refreshInterval: undefined as unknown,
}));

vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => ({ orgId: 'org-a' }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: state.replace }),
  useSearchParams: () => new URLSearchParams(state.search),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => state.fetch,
}));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  // billing doesn't go through Autumn in these tests (autumn.plan.spec.ts)
  useAutumnPlan: () => ({ data: null }),
  usePlanOverview: (_orgId: string, refreshInterval?: unknown) => {
    state.refreshInterval = refreshInterval;
    return { data: state.overview ?? undefined, mutate: state.mutate };
  },
}));

const paidPlans: PlanOverview['plans'] = [
  {
    key: 'starter',
    name: 'Starter',
    summary: 'A post every weekday on one platform.',
    monthlyPence: 7900,
    limits: { captionWeeks: 5, postsScheduled: 25, rewrites: 20, profileBuilds: 3, channels: 2 },
  },
  {
    key: 'growth',
    name: 'Growth',
    summary: 'A post every weekday on two platforms.',
    monthlyPence: 14900,
    limits: { captionWeeks: 5, postsScheduled: 50, rewrites: 60, profileBuilds: 4, channels: 4 },
  },
  {
    key: 'pro',
    name: 'Pro',
    summary: 'A post every weekday on three platforms, with room to spare.',
    monthlyPence: 29900,
    limits: { captionWeeks: 5, postsScheduled: 100, rewrites: 150, profileBuilds: 10, channels: 8 },
  },
];

const makeOverview = (over: {
  plan?: Partial<PlanOverview['plan']>;
  period?: Partial<PlanOverview['period']>;
  billing?: Partial<PlanOverview['billing']>;
  plans?: PlanOverview['plans'];
  fairUseReached?: boolean;
} = {}): PlanOverview => ({
  organizationId: 'org-a',
  plan: {
    key: 'trial',
    name: 'Free trial',
    summary: 'One full week of posts on every platform, free.',
    monthlyPence: null,
    status: 'trial',
    trialEndsAt: '2026-12-26',
    ...over.plan,
  },
  period: { start: '2026-12-12', resetsOn: null, ...over.period },
  usage: [
    { key: 'captionWeeks', title: 'Weeks of posts written', used: 1, limit: 2 },
    { key: 'postsScheduled', title: 'Posts scheduled', used: 4, limit: 15 },
  ],
  channels: { used: 1, limit: 3 },
  fairUseReached: over.fairUseReached ?? false,
  plans: over.plans ?? [],
  metrics: [
    { key: 'captionWeeks', title: 'Weeks of posts written' },
    { key: 'postsScheduled', title: 'Posts scheduled' },
  ],
  pricing: { currency: 'GBP', locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
  billing: {
    mode: 'off',
    trialOnly: true,
    canChange: false,
    canManage: false,
    testPayments: false,
    ...over.billing,
  },
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
  setUserTimezone('Europe/London');
  state.fetch.mockReset();
  state.replace.mockReset();
  state.mutate.mockReset();
  state.search = '';
  state.overview = null;
  state.refreshInterval = undefined;
  window.location.hash = '';
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setUserTimezone(null);
});

describe('PlanPage under trialOnly=true', () => {
  it('shows active 14-day trial status in plain British English and hides all upgrade and test-checkout offers', () => {
    for (const mode of ['off', 'test', 'stripe'] as const) {
      cleanup();
      state.overview = makeOverview({
        plans: paidPlans,
        billing: { mode, trialOnly: true, canChange: false, canManage: false, testPayments: mode === 'stripe' },
      });
      const { container } = render(createElement(PlanPage));

      expect(screen.getByTestId('plan-current-name').textContent).toBe('Free trial');
      const trial = screen.getByTestId('plan-trial').textContent || '';
      expect(trial).toContain('26/12/2026');
      expect(trial).toContain('14 days left');
      expect(screen.getByTestId('plan-current').textContent).toContain('Write your own posts in Calendar');
      expect(trial).toContain('new scheduling and channel connections pause');
      expect(trial).toContain('We’ll still try to publish scheduled posts, including repeats, unless you cancel them.');
      expect(trial).toContain('won’t be charged automatically');
      expect(trial).not.toMatch(/Choose a plan|upgrade|email/i);

      expect(screen.getByTestId('plan-usage')).toBeTruthy();
      expect(screen.queryByTestId('plan-options')).toBeNull();
      expect(screen.queryByTestId('plan-option')).toBeNull();
      expect(screen.queryByTestId('plan-option-choose')).toBeNull();
      expect(screen.queryByTestId('plan-vat')).toBeNull();
      expect(screen.queryByTestId('plan-test-mode')).toBeNull();
      expect(screen.queryByTestId('plan-test-payments')).toBeNull();
      expect(screen.queryByTestId('plan-contact')).toBeNull();
      expect(screen.queryByTestId('plan-admin-only')).toBeNull();
      expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
      expect(container.textContent).not.toMatch(/£79|£149|£299|Use a test card|switching plan here is free|email us|get in touch/i);
    }
  });

  it('keeps an active trial on its end date distinct from an expired trial', () => {
    state.overview = makeOverview({
      plan: { status: 'trial', trialEndsAt: '2026-12-12' },
      billing: { trialOnly: true },
    });
    render(createElement(PlanPage));
    expect(screen.getByTestId('plan-trial').textContent).toContain('Your free trial ends on 12/12/2026.');
    expect(screen.queryByTestId('plan-trial-ended')).toBeNull();
  });

  it('never confirms a billing update for a new trial from a return link alone', () => {
    state.search = '?billing=updated';
    state.overview = makeOverview({
      billing: { mode: 'stripe', trialOnly: true, canChange: false, canManage: false, testPayments: false },
    });
    render(createElement(PlanPage));
    expect(screen.queryByTestId('plan-billing-updated')).toBeNull();
    expect((state.refreshInterval as (latest?: PlanOverview) => number)(state.overview)).toBe(0);
  });

  it('shows plain British English expiry copy for an expired trial with no upgrade or contact prompts', () => {
    state.overview = makeOverview({
      plan: { status: 'trial-ended', trialEndsAt: '2026-12-01' },
      fairUseReached: true,
      billing: { mode: 'off', trialOnly: true, canChange: false, canManage: false, testPayments: false },
    });
    const { container } = render(createElement(PlanPage));

    const ended = screen.getByTestId('plan-trial-ended').textContent || '';
    expect(ended).toContain('Your free trial ended on 01/12/2026.');
    expect(ended).toContain('New scheduling and channel connections are paused.');
    expect(ended).toContain('We’ll still try to publish scheduled posts, including repeats, unless you cancel them.');
    expect(ended).toContain('paid plans aren’t available in the app yet');
    expect(ended).not.toMatch(/Choose a plan|upgrade|email/i);

    const fairUse = screen.getByTestId('plan-fair-use').textContent || '';
    expect(fairUse).toContain('fair-use limit for AI writing in your free trial');
    expect(fairUse).not.toMatch(/get in touch|resets/i);

    expect(screen.queryByTestId('plan-options')).toBeNull();
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('keeps existing subscriber billing management easy and hides checkout banners', async () => {
    state.search = '?billing=updated';
    state.overview = makeOverview({
      plan: {
        key: 'starter',
        name: 'Starter',
        summary: 'A post every weekday on one platform.',
        monthlyPence: 7900,
        status: 'active',
        trialEndsAt: null,
      },
      period: { start: '2026-12-01', resetsOn: '2027-01-01' },
      billing: { mode: 'stripe', trialOnly: true, canChange: false, canManage: true, testPayments: false },
    });
    state.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ url: '#portal' }) });

    render(createElement(PlanPage));

    expect(screen.getByTestId('plan-current-name').textContent).toBe('Starter');
    expect(screen.getByTestId('plan-resets').textContent).toContain('01/01/2027');
    const updated = screen.getByTestId('plan-billing-updated').textContent || '';
    expect(updated).toContain('Your billing is up to date.');
    expect(updated).not.toContain('change of plan');

    expect(screen.queryByTestId('plan-options')).toBeNull();
    expect(screen.queryByTestId('plan-test-payments')).toBeNull();

    const manage = screen.getByTestId('plan-manage-billing');
    expect(manage.textContent).toBe('Card, invoices and cancelling');
    fireEvent.click(manage);

    await waitFor(() => expect(state.fetch).toHaveBeenCalledWith('/ours/plan/billing'));
    await waitFor(() => expect(window.location.hash).toBe('#portal'));
  });

  it('keeps ended subscriber portal access and suppresses stale checkout return notices', () => {
    state.search = '?checkout=success';
    state.overview = makeOverview({
      plan: {
        key: 'trial',
        name: 'No plan',
        summary: 'Your plan has ended. Choose one below to keep going.',
        monthlyPence: null,
        status: 'ended',
        trialEndsAt: '2026-12-10',
      },
      billing: { mode: 'stripe', trialOnly: true, canChange: false, canManage: true, testPayments: false },
    });

    const { container } = render(createElement(PlanPage));

    expect(screen.queryByTestId('plan-checkout-done')).toBeNull();
    expect(screen.queryByTestId('plan-checkout-waiting')).toBeNull();
    expect(screen.queryByTestId('plan-checkout-slow')).toBeNull();
    expect(screen.queryByTestId('plan-options')).toBeNull();
    expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();

    const ended = screen.getByTestId('plan-ended').textContent || '';
    expect(ended).toContain('Your plan ended on 10/12/2026.');
    expect(screen.getByTestId('plan-usage').textContent).toContain('Feature usage');
    expect(screen.getByTestId('plan-usage').textContent).not.toContain('free trial');
    expect(ended).toContain('starting a new paid plan isn’t available in the app right now');
    expect(container.textContent).not.toMatch(/Choose one below|Choose a plan below/i);

    expect(typeof state.refreshInterval).toBe('function');
    expect((state.refreshInterval as (latest?: PlanOverview) => number)(state.overview)).toBe(0);
  });
});

describe('PlanPage default off (trialOnly=false)', () => {
  it('keeps paid plan cards, test-mode notice and contact notice unchanged when off', () => {
    state.overview = makeOverview({
      plans: paidPlans,
      billing: { mode: 'test', trialOnly: false, canChange: true, canManage: false, testPayments: false },
    });
    render(createElement(PlanPage));

    expect(screen.getByTestId('plan-test-mode').textContent).toContain('no payment is taken');
    expect(screen.getByTestId('plan-options')).toBeTruthy();
    expect(screen.getAllByTestId('plan-option')).toHaveLength(3);
    expect(screen.getAllByTestId('plan-option-choose')).toHaveLength(3);
    expect(screen.getByTestId('plan-trial').textContent).toContain('Choose a plan below');

    cleanup();
    state.overview = makeOverview({
      plans: paidPlans,
      billing: { mode: 'stripe', trialOnly: false, canChange: true, canManage: false, testPayments: true },
    });
    render(createElement(PlanPage));

    expect(screen.getByTestId('plan-test-payments').textContent).toContain('Use a test card');
    expect(screen.getAllByTestId('plan-option-choose')).toHaveLength(3);

    cleanup();
    state.overview = makeOverview({
      plans: paidPlans,
      billing: { mode: 'off', trialOnly: false, canChange: false, canManage: false, testPayments: false },
    });
    render(createElement(PlanPage));

    expect(screen.getByTestId('plan-contact').textContent).toContain('To change your plan, email');
  });
});

// OURS (2026-12-16): show the test price and limits without legacy benefits.
it('labels monthly scheduler tests and shows only the supported allowances', () => {
  state.search = 'checkout=success';
  state.overview = {
    ...makeOverview({
      billing: { mode: 'stripe', trialOnly: false, testPayments: true, canChange: true },
      plan: { summary: 'Schedule your own posts.' },
      plans: [{ key: 'scheduler_pro', name: 'Pro', monthlyPence: 4900, summary: 'Calendar',
        limits: { postsScheduled: 1_000_000, channels: 30 } }],
    }),
    scheduler: true,
    pricing: { currency: 'USD', locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
    usage: [{ key: 'postsScheduled', title: 'Posts scheduled', used: 2, limit: 15 }],
  };
  const { container } = render(createElement(PlanPage));
  expect(screen.getByTestId('plan-test-payments').textContent).toContain('No real money');
  expect(screen.queryByTestId('plan-checkout-waiting')).toBeNull();
  expect(screen.getByTestId('plan-current').textContent).not.toContain('Your test plan');
  expect(screen.getByTestId('plan-option').textContent).toContain('$49 a month');
  expect(screen.getByTestId('plan-option').textContent).toContain('30 connected channels');
  expect(screen.getByTestId('plan-options').textContent).toContain('provisional');
  expect(container.textContent).not.toMatch(/unlimited|weekly drafts|branded graphics|website read|yearly/i);
});

// OURS (2026-12-18): a success URL after login cannot confirm an open reservation.
it('keeps the trial and waits for server confirmation after a success return', () => {
  state.search = 'checkout=success';
  state.overview = {
    ...makeOverview({
      billing: { mode: 'stripe', trialOnly: false, checkoutPending: true },
    }),
    scheduler: true,
  };
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-current-name').textContent).toBe('Free trial');
  expect(screen.getByTestId('plan-checkout-waiting')).toBeTruthy();
  expect(screen.queryByTestId('plan-checkout-done')).toBeNull();
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.mutate).not.toHaveBeenCalled();
});

it('confirms scheduler payment without promising immediate scheduling or another checkout', () => {
  state.search = 'checkout=success';
  state.overview = {
    ...makeOverview({
      plan: { key: 'scheduler_standard', name: 'Standard', status: 'active' },
      billing: { mode: 'stripe', trialOnly: false, canManage: true, testPayments: true },
    }),
    scheduler: true,
  };
  render(createElement(PlanPage));
  const notice = screen.getByTestId('plan-checkout-done').textContent;
  expect(notice).toMatch(/payment.*confirmed/i);
  expect(notice).toMatch(/scheduling.*try again later/i);
  expect(notice).toMatch(/don’t pay again/i);
  expect(notice).not.toMatch(/plan is ready/i);
  expect(screen.queryByTestId('plan-options')).toBeNull();
});

// OURS (2026-12-17): returning from Checkout does not release a reservation.
it.each(['ended', 'trial-ended', 'trial'] as const)('keeps scheduler payment guidance after a cancelled return (%s)', status => {
  state.search = 'checkout=cancelled';
  const summary = 'Check your existing payment or subscription before starting another plan.';
  state.overview = {
    ...makeOverview({
      plan: { name: status === 'ended' ? 'No plan' : 'Free trial', status, summary },
      billing: { mode: 'stripe', trialOnly: false, testPayments: true, canManage: true, checkoutPending: true },
    }),
    scheduler: true,
  };
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-current').textContent).toContain(summary);
  expect(screen.getByTestId('plan-current').textContent).toContain('expires');
  expect(screen.getByTestId('plan-checkout-cancelled').textContent).not.toMatch(/nothing was charged/i);
  expect(screen.getByTestId('plan-test-payments').textContent).not.toContain('Use a test card');
  expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
  expect(screen.queryByTestId('plan-options')).toBeNull();
  expect(document.body.textContent).not.toMatch(/choose a plan below|aren’t available|isn’t available/i);
});

// OURS (2026-12-17): distinguish recurring Standard from simulated purchases.
it('shows one recurring Standard offer without test or legacy benefits', () => {
  state.overview = {
    ...makeOverview({
      billing: { mode: 'stripe', trialOnly: false, testPayments: false, canChange: true },
      plan: { summary: 'Try scheduling your own posts in Calendar.' },
      plans: [{ key: 'scheduler_standard', name: 'Standard', monthlyPence: 2900, summary: 'Calendar',
        limits: { postsScheduled: 1_000_000, channels: 5 } }],
    }),
    scheduler: true,
    pricing: { currency: 'USD', locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
  };
  const { container } = render(createElement(PlanPage));
  expect(screen.getByTestId('plan-option').textContent).toContain('$29 a month');
  expect(screen.getByTestId('plan-option').textContent).toContain('5 connected channels');
  expect(screen.getByTestId('plan-options').textContent).toContain('renews monthly in US dollars');
  expect(container.textContent).not.toMatch(/test plan|in this test|test prices|branded graphics|unlimited/i);
});

// OURS (2026-12-19): Standard in the currency the server prices it in.
const standardIn = (currency: string, monthlyPence = 2900) => ({
  ...makeOverview({
    billing: { mode: 'stripe', trialOnly: false, testPayments: false, canChange: true },
    plan: { summary: 'Try scheduling your own posts in Calendar.' },
    plans: [{ key: 'scheduler_standard', name: 'Standard', monthlyPence, summary: 'Calendar',
      limits: { postsScheduled: 1_000_000, channels: 5 } }],
  }),
  scheduler: true,
  pricing: { currency, locale: 'en-GB', vatRegistered: false, vatRate: 0.2 },
});

it.each([
  ['GBP', 2900, '£29 a month', 'renews monthly in pounds sterling'],
  ['EUR', 2900, '€29 a month', 'renews monthly in euros'],
  ['USD', 2900, '$29 a month', 'renews monthly in US dollars'],
  ['GBP', 2950, '£29.50 a month', 'renews monthly in pounds sterling'],
])('shows Standard in %s as the server prices it', (currency, pence, price, words) => {
  state.overview = standardIn(currency, pence);
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-option').textContent).toContain(price);
  expect(screen.getByTestId('plan-option').textContent).not.toMatch(/US\$|GB£|£29\.00|€29\.00/);
  expect(screen.getByTestId('plan-options').textContent).toContain(words);
});

it('keeps the test payments notice and the VAT wording whatever the currency', () => {
  state.overview = standardIn('GBP');
  state.overview.billing.testPayments = true;
  state.overview.pricing.vatRegistered = true;
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-test-payments').textContent).toContain('No real money is taken');
  expect(screen.getByTestId('plan-option').textContent).toContain('£29 + VAT a month');
  expect(screen.getByTestId('plan-option').textContent).toContain('£34.80 including VAT');
  expect(screen.getByTestId('plan-options').textContent).toContain('Monthly test prices in pounds sterling');
});

it('sends the price shown with a Standard checkout, and reads the plan again when it has changed', async () => {
  state.overview = standardIn('GBP');
  const message = 'The price has changed since this page was loaded. Check it and choose again.';
  state.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ message }), { status: 409 }));
  render(createElement(PlanPage));
  fireEvent.click(screen.getByRole('button', { name: 'Choose Standard' }));
  await waitFor(() => expect(state.mutate).toHaveBeenCalled());
  expect(state.fetch).toHaveBeenCalledWith('/ours/plan', {
    method: 'PUT', body: JSON.stringify({ plan: 'scheduler_standard', currency: 'gbp', monthlyPence: 2900 }),
  });
  expect(screen.getByRole('alert').textContent).toBe(message);
});

// OURS (2026-12-17): a private trial is real even when the provider is in test mode.
it.each([true, false])('does not infer checkout from a closed pilot (trialOnly=%s)', trialOnly => {
  state.search = 'checkout=success';
  state.overview = {
    ...makeOverview({
      plan: { summary: 'Try scheduling your own posts in Calendar.' },
      billing: { mode: 'stripe', trialOnly, testPayments: true, checkoutPending: false },
    }),
    scheduler: true,
  };
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-current').textContent).toContain('Your free trial');
  expect(screen.queryByTestId('plan-test-payments')).toBeNull();
  expect(document.body.textContent).not.toMatch(/test plan|test payments|payment link|if you paid|setting up|choose a plan/i);
  expect((state.refreshInterval as (latest: PlanOverview) => number)(state.overview)).toBe(0);
  expect(screen.queryByTestId('plan-options')).toBeNull();
});

// OURS (2026-12-17): payment gaps keep management even with checkout closed.
it('shows the payment pause without implying cancellation or a new trial', () => {
  const summary = 'Payment for the current period hasn’t been confirmed.';
  state.overview = {
    ...makeOverview({
      plan: { key: 'scheduler_standard', name: 'Standard', status: 'ended', trialEndsAt: null, summary },
      billing: { mode: 'stripe', trialOnly: true, canManage: true },
    }),
    scheduler: true,
  };
  render(createElement(PlanPage));
  expect(screen.getByTestId('plan-current').textContent).toContain(summary);
  expect(screen.getByTestId('plan-manage-billing')).toBeTruthy();
  expect(screen.queryByTestId('plan-options')).toBeNull();
  expect(screen.queryByTestId('plan-trial')).toBeNull();
});
