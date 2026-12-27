// @vitest-environment jsdom
// The open calendar asks again while a post is going out and when the owner
// comes back, and an outage isn't shown as an empty calendar.
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('swr', () => ({ useSWRConfig: () => ({ mutate }) }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => (_: string, text: string) => text }));

import { answered, NotLoaded, useFreshCalendar, waitingFor } from './calendar.fresh';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const post = (minutesAgo: number, state = 'QUEUE') => ({ state, publishDate: new Date(NOW - minutesAgo * 60000).toISOString().slice(0, 19) });
const reload = vi.fn(async () => {});
const Calendar = ({ posts, failed = false }: { posts: ReturnType<typeof post>[]; failed?: boolean }) => { useFreshCalendar(posts, reload, failed); return null; };
const hidden = (value: boolean) => vi.spyOn(document, 'hidden', 'get').mockReturnValue(value);
const back = () => act(() => { document.dispatchEvent(new Event('visibilitychange')); });

beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); reload.mockReset().mockResolvedValue(undefined); mutate.mockClear(); });

describe('a post that is going out', () => {
  it('is one waiting past its time, for a quarter of an hour', () => {
    expect(waitingFor([post(-5), post(3), post(1)], NOW)).toBe(60000);
    expect(waitingFor([post(-5), post(20), post(1, 'PUBLISHED'), post(1, 'ERROR'), post(1, 'DRAFT')], NOW)).toBe(Infinity);
    expect(waitingFor([], NOW)).toBe(Infinity);
  });

  it('is asked about every ten seconds, then every minute, then no more', async () => {
    render(createElement(Calendar, { posts: [post(0)] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).toHaveBeenCalledTimes(6);
    expect(mutate).toHaveBeenCalledWith('notifications-list');
    await vi.advanceTimersByTimeAsync(60_000);
    reload.mockClear();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(reload).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    reload.mockClear();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits for a slow answer, and leaves an outage to SWR', async () => {
    let answer = () => {};
    reload.mockReturnValueOnce(new Promise<void>((done) => { answer = done; }));
    const { rerender } = render(createElement(Calendar, { posts: [post(0)] }));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(reload).toHaveBeenCalledOnce();
    answer();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reload).toHaveBeenCalledTimes(2);
    rerender(createElement(Calendar, { posts: [post(0)], failed: true }));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('stops the asking once it’s out, and while the tab is hidden', () => {
    const { rerender } = render(createElement(Calendar, { posts: [post(0)] }));
    const hide = hidden(true);
    vi.advanceTimersByTime(30_000);
    expect(reload).not.toHaveBeenCalled();
    hide.mockReturnValue(false);
    rerender(createElement(Calendar, { posts: [post(0, 'PUBLISHED')] }));
    vi.advanceTimersByTime(60_000);
    expect(reload).not.toHaveBeenCalled();
  });
});

it('asks again when the owner comes back to the tab, but not at every glance away', () => {
  render(createElement(Calendar, { posts: [] }));
  back();
  expect(reload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(40_000);
  back();
  back();
  expect(reload).toHaveBeenCalledOnce();
});

it('takes an error page as no answer', () => {
  expect(() => answered({ status: 502 } as Response)).toThrow('502');
  for (const status of [200, 402, 403]) expect(answered({ status } as Response).status).toBe(status);
});

it('says the posts couldn’t be loaded, with a way to try again', () => {
  const retry = vi.fn();
  const { rerender } = render(createElement(NotLoaded, { what: 'posts', failed: true, retry }));
  expect(screen.getByRole('alert').textContent).toContain('We couldn’t load your posts just now');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
  rerender(createElement(NotLoaded, { what: 'posts', failed: false, retry }));
  expect(screen.queryByRole('alert')).toBeNull();
});
