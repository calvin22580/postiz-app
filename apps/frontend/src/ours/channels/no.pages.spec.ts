// @vitest-environment jsdom
// OURS (2026-12-24): signing in to Facebook or Instagram without a Page says
// what is needed and offers another go, instead of a dead end.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), get: vi.fn(), identifier: 'facebook' }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/frontend/components/launches/helpers/use.custom.provider.function', () => ({
  useCustomProviderFunction: () => ({ get: mock.get }),
}));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration', () => ({
  useIntegration: () => ({ integration: { id: 'channel', identifier: mock.identifier } }),
}));

import { FacebookContinue } from '@gitroom/frontend/components/new-launch/providers/continue-provider/facebook/facebook.continue';
import { InstagramContinue } from '@gitroom/frontend/components/new-launch/providers/continue-provider/instagram/instagram.continue';

const back = vi.fn();
// the quota is only given to someone adding to the business they are signed in to
const channelQuota = { used: 0, total: 5 };
const show = (Provider: any, props: object = { initialData: [], onBack: back, channelQuota }) =>
  render(h(SWRConfig, { value: { provider: () => new Map() } }, h(Provider, { onSave: vi.fn(), existingId: [], ...props })));
const answers = (body: object, list: object[] = []) => {
  mock.fetch.mockImplementation(async (path: string) =>
    new Response(JSON.stringify(path === '/integrations/list' ? { integrations: list } : path === '/integrations' ? {} : body)));
};
const asked = () => mock.fetch.mock.calls.map(([path, init]) => [init?.method || 'GET', path].join(' '));

beforeEach(() => {
  mock.fetch.mockReset();
  mock.identifier = 'facebook';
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
  expect(asked()).toEqual(['GET /integrations/list', 'GET /integrations/social/facebook']);
  expect(window.location.href).toBe('https://www.facebook.com/dialog/oauth');
  expect(sessionStorage.length).toBe(0);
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

it('frees the unfinished channel first, and never a finished one', async () => {
  const again = async (list: object[]) => {
    mock.fetch.mockReset();
    show(FacebookContinue);
    answers({ url: 'https://www.facebook.com/dialog/oauth' }, list);
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
    cleanup();
    return asked();
  };
  expect(await again([{ id: 'other', inBetweenSteps: true }, { id: 'channel', inBetweenSteps: true }])).toEqual([
    'GET /integrations/list', 'DELETE /integrations', 'GET /integrations/social/facebook',
  ]);
  expect(JSON.parse(mock.fetch.mock.calls[1][1].body)).toEqual({ id: 'channel' });
  expect(await again([{ id: 'channel', inBetweenSteps: false }])).not.toContain('DELETE /integrations');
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

it('keeps upstream’s message for a platform we have no words for', async () => {
  mock.identifier = 'gmb';
  show(FacebookContinue);
  expect(await screen.findByText(/couldn't find any business/)).toBeTruthy();
});
