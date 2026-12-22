// @vitest-environment jsdom
// OURS: run the calendar cell's drop callback. A refused schedule returns
// the original rows, so the cache can keep its existing object references.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { CalendarColumn } from '@gitroom/frontend/components/launches/calendar';
import { useCalendarMove } from '@gitroom/frontend/ours/calendar/calendar.move';

dayjs.extend(utc);
const ui = vi.hoisted(() => ({
  drop: vi.fn(),
  request: vi.fn(),
  reload: vi.fn(),
  move: vi.fn(),
  toast: vi.fn(),
  display: 'week',
  rows: [] as { id: string; state: string; publishDate: string; creationMethod?: string; group?: string; actualDate?: string }[],
}));
vi.mock('react-dnd', () => ({
  useDrop: (factory: () => { drop: (item: { id: string }) => Promise<void> }) => {
    ui.drop.mockImplementation(factory().drop);
    return [{ canDrop: true }, null];
  },
}));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({
  useCalendar: () => ({
    integrations: [] as never[],
    display: ui.display,
    posts: ui.rows,
    currentHour: dayjs.utc('2030-01-01'),
    postDates: new Map(ui.rows.map((p) => [p, dayjs.utc(p.publishDate)])),
    changeDate: ui.move,
    reloadCalendarView: ui.reload,
  }),
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => ui.request }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({
    openModal: ({ children }: { children: ReactNode }) => render(children),
    closeAll: vi.fn(),
  }),
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: () => ({}) }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: ui.toast }) }));
vi.mock('@gitroom/frontend/components/launches/add.provider.component', () => ({ useAddProvider: () => vi.fn() }));
vi.mock('@gitroom/react/form/button', () => ({ Button: 'button' }));
vi.mock('@gitroom/frontend/components/new-launch/add.edit.modal', () => ({}));
vi.mock('@gitroom/frontend/components/launches/statistics', () => ({}));
vi.mock('@gitroom/frontend/components/launches/missing-release.modal', () => ({}));
vi.mock('@gitroom/frontend/components/launches/helpers/use.existing.data', () => ({}));
vi.mock('@gitroom/frontend/components/launches/creation.method.badge', () => ({}));
vi.mock('@gitroom/frontend/components/layout/set.timezone', () => ({}));
vi.mock('@gitroom/frontend/components/ui/platform.icon.component', () => ({}));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({}));
vi.mock('@gitroom/react/helpers/safe.image', () => ({}));
vi.mock('@gitroom/react/helpers/variable.context', () => ({}));
vi.mock('@gitroom/frontend/components/ui/icons', () => ({}));

const original = '2030-01-10T10:00:00';
const destination = dayjs.utc('2030-01-12T11:00:00');
beforeEach(() => {
  vi.clearAllMocks();
  ui.display = 'week';
  ui.reload.mockImplementation(() => ui.rows);
});
afterEach(cleanup);

it.each(['ERROR', 'PUBLISHED'])('keeps a refused %s retry in its saved slot', async (state) => {
  ui.rows = [{ id: 'post', state, publishDate: original }];
  let shown = original;
  ui.move.mockImplementation((_id: string, date: dayjs.Dayjs) => {
    shown = date.utc().format('YYYY-MM-DDTHH:mm:ss');
  });
  ui.request.mockResolvedValue({ status: 403 });
  render(createElement(CalendarColumn, { getDate: destination }));
  const result = ui.drop({ id: 'post' });
  if (state === 'PUBLISHED') fireEvent.click(screen.getByText('Reschedule the post'));
  await result;
  expect(ui.request).toHaveBeenCalledWith('/posts/post/date', {
    method: 'PUT', body: JSON.stringify({ date: '2030-01-12T11:00:00', action: 'schedule' }),
  });
  expect(ui.reload).toHaveBeenCalledOnce();
  expect(shown).toBe(original);
});

it('refreshes a successful schedule and keeps date-only edits available', async () => {
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: original }];
  ui.request.mockResolvedValue({ status: 200 });
  render(createElement(CalendarColumn, { getDate: destination }));
  await ui.drop({ id: 'post' });
  expect(ui.reload).toHaveBeenCalledOnce();
  ui.rows = [{ id: 'post', state: 'PUBLISHED', publishDate: original }];
  render(createElement(CalendarColumn, { getDate: destination }));
  const result = ui.drop({ id: 'post' });
  fireEvent.click(screen.getByText('Just update the post details'));
  await result;
  expect(ui.move).toHaveBeenCalledWith('post', destination);
  expect(ui.reload).toHaveBeenCalledOnce();
});

it('ignores a stale assistant drop before showing a move or calling the date route', async () => {
  ui.rows = [{ id: 'post', state: 'DRAFT', creationMethod: 'MCP', publishDate: original }];
  render(createElement(CalendarColumn, { getDate: destination }));
  await ui.drop({ id: 'post' });
  expect(ui.request).not.toHaveBeenCalled();
  expect(ui.move).not.toHaveBeenCalled();
  expect(ui.reload).not.toHaveBeenCalled();
});

it('keeps the time of day when a post moves to another day of the month view', async () => {
  ui.display = 'month';
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: original }];
  ui.request.mockResolvedValue({ status: 200 });
  render(createElement(CalendarColumn, { getDate: dayjs.utc('2030-01-12').endOf('day') }));
  await ui.drop({ id: 'post' });
  expect(ui.request).toHaveBeenCalledWith('/posts/post/date', {
    method: 'PUT', body: JSON.stringify({ date: '2030-01-12T10:00:00', action: 'schedule' }),
  });
});

