// @vitest-environment jsdom
// OURS (2026-12-27): a post still being written when the page went away is
// offered back, never for a time that has gone by.
import { createElement as h } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

dayjs.extend(utc);
const mock = vi.hoisted(() => ({ fetch: vi.fn(), open: vi.fn(), toast: vi.fn(), channels: [{ id: 'york' }] as { id: string; name?: string; disabled?: boolean }[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mock.toast }) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ openModal: mock.open }) }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({ id: 'helen', orgId: 'shop' }) }));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({
  useCalendar: () => ({ integrations: mock.channels, reloadCalendarView: vi.fn() }),
}));
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({ AddEditModal: () => null }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string, values: Record<string, string> = {}) => text.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]),
}));

import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { KeptPostNotice } from './kept.post.notice';

const kept = (editor: number, words: string, date = '2099-01-04T09:00:00') => ({
  owner: 'helen:shop', editor, date, channels: ['york'], internal: [], tags: [],
  global: [{ id: 'a', delay: 0, content: `<p>${words}</p>`, media: [] }],
});
const show = (...posts: ReturnType<typeof kept>[]) => {
  sessionStorage.setItem('ours-kept-posts', JSON.stringify(posts));
  render(h(KeptPostNotice));
};
const stored = () => JSON.parse(sessionStorage.getItem('ours-kept-posts') || '[]').map(({ editor }: { editor: number }) => editor);
const press = (name: string) => act(async () => { fireEvent.click(screen.getAllByRole('button', { name })[0]); });
const openedFor = () => mock.open.mock.calls[0][0].children.props.date.utc().format('YYYY-MM-DDTHH:mm:ss');

