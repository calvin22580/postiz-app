// @vitest-environment jsdom
// OURS (2026-12-21): accessible names and keyboard access from QA round 5
// (R05-001, 002, 003, 006, 007, 008, 010, 011, 012, 013), on the real components.
// OURS (2026-12-21): and the failed state of a calendar card (R07-002).
import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const modals = vi.hoisted(() => ({ openModal: vi.fn(), closeAll: vi.fn(), closeCurrent: vi.fn() }));
vi.mock('@gitroom/frontend/components/layout/new-modal', () => ({
  useModals: () => modals,
  useDecisionModal: () => ({ open: async () => true }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/frontend/components/launches/web3/web3.list', () => ({ web3List: [] }));
vi.mock('copy-to-clipboard', () => ({ default: vi.fn() }));
vi.mock('@gitroom/frontend/components/launches/search.posts.modal', () => ({ SearchPostsModal: () => null }));
vi.mock('@copilotkit/react-textarea', () => ({ CopilotTextarea: () => null }));
const posted = vi.hoisted(() => ({ bodies: [] as any[] }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => async (path: string, init?: any) => {
    if (init?.body) posted.bodies.push(JSON.parse(init.body));
    return {
      status: 200,
      json: async () =>
        path === '/user/email-notifications'
          ? { sendSuccessEmails: true, sendFailureEmails: false, sendStreakEmails: true, sendInfoEmails: true }
          : [],
    };
  },
}));

import { Input } from '@gitroom/react/form/input';
import { Select } from '@gitroom/react/form/select';
import { Textarea } from '@gitroom/react/form/textarea';
import { fieldErrorProps, fieldLabelProps } from './field.label';
import { useOursPhoneSheetProps } from '@gitroom/frontend/ours/modal/modal.focus';

// a calendar card's own button, named by its text, not one of its hover
// actions, which are named after the same channel and post (R08-005)
const postButton = (name: RegExp) =>
  screen.getByRole('button', { name: (text, el) => name.test(text) && !el.hasAttribute('aria-label') });
import { postExcerpt } from './calendar.card';
import { DatePicker, DatePickerPanel } from '@gitroom/frontend/components/launches/helpers/date.picker';
import { newDayjs, setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import EmailNotificationsComponent from '@gitroom/frontend/components/settings/email-notifications.component';
import { UpDownArrow } from '@gitroom/frontend/components/launches/up.down.arrow';
import { TagsComponentInner } from '@gitroom/frontend/components/launches/tags.component';
import { AddProviderButton, CustomVariables } from '@gitroom/frontend/components/launches/add.provider.component';
import { SelectCurrent } from '@gitroom/frontend/components/new-launch/select.current';
import { Menu } from '@gitroom/frontend/components/launches/menu/menu';
import { CalendarContext } from '@gitroom/frontend/components/launches/calendar.context';
import { MediaSettingsSection } from '@gitroom/frontend/components/new-launch/media.settings.section';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { CalendarItem } from '@gitroom/frontend/components/launches/calendar';
import { OnboardingModal } from '@gitroom/frontend/components/onboarding/onboarding.modal';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  posted.bodies = [];
});

// isUSCitizen reads the clock preference from localStorage
const storage = () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
};

describe('shared form fields (R05-001)', () => {
  it('names an input, a select and a textarea after the label shown above them', () => {
    render(h('div', null,
      h(Input, { label: 'Title', name: 'title', disableForm: true }),
      h(Select, { label: 'Role', name: 'role', disableForm: true }, h('option', { value: '' }, 'Select Role')),
      h(Textarea, { label: 'Notes', name: 'notes', disableForm: true })));
    expect(screen.getByRole('textbox', { name: 'Title' }).tagName).toBe('INPUT');
    expect(screen.getByRole('combobox', { name: 'Role' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Notes' }).tagName).toBe('TEXTAREA');
  });

  it('keeps the name after the owner has typed, and a placeholder stays a placeholder', () => {
    render(h(Input, { label: 'Email', name: 'email', placeholder: 'Enter email', disableForm: true }));
    const field = screen.getByRole('textbox', { name: 'Email' }) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'owner@example.com' } });
    expect(screen.getByRole('textbox', { name: 'Email' })).toBe(field);
  });

  it("leaves a field with no label, or with the screen's own name, as it was", () => {
    render(h('div', null,
      h(Input, { label: '', name: 'bare', disableForm: true }),
      h(Select, { label: 'Hidden', 'aria-label': 'Timezone', name: 'tz', disableForm: true })));
    const bare = screen.getByRole('textbox');
    expect(bare.hasAttribute('aria-labelledby')).toBe(false);
    const select = screen.getByRole('combobox', { name: 'Timezone' });
    expect(select.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('gives the label an id only when it names something', () => {
    expect(fieldLabelProps('x', 'Title')).toEqual({ label: { id: 'x' }, field: { 'aria-labelledby': 'x' } });
    expect(fieldLabelProps('x', '  ')).toEqual({ label: {}, field: {} });
    expect(fieldLabelProps('x', 'Title', { 'aria-labelledby': 'y' })).toEqual({ label: {}, field: {} });
  });

  // QA R22-001
  it('marks a field invalid and described by its error only while one shows', () => {
    expect(fieldErrorProps('e', 'Required')).toEqual({ message: { id: 'e', 'aria-live': 'polite' }, field: { 'aria-invalid': true, 'aria-describedby': 'e' } });
    expect(fieldErrorProps('e', undefined)).toEqual({ message: { id: 'e', 'aria-live': 'polite' }, field: {} });
    expect(fieldErrorProps('e', ' ').field).toEqual({});
  });

  it('names the Sandbox channel name field, shown beside its hint', () => {
    render(h(CustomVariables, {
      identifier: 'sandbox',
      gotoUrl: vi.fn(),
      variables: [{ key: 'name', label: 'Sandbox channel name', defaultValue: 'Test channel', validation: '/^.{1,60}$/', type: 'text', hint: 'Only used for testing.' }],
    }));
    const field = screen.getByRole('textbox', { name: 'Sandbox channel name' }) as HTMLInputElement;
    expect(field.value).toBe('Test channel');
  });
});

describe('date and time (R05-002, R05-007)', () => {
  beforeEach(storage);
  afterEach(() => vi.unstubAllGlobals());

  it('names the month arrows and the hour and minute fields of the desktop picker', () => {
    render(h(DatePicker, { date: newDayjs('2026-12-22 14:00:00'), onChange: vi.fn() }));
    act(() => { fireEvent.keyDown(screen.getByRole('button', { name: /Date and time/ }), { key: 'Enter' }); });
    const picker = screen.getByRole('dialog', { name: 'Date and time' });
    expect(within(picker).getByRole('button', { name: 'Previous month' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: 'Next month' })).toBeTruthy();
    expect(within(picker).getByRole('textbox', { name: 'Hour' })).toBeTruthy();
    expect(within(picker).getByRole('textbox', { name: 'Minutes' })).toBeTruthy();
  });

  it('closes only the picker on Escape and on Close, and gives focus back to the date', async () => {
    render(h(DatePicker, { date: newDayjs('2026-12-22 14:00:00'), onChange: vi.fn() }));
    const opener = screen.getByRole('button', { name: /Date and time/ });
    opener.focus();
    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    const picker = screen.getByRole('dialog', { name: 'Date and time' });
    expect(picker.contains(document.activeElement)).toBe(true);

    // Escape from the month arrow, as in the report
    const arrow = within(picker).getByRole('button', { name: 'Next month' });
    arrow.focus();
    act(() => { fireEvent.keyDown(arrow, { key: 'Escape' }); });
    expect(screen.queryByRole('dialog', { name: 'Date and time' })).toBeNull();
    expect(document.activeElement).toBe(opener);

    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    const close = within(screen.getByRole('dialog', { name: 'Date and time' })).getByText('Close');
    close.focus();
    act(() => { fireEvent.click(close); });
    expect(screen.queryByRole('dialog', { name: 'Date and time' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("makes the phone sheet's month arrows Tab stops and names its time fields", () => {
    const onChange = vi.fn();
    render(h(DatePickerPanel, { date: newDayjs('2026-12-22 02:00:00'), onChange, sheet: true }));
    const next = screen.getByRole('button', { name: 'Next month' });
    expect(next.tabIndex).toBe(0);
    expect(screen.getByText('December, 2026')).toBeTruthy();
    act(() => { fireEvent.keyDown(next, { key: 'Enter' }); });
    expect(screen.getByText('January, 2027')).toBeTruthy();
    act(() => { fireEvent.keyDown(screen.getByRole('button', { name: 'Previous month' }), { key: ' ' }); });
    expect(screen.getByText('December, 2026')).toBeTruthy();

    const hour = screen.getByRole('textbox', { name: 'Hour' });
    expect(screen.getByRole('textbox', { name: 'Minutes' })).toBeTruthy();
    fireEvent.focus(hour);
    fireEvent.change(hour, { target: { value: '16' } });
    // still named Hour, not after its old placeholder
    expect(screen.getByRole('textbox', { name: 'Hour' })).toBe(hour);
    fireEvent.blur(hour);
    expect(onChange.mock.calls[0][0].format('HH:mm')).toBe('16:00');
  });
});

describe('phone sheets (R05-005, R05-008, R05-009)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a named, focus-keeping dialog only while open on a phone, following the screen size', () => {
    const close = vi.fn();
    // a screen that can cross the breakpoint, like a tablet being rotated
    let phone = true;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() { return query === '(max-width: 1025px)' && phone; },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }));
    const resize = (to: boolean) => act(() => { phone = to; listeners.forEach((fn) => fn()); });
    const { result, rerender } = renderHook(
      ({ open }) => useOursPhoneSheetProps(open, 'Menu', close),
      { initialProps: { open: false } }
    );
    expect(result.current).toEqual({});
    rerender({ open: true });
    expect(result.current).toMatchObject({ role: 'dialog', 'aria-modal': true, 'aria-label': 'Menu', tabIndex: -1 });
    resize(false);
    expect(result.current).toEqual({});
    resize(true);
    expect(result.current).toMatchObject({ role: 'dialog', 'aria-modal': true });
  });

  it('moves focus into an open phone menu, keeps Tab in it and closes on Escape', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const Page = ({ open, onClose }: { open: boolean; onClose: () => void }) =>
      h('div', null,
        h('button', { id: 'opener' }, 'Open menu'),
        h('div', { id: 'drawer', ...useOursPhoneSheetProps(open, 'Menu', onClose) },
          h('a', { href: '/launches' }, 'Calendar'),
          h('a', { href: '/settings' }, 'Settings')),
        h('button', null, 'Create Post'));
    const onClose = vi.fn();
    const opener = () => document.getElementById('opener')!;
    const { rerender } = render(h(Page, { open: false, onClose }));
    opener().focus();
    rerender(h(Page, { open: true, onClose }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    expect(document.activeElement).toBe(menu);
    const settings = screen.getByRole('link', { name: 'Settings' });
    settings.focus();
    fireEvent.keyDown(settings, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Calendar' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(h(Page, { open: false, onClose }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // the drawer stays in the page, hidden: focus goes back once React is done
    await waitFor(() => expect(document.activeElement).toBe(opener()));
  });
});

describe('Global Settings switches (R05-003)', () => {
  it('names each email switch after its row, with its state', async () => {
    render(h(EmailNotificationsComponent));
    const success = await screen.findByRole('switch', { name: 'Success Emails' });
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Failure Emails' }).getAttribute('aria-checked')).toBe('false'));
    expect(success.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'Streak Reminder Emails' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Channel Status Emails' })).toBeTruthy();
    await act(async () => { fireEvent.keyDown(screen.getByRole('switch', { name: 'Failure Emails' }), { key: ' ' }); });
    expect(posted.bodies.at(-1)).toMatchObject({ sendFailureEmails: true });
  });
});

describe('icon buttons (R05-008, R05-011)', () => {
  it('names the invite button next to Add Channel', () => {
    render(h(AddProviderButton, {}));
    expect(screen.getByRole('button', { name: 'Send Invite Link to a customer to add channel' })).toBeTruthy();
  });

  it('names the reorder arrows and takes an arrow that cannot move out of the Tab order', () => {
    const onChange = vi.fn();
    render(h(UpDownArrow, { isUp: false, isDown: true, onChange }));
    const up = screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement;
    const down = screen.getByRole('button', { name: 'Move down' }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
    expect(down.disabled).toBe(false);
    expect(down.className).toContain('focus-visible:ring-2');
    fireEvent.click(down);
    expect(onChange).toHaveBeenCalledWith('down');
  });
});

describe('tags in the composer (R05-012)', () => {
  const tags = { tags: [{ id: 't1', name: 'Offers', color: '#942828' }] };
  const props = (list: boolean) => ({
    name: 'tags', initial: [], onChange: vi.fn(), mutate: vi.fn(async () => tags), allTags: tags, list,
  });

  it('opens the tag menu and reaches each tag and Add New Tag from the keyboard', () => {
    const p = props(false);
    render(h(TagsComponentInner, p as any));
    const opener = screen.getByRole('button', { name: 'Add New Tag' });
    expect(opener.tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(opener, { key: 'Enter' }); });
    const offers = screen.getByRole('checkbox', { name: 'Offers' });
    expect(offers.getAttribute('aria-checked')).toBe('false');
    const edit = screen.getByRole('button', { name: 'Edit Tag Offers' });
    const remove = screen.getByRole('button', { name: 'Delete Offers' });
    // the tick is the checkbox, beside Edit Tag and Delete rather than around
    // them (a checkbox's children are presentational to screen readers)
    expect(offers.contains(edit) || offers.contains(remove)).toBe(false);
    expect(edit.tabIndex).toBe(0);
    expect(remove.tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(offers, { key: ' ' }); });
    expect(p.onChange).toHaveBeenCalled();
    const add = screen.getAllByRole('button', { name: 'Add New Tag' }).find((el) => el !== opener)!;
    act(() => { fireEvent.keyDown(add, { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledWith(expect.objectContaining({ title: 'Add New Tag' }));
  });

  it('reaches Add New Tag in the phone sheet', () => {
    render(h(TagsComponentInner, props(true) as any));
    expect(screen.getByRole('checkbox', { name: 'Offers' }).tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(screen.getByRole('button', { name: 'Add New Tag' }), { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledTimes(1);
  });
});

describe("a post's channel versions and media (R05-006, R05-010)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const kiteA = { id: 'a', name: 'Kite A', identifier: 'sandbox', picture: '' };
  const kiteB = { id: 'b', name: 'Kite B', identifier: 'sandbox', picture: '' };
  beforeEach(() => {
    // the version strip watches its own width
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    useLaunchStore.setState({
      selectedIntegrations: [{ integration: kiteA }, { integration: kiteB }] as any,
      current: 'global',
      locked: false,
      internal: [],
      global: [{ id: 'v1', content: '', media: [{ id: 'm1', path: 'https://cdn.example.com/uploads/shop-front.png' }] }] as any,
    });
  });

  it("makes each version a pressed button named after its channel that Enter switches to", () => {
    render(h(SelectCurrent));
    const all = screen.getByRole('button', { name: 'All channels' });
    expect(all.getAttribute('aria-pressed')).toBe('true');
    const b = screen.getByRole('button', { name: 'Kite B' });
    expect(b.tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(b, { key: 'Enter' }); });
    expect(useLaunchStore.getState().current).toBe('b');
    expect(screen.getByRole('button', { name: 'Kite B' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('skips the versions while the editor is locked', () => {
    useLaunchStore.setState({ locked: true });
    render(h(SelectCurrent));
    const a = screen.getByRole('button', { name: 'Kite A' });
    expect(a.tabIndex).toBe(-1);
    expect(a.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens the alt text settings of a photo from the keyboard', () => {
    render(h(MediaSettingsSection));
    const tile = screen.getByRole('button', { name: 'Media Settings: shop-front.png' });
    expect(tile.tabIndex).toBe(0);
    act(() => { fireEvent.keyDown(tile, { key: 'Enter' }); });
    expect(modals.openModal).toHaveBeenCalledWith(expect.objectContaining({ title: 'Media Settings' }));
  });
});

describe('List cards (R05-013)', () => {
  beforeEach(storage);
  afterEach(() => vi.unstubAllGlobals());
  it('names each copy of a post with its channel', () => {
    const post = (id: string, name: string) => ({
      id, group: 'g1', content: '<p>Trial pair 1</p>', publishDate: '2026-12-22T02:00:00.000Z',
      state: 'QUEUE', tags: [], creationMethod: 'UNKNOWN', intervalInDays: null, releaseURL: null, releaseId: null,
      integration: { id, name, providerIdentifier: 'sandbox', picture: '' },
    }) as any;
    const card = (p: any) => h(CalendarItem, {
      date: newDayjs('2026-12-22 02:00:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
      deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state: 'QUEUE',
      display: 'day', showTime: true, post: p,
    } as any);
    render(h(DndProvider, { backend: HTML5Backend, children: h('div', null, card(post('a', 'Kite A')), card(post('b', 'Kite B'))) }));
    expect(postButton(/Kite A.*Trial pair 1/)).toBeTruthy();
    expect(postButton(/Kite B.*Trial pair 1/)).toBeTruthy();
  });
});

describe('calendar cards after a rename, and on the phone Month view (R06-002, R06-001)', () => {
  beforeEach(() => {
    storage();
    // the owner's own time zone, not the machine's: Kathmandu is UTC+5:45
    setUserTimezone('Asia/Kathmandu');
  });
  afterEach(() => {
    setUserTimezone(null);
    vi.unstubAllGlobals();
  });
  // the post keeps the name the channel had when it was connected; the
  // channel list has the owner's current name for it
  const post = (id: string, content: string, publishDate: string) => ({
    id, group: id, content, publishDate, state: 'QUEUE', tags: [], creationMethod: 'UNKNOWN',
    intervalInDays: null, releaseURL: null, releaseId: null,
    integration: { id: 'kite', name: 'Sandbox · Plum A', providerIdentifier: 'sandbox', picture: '' },
  }) as any;
  const channels = [{ id: 'kite', name: 'Blue Kiln', identifier: 'sandbox', picture: '', time: [] }] as any;
  const card = (p: any, display: string, date: string, integrations = channels) => h(CalendarItem, {
    date: newDayjs(date), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
    deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations, state: p.state,
    display, showTime: display === 'day', post: p,
  } as any);
  const renderCards = (...cards: any[]) =>
    render(h(DndProvider, { backend: HTML5Backend, children: h('div', null, ...cards) }));

  it.each(['day', 'week', 'month'])('names the %s card after the channel as it is called now', (display) => {
    renderCards(card(post('p1', '<p>Name check</p>', '2026-12-22T11:40:00.000Z'), display, '2026-12-22 11:40:00'));
    const button = postButton(/Blue Kiln/);
    expect(button.textContent).not.toContain('Plum A');
    expect(screen.getByRole('img', { name: 'Blue Kiln' })).toBeTruthy();
  });

  it('keeps the stored name when the channel is not in the list', () => {
    renderCards(card(post('p1', '<p>Name check</p>', '2026-12-22T11:40:00.000Z'), 'day', '2026-12-22 11:40:00', []));
    expect(screen.getByRole('img', { name: 'Sandbox · Plum A' })).toBeTruthy();
  });

  it('gives two Month posts on one channel an excerpt, day and time each', () => {
    renderCards(
      card(post('p1', '<p>Blue 🌊 مرحبا</p>', '2026-12-22T02:00:00.000Z'), 'month', '2026-12-22 00:00:00'),
      card({ ...post('p2', '<p>Nepal midnight 🌑 and a much longer caption that goes on</p>', '2026-12-23T18:25:00.000Z'), state: 'DRAFT' }, 'month', '2026-12-24 00:00:00'));
    const names = screen.getAllByTestId('phone-month-post-name').map((el) => el.textContent);
    expect(names).toEqual([
      'Blue 🌊 مرحبا, Tuesday 22 December, 07:45',
      'Draft: Nepal midnight 🌑 and a much longer…, Thursday 24 December, 00:10',
    ]);
    // read on phones only, where the card's text is hidden
    expect(screen.getAllByTestId('phone-month-post-name')[0].className).toBe('sr-only hidden mobile:block');
    expect(screen.getByRole('button', { name: /Blue Kiln.*Blue 🌊 مرحبا, Tuesday 22 December, 07:45/ })).toBeTruthy();
  });

  it('counts characters as people see them, so an accent or a whole emoji is never cut', () => {
    // 40 letters, the last with a combining accent: nothing to cut
    const accented = 'a'.repeat(39) + 'e\u0301';
    expect(postExcerpt(accented)).toBe(accented);
    // a family emoji is one character of seven code points: kept whole
    const family = 'b'.repeat(38) + ' \u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(postExcerpt(family)).toBe(family);
    // over the limit, the cut never lands inside a flag
    const flags = '\u{1F1EC}\u{1F1E7}'.repeat(41);
    expect(postExcerpt(flags)).toBe('\u{1F1EC}\u{1F1E7}'.repeat(40) + '…');
  });

  it('adds nothing outside the Month view, which reads the card\'s own text', () => {
    renderCards(card(post('p1', '<p>Name check</p>', '2026-12-22T11:40:00.000Z'), 'week', '2026-12-22 11:00:00'));
    expect(screen.queryByTestId('phone-month-post-name')).toBeNull();
  });

  it('uses the 12-hour clock for an owner who chose it', () => {
    localStorage.setItem('isUS', 'US');
    setUserTimezone('Europe/London');
    renderCards(card(post('p1', '<p>Name check</p>', '2026-12-22T19:05:00.000Z'), 'month', '2026-12-22 00:00:00'));
    expect(screen.getByTestId('phone-month-post-name').textContent).toBe('Name check, Tuesday 22 December, 07:05 PM'); // the UK date order on either clock (R28-001)
  });
});

describe('failed posts say so, with the reason (R07-002)', () => {
  beforeEach(storage);
  afterEach(() => vi.unstubAllGlobals());
  const reason = "We couldn't post to Sandbox because your Blue Loom channel is disabled.";
  const post = (state: string, error: string | null) => ({
    id: 'p1', group: 'p1', content: '<p>Loom test retry</p>', publishDate: '2026-12-22T16:07:00.000Z',
    state, error, tags: [], creationMethod: 'UNKNOWN', intervalInDays: null, releaseURL: null, releaseId: null,
    integration: { id: 'loom', name: 'Blue Loom', providerIdentifier: 'sandbox', picture: '' },
  }) as any;
  const card = (p: any, display = 'day') => h(CalendarItem, {
    date: newDayjs('2026-12-22 16:07:00'), isBeforeNow: false, editPost: vi.fn(), duplicatePost: vi.fn(),
    deletePost: vi.fn(), statistics: vi.fn(), openPost: vi.fn(), integrations: [], state: p.state,
    display, showTime: display === 'day', post: p,
  } as any);
  const renderCard = (c: any) => render(h(DndProvider, { backend: HTML5Backend, children: c }));

  it.each(['day', 'week', 'month'])("starts the %s card's name with Failed and the hover's reason", (display) => {
    renderCard(card(post('ERROR', reason), display));
    const button = postButton(/Blue Loom/);
    // what a screen reader says (the computed name), not only the page's text
    expect(screen.getByRole('button', { name: (name) => name.startsWith(`Failed: ${reason} `) })).toBe(button);
    expect(button.textContent!.startsWith(`Failed: ${reason} `)).toBe(true);
    // the same text as the "!" badge's hover
    expect(document.querySelector('[data-tooltip-content]')!.getAttribute('data-tooltip-content')).toBe(reason);
  });

  it('says it failed when there is no curated reason, ending the sentence once', () => {
    renderCard(card(post('ERROR', null)));
    expect(screen.getByRole('button', { name: /^Failed: An error occurred while publishing this post\. .*Blue Loom/ })).toBeTruthy();
    expect(screen.getByTestId('failed-post-name').textContent).toBe('Failed: An error occurred while publishing this post. ');
    cleanup();
    renderCard(card(post('ERROR', 'Text is too long')));
    expect(screen.getByRole('button', { name: /^Failed: Text is too long\. .*Blue Loom/ })).toBeTruthy();
    expect(screen.getByTestId('failed-post-name').textContent).toBe('Failed: Text is too long. ');
  });

  it('adds nothing to a post that has not failed', () => {
    renderCard(card(post('QUEUE', null)));
    expect(screen.queryByTestId('failed-post-name')).toBeNull();
    expect(postButton(/Blue Loom/).textContent).not.toContain('Failed');
  });
});

describe('the first Connect Channels dialog (R05-011)', () => {
  it('names its close button and gives it a visible keyboard focus', async () => {
    render(h(OnboardingModal, { onClose: vi.fn() }));
    const close = screen.getAllByRole('button')[0];
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(close.className).toContain('focus-visible:ring-2');
  });
});

describe("a channel's actions menu (R05 review)", () => {
  const integrations = [
    { id: 'i1', name: 'Kite A', identifier: 'x', picture: '', disabled: false },
    { id: 'i2', name: 'Kite B', identifier: 'x', picture: '', disabled: false },
  ];
  const menu = (id: string) => h(Menu, {
    id, canEnable: false, canDisable: true, canChangeProfilePicture: false, canChangeNickName: false,
    refreshChannel: () => () => {}, mutate: vi.fn(), onChange: vi.fn(),
  } as any);

  it("names each channel's three dots after the channel", () => {
    render(h(CalendarContext.Provider, { value: { integrations, reloadCalendarView: vi.fn() } as any,
      children: h('div', null, menu('i1'), menu('i2')) }));
    expect(screen.getByRole('button', { name: 'Channel actions: Kite A' }).tabIndex).toBe(0);
    expect(screen.getByRole('button', { name: 'Channel actions: Kite B' })).toBeTruthy();
  });

  it('tells apart the actions of two channels renamed to the same name (R08-003)', () => {
    const same = [
      { id: 'i2', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false },
      { id: 'i1', name: 'Fog Blue', identifier: 'sandbox', display: 'sandbox', picture: '', disabled: false },
    ];
    render(h(CalendarContext.Provider, { value: { integrations: same, reloadCalendarView: vi.fn() } as any,
      children: h('div', null, menu('i1'), menu('i2')) }));
    expect(screen.getAllByRole('button', { name: /^Channel actions/ }).map((b) => b.getAttribute('aria-label')))
      .toEqual(['Channel actions: Fog Blue', 'Channel actions: Fog Blue (2)']);
  });

  it('closes the open menu on Escape before the sheet around it, with focus back on the dots', () => {
    const sheetEscape = vi.fn();
    render(h(CalendarContext.Provider, { value: { integrations, reloadCalendarView: vi.fn() } as any,
      children: h('div', { onKeyDown: (e: any) => e.key === 'Escape' && sheetEscape() }, menu('i1')) }));
    const dots = screen.getByRole('button', { name: 'Channel actions: Kite A' });
    act(() => { fireEvent.keyDown(dots, { key: 'Enter' }); });
    const items = screen.getAllByRole('button').filter((el) => el !== dots);
    expect(items.length).toBeGreaterThan(0);
    items[0].focus();
    act(() => { fireEvent.keyDown(items[0], { key: 'Escape' }); });
    expect(screen.getAllByRole('button')).toEqual([dots]);
    expect(document.activeElement).toBe(dots);
    expect(sheetEscape).not.toHaveBeenCalled();
    // with the menu closed, Escape is the sheet's again
    fireEvent.keyDown(dots, { key: 'Escape' });
    expect(sheetEscape).toHaveBeenCalledTimes(1);
  });

  it('gives focus back to the dots when an action chosen from the keyboard closes the menu', async () => {
    render(h(CalendarContext.Provider, { value: { integrations, reloadCalendarView: vi.fn() } as any,
      children: menu('i1') }));
    const dots = screen.getByRole('button', { name: 'Channel actions: Kite A' });
    act(() => { fireEvent.keyDown(dots, { key: 'Enter' }); });
    const copyId = screen.getByRole('button', { name: /Copy Channel ID/ });
    act(() => copyId.focus());
    await act(async () => { fireEvent.keyDown(copyId, { key: 'Enter' }); });
    expect(screen.queryByRole('button', { name: /Copy Channel ID/ })).toBeNull();
    expect(document.activeElement).toBe(dots);
  });
});
