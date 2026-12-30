// @vitest-environment jsdom
// The open calendar asks again while a post is going out and when the owner
// comes back.
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';

const swr = vi.hoisted(() => ({ mutate: vi.fn(), cache: new Map<string, { isValidating?: boolean; error?: unknown }>() }));
vi.mock('swr', () => ({ useSWRConfig: () => swr }));

import { useFreshCalendar, waitingFor } from './calendar.fresh';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const BELL = 'notifications-list';
const post = (minutesAgo: number, state = 'QUEUE') => ({ state, publishDate: new Date(NOW - minutesAgo * 60000).toISOString().slice(0, 19) });
const reload = vi.fn();
const Calendar = ({ posts }: { posts: ReturnType<typeof post>[] }) => { useFreshCalendar(posts, reload, 'view'); return null; };
const hidden = (value: boolean) => vi.spyOn(document, 'hidden', 'get').mockReturnValue(value);
const back = () => act(() => { document.dispatchEvent(new Event('visibilitychange')); });

beforeEach(() => { vi.useFakeTimers({ now: NOW }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); reload.mockReset(); swr.mutate.mockClear(); swr.cache.clear(); });

describe('a post that is going out', () => {
  it('is one waiting past its time, for a quarter of an hour', () => {
    expect(waitingFor([post(-5), post(3), post(1)], NOW)).toBe(60000);
    expect(waitingFor([post(-5), post(20), post(1, 'PUBLISHED'), post(1, 'ERROR'), post(1, 'DRAFT')], NOW)).toBe(Infinity);
    expect(waitingFor([], NOW)).toBe(Infinity);
  });

  it('is asked about every ten seconds, then every minute, then no more', () => {
    render(createElement(Calendar, { posts: [post(0)] }));
    vi.advanceTimersByTime(60_000);
    expect(reload).toHaveBeenCalledTimes(6);
    expect(swr.mutate).toHaveBeenCalledWith(BELL);
    vi.advanceTimersByTime(60_000);
    reload.mockClear();
    vi.advanceTimersByTime(5 * 60_000);
    expect(reload).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(20 * 60_000);
    reload.mockClear();
    vi.advanceTimersByTime(60 * 60_000);
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits for an answer already on its way, and leaves an outage to SWR', () => {
    render(createElement(Calendar, { posts: [post(0)] }));
    swr.cache.set('view', { isValidating: true });
    vi.advanceTimersByTime(40_000);
    back();
    expect(reload).not.toHaveBeenCalled();
    swr.cache.set('view', { error: new Error('503') });
    vi.advanceTimersByTime(10_000);
    expect(reload).not.toHaveBeenCalled();
    swr.cache.set('view', {});
    swr.cache.set(BELL, { error: new Error('503') });
    vi.advanceTimersByTime(10_000);
    expect(reload).toHaveBeenCalledOnce();
    expect(swr.mutate).not.toHaveBeenCalled();
  });

  it('looks at the bell once more after it failed, then stops asking', () => {
    const { rerender } = render(createElement(Calendar, { posts: [post(0)] }));
    vi.advanceTimersByTime(10_000);
    rerender(createElement(Calendar, { posts: [post(0, 'ERROR')] }));
    vi.advanceTimersByTime(60_000);
    expect(reload).toHaveBeenCalledOnce();
    expect(swr.mutate).toHaveBeenCalledTimes(2);
  });

  it('keeps that last look at the bell until an earlier one has been answered', () => {
    const { rerender } = render(createElement(Calendar, { posts: [post(0)] }));
    vi.advanceTimersByTime(10_000);
    swr.cache.set(BELL, { isValidating: true });
    rerender(createElement(Calendar, { posts: [post(0, 'ERROR')] }));
    vi.advanceTimersByTime(20_000);
    expect(swr.mutate).toHaveBeenCalledOnce();
    swr.cache.set(BELL, {});
    vi.advanceTimersByTime(60_000);
    expect(swr.mutate).toHaveBeenCalledTimes(2);
  });

  it('isn’t asked about while the tab is hidden', () => {
    render(createElement(Calendar, { posts: [post(0)] }));
    hidden(true);
    vi.advanceTimersByTime(30_000);
    expect(reload).not.toHaveBeenCalled();
  });
});

it('asks again when the owner comes back to the tab, also after an outage, but not at every glance away', () => {
  render(createElement(Calendar, { posts: [] }));
  back();
  expect(reload).not.toHaveBeenCalled();
  swr.cache.set('view', { error: new Error('503') });
  vi.advanceTimersByTime(40_000);
  back();
  back();
  expect(reload).toHaveBeenCalledOnce();
});
