// @vitest-environment jsdom
// OURS (2026-12-21): QA round 5 inside upstream's real ModalManager: the
// dialog's close button is named (R05-011), the desktop date picker is the top
// layer while open (R05-007), and the phone channel settings panel is a sheet
// only on phones (R05-009).
import { createElement as h, ReactNode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { DatePicker } from '@gitroom/frontend/components/launches/helpers/date.picker';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { tabbable, useOursPhoneSheetProps } from '@gitroom/frontend/ours/modal/modal.focus';

let modals: ReturnType<typeof useModals>;
const Grab = () => {
  modals = useModals();
  return h('button', { id: 'create' }, 'Create Post');
};
const active = () => document.activeElement as HTMLElement;
const escape = () => fireEvent.keyDown(active(), { key: 'Escape', code: 'Escape' });
// the focus guard and the sheet watcher run after the current event
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));
const open = (children: ReactNode, extra: object = {}) =>
  act(() => modals.openModal({ id: 'editor', title: 'Create Post', children, askClose: true, ...extra }));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  render(h(ModalManager, null, h('div', { className: 'blurMe' }, h(Grab))));
});
afterEach(() => {
  act(() => modals?.closeAll());
  cleanup();
  vi.unstubAllGlobals();
});

describe('dialogs (R05-011)', () => {
  it("names the dialog's close button", async () => {
    await open(h('p', null, 'Add Channel'), { askClose: false });
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('draws a ring round the close button when the keyboard reaches it (R06 retest)', async () => {
    await open(h('p', null, 'Add Channel'), { askClose: false });
    // global.scss removes every outline, a ring is a box shadow
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('focus-visible:ring-2');
  });

  it('names each dialog after its visible title, also when one is stacked on another', async () => {
    await open(h('p', null, 'Kite A'), { askClose: false, title: 'Rename channel' });
    expect(screen.getByRole('dialog', { name: 'Rename channel' })).toBeTruthy();
    await act(() => modals.openModal({ id: 'confirm', title: 'Are you sure?', children: h('p', null, 'Rename it?') }));
    expect(screen.getByRole('dialog', { name: 'Are you sure?' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Rename channel', hidden: true })).toBeTruthy();
    // the name is the visible title itself, not a copy of it
    const title = document.getElementById(screen.getByRole('dialog', { name: 'Are you sure?' }).getAttribute('aria-labelledby')!)!;
    expect(title.textContent).toBe('Are you sure?');
  });

  it('names a dialog without the title line after its heading, or as a dialog', async () => {
    await open(h('h2', null, 'Edit post'), { askClose: false, title: undefined, removeLayout: true });
    expect(screen.getByRole('dialog', { name: 'Edit post' })).toBeTruthy();
    act(() => modals.closeAll());
    await open(h('p', null, 'Channel preferences'), { askClose: false, title: undefined });
    expect(screen.getByRole('dialog', { name: 'Dialog' })).toBeTruthy();
  });

  // the Time Table's Hour and Minutes are selects; its own Escape listener
  // was removed so Escape asks once, through the modal
  it('closes through the modal on Escape from a focused select', async () => {
    await open(h('select', { 'aria-label': 'Hour' }, h('option', null, '09')), { askClose: false, title: 'Time Table' });
    const hour = screen.getByRole('combobox', { name: 'Hour' });
    act(() => hour.focus());
    await act(async () => { fireEvent.keyDown(hour, { key: 'Escape', code: 'Escape' }); });
    await tick();
    expect(screen.queryByRole('combobox', { name: 'Hour' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('still leaves Escape in a text field alone', async () => {
    await open(h('input', { 'aria-label': 'Name' }), { askClose: false, title: 'Rename channel' });
    const name = screen.getByRole('textbox', { name: 'Name' });
    act(() => name.focus());
    await act(async () => { fireEvent.keyDown(name, { key: 'Escape', code: 'Escape' }); });
    await tick();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeTruthy();
  });
});

describe('the desktop date picker in Create Post (R05-007)', () => {
  const editor = () => h('div', null,
    h('button', { id: 'channel' }, 'Kite A'),
    h(DatePicker, { date: newDayjs('2026-12-22 14:00:00'), onChange: () => {} }),
    h('button', { id: 'save' }, 'Add to calendar'));

  it('closes only the picker on Escape and gives focus back to the date', async () => {
    await open(editor());
    const date = screen.getByRole('button', { name: /Date and time/ });
    date.focus();
    act(() => { fireEvent.keyDown(date, { key: 'Enter' }); });
    await tick();
    const picker = screen.getByRole('dialog', { name: 'Date and time' });
    expect(picker.contains(active())).toBe(true);
    within(picker).getByRole('button', { name: 'Previous month' }).focus();
    await act(async () => escape());
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Date and time' })).toBeNull();
    expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');
    expect(active()).toBe(date);
    // with the picker closed, Escape is the editor's again
    await act(async () => escape());
    expect(document.body.textContent).toContain('Anything you haven’t saved here will be discarded.');
  });

  it("closes only the picker on Escape after focus fell to the page's body", async () => {
    // clicking a month or year, or a day outside the month, removes the
    // focused button, and focus falls to the page's body
    await open(editor());
    const date = screen.getByRole('button', { name: /Date and time/ });
    date.focus();
    act(() => { fireEvent.keyDown(date, { key: 'Enter' }); });
    await tick();
    expect(screen.getByRole('dialog', { name: 'Date and time' })).toBeTruthy();
    act(() => active().blur());
    expect(active()).toBe(document.body);
    await act(async () => escape());
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Date and time' })).toBeNull();
    expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');
  });

  it('keeps Tab in the open picker and Close returns focus to the date, not the page', async () => {
    await open(editor());
    const date = screen.getByRole('button', { name: /Date and time/ });
    date.focus();
    act(() => { fireEvent.keyDown(date, { key: 'Enter' }); });
    await tick();
    const picker = screen.getByRole('dialog', { name: 'Date and time' });
    const close = within(picker).getByText('Close');
    // Close is the picker's last control: Tab wraps to its first
    const items = tabbable(picker);
    expect(items[items.length - 1]).toBe(close.closest('button'));
    act(() => close.closest('button')!.focus());
    fireEvent.keyDown(active(), { key: 'Tab', code: 'Tab' });
    expect(active()).toBe(items[0]);
    expect(active()).not.toBe(close.closest('button'));
    close.focus();
    await act(async () => fireEvent.click(close));
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Date and time' })).toBeNull();
    expect(active()).toBe(date);
  });
});

describe('a panel that is a sheet only on phones (R05-009)', () => {
  // like the editor's channel settings: one panel, a bottom sheet on phones
  const Editor = () => {
    const [show, setShow] = useState(false);
    const sheet = useOursPhoneSheetProps(show, 'Kite A Settings', () => setShow(false));
    return h('div', null,
      h('button', { id: 'cog', onClick: () => setShow(true) }, 'Settings'),
      show && h('div', { className: 'backdrop' }),
      h('div', { id: 'panel', ...sheet },
        show && h('button', { id: 'alt' }, 'Media Settings'),
        h('button', { id: 'done', onClick: () => setShow(false) }, 'Done')),
      h('button', { id: 'post' }, 'Post'));
  };

  it('on a phone takes focus, keeps Tab and closes on Escape without asking about the editor', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await open(h(Editor));
    const cog = document.getElementById('cog')!;
    cog.focus();
    await act(async () => fireEvent.click(cog));
    await tick();
    const sheet = screen.getByRole('dialog', { name: 'Kite A Settings' });
    expect(active()).toBe(sheet);
    const done = document.getElementById('done')!;
    done.focus();
    fireEvent.keyDown(done, { key: 'Tab', code: 'Tab' });
    expect(active().id).toBe('alt');
    await act(async () => escape());
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Kite A Settings' })).toBeNull();
    expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');
    expect(active()).toBe(cog);
  });

  it('becomes a sheet, and stops being one, when the screen crosses the breakpoint while open', async () => {
    let phone = false;
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', () => ({
      get matches() { return phone; },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }));
    const resize = async (to: boolean) => {
      await act(async () => { phone = to; listeners.forEach((fn) => fn()); });
      await tick();
    };
    await open(h(Editor));
    const cog = document.getElementById('cog')!;
    cog.focus();
    await act(async () => fireEvent.click(cog));
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Kite A Settings' })).toBeNull();
    // narrowed to a phone with the settings open: only aria-modal changes,
    // no element mounts, and the panel still becomes the top layer
    await resize(true);
    const sheet = screen.getByRole('dialog', { name: 'Kite A Settings' });
    expect(active()).toBe(sheet);
    const done = document.getElementById('done')!;
    done.focus();
    fireEvent.keyDown(done, { key: 'Tab', code: 'Tab' });
    expect(active().id).toBe('alt');
    // widened again: the panel is part of the editor and Tab leaves it
    await resize(false);
    expect(screen.queryByRole('dialog', { name: 'Kite A Settings' })).toBeNull();
    done.focus();
    fireEvent.keyDown(done, { key: 'Tab', code: 'Tab' });
    expect(active().id).toBe('done');
  });

  it('stays part of the editor on larger screens', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    await open(h(Editor));
    await act(async () => fireEvent.click(document.getElementById('cog')!));
    await tick();
    expect(screen.queryByRole('dialog', { name: 'Kite A Settings' })).toBeNull();
  });
});
