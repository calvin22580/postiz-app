// @vitest-environment jsdom
// OURS (2026-12-19): the analytics question, the footer link and when PostHog loads.
import { createElement, Fragment } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const KEY = 'phc_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0';
const state = { user: { id: 'user-1', orgId: 'org-1', impersonate: false } as Record<string, unknown> | undefined };

const flags = { optedOut: false };
const posthog = {
  init: vi.fn((_key: string, options: { loaded?: (ph: unknown) => void }) => options.loaded?.(posthog)),
  get_distinct_id: vi.fn(() => 'anon-1'),
  get_property: vi.fn(() => 'anonymous'),
  identify: vi.fn(),
  register: vi.fn(),
  reset: vi.fn(),
  has_opted_out_capturing: vi.fn(() => flags.optedOut),
  opt_out_capturing: vi.fn(() => {
    flags.optedOut = true;
  }),
  opt_in_capturing: vi.fn(),
};
vi.mock('posthog-js', () => ({ default: posthog }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => state.user }));

// Node can expose Web Storage globals independently of jsdom.
const memoryStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  };
};

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  state.user = { id: 'user-1', orgId: 'org-1', impersonate: false };
  flags.optedOut = false;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

// The footer and the key, as the root layout and the signed-in layout render them.
const show = async (key: string) => {
  const { OursAnalyticsKey, OursAnalyticsConsent } = await import('./consent');
  render(createElement(Fragment, null, createElement(OursAnalyticsKey, { posthogKey: key }), createElement(OursAnalyticsConsent)));
  await act(async () => undefined);
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

it('shows nothing and loads nothing without a project key', async () => {
  await show('');
  expect(screen.queryByText('Cookie settings')).toBeNull();
  expect(screen.queryByTestId('analytics-consent')).toBeNull();
  expect(posthog.init).not.toHaveBeenCalled();
});

it('asks first, and loads PostHog only after "Allow analytics"', async () => {
  await show(KEY);
  expect(screen.getByTestId('analytics-consent').textContent).toMatch(/never record your screen/);
  await settle();
  expect(posthog.init).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Allow analytics' }));
  await settle();
  expect(screen.queryByTestId('analytics-consent')).toBeNull();
  expect(posthog.init).toHaveBeenCalledOnce();
  expect(posthog.init.mock.calls[0][0]).toBe(KEY);
  expect(posthog.init.mock.calls[0][1]).toMatchObject({
    api_host: 'https://eu.i.posthog.com',
    disable_session_recording: true,
    mask_all_text: true,
  });
  expect(posthog.identify.mock.calls).toEqual([['user-1']]);
  expect(posthog.register.mock.calls).toEqual([[{ organisation_id: 'org-1' }]]);
  expect(JSON.parse(localStorage.getItem('ours_analytics_consent') || '{}')).toMatchObject({ v: 1, choice: 'granted', user: 'user-1' });
});

it('"No thanks" loads nothing and clears any PostHog storage', async () => {
  localStorage.setItem('ph_analytics', '{}');
  await show(KEY);
  fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
  await settle();
  expect(screen.queryByTestId('analytics-consent')).toBeNull();
  expect(posthog.init).not.toHaveBeenCalled();
  expect(localStorage.getItem('ph_analytics')).toBeNull();
  expect(JSON.parse(localStorage.getItem('ours_analytics_consent') || '{}')).toMatchObject({ choice: 'denied' });
});

it('"Cookie settings" reopens the question, and saying no stops PostHog', async () => {
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'granted', user: 'user-1' }));
  await show(KEY);
  await settle();
  expect(screen.queryByTestId('analytics-consent')).toBeNull();
  expect(posthog.init).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }));
  expect(screen.getByTestId('analytics-consent-current').textContent).toBe('Analytics are on.');
  fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
  await settle();
  expect(posthog.opt_out_capturing).toHaveBeenCalledOnce();
  expect(posthog.reset).toHaveBeenCalledOnce();
  // reset() clears PostHog's own opt-out, so the opt-out must come last
  expect(posthog.reset.mock.invocationCallOrder[0]).toBeLessThan(posthog.opt_out_capturing.mock.invocationCallOrder[0]);
  expect(screen.queryByTestId('analytics-consent')).toBeNull();
});

it('never runs while a staff member views a customer\'s account', async () => {
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'granted', user: 'user-1' }));
  state.user = { id: 'user-1', orgId: 'org-1', impersonate: true };
  await show(KEY);
  await settle();
  expect(screen.queryByText('Cookie settings')).toBeNull();
  expect(posthog.init).not.toHaveBeenCalled();
});

it('asks again when someone else signs in on the same browser', async () => {
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'granted', user: 'user-1' }));
  localStorage.setItem('ph_analytics', '{"distinct_id":"user-1"}');
  state.user = { id: 'user-2', orgId: 'org-2', impersonate: false };
  await show(KEY);
  await settle();
  expect(screen.getByTestId('analytics-consent')).toBeTruthy();
  expect(posthog.init).not.toHaveBeenCalled();
  // The first user's PostHog storage doesn't wait for the second one's answer.
  expect(localStorage.getItem('ph_analytics')).toBeNull();
});

it('"No thanks" straight after "Allow" stops PostHog before it starts', async () => {
  await show(KEY);
  fireEvent.click(screen.getByRole('button', { name: 'Allow analytics' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
  await settle();
  expect(posthog.init).not.toHaveBeenCalled();
  expect(posthog.identify).not.toHaveBeenCalled();
});

it('can be allowed again on the same page after "No thanks"', async () => {
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'granted', user: 'user-1' }));
  await show(KEY);
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Allow analytics' }));
  await settle();
  expect(posthog.init).toHaveBeenCalledOnce();
  expect(posthog.opt_in_capturing).toHaveBeenCalledOnce();
  expect(posthog.identify.mock.calls).toEqual([['user-1'], ['user-1']]);
});

it('"No thanks" in another tab stops PostHog in this one too', async () => {
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'granted', user: 'user-1' }));
  await show(KEY);
  await settle();
  expect(posthog.init).toHaveBeenCalledOnce();
  // The other tab has already written PostHog's shared opt-out marker.
  flags.optedOut = true;
  localStorage.setItem('ours_analytics_consent', JSON.stringify({ v: 1, choice: 'denied', user: 'user-1' }));
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'ours_analytics_consent' }));
  });
  expect(posthog.reset).toHaveBeenCalledOnce();
  expect(posthog.opt_out_capturing).toHaveBeenCalledOnce();
});
