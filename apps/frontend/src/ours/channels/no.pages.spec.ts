// @vitest-environment jsdom
// OURS (2026-12-24): signing in to Facebook or Instagram without a Page says
// what is needed and offers another go, instead of a dead end.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), get: vi.fn(), push: vi.fn(), identifier: 'facebook' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mock.push }) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.custom.provider.function', () => ({
  useCustomProviderFunction: () => ({ get: mock.get }),
}));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration', () => ({
  useIntegration: () => ({ integration: { id: 'channel', identifier: mock.identifier } }),
}));

import { FacebookContinue } from '@gitroom/frontend/components/new-launch/providers/continue-provider/facebook/facebook.continue';
import { startedHere } from '@gitroom/frontend/ours/onboarding/connection.link';
import { Redirect } from '@gitroom/frontend/components/layout/redirect';
import { InstagramContinue } from '@gitroom/frontend/components/new-launch/providers/continue-provider/instagram/instagram.continue';

const back = vi.fn();
// the quota is only given to someone adding to the business they are signed in to
const channelQuota = { used: 0, total: 5 };
// the channel list the page around it has loaded
let channels = [{ id: 'channel' }];
// the business this browser is in when they press
let business = 'bakery';
const page = (Provider: any, props: object = { initialData: [], onBack: back, channelQuota }) =>
  h(SWRConfig, { value: { provider: () => new Map(), fallback: { '/integrations/list': channels, '/user/self': { orgId: 'bakery' } } } }, h(Provider, { onSave: vi.fn(), existingId: [], ...props }));
const show = (Provider: any, props?: object) => render(page(Provider, props));
const answers = (body: object) => {
  mock.fetch.mockImplementation(async (path: string) =>
    new Response(JSON.stringify(path === '/user/self' ? { orgId: business } : path.startsWith('/ours/') ? { removed: true } : body)));
};
const asked = () => mock.fetch.mock.calls.map(([path, init]) => [init?.method || 'GET', path].join(' '));

beforeEach(() => {
  mock.fetch.mockReset();
  mock.identifier = 'facebook';
  channels = [{ id: 'channel' }];
  business = 'bakery';
  sessionStorage.clear();
  window.history.replaceState({}, '', '/integrations/social/facebook');
  vi.stubGlobal('location', { ...window.location, href: '', pathname: window.location.pathname });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['facebook', FacebookContinue, 'We didn’t find a Facebook Page', '/help-facebook.html'],
  ['instagram', InstagramContinue, 'We didn’t find an Instagram account', '/help-instagram.html'],
])('says what %s needs and links to its guide', async (identifier, Provider, title, guide) => {
  mock.identifier = identifier;
  show(Provider);
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
  expect(screen.getByRole('link', { name: /short guide/ }).getAttribute('href')).toBe(guide);
  expect(document.body.textContent).not.toMatch(/delete your integration|Postiz/);
  fireEvent.click(screen.getByRole('button', { name: /^Back to/ }));
  expect(back).toHaveBeenCalled();
});

// upstream says 10000 when it has no limit of its own; our plan's limit is
// smaller, and Try again must not depend on it
it('shows no channel count when upstream has no limit', async () => {
  const unlimited = { used: 0, total: 10000 };
  const pages = [{ id: '1', name: 'Nia Cakes', picture: { data: { url: '' } } }];
  show(FacebookContinue, { initialData: pages, allowMultiple: true, channelQuota });
  expect(await screen.findByText('0 / 5')).toBeTruthy();
  cleanup();
  show(FacebookContinue, { initialData: pages, allowMultiple: true, channelQuota: unlimited });
  await screen.findByText('Nia Cakes');
  expect(document.body.textContent).not.toMatch(/10000|Quota/);
  cleanup();
  show(FacebookContinue, { initialData: [], channelQuota: unlimited });
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
});

it('goes back to the sign-in with Try again', async () => {
  show(FacebookContinue);
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(asked()).toEqual(['GET /user/self', 'DELETE /ours/unfinished-channels/channel', 'GET /integrations/social/facebook']);
  expect(window.location.href).toBe('https://www.facebook.com/dialog/oauth');
  expect(sessionStorage.length).toBe(0);
});

// the Page would have been added to the other one
it('doesn’t open it for a business switched to in another tab', async () => {
  show(FacebookContinue);
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  business = 'garage';
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(screen.getByRole('alert').textContent).toMatch(/switched to another business/);
  expect(asked()).toEqual(['GET /user/self']);
  expect(window.location.href).toBe('');
});

// so that a second Cancel can be tried again too
it('remembers the sign-in it opened', async () => {
  show(FacebookContinue);
  answers({});
  const opened = new Response(JSON.stringify({ url: 'https://www.facebook.com/dialog/oauth?state=second' }));
  Object.defineProperty(opened, 'url', { value: 'https://app.example/api/integrations/social/facebook' });
  const others = mock.fetch.getMockImplementation()!;
  mock.fetch.mockImplementation(async (path: string) => (path === '/integrations/social/facebook' ? opened : others(path)));
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(startedHere('facebook', { state: 'second' })).toEqual({ path: '/integrations/social/facebook', business: 'bakery' });
});

