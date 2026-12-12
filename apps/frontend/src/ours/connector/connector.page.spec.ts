// @vitest-environment jsdom
// OURS (2026-12-12): follow the assistant link through the real calendar
// date filters. No running app, calendar writes or external requests.
import { createElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { CalendarWeekProvider, useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { minifyPosts } from '@gitroom/helpers/utils/posts.list.minify';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { ConnectorPage } from './connector.page';
import type { WaitingPost } from './connector.hooks';

const request = vi.fn();
const toast = vi.fn();
const draft: WaitingPost = {
  id: 'post-id',
  group: 'group-id',
  text: 'A private, shortened preview…',
  image: '/sample/photo.jpg',
  publishDate: '2021-06-30T23:30:00.000Z',
  createdAt: '2021-06-29T11:00:00.000Z',
  channel: { id: 'channel-id', name: 'Sample bakery', picture: null, identifier: 'facebook', disabled: false },
};
const future = {
  ...draft,
  id: 'second',
  group: 'second-group',
  text: '',
  publishDate: '2099-01-15T11:00:00.000Z',
  channel: { ...draft.channel, identifier: 'sandbox', disabled: true },
};

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));
vi.mock('./connector.hooks', () => ({
  useConnector: () => ({
    data: { on: true, waiting: [draft, future], waitingTotal: 2, connections: [] as const, installLink: '/example' },
  }),
}));

beforeEach(() => {
  request.mockReset();
  toast.mockReset();
  setUserTimezone('Europe/London');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  setUserTimezone(null);
});

describe('assistant draft review', () => {
  it('labels every preview and offers only calendar navigation and deletion, including on disabled channels', () => {
    render(createElement(ConnectorPage));
    const waiting = screen.getByTestId('connector-waiting');
    expect(waiting.textContent).toMatch(/calendar editor.*every word, all replies, links and media, the destination account/);
    expect(waiting.textContent).toContain('won’t schedule or publish anything');
    const rows = within(waiting).getAllByTestId('connector-waiting-post');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.textContent).toContain('Partial preview');
      expect(within(row).getAllByRole('button').map((button) => button.textContent)).toEqual(['Delete']);
      const link = within(row).getByRole('link', { name: 'Open in calendar' });
      link.addEventListener('click', (event) => event.preventDefault());
      fireEvent.click(link);
    }
    expect(rows[0].textContent).toContain('01/07/2021 at 00:30 (Europe/London)');
    expect(rows[0].textContent).toContain('choose a future time');
    expect(rows[1].textContent).not.toContain('time has passed');
    expect(rows[1].textContent).toContain('This channel is switched off');
    expect(rows[1].textContent).toContain('Test only, never publishes');
    expect(rows[1].textContent).toContain('No text to preview');
    expect(within(rows[1]).getByRole('link').getAttribute('href')).toBe(
      '/launches?display=day&startDate=2099-01-15&endDate=2099-01-15'
    );
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps a pending deletion separate from review and reports a calendar conflict', async () => {
    vi.mocked(deleteDialog).mockResolvedValueOnce(true);
    let finish: (response: Response) => void;
    request.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve; }));
    render(createElement(ConnectorPage));
    const row = within(screen.getAllByTestId('connector-waiting-post')[0]);
    fireEvent.click(row.getByRole('button', { name: 'Delete' }));
    await row.findByRole('status');
    expect(row.queryByRole('link')).toBeNull();
    expect(request).toHaveBeenCalledExactlyOnceWith('/ours/connector/posts/group-id', { method: 'DELETE' });
    finish!(new Response(JSON.stringify({ message: 'This draft changed.' }), { status: 409 }));
    await row.findByRole('link', { name: 'Open in calendar' });
    expect(toast).toHaveBeenCalledExactlyOnceWith('This draft changed.', 'warning');
  });

  it('opens the original local day even after it has passed, passing only the date range and view', async () => {
    const page = render(createElement(ConnectorPage));
    const href = screen.getAllByRole('link', { name: 'Open in calendar' })[0].getAttribute('href')!;
    expect(href).toBe('/launches?display=day&startDate=2021-07-01&endDate=2021-07-01');
    page.unmount();

    window.history.replaceState(null, '', href);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    request.mockImplementation(async (path: string) => {
      const url = new URL(path, window.location.href);
      const start = Date.parse(url.searchParams.get('startDate')!);
      const end = Date.parse(url.searchParams.get('endDate')!);
      const saved = Date.parse(draft.publishDate);
      const posts = start <= saved && saved <= end
        ? [{ id: draft.id, state: 'DRAFT', publishDate: draft.publishDate, group: draft.group }]
        : [];
      return new Response(JSON.stringify(url.pathname === '/posts' ? minifyPosts({ posts }) : []));
    });
    const { result } = renderHook(useCalendar, {
      wrapper: ({ children }: { children: ReactNode }) => createElement(
        SWRConfig, { value: { provider: () => new Map() } },
        createElement(CalendarWeekProvider, { children, integrations: [] })
      ),
    });
    await waitFor(() => expect(result.current.posts[0]?.id).toBe(draft.id));
    const { display, startDate, endDate, posts, postDates } = result.current;
    expect([display, startDate, endDate]).toEqual(['day', '2021-07-01', '2021-07-01']);
    expect(postDates.get(posts[0])?.format('HH:mm')).toBe('00:30');
    for (const [path, options] of request.mock.calls) {
      expect(path).toMatch(/^\/(posts\?|sets$|signatures\/default$)/);
      expect(options).toBeUndefined();
    }
  });
});
