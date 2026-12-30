// @vitest-environment jsdom
// OURS (2026-12-28): nothing is recorded or kept before a yes, a no is as easy,
// and either can be changed later.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => {
  window.history.replaceState({}, '', '/auth/trial?from=ad-chatgpt-a&oppref=click-1');
  return { fetch: vi.fn(), start: vi.fn(), stop: vi.fn(), path: '/auth/trial', user: undefined as Record<string, unknown> | undefined };
});
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('next/navigation', () => ({ usePathname: () => mock.path }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => mock.user }));
vi.mock('@gitroom/frontend/ours/first-week/first.week.prompt', () => ({ focusRing: 'ring' }));
vi.mock('./posthog', () => ({ startAnalytics: mock.start, stopAnalytics: mock.stop }));

import { readChoice, saveChoice } from '@gitroom/helpers/ours/cookie.choice';
import { AnalyticsOwner, CookieChoice, CookieSettings, agreedClick } from './consent';

const KEY = 'phc_key';
const page = (posthogKey = KEY, adverts = true) =>
  h('div', null, h(CookieChoice, { posthogKey, adverts }), h(CookieSettings), h(AnalyticsOwner));
const show = (posthogKey = KEY, adverts = true) => render(page(posthogKey, adverts));
const box = () => screen.queryByTestId('cookie-choice');
// jsdom has no showModal; it is opened by hand, and must not be opened twice
const showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
HTMLDialogElement.prototype.showModal = showModal;
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const owner = { id: 'user-1', orgId: 'org-1', role: 'SUPERADMIN' };

beforeEach(() => {
  vi.clearAllMocks();
  mock.fetch.mockImplementation(async () => new Response('{"forgotten":true}'));
  mock.path = '/auth/trial';
  mock.user = undefined;
  for (const cookie of document.cookie.split('; ')) document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
});
afterEach(cleanup);

it('asks before it records or keeps anything', () => {
  show();
  expect(box()?.textContent).toMatch(/Allow cookies on.*PostHog.*OpenAI/);
  expect(screen.getAllByRole('button', { hidden: true }).map(({ textContent }) => textContent))
    .toEqual(['Decline optional', 'Allow all', 'Cookie settings']);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(mock.start).not.toHaveBeenCalled();
  expect(document.cookie).toBe('');
  expect(agreedClick()).toBeUndefined();
});

it('draws nothing while both are off', () => {
  show('', false);
  expect(box()).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.cookie).toBe('');
});

it('stays until they answer: Escape doesn’t close it, and a close opens it again', () => {
  show();
  expect(showModal).toHaveBeenCalledTimes(1);
  expect(fireEvent(box()!, new Event('cancel', { cancelable: true }))).toBe(false);
  (box() as HTMLDialogElement).open = false;
  fireEvent(box()!, new Event('close'));
  expect(showModal).toHaveBeenCalledTimes(2);
  expect(document.cookie).toBe('');
});

it('starts both after Allow all', async () => {
  show();
  await press('Allow all');
  expect(box()).toBeNull();
  expect(readChoice()).toEqual({ analytics: 'yes', adverts: 'yes' });
  expect(mock.start.mock.calls).toEqual([[KEY, 'signed out']]);
  expect(agreedClick()).toBe('click-1');
});

it('keeps only the answer after Decline optional', async () => {
  show();
  await press('Decline optional');
  expect(box()).toBeNull();
  expect(document.cookie).toBe('ours_cookie_choice=1.nw');
  expect(mock.start).not.toHaveBeenCalled();
  expect(agreedClick()).toBeUndefined();
});

it('lets them allow one without the other in Cookie settings', async () => {
  saveChoice({ analytics: 'no', adverts: 'no' });
  show();
  await press('Cookie settings');
  const [analytics, adverts] = screen.getAllByRole<HTMLInputElement>('checkbox');
  expect([analytics.checked, adverts.checked]).toEqual([false, false]);
  fireEvent.click(adverts);
  await press('Save my choices');
  expect(readChoice()).toEqual({ analytics: 'no', adverts: 'yes' });
  expect(mock.start).not.toHaveBeenCalled();
  expect(agreedClick()).toBe('click-1');
});

it('changes a yes to a no from Cookie settings, and stops at once', async () => {
  saveChoice({ analytics: 'yes', adverts: 'no' });
  show();
  expect(box()).toBeNull();
  await press('Cookie settings');
  const [analytics] = screen.getAllByRole<HTMLInputElement>('checkbox');
  expect(analytics.checked).toBe(true);
  fireEvent.click(analytics);
  mock.stop.mockClear();
  await press('Save my choices');
  expect(readChoice().analytics).toBe('no');
  expect(mock.stop).toHaveBeenCalled();
});