it('gives the plan’s reason where there is nowhere else to show it', async () => {
  show(FacebookContinue);
  answers({});
  const others = mock.fetch.getMockImplementation()!;
  mock.fetch.mockImplementation(async (path: string) =>
    path === '/integrations/social/facebook'
      ? new Response(JSON.stringify({ planLimit: 'channels', message: 'Your trial includes 3 connected channels, and you’re using 3.' }), { status: 403 })
      : others(path));
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(screen.getByRole('alert').textContent).toBe('Your trial includes 3 connected channels, and you’re using 3.');
});

it('comes back to the guide when that is where it was opened', async () => {
  window.location.pathname = '/first-week';
  mock.get.mockResolvedValueOnce([]);
  show(FacebookContinue, { channelQuota });
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(sessionStorage.length).toBe(1);
});

it('says so when the sign-in can’t be opened, and lets them try again', async () => {
  show(FacebookContinue);
  answers({ err: true });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(screen.getByRole('alert').textContent).toMatch(/couldn’t open the sign-in/);
  expect(window.location.href).toBe('');
});

it('doesn’t claim there is no Page when the list didn’t load', async () => {
  mock.get.mockRejectedValueOnce(new Error('offline'));
  show(FacebookContinue, { channelQuota });
  expect(await screen.findByRole('heading', { name: 'We couldn’t load your Pages or accounts' })).toBeTruthy();
});

it('signs in again even when the unfinished channel couldn’t be removed', async () => {
  show(FacebookContinue);
  mock.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ orgId: 'bakery' })))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ url: 'https://www.facebook.com/dialog/oauth' })));
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(window.location.href).toBe('https://www.facebook.com/dialog/oauth');
});

it('starts one sign-in, however often Enter is pressed', async () => {
  show(FacebookContinue);
  mock.fetch.mockReset().mockReturnValue(new Promise(() => undefined));
  const button = await screen.findByRole('button', { name: 'Try again' });
  await act(async () => { fireEvent.click(button); });
  await act(async () => { fireEvent.click(button); });
  expect(asked()).toHaveLength(1);
});

it('goes back to Calendar after the reason, unless they have already left', () => {
  vi.useFakeTimers();
  try {
    const { unmount } = render(h(Redirect, { url: '/launches', delay: 8000 }));
    unmount();
    vi.advanceTimersByTime(8000);
    expect(mock.push).not.toHaveBeenCalled();
    render(h(Redirect, { url: '/launches', delay: 8000 }));
    vi.advanceTimersByTime(8000);
    expect(mock.push).toHaveBeenCalledWith('/launches');
  } finally {
    vi.useRealTimers();
  }
});

it('still comes back to the guide after a long time away', async () => {
  sessionStorage.setItem('kanosena.firstWeekConnect', '1');
  show(FacebookContinue);
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(Number(sessionStorage.getItem('kanosena.firstWeekConnect'))).toBeGreaterThan(1);
});

// signed out, or signed in to another business: our sign-in would drop them
// on our login page, or put their Page in the wrong business
it.each([{}, { onBack: back }])('sends someone with a connect link back to it, not to our sign-in', async (props) => {
  show(FacebookContinue, { initialData: [], ...props });
  await screen.findByRole('heading', { name: 'We didn’t find a Facebook Page' });
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByText(/If you were sent a link to connect/)).toBeTruthy();
});

// Calendar opens this for whatever channel the address names
it('doesn’t offer our sign-in for another business’s channel', async () => {
  channels = [{ id: 'another' }];
  show(FacebookContinue);
  await screen.findByRole('heading', { name: 'We didn’t find a Facebook Page' });
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(mock.fetch).not.toHaveBeenCalled();
});

// pressing it removed the channel, and coming back to the tab loads the list again
it('keeps Try again when the sign-in couldn’t be opened and the channel is gone', async () => {
  const { rerender } = show(FacebookContinue);
  answers({ err: true });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  channels = [];
  rerender(page(FacebookContinue));
  expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/sent a link/);
});

// useFetch has shown its own message by then, and never answers
it('keeps Try again when the sign-in never answers and the channel is gone', async () => {
  const { rerender } = show(FacebookContinue);
  const button = await screen.findByRole('button', { name: 'Try again' });
  mock.fetch.mockReturnValue(new Promise(() => undefined));
  vi.useFakeTimers();
  try {
    fireEvent.click(button);
    channels = [];
    rerender(page(FacebookContinue));
    act(() => { vi.advanceTimersByTime(10_000); });
    expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.body.textContent).not.toMatch(/sent a link/);
    answers({ url: 'https://www.facebook.com/dialog/oauth' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(window.location.href).toBe('https://www.facebook.com/dialog/oauth');
  } finally {
    vi.useRealTimers();
  }
});

it('keeps upstream’s message for a platform we have no words for', async () => {
  mock.identifier = 'gmb';
  show(FacebookContinue);
  expect(await screen.findByText(/couldn't find any business/)).toBeTruthy();
});

// the Facebook app can open instead, or the browser goes back to this page
it('can be pressed again when the page is still there after leaving for the sign-in', async () => {
  show(FacebookContinue);
  const button = await screen.findByRole('button', { name: 'Try again' });
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  vi.useFakeTimers();
  try {
    await act(async () => { fireEvent.click(button); });
    act(() => { vi.advanceTimersByTime(10_000); });
    expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
