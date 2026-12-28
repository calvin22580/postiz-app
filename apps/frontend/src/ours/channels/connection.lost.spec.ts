// @vitest-environment jsdom
// OURS (2026-12-28): a signal lost while a channel is being connected.
import { createElement as h } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn(), show: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mock.show }) }));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));

import { useConnectionLost } from './connection.lost';

let connection: ReturnType<typeof useConnectionLost>;
const open = (logged = true) => {
  const Page = () => {
    connection = useConnectionLost(logged);
    return null;
  };
  render(h(Page));
};
const channels = (...integrations: object[]) =>
  mock.fetch.mockImplementation(async () => new Response(JSON.stringify({ integrations })));
beforeEach(() => {
  mock.fetch.mockReset();
  mock.show.mockReset();
});
afterEach(cleanup);

it('takes a refusal as it is when every answer arrived', async () => {
  open();
  channels({ id: 'page', inBetweenSteps: false });
  expect(await connection.savedBefore('page')).toBe(false);
  expect(mock.fetch).not.toHaveBeenCalled();
});

it.each([
  ['the first save connected the Page', { id: 'page', inBetweenSteps: false }, true],
  ['the channel still has no Page', { id: 'page', inBetweenSteps: true }, false],
  ['the channel isn’t here', { id: 'other', inBetweenSteps: false }, false],
])('after a lost answer, looks whether %s', async (_name, channel, expected) => {
  open();
  act(() => connection.saveLost());
  expect(mock.show.mock.calls).toEqual([[expect.stringContaining('press Save again'), 'warning']]);
  channels(channel);
  expect(await connection.savedBefore('page')).toBe(expected);
});

it('shows the refusal when it can’t look', async () => {
  open();
  act(() => connection.saveLost());
  mock.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  expect(await connection.savedBefore('page')).toBe(false);
  cleanup();
  open(false);
  act(() => connection.saveLost());
  expect(await connection.savedBefore('page')).toBe(false);
});
