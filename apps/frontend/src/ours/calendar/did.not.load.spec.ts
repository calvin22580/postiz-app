// @vitest-environment jsdom
// OURS (2026-12-28): a calendar that couldn't be read never looks empty.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({}) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => undefined }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: vi.fn() }) }));
vi.mock('@gitroom/frontend/components/new-launch/providers/continue-provider/list', () => ({ continueProviderList: {} }));

import { ContinueProvider } from '@gitroom/frontend/components/layout/continue.provider';
import { CalendarContext } from '@gitroom/frontend/components/launches/calendar.context';
import { answered, CalendarDidNotLoad, DidNotLoad } from './did.not.load';

afterEach(cleanup);

it('takes an error page as a failure, not as an answer', async () => {
  await expect(answered(new Response('{"message":"Bad gateway"}', { status: 502 }))).rejects.toThrow('502');
  expect(await answered(new Response('{"posts":[]}'))).toEqual({ posts: [] });
});

// "Stay on this page" was the answer, and trying again asked once more
it('doesn’t try again for someone who is signed out', async () => {
  const settled = vi.fn();
  void answered(new Response('{"message":"Unauthorized"}', { status: 401 })).then(settled, settled);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(settled).not.toHaveBeenCalled();
});

const reloadCalendarView = vi.fn();
// the read every page of the app starts with, on the same list
const show = (failed: boolean, answer: () => Response) => {
  mock.fetch.mockImplementation(async () => answer());
  render(
    h(SWRConfig, { value: { provider: () => new Map() } }, h(ContinueProvider), h(CalendarContext.Provider, { value: { failed, reloadCalendarView } as any }, h(CalendarDidNotLoad)))
  );
};

it('says so when the posts or the channels didn’t load', async () => {
  show(false, () => new Response('{"statusCode":500}', { status: 500 }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Your posts and channels are safe/);
  cleanup();
  show(true, () => new Response('{"integrations":[{"id":"page"}]}'));
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('asks for the posts and the channels again when the owner presses Try again', async () => {
  show(true, () => new Response('{"integrations":[{"id":"page"}]}'));
  await waitFor(() => expect(mock.fetch).toHaveBeenCalled());
  await act(async () => undefined);
  mock.fetch.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(reloadCalendarView).toHaveBeenCalledOnce();
  await waitFor(() => expect(mock.fetch).toHaveBeenCalledOnce());
});

it('says the notifications didn’t load, with Try again', () => {
  const retry = vi.fn();
  render(h(DidNotLoad, { what: 'notifications', retry }));
  expect(screen.getByRole('alert').textContent).toBe('We couldn’t load your notifications just now. Try again');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('says nothing when they did, also without any channels', async () => {
  show(false, () => new Response('{"integrations":[]}'));
  await waitFor(() => expect(mock.fetch).toHaveBeenCalled());
  await act(async () => undefined);
  expect(screen.queryByRole('alert')).toBeNull();
});
