// @vitest-environment jsdom
// OURS (2026-12-12): follow the assistant link through the real calendar
// date filters. No running app, calendar writes or external requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { CalendarWeekProvider, useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { minifyPosts } from '@gitroom/helpers/utils/posts.list.minify';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { ModalManager } from '@gitroom/frontend/components/layout/new-modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { UserContext } from '@gitroom/frontend/components/layout/user.context';
import { reviewHandle } from '@gitroom/nestjs-libraries/ours/connector/connector.review';
import { calendarLink, ConnectorPage } from './connector.page';
import type { WaitingPost } from './connector.hooks';

const request = vi.fn();
const toast = vi.fn();
const draft: WaitingPost = {
  id: 'post-id',
  handle: reviewHandle('post-id'),
  updatedAt: '2021-06-29T11:01:00.000Z',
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
  handle: reviewHandle('second'),
  group: 'second-group',
  text: '',
  publishDate: '2099-01-15T11:00:00.000Z',
  channel: { ...draft.channel, identifier: 'sandbox', disabled: true },
};

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: toast }) }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));

const user = { id: 'owner', orgId: 'bakery' };
const overview = {
  on: true, userId: user.id, workspace: { id: user.orgId, name: 'Sample Bakery Ltd' },
  waiting: [draft, future], waitingTotal: 2, connections: [{ id: 'app', name: 'Helper', connectedAt: draft.createdAt }],
  url: 'https://app.kanosena.com/api/connector',
};
const view = (account = user) => createElement(
  UserContext.Provider, { value: account as never }, createElement(ConnectorPage)
);
const reply = (data = overview) => Response.json(data);
const pending = <T>() => {
  let finish!: (result: T) => void;
  const promise = new Promise<T>(resolve => { finish = resolve; });
  return { promise, finish };
};