beforeEach(() => {
  vi.resetAllMocks();
  mock.channels = [{ id: 'york' }];
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

it('offers each one by its first words, once the channels are there', () => {
  show(kept(1, 'Half a post'), kept(2, 'Another'));
  expect(screen.getAllByRole('status').map(({ textContent }) => textContent)).toEqual([
    expect.stringContaining('“Half a post”'),
    expect.stringContaining('“Another”'),
  ]);
  cleanup();
  mock.channels = [];
  show(kept(1, 'Half a post'));
  expect(screen.queryByRole('status')).toBeNull();
});

it('opens it for its own time, and offers it no more', async () => {
  show(kept(1, 'Half a post'), kept(2, 'Another'));
  await press('Carry on writing');
  expect(mock.fetch).not.toHaveBeenCalled();
  expect(openedFor()).toBe('2099-01-04T09:00:00');
  expect(stored()).toEqual([2]);
  expect(screen.getByRole('status').textContent).toContain('“Another”');
});

it('opens it for the next free time once its own has gone by', async () => {
  mock.fetch.mockResolvedValue(Response.json({ date: '2099-02-01T10:00:00' }));
  show(kept(1, 'Half a post', '2020-01-04T09:00:00'));
  await press('Carry on writing');
  expect(openedFor()).toBe('2099-02-01T10:00:00');
});

it('keeps it when no free time can be found', async () => {
  mock.fetch.mockRejectedValue(new Error('Connection lost'));
  show(kept(1, 'Half a post', '2020-01-04T09:00:00'));
  await press('Carry on writing');
  expect(mock.open).not.toHaveBeenCalled();
  expect(mock.toast).toHaveBeenCalledWith('We couldn’t open the editor. Please try again.', 'warning');
  expect(stored()).toEqual([1]);
});

it('keeps it when another editor was opened meanwhile', async () => {
  mock.fetch.mockImplementation(async () => {
    useLaunchStore.setState({ integrations: [{ id: 'york' }] as never });
    return Response.json({ date: '2099-02-01T10:00:00' });
  });
  show(kept(1, 'Half a post', '2020-01-04T09:00:00'));
  await press('Carry on writing');
  expect(mock.open).not.toHaveBeenCalled();
  expect(stored()).toEqual([1]);
  useLaunchStore.getState().reset();
});

it('doesn’t open one deleted while a free time is looked up', async () => {
  let answer!: (response: Response) => void;
  mock.fetch.mockReturnValue(new Promise<Response>((resolve) => { answer = resolve; }));
  show(kept(1, 'Half a post', '2020-01-04T09:00:00'));
  await press('Carry on writing');
  await press('Delete it');
  await act(async () => { answer(Response.json({ date: '2099-02-01T10:00:00' })); });
  expect(mock.open).not.toHaveBeenCalled();
  expect(stored()).toEqual([]);
});

it('deletes the one asked for', async () => {
  show(kept(1, 'Half a post'), kept(2, 'Another'));
  await press('Delete it');
  expect(stored()).toEqual([2]);
  expect(screen.getAllByRole('status')).toHaveLength(1);
});

it('leaves out a channel switched off or removed since, and says so', async () => {
  mock.channels = [{ id: 'york' }, { id: 'leeds', name: 'Leeds', disabled: true }];
  show({ ...kept(1, 'Half a post'), channels: ['york', 'leeds', 'gone'] });
  expect(screen.getByRole('status').textContent).toContain('It can’t go to every channel you’d chosen any more');
  await press('Carry on writing');
  expect(mock.open.mock.calls[0][0].children.props.selectedChannels).toEqual(['york']);
  cleanup();
  show({ ...kept(1, 'Half a post'), channels: ['york', 'leeds'] });
  expect(screen.getByRole('status').textContent).toContain('It can’t go to Leeds now');
  cleanup();
  show(kept(1, 'Half a post'));
  expect(screen.getByRole('status').textContent).not.toContain('can’t go');
});

it('says which words are left out before they are', async () => {
  const own = (id: string) => ({ id, value: [{ id: 'b', delay: 0, content: '<p>Ask for Sam</p>', media: [] as never[] }] });
  mock.channels = [{ id: 'york' }, { id: 'leeds', name: 'Leeds', disabled: true }];
  show({ ...kept(1, 'Half a post'), channels: ['york', 'leeds'], internal: [own('leeds')] as never[] });
  expect(screen.getByRole('status').textContent).toContain('written only for Leeds will be left out');
  cleanup();
  show({ ...kept(1, 'Half a post'), channels: ['york', 'gone'], internal: [own('gone')] as never[] });
  expect(screen.getByRole('status').textContent).toMatch(/It can’t go to every channel.*a channel you’ve removed will be left out/);
  cleanup();
  show({ ...kept(1, 'Half a post'), channels: ['york', 'leeds', 'gone'], internal: [own('leeds'), own('gone')] as never[] });
  expect(screen.getByRole('status').textContent).toMatch(/only for Leeds will be left out.*a channel you’ve removed will be left out/);
  cleanup();
  // the only words it has become the post
  show({ ...kept(1, ''), channels: ['leeds'], internal: [own('leeds')] as never[] });
  expect(screen.getByRole('status').textContent).toContain('“Ask for Sam”');
  expect(screen.getByRole('status').textContent).not.toContain('left out');
  // Leeds's post never starts on York
  await press('Carry on writing');
  expect(mock.open.mock.calls[0][0].children.props.selectedChannels).toEqual([]);
});

it('never starts words written for a channel it can’t go to on another one', async () => {
  const own = (id: string, content: string) => ({ id, value: [{ id: 'b', delay: 0, content, media: [] as never[] }] });
  mock.channels = [{ id: 'york' }, { id: 'hull' }, { id: 'leeds', name: 'Leeds', disabled: true }];
  // York would use the shared post, and Hull has its own words
  show({ ...kept(1, ''), channels: ['york', 'hull', 'leeds'], internal: [own('hull', '<p>Hull is open</p>'), own('leeds', '<p>Leeds is closed</p>')] as never[] });
  await press('Carry on writing');
  expect(mock.open.mock.calls[0][0].children.props.selectedChannels).toEqual(['hull']);
});

it('says beforehand when its time has passed', () => {
  show(kept(1, 'Half a post', '2020-01-04T09:00:00'));
  expect(screen.getByRole('status').textContent).toContain('it opens at your next free time');
  cleanup();
  show(kept(1, 'Half a post'));
  expect(screen.getByRole('status').textContent).not.toContain('next free time');
});
