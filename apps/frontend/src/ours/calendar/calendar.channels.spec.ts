// @vitest-environment jsdom
// OURS (2026-12-21): a channel added with a quick connect shows on Calendar
// at once, not only after a reload.
import { createElement } from 'react';
import { SWRConfig } from 'swr';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCalendarChannels } from './calendar.channels';

const state = { search: '', channels: ['Spindle'] };
const request = vi.fn(async () => Response.json({ integrations: state.channels.map((name) => ({ id: name, name })) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(state.search) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));

afterEach(() => {
  cleanup();
  request.mockClear();
});

const Channels = () => {
  const { data } = useCalendarChannels();
  return createElement('p', null, (data || []).map((c: { name: string }) => c.name).join(', '));
};

it('reads the list again when Calendar comes back from adding a channel', async () => {
  // the app's one SWR cache stays while Calendar is left and opened again
  const app = (calendar: boolean) =>
    createElement(SWRConfig, { value: { provider: () => new Map() } }, calendar ? createElement(Channels) : null);

  // Calendar loads its channels, then the owner adds one at once (under the
  // two seconds in which SWR reuses a request)
  const view = render(app(true));
  expect(await screen.findByText('Spindle')).toBeTruthy();
  view.rerender(app(false));

  state.channels = ['Spindle', 'Sandbox · Reel'];
  state.search = 'added=sandbox&msg=Channel Updated';
  await act(async () => {
    view.rerender(app(true));
  });

  expect(await screen.findByText('Spindle, Sandbox · Reel')).toBeTruthy();
});

it('does not read the list again on an ordinary visit', async () => {
  state.search = '';
  state.channels = ['Spindle'];
  render(createElement(SWRConfig, { value: { provider: () => new Map() } }, createElement(Channels)));
  expect(await screen.findByText('Spindle')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});
