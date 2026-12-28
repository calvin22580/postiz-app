// @vitest-environment jsdom
// OURS (2026-12-22): a repeating post's row in Calendar → List says how often
// it repeats, in the composer's Repeat Post words (QA R11-001).
import { createElement as h } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }),
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async () => ({ status: 200, json: async () => ({ integrations: [] }) }),
}));

import { repeatText } from './repeat.marker';
import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

const english = (_key: string, fallback: string, options?: Record<string, unknown>) =>
  fallback.replace('{{days}}', String(options?.days));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('repeatText', () => {
  it("uses the composer's Repeat Post choices", () => {
    expect(repeatText(english, 1)).toBe('Repeats every day');
    expect(repeatText(english, 2)).toBe('Repeats every two days');
    expect(repeatText(english, 7)).toBe('Repeats every week');
    expect(repeatText(english, 14)).toBe('Repeats every two weeks');
    expect(repeatText(english, 30)).toBe('Repeats every month (30 days)');
    expect(repeatText(english, 10)).toBe('Repeats every 10 days');
  });

  it('says nothing for a post that does not repeat', () => {
    expect(repeatText(english, null)).toBe('');
    expect(repeatText(english, undefined)).toBe('');
    expect(repeatText(english, 0)).toBe('');
  });

  it('says nothing for an interval below one day, which no Repeat Post choice gives', () => {
    expect(repeatText(english, -1)).toBe('');
    expect(repeatText(english, -7)).toBe('');
  });
});

describe('a List row', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  const row = (intervalInDays: number | null, showTime: boolean, state = 'QUEUE', publishDate = '2026-12-23T11:30:00.000Z') => {
    const post = {
      id: 'p1', group: 'p1', content: '<p>Holiday counter</p>', publishDate,
      state, tags: [], creationMethod: 'UNKNOWN', intervalInDays, releaseURL: null, releaseId: null,
      integration: { id: 'a', name: 'Fog Blue', providerIdentifier: 'sandbox', picture: '' },
    } as any;
    render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-23 11:30:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state,
      display: 'day', showTime, post,
    } as any) }));
  };

  it('says how often a repeating post repeats', () => {
    row(7, true);
    expect(screen.getByTestId('repeat-marker').textContent).toBe('Repeats every week');
  });

  it('says nothing on a post that does not repeat', () => {
    row(null, true);
    expect(screen.queryByTestId('repeat-marker')).toBeNull();
  });

  it('says nothing on a failed repeating post, whose series has stopped', () => {
    row(7, true, 'ERROR');
    expect(screen.queryByTestId('repeat-marker')).toBeNull();
  });

  // the post's text sits in an absolutely placed line: with the marker above
  // it, its box keeps that line's height so the text stays inside the card
  it('keeps a line for the text below the marker', () => {
    row(7, true);
    expect(screen.getByText('Holiday counter').parentElement!.className).toContain('min-h-[1lh]');
  });

  it('ticks the dates that have gone out, never one still to come', () => {
    const day = 24 * 60 * 60_000;
    const [before, after] = [new Date(Date.now() - day).toISOString(), new Date(Date.now() + day).toISOString()];
    for (const [interval, state, date, ticked] of [
      [7, 'PUBLISHED', before, true], [7, 'PUBLISHED', after, false], [7, 'QUEUE', after, false],
      // a post that doesn't repeat is out whatever its date says
      [null, 'PUBLISHED', after, true],
    ] as const) {
      row(interval, false, state, date);
      expect(!!screen.queryByText('✓'), `${interval} ${state} ${date}`).toBe(ticked);
      expect(!!document.querySelector('.ring-green-500'), `${interval} ${state} ${date}`).toBe(ticked);
      cleanup();
    }
  });

  it('leaves the text line of a post that does not repeat as it was', () => {
    row(null, true);
    expect(screen.getByText('Holiday counter').parentElement!.className).not.toContain('min-h-[1lh]');
  });

  it('leaves the Day view, which shows each occurrence, as it was', () => {
    row(7, false);
    expect(screen.queryByTestId('repeat-marker')).toBeNull();
  });
});
