// @vitest-environment jsdom
// OURS (2026-12-28): a calendar that couldn't be read never looks empty.
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import { afterEach, expect, it } from 'vitest';
import { answered, CalendarDidNotLoad } from './did.not.load';

afterEach(cleanup);

it('takes an error page as a failure, not as an answer', async () => {
  await expect(answered(new Response('{"message":"Bad gateway"}', { status: 502 }))).rejects.toThrow('502');
  expect(await answered(new Response('{"posts":[]}'))).toEqual({ posts: [] });
});

const show = (failed: boolean, channels: () => Promise<unknown>) => {
  const Page = () => {
    // the list's own settings (use.integration.list.tsx)
    useSWR('/integrations/list', channels, { fallbackData: [], shouldRetryOnError: false });
    return h(CalendarDidNotLoad, { failed });
  };
  render(h(SWRConfig, { value: { provider: () => new Map() } }, h(Page)));
};

it('says so when the posts or the channels didn’t load', async () => {
  show(false, async () => Promise.reject(new Error('502')));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Your posts and channels are safe/);
  cleanup();
  show(true, async () => [{ id: 'page' }]);
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('says nothing when they did', async () => {
  let asked = false;
  show(false, async () => ((asked = true), []));
  await waitFor(() => expect(asked).toBe(true));
  expect(screen.queryByRole('alert')).toBeNull();
});
