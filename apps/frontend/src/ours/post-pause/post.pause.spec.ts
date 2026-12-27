// @vitest-environment jsdom
// OURS (2026-12-27): what the calendar says while posts are paused, to whom it
// offers starting them again, and how the waiting posts are settled.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({
  data: undefined as any, pause: vi.fn(), start: vi.fn(), settle: vi.fn(), ask: vi.fn(), toast: vi.fn(), modal: vi.fn(), reload: vi.fn(), refresh: vi.fn(),
}));
vi.mock('./post.pause.hooks', () => ({
  useWaitingPost: () => (id: string) => !!app.data?.on && app.data.ids.includes(id),
  usePostPause: () => ({ data: app.data, mutate: app.refresh }),
  usePostPauseActions: () => ({ pause: app.pause, start: app.start, settle: app.settle }),
}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: app.ask }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: app.toast }) }));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({ useCalendar: () => ({
  reloadCalendarView: app.reload,
  integrations: [{ id: 'page', name: 'Bakery', identifier: 'facebook' }, { id: 'shop', name: 'Shop', identifier: 'instagram' }],
}) }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => ({ openModal: app.modal }) }));
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({ newDayjs: () => ({ format: () => '11/01/2027 09:00' }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string, values: Record<string, unknown> = {}) =>
    text.replace(/{{(\w+)}}/g, (_, name) => String(values[name])),
}));

import { PauseAllPosts, PausedPostMarker, PostPauseNotice } from './post.pause';

const shown = (change: object = {}) => ({
  on: true, organizationId: 'org', offered: true, canManage: true, all: false, channels: [], passed: 0, waiting: 0, posts: [], ids: [], ...change,
});
const notice = () => { cleanup(); return render(h(PostPauseNotice)).container.textContent; };
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const post = (id: string) => ({ id, channelId: 'page', publishDate: '2027-01-11T09:00:00Z', content: `<p>${id}</p>` });

beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);

it('shows nothing while it isn’t offered, or nothing is paused or waiting', () => {
  for (const data of [undefined, { on: false }]) {
    app.data = data;
    expect(notice()).toBe('');
    expect(render(h(PauseAllPosts)).container.textContent).toBe('');
  }
  app.data = shown();
  expect(notice()).toBe('');
});

it('names what is paused, and leaves starting again to the owner and admins', () => {
  app.data = shown({ all: true, channels: ['shop'], passed: 2, ids: ['late'] });
  expect(notice()).toMatch(/All your posts are paused.*Posts waiting for a new time: 2\..*Posts on Shop are paused.*stays paused/);
  expect(screen.getAllByRole('button')).toHaveLength(2);
  expect(render(h(PausedPostMarker, { id: 'late' })).container.textContent).toBe('Not sent: paused');
  expect(render(h(PausedPostMarker, { id: 'other' })).container.textContent).toBe('');
  app.data = { ...app.data, canManage: false };
  expect(notice()).toContain('The owner or an admin can start them again.');
  expect(screen.queryByRole('button')).toBeNull();
});

it('asks before it pauses, and says when it could not', async () => {
  app.data = shown();
  render(h(PauseAllPosts));
  await click('Pause all posts');
  expect(app.pause).not.toHaveBeenCalled();
  app.ask.mockResolvedValue(true);
  await click('Pause all posts');
  expect(app.pause).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(app.toast).toHaveBeenCalledWith(expect.stringContaining('couldn’t do that'), 'warning');
});

it('says posts are going out again only when nothing is left paused', async () => {
  app.data = shown({ all: true, channels: ['shop'] });
  notice();
  app.start.mockResolvedValue(shown({ all: true }));
  await click(/Shop/);
  app.start.mockResolvedValue(shown({ channels: ['shop'] }));
  await click('Start posts again');
  expect(app.start.mock.calls).toEqual([['shop'], [undefined]]);
  expect(app.toast).not.toHaveBeenCalled();
  app.start.mockResolvedValue(shown());
  await click('Start posts again');
  expect(app.toast).toHaveBeenCalledWith('Your posts are going out as planned again.', 'success');
});

it('settles the waiting posts a few at a time, and names those that need the editor', async () => {
  app.data = shown({ all: true });
  app.start.mockImplementation(async () => (app.data = shown({ waiting: 3, posts: ['one', 'two', 'three'].map(post) })));
  notice();
  await click('Start posts again');
  const close = vi.fn();
  const view = render(app.modal.mock.calls[0][0].children(close));
  app.settle
    .mockImplementationOnce(async () => (app.data = { ...shown({ waiting: 2, posts: [post('two'), post('three')] }), done: 1, skipped: [] }))
    .mockImplementationOnce(async () => (app.data = { ...shown({ waiting: 1, posts: [post('three')] }), done: 1, skipped: ['three'] }))
    .mockImplementationOnce(async () => (app.data = { ...shown({ waiting: 1, posts: [post('three')] }), done: 0, skipped: ['three'] }))
    .mockImplementationOnce(async () => (app.data = { ...shown(), done: 1, skipped: [] }));
  await click('Move them to the next free times');
  await waitFor(() => expect(view.container.textContent).toContain('These need you to open them in the calendar'));
  expect(app.settle.mock.calls).toEqual([['move'], ['move'], ['move']]);
  expect(view.container.textContent).toMatch(/three.*Bakery, 11\/01\/2027 09:00/);
  expect(close).not.toHaveBeenCalled();
  await click('Turn them into drafts');
  expect(app.settle).toHaveBeenLastCalledWith('draft');
  expect(close).toHaveBeenCalledTimes(1);
  expect(app.reload).toHaveBeenCalledTimes(2);
});