// QA R13-003: a drag on a channel disabled since was moved without a word
it('says why a drag was refused, in the words the server gives the editor', async () => {
  const disabled = '“Sandbox · Orb” is disabled, so this post wasn’t saved. Enable the channel in Calendar, or remove it from this post, then try again.';
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: original }];
  ui.request.mockResolvedValue(new Response(JSON.stringify({ statusCode: 400, message: disabled, calendarRefused: true }), { status: 400 }));
  render(createElement(CalendarColumn, { getDate: destination }));
  await ui.drop({ id: 'post' });
  expect(ui.toast).toHaveBeenCalledWith(disabled, 'warning');
  // the calendar shows the post where it still is
  expect(ui.reload).toHaveBeenCalledOnce();
  expect(ui.move).not.toHaveBeenCalled();

  // any other answer is left as upstream handles it
  ui.toast.mockClear();
  ui.request.mockResolvedValue(new Response(JSON.stringify({ statusCode: 400, message: 'Bad Request' }), { status: 400 }));
  await ui.drop({ id: 'post' });
  ui.request.mockResolvedValue(new Response('{}', { status: 200 }));
  await ui.drop({ id: 'post' });
  expect(ui.toast).not.toHaveBeenCalled();
});

// PR 217 review: a refused "Just update" on a past-due queued post was left
// shown at the date it was dropped on
it('puts a refused "Just update" back where the post is saved', async () => {
  const due = '2020-01-10T10:00:00';
  const disabled = '“Sandbox · Orb” is disabled, so this post wasn’t saved. Enable the channel in Calendar, or remove it from this post, then try again.';
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: due }];
  let shown = due;
  ui.move.mockImplementation((_id: string, date: dayjs.Dayjs) => {
    shown = date.utc().format('YYYY-MM-DDTHH:mm:ss');
  });
  ui.request.mockResolvedValue(new Response(JSON.stringify({ statusCode: 400, message: disabled, calendarRefused: true }), { status: 400 }));
  render(createElement(CalendarColumn, { getDate: destination }));
  const result = ui.drop({ id: 'post' });
  fireEvent.click(screen.getByText('Just update the post details'));
  await result;
  expect(ui.request).toHaveBeenCalledWith('/posts/post/date', {
    method: 'PUT', body: JSON.stringify({ date: '2030-01-12T11:00:00', action: 'update' }),
  });
  expect(ui.toast).toHaveBeenCalledWith(disabled, 'warning');
  expect(shown).toBe(due);
  // the card never moved: it shows the new date only once the server saved it
  expect(ui.move).not.toHaveBeenCalled();
});

// OURS (2026-12-22): the card sends the post as it showed it; a refusal
// because a teammate changed it reloads the calendar and says why (QA R12-005).
it('sends the card as shown and reloads with an explanation when the post changed', async () => {
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: '2030-01-10T10:00:00.000Z', group: 'shown-group' }];
  ui.request.mockResolvedValue(Response.json({ calendarStale: true, message: 'Server wording' }, { status: 409 }));
  render(createElement(CalendarColumn, { getDate: destination }));
  await ui.drop({ id: 'post' });
  expect(ui.request).toHaveBeenCalledWith('/posts/post/date', {
    method: 'PUT', body: JSON.stringify({
      date: '2030-01-12T11:00:00', action: 'schedule',
      calendarCard: { group: 'shown-group', state: 'QUEUE', publishDate: '2030-01-10T10:00:00.000Z' },
    }),
  });
  expect(ui.reload).toHaveBeenCalled();
  expect(ui.toast).toHaveBeenCalledWith(expect.stringContaining('This post changed after your calendar loaded, so it wasn’t moved.'), 'warning');
});

it('sends a repeating post’s stored date and shows other refusals in the server’s words', async () => {
  ui.rows = [{ id: 'post', state: 'QUEUE', publishDate: '2030-01-17T10:00:00.000Z', actualDate: '2030-01-03T10:00:00.000Z', group: 'g' }];
  ui.request.mockResolvedValue(Response.json({ message: 'Open this post in the Calendar editor to change its date or time.' }, { status: 409 }));
  render(createElement(CalendarColumn, { getDate: destination }));
  await ui.drop({ id: 'post', interval: true } as never);
  expect(JSON.parse(ui.request.mock.calls[0][1].body).calendarCard.publishDate).toBe('2030-01-03T10:00:00.000Z');
  expect(ui.toast).toHaveBeenCalledWith('Open this post in the Calendar editor to change its date or time.', 'warning');
});

// OURS (2026-12-22): "Just update" shows the new date only once the server
// has saved it, so a refused or vanished card stays where it really is.
it.each([409, 404])('leaves a refused “Just update” card on its saved date (%s)', async (status) => {
  ui.rows = [{ id: 'post', state: 'PUBLISHED', publishDate: original, group: 'g' }];
  ui.request.mockResolvedValue(Response.json({ calendarStale: true }, { status }));
  render(createElement(CalendarColumn, { getDate: destination }));
  const result = ui.drop({ id: 'post' });
  fireEvent.click(screen.getByText('Just update the post details'));
  await result;
  expect(ui.request).toHaveBeenCalledOnce();
  expect(ui.move).not.toHaveBeenCalled();
});

it('keeps one move function while the calendar view changes, and reloads the current view', async () => {
  const first = ui.reload;
  const hook = renderHook(() => useCalendarMove());
  const move = hook.result.current;
  const current = vi.fn();
  ui.reload = current;
  try {
    hook.rerender();
    expect(hook.result.current).toBe(move);
    ui.request.mockResolvedValue(Response.json({ calendarStale: true }, { status: 409 }));
    await move('/posts/post/date', { method: 'PUT' });
    expect(current).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  } finally {
    ui.reload = first;
  }
});
