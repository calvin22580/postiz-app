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
import { useOursPhoneSheetProps } from '@gitroom/frontend/ours/modal/modal.focus';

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
    expect(document.body.textContent).not.toContain('Are you sure');
    expect(active()).toBe(date);
    // with the picker closed, Escape is the editor's again
    await act(async () => escape());
    expect(document.body.textContent).toContain('Are you sure you want to close this modal?');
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
    expect(document.body.textContent).not.toContain('Are you sure');
  });

  it('keeps Tab in the open picker and Close returns focus to the date, not the page', async () => {
    await open(editor());
    const date = screen.getByRole('button', { name: /Date and time/ });
    date.focus();
    act(() => { fireEvent.keyDown(date, { key: 'Enter' }); });
    await tick();
    const picker = screen.getByRole('dialog', { name: 'Date and time' });
    const close = within(picker).getByText('Close');
    close.focus();
    fireEvent.keyDown(close, { key: 'Tab', code: 'Tab' });
    expect(picker.contains(active())).toBe(true);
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
    expect(document.body.textContent).not.toContain('Are you sure');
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