it('lets an owner take back in this browser a yes they gave in another', async () => {
  mock.path = '/launches';
  mock.user = owner;
  window.history.replaceState({}, '', '/launches');
  saveChoice({ analytics: 'no' });
  show('');
  await press('Cookie settings');
  expect(screen.getAllByRole<HTMLInputElement>('checkbox').map(({ checked }) => checked)).toEqual([false]);
  await press('Save my choices');
  expect(mock.fetch.mock.calls).toEqual([['/ours/ad-results/forget', { method: 'POST' }]]);
  expect(readChoice().adverts).toBe('no');
});

it('records a signed-in owner by their ids alone', () => {
  mock.path = '/launches';
  mock.user = { ...owner, email: 'owner@example.co.uk', name: 'Bakery' };
  saveChoice({ analytics: 'yes', adverts: 'no' });
  show();
  expect(mock.start.mock.lastCall).toEqual([KEY, { userId: 'user-1', orgId: 'org-1' }]);
});

it('never asks or records on public pages, or for staff looking at a customer’s account', () => {
  saveChoice({ analytics: 'yes' });
  mock.path = '/p/post-1';
  show();
  expect(box()).toBeNull();
  cleanup();
  mock.path = '/launches';
  mock.user = { ...owner, impersonate: true };
  show();
  expect(box()).toBeNull();
  expect(mock.start).not.toHaveBeenCalled();
});

it('has our server forget the click once the owner takes back their yes', async () => {
  mock.path = '/launches';
  mock.user = owner;
  saveChoice({ analytics: 'no', adverts: 'yes' });
  saveChoice({ adverts: 'no' });
  mock.fetch.mockResolvedValueOnce(new Response('', { status: 500 }));
  vi.useFakeTimers();
  let view!: ReturnType<typeof show>;
  await act(async () => { view = show(); });
  expect(mock.fetch.mock.calls).toEqual([['/ours/ad-results/forget', { method: 'POST' }]]);
  expect(readChoice().adverts).toBe('withdrawn');
  // tried again a little later, once whatever they open, and then no more
  for (const path of ['/media', '/plan']) {
    mock.path = path;
    await act(async () => { view.rerender(page()); });
  }
  expect(vi.getTimerCount()).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(readChoice().adverts).toBe('no');
  expect(mock.fetch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

it('stops asking when they sign out', async () => {
  vi.useFakeTimers();
  mock.path = '/launches';
  mock.user = owner;
  mock.fetch.mockRejectedValue(new TypeError('offline'));
  saveChoice({ analytics: 'no', adverts: 'no' });
  let view!: ReturnType<typeof show>;
  await act(async () => { view = show(); });
  expect(vi.getTimerCount()).toBe(1);
  mock.user = undefined;
  await act(async () => { view.rerender(page()); });
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

it('tells it at sign-in when they said no while signed out', async () => {
  document.cookie = 'ours_cookie_choice=1.nu; Path=/';
  await act(async () => { show(); });
  expect(box()).toBeNull();
  expect(mock.fetch).not.toHaveBeenCalled();
  cleanup();
  mock.path = '/launches';
  mock.user = owner;
  await act(async () => { show(); });
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(readChoice().adverts).toBe('no');
});

it('stays closed after an answer when the browser blocks cookies, with everything off', async () => {
  const blocked = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
  show();
  await press('Allow all');
  expect(box()).toBeNull();
  expect(mock.start).not.toHaveBeenCalled();
  expect(agreedClick()).toBeUndefined();
  blocked.mockRestore();
  saveChoice({ analytics: 'no', adverts: 'no' });
});

it('keeps it for the owner when a member of the team is signed in', async () => {
  mock.path = '/launches';
  mock.user = { ...owner, role: 'USER' };
  mock.fetch.mockImplementation(async () => new Response('{"forgotten":false}'));
  saveChoice({ analytics: 'no', adverts: 'no' });
  await act(async () => { show(); });
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(readChoice().adverts).toBe('unmatched');
  cleanup();
  // never while our staff look at a customer's account
  mock.user = { ...owner, impersonate: true };
  await act(async () => { show(); });
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  cleanup();
  mock.user = { ...owner, id: 'user-2' };
  mock.fetch.mockImplementation(async () => new Response('{"forgotten":true}'));
  await act(async () => { show(); });
  expect(readChoice().adverts).toBe('no');
});
