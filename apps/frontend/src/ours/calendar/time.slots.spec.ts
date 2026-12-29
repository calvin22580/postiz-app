// @vitest-environment jsdom
// OURS (2026-12-28): in "Edit time slots", the bin removes the time it sits
// beside. The list is drawn in order, but kept as the times were added.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn(async (_url: string, _init: { body: string }) => new Response('{}')));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ closeAll: vi.fn() }) }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: async () => true }));
vi.mock('@gitroom/react/helpers/use.prevent.window.unload', () => ({ usePreventWindowUnload: () => undefined }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_key: string, words: string) => words }));

import { TimeTable } from '@gitroom/frontend/components/launches/time.table';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';

beforeEach(() => setUserTimezone('UTC'));
afterEach(() => {
  setUserTimezone(null);
  cleanup();
  request.mockClear();
});

// 09:20, 14:10 and 19:00, then 08:00 added last
const open = () => {
  render(h(TimeTable, { integration: { id: 'c1', time: [560, 850, 1140].map((time) => ({ time })) } as never, mutate: () => undefined }));
  add(8);
};
const add = (hour: number) => {
  fireEvent.change(document.querySelector('[name=hour]')!, { target: { value: String(hour) } });
  fireEvent.click(screen.getByText('Add'));
};
const bin = (time: string) => act(async () => void fireEvent.click(screen.getAllByRole('button', { name: `Delete ${time}` })[0]));
const saved = async () => {
  await act(async () => void fireEvent.click(screen.getByText('Save Changes')));
  return JSON.parse(request.mock.lastCall![1].body).time.map(({ time }: { time: number }) => time);
};

it('removes the time whose bin was pressed, wherever it was added', async () => {
  for (const [pressed, left] of [
    ['19:00', [560, 850, 480]],
    ['08:00', [560, 850, 1140]],
    ['09:20', [850, 1140, 480]],
  ] as const) {
    open();
    await bin(pressed);
    expect(screen.queryByRole('button', { name: `Delete ${pressed}` })).toBeNull();
    expect(await saved()).toEqual(left);
    cleanup();
  }
});

it('takes one away when a time was added twice', async () => {
  open();
  add(8);
  await bin('08:00');
  expect(await saved()).toEqual([560, 850, 1140, 480]);
});