beforeEach(() => {
  request.mockReset().mockImplementation(async () => reply());
  vi.mocked(deleteDialog).mockReset();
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
  it('labels every preview and offers only calendar navigation and deletion, including on disabled channels', async () => {
    render(view());
    const waiting = await screen.findByTestId('connector-waiting');
    expect(waiting.textContent).toMatch(/calendar editor.*every word, all replies, links and media, the destination account/);
    expect(waiting.textContent).toContain('won’t schedule or publish anything');
    const rows = within(waiting).getAllByTestId('connector-waiting-post');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.textContent).toContain('Partial preview');
      expect(within(row).getAllByRole('button').map(button => button.textContent)).toEqual(['Open in calendar', 'Delete']);
    }
    expect(rows[0].textContent).toContain('01/07/2021 at 00:30 (Europe/London)');
    expect(rows[0].textContent).toContain('choose a future time');
    expect(rows[1].textContent).not.toContain('time has passed');
    expect(rows[1].textContent).toContain('This channel is switched off');
    expect(rows[1].textContent).toContain('Test only, never publishes');
    expect(rows[1].textContent).toContain('No text to preview');
    expect(calendarLink(future.publishDate)).toBe(
      '/launches?display=day&startDate=2099-01-15&endDate=2099-01-15'
    );
    expect(request).toHaveBeenCalledExactlyOnceWith('/ours/connector');
  });

  it('selects only the exact linked preview among drafts with the same account and time', async () => {
    const other = { ...draft, id: 'other', handle: reviewHandle('other'), text: 'Other draft' };
    request.mockResolvedValueOnce(reply({ ...overview, waiting: [other, draft] }));
    window.history.replaceState(null, '', '/connect-claude#draft=' + draft.handle);
    render(view());
    await screen.findByText(draft.text);
    expect(screen.getByTestId('connector-business').textContent).toContain(overview.workspace.name);
    expect(screen.getAllByTestId('connector-waiting-post')).toHaveLength(1);
    expect(screen.queryByText(other.text)).toBeNull();
    expect(screen.queryByText('Delete')).toBeNull();
    expect(screen.queryByText('Disconnect')).toBeNull();
    expect(screen.getByText('All drafts and apps').getAttribute('href')).toBe('/connect-claude');
    expect(request).toHaveBeenCalledExactlyOnceWith('/ours/connector');
    window.history.replaceState(null, '', '/connect-claude#draft=' + future.handle);
    fireEvent(window, new Event('hashchange'));
    await screen.findByText('No text to preview.');
    expect(screen.queryByText(draft.text)).toBeNull();
    expect(screen.getByText(/channel is switched off/)).toBeTruthy();
  });

  it.each(['not-a-handle', 'a'.repeat(32), draft.handle + '&open=true', ''])(
    'never substitutes a different draft for a missing or invalid reference (%s)', async value => {
      window.history.replaceState(null, '', '/connect-claude#draft=' + value);
      render(view());
      await screen.findByTestId('connector-missing');
      expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
      expect(screen.queryByTestId('connector-delete')).toBeNull();
      expect(screen.queryByText(draft.text)).toBeNull();
      expect(request).toHaveBeenCalledExactlyOnceWith('/ours/connector');
    }
  );

  it.each([{ userId: 'someone-else' }, { workspace: { id: 'other', name: 'Secret' } },
    { workspace: { id: user.orgId, name: ' ' } }, { workspace: undefined }])(
    'hides cached actions on focus, then refuses a mismatched or incomplete response', async change => {
      render(view());
      await screen.findByText(draft.text);
      const next = pending<Response>();
      request.mockReturnValueOnce(next.promise);
      fireEvent(window, new Event('focus'));
      expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
      expect(screen.queryByText('Disconnect')).toBeNull();
      next.finish(Response.json({ ...overview, ...change }));
      await screen.findByTestId('connector-changed');
      expect(screen.queryByText(draft.text)).toBeNull();
      expect(screen.queryByText('Secret')).toBeNull();
    }
  );

  it('waits for both account and business before making a request', () => {
    const page = render(view({ ...user, id: '' }));
    page.rerender(view({ ...user, orgId: '' }));
    expect(screen.getByTestId('connector-changed')).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it('explains the list limit without offering a substitute draft', async () => {
    window.history.replaceState(null, '', '/connect-claude#draft=' + reviewHandle('later'));
    request.mockResolvedValueOnce(reply({ ...overview, waitingTotal: 51 }));
    render(view());
    expect((await screen.findByTestId('connector-missing')).textContent).toContain('Check the calendar');
    expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
  });

  it('never reuses cached A or a late B response when the layout switches A → B → A', async () => {
    const page = render(view());
    await screen.findByText(draft.text);
    const b = pending<Response>();
    const a = pending<Response>();
    request.mockReturnValueOnce(b.promise).mockReturnValueOnce(a.promise);
    page.rerender(view({ ...user, orgId: 'b' }));
    expect(screen.queryByText(draft.text)).toBeNull();
    page.rerender(view());
    expect(screen.queryByText(draft.text)).toBeNull();
    a.finish(reply({ ...overview, waiting: [], waitingTotal: 0 }));
    await screen.findByTestId('connector-waiting-empty');
    await act(async () => b.finish(reply({ ...overview, workspace: { id: 'b', name: 'Late B' } })));
    expect(screen.queryByText('Late B')).toBeNull();
    expect(screen.queryByText(draft.text)).toBeNull();
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('hides a stale draft on failure and ignores an older response after retry', async () => {
    const first = pending<Response>();
    request.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('offline'));
    render(view());
    fireEvent(window, new Event('focus'));
    fireEvent.click(await screen.findByText('Try again'));
    await screen.findByText(draft.text);
    await act(async () => first.finish(reply({ ...overview, waiting: [], waitingTotal: 0 })));
    expect(screen.getByText(draft.text)).toBeTruthy();
    request.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByText('Refresh drafts and apps'));
    await screen.findByTestId('connector-error');
    expect(screen.queryByTestId('connector-delete')).toBeNull();
    expect(screen.queryByText(draft.text)).toBeNull();
  });

  it('ignores a late workspace failure after a successful foreground check', async () => {
    const stale = pending<Response>();
    request.mockReturnValueOnce(stale.promise);
    render(view());
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByText(draft.text);
    await act(async () => stale.finish(reply({ ...overview, userId: 'other' })));
    expect(screen.queryByTestId('connector-changed')).toBeNull();
    expect(screen.getByText(draft.text)).toBeTruthy();
  });

  it.each(['Delete', 'Disconnect'])('drops a pending %s confirmation after a user change', async action => {
    const confirm = pending<boolean>();
    vi.mocked(deleteDialog).mockReturnValueOnce(confirm.promise);
    const page = render(view());
    fireEvent.click((await screen.findAllByText(action))[0]);
    request.mockResolvedValueOnce(reply({ ...overview, userId: 'second', waiting: [], waitingTotal: 0 }));
    page.rerender(view({ ...user, id: 'second' }));
    await screen.findByTestId('connector-waiting-empty');
    await act(async () => confirm.finish(true));
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
    expect(toast).not.toHaveBeenCalled();
  });

  it('rechecks the session before calendar navigation and refuses a changed workspace', async () => {
    render(view());
    const button = (await screen.findAllByText('Open in calendar'))[0];
    request.mockImplementation(async () => reply({ ...overview, workspace: { id: 'b', name: 'B' } }));
    fireEvent.click(button);
    await screen.findByTestId('connector-changed');
    expect(screen.queryByText(draft.text)).toBeNull();
    expect(request.mock.calls.every(([path, options]) => path === '/ours/connector' && !options)).toBe(true);
  });

  it('drops an old calendar click when the draft disappears during a newer refresh', async () => {
    render(view());
    const older = pending<Response>();
    const button = (await screen.findAllByText('Open in calendar'))[0];
    request.mockReturnValueOnce(older.promise).mockResolvedValueOnce(reply({ ...overview, waiting: [], waitingTotal: 0 }));
    fireEvent.click(button);
    fireEvent(window, new Event('focus'));
    await screen.findByTestId('connector-waiting-empty');
    await act(async () => older.finish(reply()));
    expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  it('keeps a pending deletion separate from review and refreshes after a conflict', async () => {
    vi.mocked(deleteDialog).mockResolvedValueOnce(true);
    const deletion = pending<Response>();
    render(view());
    const row = within((await screen.findAllByTestId('connector-waiting-post'))[0]);
    request.mockReturnValueOnce(deletion.promise);
    fireEvent.click(row.getByRole('button', { name: 'Delete' }));
    await row.findByRole('status');
    expect(row.queryByText('Open in calendar')).toBeNull();
    expect(request).toHaveBeenLastCalledWith('/ours/connector/posts/group-id', {
      method: 'DELETE',
      body: JSON.stringify({ userId: user.id, orgId: user.orgId, id: draft.id, updatedAt: draft.updatedAt }),
    });
    request.mockResolvedValueOnce(reply({ ...overview, waiting: [], waitingTotal: 0 }));
    deletion.finish(Response.json({ message: 'This draft changed.' }, { status: 409 }));
    await screen.findByTestId('connector-waiting-empty');
    expect(toast).toHaveBeenCalledExactlyOnceWith('This draft changed.', 'warning');
  });

  it('opens the original local day even after it has passed, passing only the date range and view', async () => {
    const href = calendarLink(draft.publishDate);
    expect(href).toBe('/launches?display=day&startDate=2021-07-01&endDate=2021-07-01');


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

// OURS (2026-12-15): keep the real modal manager, existing-post provider,
// AddEditModal and calendar store. Stop at the inner editor's controls.
vi.mock('@gitroom/frontend/components/new-launch/manage.modal', () => ({
  ManageModal: () => createElement('p', null, 'Editor controls'),
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));

describe('linked calendar editor', () => {
  const target = { ...draft, editorCheck: 'd'.repeat(64) };
  const other = { ...target, id: 'collision', group: 'other', handle: reviewHandle('collision') };
  const listed = { ...overview, waiting: [other, target] };
  const root = {
    ...draft, organizationId: user.orgId, integrationId: draft.channel.id, state: 'DRAFT',
    creationMethod: 'MCP', parentPostId: null as string | null, deletedAt: null as string | null, content: 'Full wording', image: [] as never[],
  };
  const group = { group: draft.group, integration: draft.channel.id, posts: [root], siblings: [] as never[], settings: {} };
  const channel = { ...draft.channel, originalName: draft.channel.name, refreshNeeded: false, inBetweenSteps: false };
  const edit = (data = group) => Response.json({ data, channel });
  const linked = (account = user) => createElement(ModalManager, { children: view(account) });
  const launch = async () => {
    const page = render(linked());
    fireEvent.click(await screen.findByText('Open in calendar'));
    return page;
  };
  beforeEach(() => {
    window.history.replaceState(null, '', '/connect-claude#draft=' + target.handle);
    request.mockImplementation(async path => path === '/ours/connector/editor' ? edit() : reply(listed));
  });
  it('opens only the clicked original with its full wording even with the same channel, preview and minute', async () => {
    const page = render(linked());
    const button = await screen.findByText('Open in calendar');
    expect(request).toHaveBeenCalledExactlyOnceWith('/ours/connector');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('View day')).toBeTruthy();
    fireEvent.click(button);
    await screen.findByText('Editor controls');
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
    const store = useLaunchStore.getState();
    expect(store.selectedIntegrations.map(s => s.integration.id)).toEqual([channel.id]);
    expect(store.internal).toMatchObject([{ integrationValue: [{ id: target.id, content: '<p>Full wording</p>' }] }]);
    expect(store.date.format('YYYY-MM-DD HH:mm')).toBe('2021-07-01 00:30');
    expect(window.location.hash).toBe('#draft=' + target.handle);
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector/editor', {
      method: 'POST', body: JSON.stringify({ userId: user.id, orgId: user.orgId, handle: target.handle,
        updatedAt: target.updatedAt, editorCheck: target.editorCheck }),
    }], ['/ours/connector']]);
    page.rerender(linked({ ...user, orgId: 'other' }));
    await screen.findByTestId('connector-changed');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useLaunchStore.getState().internal).toEqual([]);
  });
  it.each([{ id: other.id }, { state: 'QUEUE' }, { deletedAt: draft.updatedAt }, { parentPostId: 'another' },
    { organizationId: 'other' }, { group: 'other' }, { creationMethod: 'WEB' }, { integrationId: 'other' }])(
    'refuses mismatched editor data %j', async change => {
      request.mockResolvedValueOnce(reply(listed)).mockResolvedValueOnce(edit({
        ...group, posts: [{ ...root, ...change } as typeof root],
      }));
      await launch();
      await waitFor(() => expect(toast).toHaveBeenCalled());
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  );
  it.each([{ editorCheck: 'c'.repeat(64) }, { updatedAt: draft.createdAt }, { group: 'another' },
    { channel: { ...draft.channel, disabled: true } }, { handle: other.handle }])(
    'requires a final matching listed preview after loading %j', async change => {
      request.mockResolvedValueOnce(reply(listed)).mockResolvedValueOnce(edit())
        .mockResolvedValueOnce(reply({ ...listed, waiting: [other, { ...target, ...change }] }));
      await launch();
      await waitFor(() => expect(toast).toHaveBeenCalled());
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  );
  it.each(['account', 'business', 'focus', 'pagehide', 'fragment'])(
    'discards an editor response arriving after a change of %s', async reason => {
      const late = pending<Response>();
      request.mockResolvedValueOnce(reply(listed)).mockReturnValueOnce(late.promise);
      const page = await launch();
      if (reason === 'account') page.rerender(linked({ ...user, id: 'other' }));
      else if (reason === 'business') page.rerender(linked({ ...user, orgId: 'other' }));
      else if (reason === 'fragment') {
        window.history.replaceState(null, '', '/connect-claude#draft=' + other.handle);
        fireEvent(window, new Event('hashchange'));
      } else fireEvent(window, new Event(reason));
      await act(async () => late.finish(edit()));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(toast).not.toHaveBeenCalled();
    }
  );
  it('discards an old final read after a newer refresh marks the draft resolved', async () => {
    const late = pending<Response>();
    request.mockResolvedValueOnce(reply(listed)).mockResolvedValueOnce(edit()).mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(reply({ ...listed, waiting: [other], waitingTotal: 1 }));
    await launch();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    fireEvent(window, new Event('focus'));
    await screen.findByTestId('connector-missing');
    await act(async () => late.finish(reply(listed)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
  });

  it('expires an old click even if later checks still match', async () => {
    const late = pending<Response>();
    request.mockResolvedValueOnce(reply(listed)).mockReturnValueOnce(late.promise);
    await launch();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31000);
    try {
      await act(async () => late.finish(edit()));
      await waitFor(() => expect(toast).toHaveBeenCalled());
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it('keeps the day option after refusing a changed or unavailable editor read', async () => {
    request.mockResolvedValueOnce(reply(listed)).mockResolvedValueOnce(new Response(null, { status: 409 }));
    await launch();
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(screen.getByText('View day')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers only the day for an unverified link and no substitute for an ambiguous handle', async () => {
    request.mockResolvedValueOnce(reply()).mockResolvedValueOnce(reply({ ...listed, waiting: [target, target] }));
    render(linked());
    await screen.findByText('Open in calendar');
    expect(screen.queryByText('View day')).toBeNull();
    fireEvent.click(screen.getByText('Refresh'));
    await screen.findByTestId('connector-missing');
    expect(screen.queryByText('Open in calendar')).toBeNull();
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
  });
});
