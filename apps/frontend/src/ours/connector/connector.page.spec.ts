// @vitest-environment jsdom
// OURS (2026-12-12): follow the assistant link through the real calendar
// date filters. No running app, calendar writes or external requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { CalendarWeekProvider, useCalendar } from '@gitroom/frontend/components/launches/calendar.context';
import { newDayjs, setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { minifyPosts } from '@gitroom/helpers/utils/posts.list.minify';
import { AddEditModal } from '@gitroom/frontend/components/new-launch/add.edit.modal';
import { ExistingDataContextProvider } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { RepeatComponent } from '@gitroom/frontend/components/launches/repeat.component';
import { reviewListPath, visitCalendar } from './draft.link';
import { CalendarReview, DraftMarker, useReviewedPost } from './calendar.review';
import { ModalManager } from '@gitroom/frontend/components/layout/new-modal';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { UserContext } from '@gitroom/frontend/components/layout/user.context';
import { reviewHandle } from '@gitroom/nestjs-libraries/ours/connector/connector.review';
import { calendarLink, ConnectorPage } from './connector.page';
import type { WaitingPost } from './connector.hooks';

vi.mock('./draft.link', async (original) => ({
  ...await original<typeof import('./draft.link')>(),
  visitCalendar: vi.fn(),
}));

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
  // jsdom has no modal top layer. Browser QA covers focus containment and inertness.
  beforeAll(() => {
    const prototype = HTMLDialogElement.prototype;
    if (typeof prototype.showModal === 'function') return;
    prototype.showModal = function () { this.open = true; };
    prototype.close = function () { this.open = false; };
    return () => {
      Reflect.deleteProperty(prototype, 'showModal');
      Reflect.deleteProperty(prototype, 'close');
    };
  });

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

  // OURS (2026-12-15): the label survives sorting and a sibling disappearing.
  it('distinguishes same-name entries at the same instant and disconnects only the selected ID', async () => {
    const first = overview.connections[0];
    request.mockResolvedValueOnce(Response.json({ ...overview, connections: [
      { ...first, choice: 'read' }, { ...first, id: 'second', choice: 'both', destinationLookups: true },
    ] }));
    render(view());
    const links = await screen.findByTestId('connector-connections');
    expect(links.textContent).toMatch(/Reconnecting may add another connection.*first disconnect unwanted entries.*disconnect them all before reconnecting/);
    expect(links.textContent).toContain('Each team member manages their own connections for each business');
    expect(within(links).getAllByText('Helper')).toHaveLength(2);
    expect(links.textContent).toContain('don’t confirm that an app is connected or working');
    const [read, write] = within(links).getAllByTestId('connector-connection');
    expect(read.textContent).toContain('Read-only');
    expect(read.textContent).not.toContain('save drafts');
    expect(write.textContent).toContain('Read, save drafts and look up destinations');
    expect(write.textContent).toContain('Import media from public links');
    expect(write.textContent).toContain('Permanently delete any assistant’s waiting drafts and their replies');
    const button = within(write).getByRole('button', { name: 'Disconnect Helper, ref second' });
    expect(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent).toContain('save drafts');
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Disconnect this link?' });
    expect(dialog.textContent).toContain(document.getElementById(button.getAttribute('aria-describedby')!)?.textContent);
    expect(dialog.textContent).toContain('Work already started may finish');
    expect(document.activeElement).toBe(within(dialog).getByText('Disconnect this link?'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(request.mock.calls.filter(([, opts]) => opts?.method === 'DELETE')).toEqual([
      ['/ours/connector/connections/second', { method: 'DELETE', body: JSON.stringify({ userId: user.id, orgId: user.orgId }) }],
    ]));
    await waitFor(() => expect(within(screen.getByTestId('connector-connections')).getAllByText('Helper')).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Disconnect Helper, ref app' })).toBeTruthy();
  });

  it('keeps import and deletion separate and expands a shared reference prefix', async () => {
    const app = overview.connections[0];
    const connections = ['draft', 'import', 'remove'].map((choice, i) => ({
      ...app, id: 'abcd1234-00' + i + '-more', choice,
    }));
    request.mockResolvedValueOnce(Response.json({ ...overview, connections }));
    render(view());
    const rows = await screen.findAllByTestId('connector-connection');
    rows.forEach((row, i) => {
      expect(row.textContent).toContain('Ref abcd1234-00' + i);
      expect(row.textContent).toContain('Read and save drafts');
      expect(row.textContent).not.toContain('look up destinations');
      expect(row.textContent).toContain(i === 1 ? 'Import media from public links' : 'No media import');
      expect(row.textContent).toContain(i === 2 ? 'Permanently delete' : 'No draft deletion');
    });
  });

  it('says which connection can schedule, and only where one was allowed to', async () => {
    const connections = [true, undefined].map((schedule, i) => ({ ...overview.connections[0], id: 'app-' + i, choice: 'draft', schedule }));
    request.mockResolvedValueOnce(Response.json({ ...overview, scheduling: true, connections }));
    const page = render(view());
    const [first, second] = await screen.findAllByTestId('connector-connection');
    expect(first.textContent).toContain('Schedule the drafts it saves, without you pressing Schedule');
    expect(second.textContent).not.toContain('Schedule the drafts');
    expect(document.body.textContent).toContain('profile. Only a connection marked “Schedule the drafts it saves” can schedule. None can post at once.');
    expect(document.body.textContent).toContain('You can schedule it there, or in the chat with an app you let schedule. Opening');
    page.unmount();
    request.mockResolvedValueOnce(Response.json({ ...overview, connections: connections.slice(1) }));
    render(view());
    await screen.findByTestId('connector-connection');
    expect(document.body.textContent).toContain('No assistant permission here allows scheduling or publishing.');
    expect(document.body.textContent).toContain('You can schedule it only there. Opening');
  });

  it('keeps the empty state free of app actions', async () => {
    request.mockResolvedValueOnce(reply({ ...overview, connections: [] }));
    render(view());
    const links = await screen.findByTestId('connector-connections');
    expect(links.textContent).toContain('You haven’t connected any apps here yet.');
    expect(within(links).queryByRole('button')).toBeNull();
  });

  it('never guesses from the name or missing, old or unknown metadata', async () => {
    const connections = [undefined, null, 'old'].map((choice, i) => ({
      name: 'Example assistant', id: 'app-' + i, choice, connectedAt: i ? 'invalid' : undefined,
    }));
    request.mockResolvedValueOnce(Response.json({ ...overview, connections }));
    render(view());
    for (const row of await screen.findAllByTestId('connector-connection')) {
      expect(row.textContent).toContain('Permission details unavailable');
      expect(row.textContent).toContain('First connection date unavailable');
      expect(row.textContent).not.toMatch(/read-only|save drafts|invalid date/i);
    }
  });

  it('explains what remains when disconnecting a single app link', async () => {
    render(view());
    const links = await screen.findByTestId('connector-connections');
    expect(links.textContent).toContain('Each team member manages their own connections');
    fireEvent.click(within(links).getByText('Disconnect'));
    expect(screen.getByRole('dialog').textContent).toMatch(/Helper.*Permission details unavailable.*this connection only.*saved drafts and media.*already received/);
    expect(request.mock.calls).toEqual([['/ours/connector']]);
  });

  it.each(['Delete', 'Disconnect'])('returns focus on repeated %s dismissals without a request', async action => {
    render(view());
    const trigger = (await screen.findAllByText(action))[0];
    for (const method of ['escape', 'cancel', 'escape', 'cancel']) {
      fireEvent.click(trigger);
      const dialog = screen.getByRole('dialog');
      expect(dialog.contains(document.activeElement)).toBe(true);
      if (method === 'escape') fireEvent(dialog, new Event('cancel', { cancelable: true }));
      else fireEvent.click(within(dialog).getByText('Cancel'));
      expect(document.activeElement).toBe(trigger);
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(request).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each(['Delete', 'Disconnect'])('drops a pending %s confirmation after a user change', async action => {
    const page = render(view());
    fireEvent.click((await screen.findAllByText(action))[0]);
    const approve = within(screen.getByRole('dialog')).getByText(action === 'Delete' ? 'Delete draft' : action);
    request.mockResolvedValueOnce(reply({ ...overview, userId: 'second', waiting: [], waitingTotal: 0 }));
    page.rerender(view({ ...user, id: 'second' }));
    await screen.findByTestId('connector-waiting-empty');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('connector-heading'));
    fireEvent.click(approve);
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
    expect(toast).not.toHaveBeenCalled();
  });

  it.each(['Delete', 'Disconnect'])('rejects %s after pagehide, even before another read', async action => {
    render(view());
    fireEvent.click((await screen.findAllByText(action))[0]);
    const approve = within(screen.getByRole('dialog')).getByText(action === 'Delete' ? 'Delete draft' : action);
    fireEvent(window, new Event('pagehide'));
    fireEvent.click(approve);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('abandons a confirmation on navigation to a linked draft', async () => {
    render(view());
    fireEvent.click(await screen.findByText('Disconnect'));
    window.history.replaceState(null, '', '/connect-claude#draft=' + draft.handle);
    fireEvent(window, new Event('hashchange'));
    await screen.findByText('Draft from your link');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('connector-heading'));
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
  });

  it('focuses the surviving reload button when the account disappears', async () => {
    const page = render(view());
    fireEvent.click((await screen.findAllByText('Delete'))[0]);
    page.rerender(view({ ...user, orgId: '' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText('Reload the page'));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('drops an open confirmation on refresh and focuses the updated list', async () => {
    render(view());
    fireEvent.click(await screen.findByText('Disconnect'));
    const latest = pending<Response>();
    request.mockReturnValueOnce(latest.promise);
    fireEvent(window, new Event('online'));
    expect(screen.queryByRole('dialog')).toBeNull();
    latest.finish(reply({ ...overview, connections: [] }));
    const panel = await screen.findByTestId('connector-connections');
    expect(document.activeElement).toBe(within(panel).getByText('Connected apps'));
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
  });

  it('distinguishes drafts with the same channel and time in the deletion dialog', async () => {
    const other = { ...future, channel: draft.channel, publishDate: draft.publishDate, text: 'A different post' };
    request.mockResolvedValueOnce(reply({ ...overview, waiting: [draft, other] }));
    render(view());
    const buttons = await screen.findAllByText('Delete');
    fireEvent.click(buttons[1]);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Partial preview');
    expect(dialog.textContent).toContain(other.text);
    expect(dialog.textContent).not.toContain(draft.text);
    expect(dialog.querySelector('img')).toBeNull();
    fireEvent.click(within(dialog).getByText('Cancel'));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('keeps focus in Connected apps after Cancel and a pending deletion (intervening refresh %s)', async intervening => {
    const deletion = pending<Response>();
    render(view());
    const buttons = await screen.findAllByText('Delete');
    request.mockReturnValueOnce(deletion.promise);
    fireEvent.click(buttons[1]);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('No text to preview.');
    fireEvent.click(within(dialog).getByText('Delete draft'));
    if (intervening) {
      const refresh = pending<Response>();
      request.mockReturnValueOnce(refresh.promise);
      fireEvent.click(screen.getByText('Refresh drafts and apps'));
      expect(screen.queryByText('Disconnect')).toBeNull();
      await act(async () => refresh.finish(reply()));
    }
    const disconnect = await screen.findByText('Disconnect');
    fireEvent.click(disconnect);
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Cancel'));
    expect(document.activeElement).toBe(disconnect);
    request.mockResolvedValueOnce(reply({ ...overview, waiting: [draft], waitingTotal: 1 }));
    await act(async () => deletion.finish(Response.json({})));
    const apps = await screen.findByTestId('connector-connections');
    expect(document.activeElement).toBe(within(apps).getByText('Connected apps'));
    expect(request.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1);
  });

  it('confirms once and suppresses a late deletion message after switching business', async () => {
    const page = render(view());
    fireEvent.click((await screen.findAllByText('Delete'))[0]);
    const dialog = screen.getByRole('dialog', { name: 'Delete this draft?' });
    expect(dialog.textContent).toContain('Sample bakery');
    expect(dialog.textContent).toContain('01/07/2021 at 00:30 (Europe/London)');
    expect(dialog.textContent).toContain('draft and any replies');
    expect(dialog.querySelector('img')).toBeNull();
    const deletion = pending<Response>();
    request.mockReturnValueOnce(deletion.promise);
    const approve = within(dialog).getByText('Delete draft');
    act(() => { approve.click(); approve.click(); });
    request.mockResolvedValueOnce(reply({ ...overview, workspace: { id: 'new', name: 'New' } }));
    page.rerender(view({ ...user, orgId: 'new' }));
    await screen.findByText('New');
    await act(async () => deletion.finish(Response.json({})));
    expect(request.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
    expect(screen.getByText('New')).toBeTruthy();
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
    const deletion = pending<Response>();
    render(view());
    const row = within((await screen.findAllByTestId('connector-waiting-post'))[0]);
    request.mockReturnValueOnce(deletion.promise);
    fireEvent.click(row.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Delete draft'));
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
// AddEditModal, repeat control and calendar store for the reset regression.
vi.mock('@gitroom/frontend/components/new-launch/manage.modal', () => ({
  ManageModal: () => {
    const { repeater, setRepeater } = useLaunchStore();
    return createElement(RepeatComponent, { repeat: repeater ?? null, onChange: setRepeater });
  },
}));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, label: string) => label,
}));

describe('linked calendar review', () => {
  const target = { ...draft, calendarMark: 'd'.repeat(64) };
  const other = { ...target, calendarMark: 'f'.repeat(64), id: 'collision', group: 'other', handle: reviewHandle('collision') };
  const listed = { ...overview, waiting: [other, target] };
  const launch = async () => {
    const page = render(view());
    fireEvent.click(await screen.findByText('Open in calendar'));
    return page;
  };
  beforeEach(() => {
    window.history.replaceState(null, '', '/connect-claude#draft=' + target.handle);
    vi.mocked(visitCalendar).mockClear();
    request.mockImplementation(async () => reply(listed));
  });
  it('opens the matched day and exact review marker once after a fresh read', async () => {
    await launch();
    await waitFor(() => expect(visitCalendar).toHaveBeenCalledTimes(1));
    expect(visitCalendar).toHaveBeenCalledWith(
      '/launches?display=day&startDate=2021-07-01&endDate=2021-07-01#review=' + target.calendarMark
    );
    expect(request).toHaveBeenCalledTimes(2);
  });
  it.each([{ calendarMark: 'c'.repeat(64) }, { updatedAt: draft.createdAt }, { group: 'another' },
    { channel: { ...draft.channel, disabled: true } }, { handle: other.handle }])(
    'requires a final matching listed preview after loading %j', async change => {
      request.mockResolvedValueOnce(reply(listed))
        .mockResolvedValueOnce(reply({ ...listed, waiting: [other, { ...target, ...change }] }));
      await launch();
      await waitFor(() => expect(toast).toHaveBeenCalled());
      expect(visitCalendar).not.toHaveBeenCalled();
    }
  );
  it.each(['account', 'business', 'focus', 'pagehide', 'fragment'])(
    'discards a calendar check arriving after a change of %s', async reason => {
      const late = pending<Response>();
      request.mockResolvedValueOnce(reply(listed)).mockReturnValueOnce(late.promise);
      const page = await launch();
      if (reason === 'account') page.rerender(view({ ...user, id: 'other' }));
      else if (reason === 'business') page.rerender(view({ ...user, orgId: 'other' }));
      else if (reason === 'fragment') {
        window.history.replaceState(null, '', '/connect-claude#draft=' + other.handle);
        fireEvent(window, new Event('hashchange'));
      } else fireEvent(window, new Event(reason));
      await act(async () => late.finish(reply(listed)));
      expect(visitCalendar).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
    }
  );
  it('discards an old final read after a newer refresh marks the draft resolved', async () => {
    const late = pending<Response>();
    request.mockResolvedValueOnce(reply(listed)).mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(reply({ ...listed, waiting: [other], waitingTotal: 1 }));
    await launch();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    fireEvent(window, new Event('focus'));
    await screen.findByTestId('connector-missing');
    await act(async () => late.finish(reply(listed)));
    expect(visitCalendar).not.toHaveBeenCalled();
    expect(screen.queryByTestId('connector-open-calendar')).toBeNull();
  });

  it('expires an old click even if later checks still match', async () => {
    const late = pending<Response>();
    request.mockResolvedValueOnce(reply(listed)).mockReturnValueOnce(late.promise);
    await launch();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31000);
    try {
      await act(async () => late.finish(reply(listed)));
      await waitFor(() => expect(toast).toHaveBeenCalled());
      expect(visitCalendar).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('recovers from a failed refresh without loading an editor or an external image', async () => {
    request.mockResolvedValueOnce(reply(listed)).mockResolvedValueOnce(new Response(null, { status: 409 }));
    const page = render(view());
    const button = await screen.findByText('Open in calendar');
    expect(screen.getByText('View day')).toBeTruthy();
    expect(page.container.querySelector('img[src="/sample/photo.jpg"]')).toBeNull();
    fireEvent.click(button);
    fireEvent.click(await screen.findByText('Try again'));
    await screen.findByText('View day');
    expect(request.mock.calls).toEqual(Array(3).fill(['/ours/connector']));
    expect(visitCalendar).not.toHaveBeenCalled();
  });

  it('offers only the day for an unverified link and no substitute for an ambiguous handle', async () => {
    request.mockResolvedValueOnce(reply()).mockResolvedValueOnce(reply({ ...listed, waiting: [target, target] }));
    render(view());
    await screen.findByText('View day');
    expect(screen.queryByText('Open in calendar')).toBeNull();
    fireEvent.click(screen.getByText('Refresh'));
    await screen.findByTestId('connector-missing');
    expect(screen.queryByText('Open in calendar')).toBeNull();
    expect(request.mock.calls).toEqual([['/ours/connector'], ['/ours/connector']]);
  });
});

describe('ordinary calendar handoff', () => {
  it.each([
    ['/connect-claude#draft=' + draft.handle, '?review=1'],
    ['/launches?display=day#review=' + 'a'.repeat(64), '?review=1'],
    ['/launches?display=day', ''],
    ['/automations', ''],
  ])('uses the appropriate channel read at %s', (url, suffix) => {
    window.history.replaceState(null, '', url);
    expect(reviewListPath('/integrations/list')).toBe('/integrations/list' + suffix);
  });

  const mark = 'a'.repeat(64);
  const check = { id: draft.id, group: draft.group, content: 'Full post', channelId: draft.channel.id, publishDate: draft.publishDate };
  const row = { ...check, state: 'DRAFT', creationMethod: 'MCP', integration: { id: check.channelId } };
  const other = { ...row, id: 'other' };
  function Slot() {
    const { posts } = useCalendar();
    const reviewed = useReviewedPost(posts);
    return createElement('div', { 'data-id': reviewed?.id }, reviewed && createElement(DraftMarker));
  }
  const calendar = (account = user) => createElement(
    UserContext.Provider, { value: account as never },
    createElement(CalendarWeekProvider, {
      integrations: [], children: createElement(CalendarReview, { children: createElement(Slot) }),
    })
  );
  const start = (posts: object[], result: () => Promise<Response> = async () => Response.json(check)) => {
    window.history.replaceState(null, '', calendarLink(draft.publishDate) + '#review=' + mark);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    request.mockImplementation(async (path: string) => {
      if (path === '/ours/connector/review') return result();
      if (path.startsWith('/posts?')) return Response.json(minifyPosts({ posts }));
      if (['/sets', '/signatures/default'].includes(path)) return Response.json([]);
      throw new Error('Unexpected request');
    });
    return render(calendar(), {
      wrapper: ({ children }) => createElement(SWRConfig, { value: { provider: () => new Map() } }, children),
    });
  };

  it('focuses only the verified row, makes no edit request and drops the marker with the fragment', async () => {
    start([other, row]);
    const marker = await screen.findByTestId('reviewed-draft');
    expect(document.activeElement).toBe(marker);
    expect(marker.parentElement?.dataset.id).toBe(draft.id);
    expect(request.mock.calls.filter(([path]) => !/^\/(posts\?|sets$|signatures\/default$)/.test(path)))
      .toEqual([['/ours/connector/review', { method: 'POST', body: JSON.stringify({ userId: user.id, orgId: user.orgId, mark }) }]]);
    window.history.replaceState(null, '', calendarLink(draft.publishDate));
    fireEvent(window, new Event('hashchange'));
    expect(screen.queryByTestId('reviewed-draft')).toBeNull();
  });

  it.each([{ state: 'QUEUE' }, { creationMethod: 'WEB' }, { group: 'new' }, { integration: { id: 'another' } },
    { id: 'gone' }, { content: 'changed' }, { publishDate: draft.createdAt }])(
    'does not label a substitute or changed row %j', async change => {
      start([other, { ...row, ...change }]);
      await screen.findByText(/couldn’t match/);
      expect(screen.queryByTestId('reviewed-draft')).toBeNull();
    }
  );

  it('refuses ambiguous calendar entries', async () => {
    start([row, row]);
    await screen.findByText(/couldn’t match/);
    expect(screen.queryByTestId('reviewed-draft')).toBeNull();
  });

  it('removes an existing highlight when the session check fails on return', async () => {
    start([row], vi.fn().mockResolvedValueOnce(Response.json(check))
      .mockResolvedValue(new Response(null, { status: 409 })));
    await screen.findByTestId('reviewed-draft');
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await screen.findByText(/couldn’t match/);
    expect(screen.queryByTestId('reviewed-draft')).toBeNull();
  });

  it('drops a late check after switching business', async () => {
    const late = pending<Response>();
    const page = start([row], vi.fn().mockReturnValueOnce(late.promise)
      .mockResolvedValue(new Response(null, { status: 409 })));
    await waitFor(() => expect(request.mock.calls.some(([path]) => path === '/ours/connector/review')).toBe(true));
    page.rerender(calendar({ ...user, orgId: 'next' }));
    await screen.findByText(/couldn’t match/);
    await act(async () => late.finish(Response.json(check)));
    expect(screen.queryByTestId('reviewed-draft')).toBeNull();
  });
});

it('clears weekly repeat when the ordinary editor unmounts before a new post', async () => {
  const integrations = [draft.channel] as never;
  const editor = () => createElement(AddEditModal, {
    date: newDayjs(draft.publishDate), integrations, allIntegrations: integrations, mutate: vi.fn(), reopenModal: vi.fn(),
  });
  const value = { integration: draft.channel.id, group: draft.group, settings: {},
    posts: [{ ...draft, content: 'Full wording', image: [] as never[] }] };
  const existing = render(createElement(ModalManager, {
    children: createElement(ExistingDataContextProvider, { value, children: editor() }),
  }));
  fireEvent.click(await screen.findByText('Repeat Post Every...'));
  fireEvent.click(screen.getByText('Week'));
  expect(useLaunchStore.getState().repeater).toBe(7);
  existing.unmount();
  expect(useLaunchStore.getState().repeater).toBeUndefined();
  render(createElement(ModalManager, { children: editor() }));
  await screen.findByText('Repeat Post Every...');
  expect(useLaunchStore.getState().repeater).toBeUndefined();
});
