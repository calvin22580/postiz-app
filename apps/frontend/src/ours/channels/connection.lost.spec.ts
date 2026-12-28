// @vitest-environment jsdom
// OURS (2026-12-28): a signal lost while a channel is being connected.
import { createElement as h } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, text: string) => text }));

import { useConnectionLost } from './connection.lost';

let connection: ReturnType<typeof useConnectionLost>;
const open = (logged = true) => {
  const Page = () => {
    connection = useConnectionLost(logged, 'facebook');
    return null;
  };
  render(h(Page));
};
const channels = (...integrations: object[]) =>
  mock.fetch.mockImplementation(async () => new Response(JSON.stringify({ integrations })));
beforeEach(() => {
  mock.fetch.mockReset();
});
afterEach(cleanup);

const page = { identifier: 'facebook', internalId: '71', inBetweenSteps: false };

it('takes a refusal as it is when every answer arrived', async () => {
  open();
  channels(page);
  expect(await connection.savedBefore({ page: '71' })).toBe(false);
  expect(connection.refused('Invalid request')).toBe('Invalid request');
  expect(mock.fetch).not.toHaveBeenCalled();
});

it.each([
  ['the first save connected the Page', { page: '71' }, true],
  ['it connected another one', { page: '72' }, false],
  ['it connected them all', { pages: [{ page: '71' }, { page: '73' }] }, true],
  ['it connected only some', { pages: [{ page: '71' }, { page: '74' }] }, false],
])('after a lost answer, looks whether %s', async (_name, chosen, expected) => {
  open();
  act(() => connection.saveLost());
  expect(connection.note).toContain('press Save again');
  channels(
    page,
    { ...page, internalId: '73' },
    { ...page, internalId: '74', inBetweenSteps: true },
    { ...page, internalId: '72', identifier: 'instagram' }
  );
  expect(await connection.savedBefore(chosen)).toBe(expected);
  // it could look, so what the server said is the real reason
  expect(connection.refused('This page could not be loaded')).toBe('This page could not be loaded');
});

it('doesn’t take a channel that still needs connecting again for a save that worked', async () => {
  open();
  act(() => connection.saveLost());
  channels({ ...page, refreshNeeded: true });
  expect(await connection.savedBefore({ page: '71' })).toBe(false);
});

it('doesn’t claim it was saved when it can’t look', async () => {
  open();
  act(() => connection.saveLost());
  mock.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
  expect(await connection.savedBefore({ page: '71' })).toBe(false);
  expect(connection.refused('Invalid request')).toContain('may already be connected');
  cleanup();
  open(false);
  act(() => connection.saveLost());
  expect(await connection.savedBefore({ page: '71' })).toBe(false);
});
