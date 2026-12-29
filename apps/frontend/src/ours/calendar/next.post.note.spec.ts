// @vitest-environment jsdom
// OURS (2026-12-28): an empty Day or Week says when the next post goes out.
import { createElement, useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import i18next from 'i18next';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ t: undefined as any, fetch: vi.fn(), calendar: {} as any, reload: undefined as any }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({ useT: () => mocks.t }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.fetch }));
vi.mock('@gitroom/frontend/components/launches/calendar.context', () => ({ useCalendar: () => mocks.calendar }));
vi.mock('@gitroom/frontend/ours/first-week/first.week.prompt', () => ({ focusRing: '' }));

import { minifyPostsList } from '@gitroom/helpers/utils/posts.list.minify';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { calendarReloading } from '@gitroom/frontend/ours/calendar/calendar.hold';
import { NextPostNote } from '@gitroom/frontend/ours/calendar/next.post.note';

const answer = (...dates: string[]) => ({
  ok: true,
  json: async () => minifyPostsList({ posts: dates.map((publishDate, id) => ({ id: `${id}`, publishDate })), total: dates.length, page: 0, limit: 1, hasMore: false } as any),
});
const show = async (over = {}) => {
  mocks.calendar = {
    display: 'day', startDate: '2026-12-28', endDate: '2026-12-28', customer: null, posts: [], loading: false,
    integrations: [{ id: 'c1' }], selectedChannels: null, setFilters: vi.fn(), ...over,
  };
  await act(async () => {
    render(createElement(SWRConfig, { value: { provider: () => new Map() } }, createElement(NextPostNote)));
  });
};
const note = () => screen.queryByRole('button', { name: 'Go to it' })?.parentElement ?? null;

beforeAll(async () => {
  const instance = i18next.createInstance();
  await instance.init({ lng: 'en', resources: {}, showSupportNotice: false } as any);
  mocks.t = instance.t.bind(instance);
  setUserTimezone('Europe/London');
});
afterAll(() => setUserTimezone(null));

describe('the next post, over an empty calendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00Z'), toFake: ['Date'] });
    mocks.fetch.mockReset().mockResolvedValue(answer('2026-12-29T07:00:00'));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('says when it goes out, and goes to that day', async () => {
    await show();
    expect(note()!.textContent).toBe('Your next post is scheduled for Tuesday 29/12/2026 at 07:00. Go to it');
    expect(mocks.fetch.mock.calls).toEqual([['/posts/list?page=0&limit=1&state=scheduled&customer=']]);
    fireEvent.click(screen.getByRole('button', { name: 'Go to it' }));
    expect(mocks.calendar.setFilters).toHaveBeenCalledWith({ display: 'day', customer: null, startDate: '2026-12-29', endDate: '2026-12-29' });
    // the button goes, and the keyboard stays where it was
    expect(document.activeElement).toBe(screen.getByRole('status'));
  });

  it('waits for a day’s posts, which come one render after it stops loading', async () => {
    await show({ loading: true });
    const Late = () => {
      const [posts, setPosts] = useState<object[]>([]);
      mocks.calendar = { ...mocks.calendar, loading: false, posts };
      useEffect(() => setPosts([{}]), []);
      return createElement(NextPostNote);
    };
    cleanup();
    await act(async () => {
      render(createElement(SWRConfig, { value: { provider: () => new Map() } }, createElement(Late)));
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('goes to its week from an empty week, in the owner’s time zone', async () => {
    mocks.fetch.mockResolvedValue(answer('2027-06-06T23:30:00'));
    await show({ display: 'week', endDate: '2027-01-03', customer: 'cu1', selectedChannels: ['c1', 'c2'] });
    expect(note()!.textContent).toContain('Your next post is scheduled for Monday 07/06/2027 at 00:30.');
    expect(mocks.fetch.mock.calls[0][0]).toBe('/posts/list?page=0&limit=1&state=scheduled&customer=cu1&integrations=c1%2Cc2');
    fireEvent.click(screen.getByRole('button'));
    expect(mocks.calendar.setFilters).toHaveBeenCalledWith({ display: 'week', customer: 'cu1', startDate: '2027-06-07', endDate: '2027-06-13' });
  });

  it.each([
    ['there are posts', { posts: [{}] }],
    ['they may be on their way', { loading: true }],
    ['it is Month', { display: 'month' }],
    ['it is List', { display: 'list' }],
    ['the day has been', { startDate: '2026-12-27', endDate: '2026-12-27' }],
    ['there is no channel yet', { integrations: [] }],
    ['no channel is picked', { selectedChannels: [] }],
  ])('asks for nothing when %s', async (_name, over) => {
    await show(over);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(note()).toBeNull();
  });

  it('says nothing when none is scheduled, or it can’t be read', async () => {
    mocks.fetch.mockResolvedValue(answer());
    await show();
    expect(note()).toBeNull();
    cleanup();
    mocks.fetch.mockResolvedValue({ ok: false });
    await show();
    expect(note()).toBeNull();
  });

  it('is read again when the calendar reloads, as after scheduling a post', async () => {
    mocks.fetch.mockResolvedValue(answer());
    await show();
    mocks.fetch.mockResolvedValue(answer('2027-01-02T09:00:00'));
    // SWR leaves out a second read within two seconds
    vi.setSystemTime(new Date('2026-12-28T10:01:00Z'));
    await act(async () => {
      calendarReloading(Promise.resolve());
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(note()!.textContent).toContain('Saturday 02/01/2027 at 09:00');
  });
});
