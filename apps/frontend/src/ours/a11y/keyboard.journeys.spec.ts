// @vitest-environment jsdom
// OURS (2026-12-21): the journeys QA round 4 could only finish with a mouse
// (R04-001, 002, 004, 005, 006, 008) work from the keyboard, on the real components.
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { keyboardButton } from './keyboard.choice';

const modals = vi.hoisted(() => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({ useModals: () => modals }));
const confirm = vi.hoisted(() => ({ answer: false, asked: 0, args: [] as unknown[] }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: async (...args: unknown[]) => {
    confirm.asked++;
    confirm.args = args;
    return confirm.answer;
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
// the web3 wallets are never offered to our customers and don't load in jsdom
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
// the search modal's editor imports MUI, which Node can't resolve as ESM
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
// Settings: the sections themselves aren't under test, only the tabs that open them
vi.mock('@gitroom/frontend/components/settings/teams.component', () => ({ TeamsComponent: () => 'Teams section' }));
vi.mock('@gitroom/frontend/components/autopost/autopost', () => ({ Autopost: () => 'Auto Post section' }));
vi.mock('@gitroom/frontend/components/settings/global.settings', () => ({ GlobalSettings: () => 'Global section' }));
vi.mock('@gitroom/frontend/components/sets/sets', () => ({ Sets: () => 'Sets section' }));
vi.mock('@gitroom/frontend/components/settings/signatures.component', () => ({ SignaturesComponent: () => 'Signatures section' }));
const fetched = vi.hoisted(() => ({ media: [] as any[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string) => ({
    status: 200,
    json: async () => (path.startsWith('/media') ? { results: fetched.media, pages: 1 } : []),
  }),
}));

import { AddProviderComponent } from '@gitroom/frontend/components/launches/add.provider.component';
import { CalendarContext } from '@gitroom/frontend/components/launches/calendar.context';
import { Filters } from '@gitroom/frontend/components/launches/filters';
import { SelectChannels } from '@gitroom/frontend/components/launches/select.channels';
import { DatePicker } from '@gitroom/frontend/components/launches/helpers/date.picker';
import { RepeatComponent } from '@gitroom/frontend/components/launches/repeat.component';
import { LogoutComponent } from '@gitroom/frontend/components/layout/logout.component';
import { BottomSheet, BottomSheetRow } from '@gitroom/frontend/components/ui/bottom.sheet.component';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { SettingsPopup } from '@gitroom/frontend/components/layout/settings.component';
import { UserContext } from '@gitroom/frontend/components/layout/user.context';
import { MediaBox, MultiMediaComponent } from '@gitroom/frontend/components/media/media.component';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  confirm.asked = 0;
});

describe('icons and sheets', () => {
  it('clicks an SVG icon with Enter, as a mouse would', () => {
    const onClick = vi.fn();
    render(h('svg', { onClick, ...keyboardButton({ label: 'Remove' }) }));
    const icon = screen.getByRole('button', { name: 'Remove' });
    expect(icon.getAttribute('tabindex')).toBe('0');
    fireEvent.keyDown(icon, { key: 'Enter' });
    fireEvent.keyDown(icon, { key: ' ' });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('moves focus into a sheet on a page when it opens and back to its opener when it closes', async () => {
    // the calendar's phone filters: a sheet with no modal around it
    const Page = ({ open }: { open: boolean }) =>
      h('div', null,
        h('button', { type: 'button' }, 'Filters'),
        open && h(BottomSheet, { title: 'Select Channels', onClose: () => {} }, h('button', null, 'Done')));
    const { rerender } = render(h(Page, { open: false }));
    const opener = screen.getByRole('button', { name: 'Filters' });
    act(() => opener.focus());
    rerender(h(Page, { open: true }));
    // the sheet's Close loads its translation first
    expect(document.activeElement).toBe(await screen.findByRole('dialog', { name: 'Select Channels' }));
    // a re-render while it is open keeps focus where it is
    act(() => screen.getByRole('button', { name: 'Done' }).focus());
    rerender(h(Page, { open: true }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }));
    rerender(h(Page, { open: false }));
    expect(document.activeElement).toBe(opener);
  });

  it('keeps Tab inside a sheet on a page, and Escape closes it even with focus outside', async () => {
    const onClose = vi.fn();
    render(h('div', null,
      h('button', { type: 'button' }, 'Calendar behind'),
      h(BottomSheet, { title: 'Select Channels', onClose }, h('button', null, 'Done'))));
    const close = await screen.findByRole('button', { name: 'Close' });
    const done = screen.getByRole('button', { name: 'Done' });
    act(() => done.focus());
    fireEvent.keyDown(done, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(done);
    // from the sheet itself, Shift+Tab goes to its last control, not the page
    const sheet = screen.getByRole('dialog', { name: 'Select Channels' });
    act(() => sheet.focus());
    fireEvent.keyDown(sheet, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(done);
    // focus lost to the page's body still closes the sheet, once
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(done, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('starts Tab in the phone settings sheet and reaches every row and Close (R04-006)', async () => {
    const onClose = vi.fn();
    const tag = vi.fn();
    render(h(BottomSheet, { title: 'Settings', onClose, children: [
      h(BottomSheetRow, { key: 'tag', icon: null, label: 'Add Tag', onClick: tag }),
      h(BottomSheetRow, { key: 'repeat', icon: null, label: 'Repeat Post', onClick: () => {} }),
    ] }));
    const close = await screen.findByRole('button', { name: 'Close' });
    // focus starts on the sheet itself, so the next Tab is its Close
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Settings' }));
    expect(close.tabIndex).toBe(0);
    expect(screen.getByRole('button', { name: 'Add Tag' }).tabIndex).toBe(0);
    expect(screen.getByRole('button', { name: 'Repeat Post' }).tabIndex).toBe(0);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add Tag' }), { key: 'Enter' });
    expect(tag).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(close, { key: ' ' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Add Channel (R04-001)', () => {
  const social = [
    { identifier: 'sandbox', name: 'Sandbox', isExternal: false, isWeb3: false,
      customFields: [{ key: 'name', label: 'Name', validation: '/.+/', type: 'text' as const }] },
    { identifier: 'bluesky', name: 'Bluesky', isExternal: false, isWeb3: false,
      customFields: [{ key: 'identifier', label: 'Handle', validation: '/.+/', type: 'text' as const }] },
  ];

  it('makes every channel tile a named Tab stop that Enter opens', () => {
    render(h(AddProviderComponent, { social, article: [], invite: false, onboarding: true }));
    const sandbox = screen.getByRole('button', { name: 'Sandbox' });
    expect(sandbox.tabIndex).toBe(0);
    expect(screen.getByRole('button', { name: 'Bluesky' }).tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(sandbox, { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
  });

  it('still opens with a click', () => {
    render(h(AddProviderComponent, { social, article: [], invite: false }));
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Sandbox' })); });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
  });
});

const calendar = (overrides: Record<string, unknown> = {}) => ({
  display: 'week',
  listState: 'all',
  listPage: 0,
  listTotalPages: 2,
  startDate: '2026-12-21',
  endDate: '2026-12-27',
  customer: null,
  integrations: [],
  selectedChannels: null,
  setFilters: vi.fn(),
  setListState: vi.fn(),
  setListPage: vi.fn(),
  setSelectedChannels: vi.fn(),
  ...overrides,
}) as any;

describe('calendar controls (R04-005)', () => {
  it('reaches the List filters and pages from the keyboard', () => {
    const value = calendar({ display: 'list' });
    render(h(CalendarContext.Provider, { value, children: h(Filters) }));
    const scheduled = screen.getByRole('button', { name: 'Scheduled' });
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(scheduled.tabIndex).toBe(0);
    fireEvent.keyDown(scheduled, { key: 'Enter' });
    expect(value.setListState).toHaveBeenCalledWith('scheduled');
    expect(screen.getByRole('button', { name: 'Previous page' }).tabIndex).toBe(-1);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Next page' }), { key: ' ' });
    expect(value.setListPage).toHaveBeenCalledWith(1);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Search posts' }), { key: 'Enter' });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
  });

  it('switches the view and moves the week from the keyboard', () => {
    // an earlier week, so Today has somewhere to go back to
    const value = calendar({ startDate: '2026-11-30', endDate: '2026-12-06' });
    render(h(CalendarContext.Provider, { value, children: h(Filters) }));
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Calendar' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(screen.getByRole('button', { name: 'Month' }), { key: 'Enter' });
    expect(value.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ display: 'month' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Next' }), { key: 'Enter' });
    expect(value.setFilters).toHaveBeenLastCalledWith(expect.objectContaining({ display: 'week', startDate: '2026-12-07' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Today' }), { key: ' ' });
    expect(value.setFilters).toHaveBeenCalledTimes(3);
  });

  const channels = [
    { id: 'one', name: 'Corner Café', identifier: 'facebook', picture: '' },
    { id: 'two', name: 'Corner Café Instagram', identifier: 'instagram', picture: '' },
  ];

  it('opens the desktop channel filter and names each channel', () => {
    const value = calendar({ integrations: channels });
    render(h(CalendarContext.Provider, { value, children: h(SelectChannels) }));
    const opener = screen.getByRole('button', { name: 'Select Channels' });
    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    fireEvent.keyDown(screen.getByRole('checkbox', { name: 'Corner Café Instagram' }), { key: ' ' });
    expect(value.setSelectedChannels).toHaveBeenCalledWith(['one']);
  });

  it("ticks the phone sheet's Select all from the keyboard", () => {
    const value = calendar({ integrations: channels, selectedChannels: ['one'] });
    render(h(CalendarContext.Provider, { value, children: h(SelectChannels, { list: true }) }));
    const all = screen.getByRole('checkbox', { name: 'Select all' });
    expect(all.getAttribute('aria-checked')).toBe('false');
    fireEvent.keyDown(all, { key: ' ' });
    expect(value.setSelectedChannels).toHaveBeenCalledWith(null);
  });
});

describe('Create Post date and time (R04-002)', () => {
  // the clock format is read from localStorage, which this Node leaves out of jsdom
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is a Tab stop named with the date, and Enter opens the picker', () => {
    const date = newDayjs('2026-12-22 14:00:00');
    render(h(DatePicker, { date, onChange: vi.fn() }));
    const opener = screen.getByRole('button', { name: /^Date and time: 22\/12\/2026 14:00$/ });
    expect(opener.tabIndex).toBe(0);
    expect(screen.queryByText('Close')).toBeNull();
    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    // the open picker is beside the button, so its own controls stay reachable
    expect(opener.contains(screen.getByText('Close'))).toBe(false);
    expect(opener.contains(screen.getByLabelText('Pick time'))).toBe(false);
    // and a click inside the picker leaves it open
    fireEvent.click(screen.getByLabelText('Pick time'));
    expect(screen.getByText('Close')).toBeTruthy();
  });

  it('uses the phone sheet opener when given one', () => {
    const onOpen = vi.fn();
    render(h(DatePicker, { date: newDayjs('2026-12-22 14:00:00'), onChange: vi.fn(), onOpen }));
    fireEvent.keyDown(screen.getByRole('button', { name: /Date and time/ }), { key: ' ' });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('Repeat Post (R04-006)', () => {
  it('makes each interval in the phone list a pressed button', () => {
    const onChange = vi.fn();
    render(h(RepeatComponent, { repeat: null as any, onChange, list: true }));
    expect(screen.getByRole('button', { name: 'Do Not Repeat' }).getAttribute('aria-pressed')).toBe('true');
    const week = screen.getByRole('button', { name: 'Week' });
    expect(week.tabIndex).toBe(0);
    fireEvent.keyDown(week, { key: ' ' });
    expect(onChange).toHaveBeenCalledWith(7);
  });

  it('opens the desktop menu and picks an interval with the keyboard', () => {
    const onChange = vi.fn();
    render(h(RepeatComponent, { repeat: 7, onChange }));
    act(() => { fireEvent.keyDown(screen.getByRole('button', { name: /Repeat Post Every/ }), { key: 'Enter' }); });
    expect(screen.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    const month = screen.getByRole('button', { name: 'Month' });
    act(() => month.focus());
    act(() => { fireEvent.keyDown(month, { key: 'Enter' }); });
    expect(onChange).toHaveBeenCalledWith(30);
    expect(screen.queryByRole('button', { name: 'Month' })).toBeNull();
    // the picked interval closed the menu: focus is back on its opener
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Repeat Post Every/ }));
  });

  it('gives focus back to the opener after Cancel too', () => {
    render(h(RepeatComponent, { repeat: 7, onChange: vi.fn() }));
    const opener = screen.getByRole('button', { name: /Repeat Post Every/ });
    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    act(() => cancel.focus());
    act(() => { fireEvent.keyDown(cancel, { key: 'Enter' }); });
    expect(screen.queryByRole('button', { name: 'Week' })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('Settings (R04-004)', () => {
  it('reaches Log out from the keyboard and still asks first', async () => {
    render(h(LogoutComponent));
    const logout = screen.getByRole('button', { name: /Sign out of/ });
    expect(logout.tabIndex).toBe(0);
    await act(async () => { fireEvent.keyDown(logout, { key: 'Enter' }); });
    expect(confirm.asked).toBe(1);
    // QA R24-010: not "Yes logout" and "No, cancel!"
    expect(confirm.args).toEqual(['You can sign in again at any time.', 'Sign out', 'Sign out?', 'Stay signed in']);
  });

  // QA R21-006: an owner who logs out lands on sign-in, not sign-up
  it('lands on sign-in after logging out', async () => {
    const location = { href: 'https://app.test/settings' };
    vi.stubGlobal('location', location);
    confirm.answer = true;
    try {
      render(h(LogoutComponent));
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Sign out of/ })); });
      await vi.waitFor(() => expect(location.href).toBe('/auth/login'));
    } finally {
      confirm.answer = false;
      vi.unstubAllGlobals();
    }
  });

  it('names the icon version', () => {
    render(h(LogoutComponent, { isIcon: true }));
    expect(screen.getByRole('button', { name: 'Sign out' }).tabIndex).toBe(0);
  });
});

describe('calendar posts (R04-005)', () => {
  const post = {
    id: 'p1', group: 'g1', content: '<p>Winter menu is out</p>', publishDate: '2026-12-22T14:00:00.000Z',
    state: 'QUEUE', tags: [], creationMethod: 'UNKNOWN', intervalInDays: null, releaseURL: null, releaseId: null,
    integration: { id: 'one', name: 'Corner Café', providerIdentifier: 'facebook', picture: '' },
  } as any;
  const card = (editPost: () => void) =>
    h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost, duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state: 'QUEUE',
      display: 'week', post,
    } as any) });

  it('makes the post a Tab stop, named by its text, that Enter opens in the editor', () => {
    const editPost = vi.fn();
    render(card(editPost));
    const open = screen.getByRole('button', { name: /^Corner Café.*Winter menu is out/ });
    expect(open.tabIndex).toBe(0);
    fireEvent.keyDown(open, { key: 'Enter' });
    expect(editPost).toHaveBeenCalledTimes(1);
  });

  it('keeps the card a drag source and the click that opens it', () => {
    const editPost = vi.fn();
    const { container } = render(card(editPost));
    expect((container.firstChild as HTMLElement).getAttribute('draggable')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /^Corner Café.*Winter menu is out/ }));
    expect(editPost).toHaveBeenCalledTimes(1);
  });

  // QA R08-005: the icons a card shows on hover were out of the Tab order
  const published = (actions: Record<string, () => void>) =>
    h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost: vi.fn(),
      duplicatePost: vi.fn(), deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(),
      integrations: [], state: 'PUBLISHED', display: 'week', ...actions,
      post: { ...post, state: 'PUBLISHED', releaseURL: 'https://example.test/receipt', releaseId: 'r1' },
    } as any) });

  it('reaches the hover actions with Tab, named with the channel and post, before the post itself', () => {
    const actions = { duplicatePost: vi.fn(), openPost: vi.fn(), statistics: vi.fn(), deletePost: vi.fn() };
    vi.spyOn(window, 'open').mockImplementation(() => null);
    const { container } = render(published(actions));
    const body = screen.getByRole('button', { name: /^Corner Café.*Winter menu is out/ });
    const names = ['Open Post', 'Post Statistics', 'Preview Post', 'Duplicate Post', 'Delete Post'];
    const icons = names.map((name) => screen.getByRole('button', { name: `${name}: Corner Café, Winter menu is out` }));
    for (const icon of icons) {
      expect(icon.tabIndex).toBe(0);
      // in the order they are drawn, above the post
      expect(icon.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // out of sight until hover or keyboard focus, but never display:none,
      // so Tab reaches them
      expect(icon.className.split(/\s+/)).not.toContain('hidden');
      expect(icon.className).toContain('sr-only group-hover:not-sr-only group-has-[:focus-visible]:not-sr-only');
    }
    const [open, stats, eye, duplicate, remove] = icons;
    fireEvent.keyDown(duplicate, { key: 'Enter' });
    expect(actions.duplicatePost).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(open, { key: ' ' });
    expect(actions.openPost).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(stats, { key: 'Enter' });
    expect(actions.statistics).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(eye, { key: 'Enter' });
    expect(window.open).toHaveBeenCalledWith('/p/p1?share=true', '_blank');
    fireEvent.keyDown(remove, { key: 'Enter' });
    expect(actions.deletePost).toHaveBeenCalledTimes(1);
    // a mouse click still runs the same action, and the card still drags
    fireEvent.click(duplicate);
    expect(actions.duplicatePost).toHaveBeenCalledTimes(2);
    expect((container.firstChild as HTMLElement).getAttribute('draggable')).toBe('true');
    vi.restoreAllMocks();
  });

  // the copies of one post on several channels share their text, and a
  // media-only post has none: the channel tells their actions apart
  it('names the actions of copies on two channels apart, by the channel as the calendar now calls it', () => {
    render(h('div', null,
      h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
        date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
        deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), state: 'QUEUE', display: 'week',
        // renamed since the post was made
        integrations: [{ id: 'one', name: 'Blue Kiln', identifier: 'facebook', picture: '' }],
        post,
      } as any) }),
      h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
        date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
        deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), state: 'QUEUE', display: 'week',
        integrations: [],
        post: { ...post, id: 'p2', content: '', integration: { ...post.integration, id: 'two', name: 'Corner Café Instagram', providerIdentifier: 'instagram' } },
      } as any) })));
    expect(screen.getByRole('button', { name: 'Delete Post: Blue Kiln, Winter menu is out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete Post: Corner Café Instagram' })).toBeTruthy();
  });

  it('also reaches Copy Debug JSON and the statistics of a post whose link is missing, and hides the tags meanwhile', () => {
    const actions = { copyDebugJson: vi.fn(), missingRelease: vi.fn() };
    render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost: vi.fn(),
      duplicatePost: vi.fn(), deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(),
      integrations: [], state: 'PUBLISHED', display: 'week', ...actions,
      post: { ...post, state: 'PUBLISHED', releaseId: 'missing', tags: [{ tag: { name: 'Menu', color: '#123456' } }] },
    } as any) }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Copy Debug JSON: Corner Café, Winter menu is out' }), { key: 'Enter' });
    expect(actions.copyDebugJson).toHaveBeenCalledTimes(1);
    const stats = screen.getByRole('button', { name: 'Post Statistics: Corner Café, Winter menu is out' });
    fireEvent.keyDown(stats, { key: ' ' });
    expect(actions.missingRelease).toHaveBeenCalledTimes(1);
    // the tag names give way to the actions on keyboard focus, as on hover
    expect(screen.getByText('Menu').className).toContain('group-has-[:focus-visible]:hidden');
  });

  it('draws the focus ring in white, as the header strip it sits on shows its text', () => {
    render(published({}));
    const remove = screen.getByRole('button', { name: 'Delete Post: Corner Café, Winter menu is out' });
    // jsdom has no :focus-visible; pressing a key shows the ring as from the keyboard
    vi.spyOn(remove, 'matches').mockReturnValue(true);
    fireEvent.focus(remove);
    expect(remove.style.getPropertyValue('outline')).toBe('2px solid #fff');
    vi.restoreAllMocks();
  });

  // QA R09-003: the tooltip's icon inside each action was a second, unnamed
  // Tab stop (its focus listeners make an SVG focusable in Chromium), and
  // Enter there did nothing
  it('gives each action one Tab stop, its icon out of the Tab order, and Enter or Space on the icon runs it', () => {
    const actions = { duplicatePost: vi.fn(), openPost: vi.fn(), statistics: vi.fn(), deletePost: vi.fn() };
    vi.spyOn(window, 'open').mockImplementation(() => null);
    render(published(actions));
    const names = ['Open Post', 'Post Statistics', 'Preview Post', 'Duplicate Post', 'Delete Post'];
    for (const name of names) {
      const icon = screen.getByRole('button', { name: `${name}: Corner Café, Winter menu is out` }).querySelector('svg')!;
      expect(icon.getAttribute('tabindex')).toBe('-1');
      // the tooltip still names it on hover
      expect(icon.getAttribute('data-tooltip-content')).toBe(name);
    }
    const iconOf = (name: string) =>
      screen.getByRole('button', { name: `${name}: Corner Café, Winter menu is out` }).querySelector('svg')!;
    fireEvent.keyDown(iconOf('Open Post'), { key: 'Enter' });
    expect(actions.openPost).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(iconOf('Duplicate Post'), { key: ' ' });
    expect(actions.duplicatePost).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(iconOf('Preview Post'), { key: 'Enter' });
    expect(window.open).toHaveBeenCalledWith('/p/p1?share=true', '_blank');
    // a held key runs it once, other keys not at all
    fireEvent.keyDown(iconOf('Delete Post'), { key: 'Enter', repeat: true });
    fireEvent.keyDown(iconOf('Delete Post'), { key: 'a' });
    expect(actions.deletePost).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  // QA R09-002: the actions' excerpt joined "unit 2" and "10 mugs left" across
  // a paragraph break, so Delete read "unit 210 mugs left"
  it('names the actions with the same spaced excerpt as the card', () => {
    render(published({}));
    for (const name of ['Open Post', 'Preview Post', 'Duplicate Post', 'Delete Post']) {
      expect(screen.getByRole('button', { name: `${name}: Corner Café, Winter menu is out` })).toBeTruthy();
    }
    cleanup();
    render(h(DndProvider, { backend: HTML5Backend, children: h(CalendarItem, {
      date: newDayjs('2026-12-22 14:00:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state: 'QUEUE', display: 'week',
      post: { ...post, content: '<p>Collect from unit 2</p><p>10 mugs left</p>' },
    } as any) }));
    for (const name of ['Preview Post', 'Duplicate Post', 'Delete Post']) {
      expect(screen.getByRole('button', { name: `${name}: Corner Café, Collect from unit 2 10 mugs left` })).toBeTruthy();
    }
    // the card's own text reads the same
    expect(screen.getByText('Collect from unit 2 10 mugs left')).toBeTruthy();
  });
});

describe('Settings sections (R04-004)', () => {
  const user = { tier: { current: 'STANDARD', team_members: true, autoPost: true }, role: 'ADMIN' } as any;

  it('makes every section a Tab stop that Space or Enter opens', () => {
    render(h(VariableContextComponent, { isGeneral: true, teamInvites: true } as any, h(UserContext.Provider, { value: user, children: h(SettingsPopup) })));
    const teams = screen.getByRole('button', { name: 'Teams' });
    expect(teams.tabIndex).toBe(0);
    expect(screen.getByRole('button', { name: 'Global Settings' }).getAttribute('aria-pressed')).toBe('true');
    for (const name of ['Auto Post', 'Sets', 'Signatures']) {
      expect(screen.getByRole('button', { name }).tabIndex).toBe(0);
    }
    act(() => { fireEvent.keyDown(teams, { key: 'Enter' }); });
    expect(screen.getByText('Teams section')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Teams' }).getAttribute('aria-pressed')).toBe('true');
    act(() => { fireEvent.keyDown(screen.getByRole('button', { name: 'Auto Post' }), { key: ' ' }); });
    expect(screen.getByText('Auto Post section')).toBeTruthy();
  });
});

describe('media tiles', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reaches a picker tile's delete and enlarge icons after the tile", async () => {
    fetched.media = [{ id: 'm1', name: 'menu.jpg', originalName: 'menu.jpg', path: '/menu.jpg' }];
    render(h(MediaBox, { setMedia: vi.fn(), type: 'image' } as any));
    const tile = await screen.findByRole('checkbox', { name: 'menu.jpg' });
    const remove = screen.getByRole('button', { name: 'Delete' });
    const enlarge = screen.getByRole('button', { name: 'Preview' });
    // the icons sit beside the tile's checkbox, not inside it, and come after it
    expect(tile.contains(remove) || tile.contains(enlarge)).toBe(false);
    expect(tile.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(remove.getAttribute('tabindex')).toBe('0');
    expect(enlarge.tabIndex).toBe(0);
    // shown while the tile has keyboard focus, as they are on hover, but a
    // mouse click (focus without :focus-visible) doesn't leave them showing.
    // See-through rather than display:none, so Shift+Tab reaches them and
    // focus can return to them when Preview or Delete closes.
    for (const icon of [remove.getAttribute('class') || '', enlarge.className]) {
      expect(icon).toContain('group-has-[:focus-visible]:opacity-100');
      expect(icon).toContain('opacity-0 pointer-events-none');
      expect(icon.split(/\s+/)).not.toContain('hidden');
      expect(icon).not.toContain('group-focus-within');
    }
    await act(async () => { fireEvent.keyDown(remove, { key: 'Enter' }); });
    expect(confirm.asked).toBe(1);
    act(() => { fireEvent.keyDown(enlarge, { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
    // the icons' own keys don't pick the tile
    expect(tile.getAttribute('aria-checked')).toBe('false');
    // Space on the tile picks it, through the tile's own click
    act(() => { fireEvent.keyDown(tile, { key: ' ' }); });
    expect(screen.getByRole('checkbox', { name: 'menu.jpg' }).getAttribute('aria-checked')).toBe('true');
  });

  it("removes attached media and opens its settings from the keyboard", () => {
    const onChange = vi.fn();
    render(h(MultiMediaComponent, {
      label: '', description: '', dummy: false, allData: [], text: '', name: 'upload', onChange,
      value: [{ id: 'm1', path: '/menu.jpg' }, { id: 'm2', path: '/door.jpg' }],
    }));
    const settings = screen.getAllByRole('button', { name: 'Media Settings' });
    expect(settings).toHaveLength(2);
    // shown while it has keyboard focus, not left showing after a mouse click
    expect(settings[0].className).toContain('focus-visible:opacity-100');
    expect(settings[0].className).not.toContain('group-focus-within');
    act(() => { fireEvent.keyDown(settings[0], { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
    act(() => { fireEvent.keyDown(screen.getAllByRole('button', { name: 'Remove' })[0], { key: 'Enter' }); });
    expect(onChange).toHaveBeenLastCalledWith({ target: { name: 'upload', value: [expect.objectContaining({ id: 'm2', path: '/door.jpg' })] } });
  });
});
