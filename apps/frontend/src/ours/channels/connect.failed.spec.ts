// @vitest-environment jsdom
// OURS (2026-12-27): coming back without a channel says why and offers
// another go, instead of a red error that disappears.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mock.push }) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));

import { ConnectFailed, reason, stopped, useStartedHere } from './connect.failed';
import { connectionLink } from '@gitroom/frontend/ours/onboarding/connection.link';

const show = (query: Record<string, string> = {}, message: string | null = 'Could not add provider') =>
  render(h(ConnectFailed, { start: { path: '/integrations/social/somewhere?onboarding=true', business: 'bakery' }, query, message }));

// what the app asks to open a sign-in, answered from this address
const opens = (address: string, url = 'https://platform.example/oauth?state=first') => {
  const response = new Response(JSON.stringify({ url }));
  Object.defineProperty(response, 'url', { value: address });
  return response;
};
// the business this tab is in, and the way to the platform
const signIn = async (path: string) =>
  new Response(JSON.stringify(path === '/user/self' ? { orgId: 'bakery' } : { url: 'https://platform.example/oauth' }));
let start: string | undefined;
const comesBack = (provider: string, query: Record<string, string> = { state: 'first', error: 'access_denied' }) => {
  const Page = () => {
    start = useStartedHere(provider, query)?.path;
    return null;
  };
  render(h(Page));
  return start;
};

beforeEach(() => {
  sessionStorage.clear();
  mock.fetch.mockReset();
  mock.push.mockReset();
  vi.stubGlobal('location', { ...window.location, href: '' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  [{ error: 'access_denied', error_reason: 'user_denied' }, true],
  [{ error: 'user_cancelled_login' }, true],
  [{ denied: 'token' }, true],
  [{ error: 'server_error' }, false],
  [{ code: 'abc' }, false],
])('knows from %o whether they stopped it themselves', (query, expected) => {
  expect(stopped(query as Record<string, string>)).toBe(expected);
});

it('passes on a reason an owner can use, and not the others', () => {
  expect(reason('This Page is already connected to another business.')).toBe('This Page is already connected to another business.');
  for (const message of [null, '', 'Could not add provider', 'Could not add provider.', 'Invalid or expired state', 'Invalid connection type', ['code must be a string']]) {
    expect(reason(message)).toBeUndefined();
  }
});

it('says nothing was connected after Cancel, and stays', () => {
  vi.useFakeTimers();
  show({ error: 'access_denied' });
  expect(screen.getByRole('heading', { name: 'Nothing was connected' })).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Could not add provider|Postiz/);
  act(() => void vi.advanceTimersByTime(60_000));
  expect(mock.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Back to/ }));
  expect(mock.push).toHaveBeenCalledWith('/launches');
});

it('gives the server’s reason when there is one', () => {
  show({ code: 'abc' }, 'This account is a personal profile.');
  expect(screen.getByRole('heading', { name: 'We couldn’t connect that channel' })).toBeTruthy();
  expect(screen.getByText('This account is a personal profile.')).toBeTruthy();
});

it('opens the sign-in again', async () => {
  mock.fetch.mockImplementation(signIn);
  show({ error: 'access_denied' });
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(mock.fetch.mock.calls[1][0]).toBe('/integrations/social/somewhere?onboarding=true');
  expect(window.location.href).toBe('https://platform.example/oauth');
});

// it would use one of the plan's channels, and the new sign-in be refused
it('first removes the channel left without a Page', async () => {
  mock.fetch.mockImplementation(signIn);
  render(h(ConnectFailed, { start: { path: '/integrations/social/somewhere', business: 'bakery' }, unfinished: 'half', query: { code: 'abc' }, message: null }));
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(mock.fetch.mock.calls.map(([path, { method }]) => [path, method])).toEqual([
    ['/user/self', undefined],
    ['/ours/unfinished-channels/half', 'DELETE'],
    ['/integrations/social/somewhere', undefined],
  ]);
  expect(window.location.href).toBe('https://platform.example/oauth');
});

it('says so when the sign-in can’t be opened', async () => {
  mock.fetch.mockImplementation(async (path: string) => (path === '/user/self' ? signIn(path) : new Response(JSON.stringify({ err: true }))));
  show();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(screen.getByRole('alert').textContent).toMatch(/try again in a minute/);
  expect(window.location.href).toBe('');
});

// a refusal (a limit, say) opens its own message, and its answer never comes
it('gives the button back when no answer comes', async () => {
  vi.useFakeTimers();
  mock.fetch.mockReturnValue(new Promise(() => {}));
  show();
  const again = screen.getByRole('button', { name: 'Try again' });
  await act(async () => void fireEvent.click(again));
  await act(async () => void fireEvent.click(again));
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  await act(async () => void vi.advanceTimersByTime(10_000));
  await act(async () => void fireEvent.click(again));
  expect(mock.fetch).toHaveBeenCalledTimes(2);
  // a late answer to the first try no longer counts
  expect(mock.fetch.mock.calls.map(([, { signal }]) => signal.aborted)).toEqual([true, false]);
});

it('repeats the sign-in this tab opened, once, and no other', async () => {
  await connectionLink(opens('https://app.example/api/integrations/social/somewhere?onboarding=true'), 'bakery');
  expect(comesBack('elsewhere')).toBeUndefined();
  await connectionLink(opens('https://app.example/api/integrations/social/somewhere?onboarding=true'), 'bakery');
  expect(comesBack('somewhere')).toBe('/integrations/social/somewhere?onboarding=true');
  expect(comesBack('somewhere')).toBeUndefined();
});

it('knows X’s older sign-in by its token', async () => {
  await connectionLink(opens('https://app.example/api/integrations/social/somewhere', 'https://platform.example/oauth?oauth_token=first'), 'bakery');
  expect(comesBack('somewhere', { denied: 'first' })).toBe('/integrations/social/somewhere');
});

// begun and left with the browser's Back, or only copied as a link to send
it('does not repeat an unfinished sign-in when a different one comes back', async () => {
  const address = 'https://app.example/api/integrations/social/somewhere';
  await connectionLink(opens(address), 'bakery');
  expect(comesBack('somewhere', { state: 'second', error: 'access_denied' })).toBeUndefined();
  await connectionLink(opens(address), 'bakery');
  expect(comesBack('somewhere', { error: 'access_denied' })).toBeUndefined();
  await connectionLink(opens(address, 'https://platform.example/oauth'), 'bakery');
  expect(comesBack('somewhere', {})).toBeUndefined();
});

// a link to connect a channel for another business, or a reconnection
it('offers only the way back for a sign-in begun elsewhere', () => {
  render(h(ConnectFailed, { query: { error: 'access_denied' }, message: null }));
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(screen.getByRole('button', { name: /^Back to/ })).toBeTruthy();
});

it('doesn’t open it for another business than the one it began in', async () => {
  mock.fetch.mockResolvedValue(new Response(JSON.stringify({ orgId: 'garage' })));
  render(h(ConnectFailed, { start: { path: '/integrations/social/somewhere', business: 'bakery' }, unfinished: 'half', query: { error: 'access_denied' }, message: null }));
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  expect(screen.getByRole('alert').textContent).toMatch(/switched to another business/);
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(window.location.href).toBe('');
});

it('doesn’t say a finished sign-in failed when Back or a reload repeats it', () => {
  show({ code: 'abc' }, 'This connection link expired or was already used, please connect the channel again');
  expect(screen.getByRole('heading', { name: 'This sign-in is over' })).toBeTruthy();
  expect(document.body.textContent).toMatch(/may be connected: look in your calendar/);
});
