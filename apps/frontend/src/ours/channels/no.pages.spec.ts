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
const show = (Provider: any, props: object = { initialData: [], onBack: back }) =>
  render(h(SWRConfig, { value: { provider: () => new Map() } }, h(Provider, { onSave: vi.fn(), existingId: [], ...props })));
const answers = (body: object, status = 200) =>
  mock.fetch.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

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

it('goes back to the sign-in with Try again', async () => {
  show(FacebookContinue);
  answers({ url: 'https://www.facebook.com/dialog/oauth' });
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Try again' })); });
  expect(mock.fetch.mock.calls[0][0]).toBe('/integrations/social/facebook');
  expect(window.location.href).toBe('https://www.facebook.com/dialog/oauth');
  expect(sessionStorage.length).toBe(0);
});

it('comes back to the guide when that is where it was opened', async () => {
  window.location.pathname = '/first-week';
  mock.get.mockResolvedValueOnce([]);
  show(FacebookContinue, {});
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
  show(FacebookContinue, {});
  expect(await screen.findByRole('heading', { name: 'We couldn’t load your Pages or accounts' })).toBeTruthy();
});

it('offers no sign-in to a visitor with a connect link', async () => {
  show(FacebookContinue, { initialData: [] });
  await screen.findByRole('heading', { name: 'We didn’t find a Facebook Page' });
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps upstream’s message for a platform we have no words for', async () => {
  mock.identifier = 'gmb';
  show(FacebookContinue);
  expect(await screen.findByText(/couldn't find any business/)).toBeTruthy();
});
