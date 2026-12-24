// @vitest-environment jsdom
// OURS (2026-12-21): keyboard focus in upstream's modals (QA R01-015), run
// against upstream's real ModalManager so a change to its markup shows here.
import { createElement, ReactNode, useState } from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DecisionEverywhere,
  decisionModalEmitter,
  ModalManager,
  useModals,
} from '@gitroom/frontend/components/layout/new-modal';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';
import { TimeTable } from '@gitroom/frontend/components/launches/time.table';
import { behindModal, modalRoots, moveFocus, tabbable, topLayer, wrapTarget } from './modal.focus';

const h = createElement;
let modals: ReturnType<typeof useModals>;
const Grab = () => {
  modals = useModals();
  return h('button', { id: 'create' }, 'Create Post');
};
const active = () => document.activeElement as HTMLElement;
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const dialogs = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
const tab = (shiftKey = false) => fireEvent.keyDown(active(), { key: 'Tab', code: 'Tab', shiftKey });
const escape = () => fireEvent.keyDown(active(), { key: 'Escape', code: 'Escape' });
const open = (id: string, children: ReactNode, extra: object = {}) =>
  act(() => modals.openModal({ id, title: id, children, withCloseButton: false, ...extra }));
const buttons = (...ids: string[]) => h('div', null, ...ids.map(id => h('button', { id, key: id }, id)));

// Like upstream's layout: overlays such as the LinkedIn company picker sit in
// the modal manager's children next to the page, which upstream marks .blurMe.
function page() {
  render(
    h(ModalManager, null,
      h('div', { id: 'overlay', style: { position: 'fixed', zIndex: 300 } },
        h('input', { id: 'overlay-url' }), h('button', { id: 'overlay-save' }, 'Save')),
      h('div', { className: 'blurMe' }, h(Grab), h('a', { id: 'source', href: '/source' }, 'Source code')),
      h('a', { id: 'footer', href: '/source' }, 'Footer')
    )
  );
  byId('create').focus();
}
// the focus guard checks after the current event, as upstream's handlers finish
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

afterEach(() => {
  act(() => modals?.closeAll());
  decisionModalEmitter.removeAllListeners('open');
  cleanup();
  document.body.innerHTML = '';
});

describe('wrapTarget', () => {
  const root = document.createElement('div');
  const [a, b, c] = ['a', 'b', 'c'].map(() => root.appendChild(document.createElement('button')));
  const outside = document.createElement('button');

  it('wraps from the last to the first and back', () => {
    expect(wrapTarget([a, b, c], root, c, false)).toBe(a);
    expect(wrapTarget([a, b, c], root, a, true)).toBe(c);
  });
  it('lets the browser move between the ends', () => {
    expect(wrapTarget([a, b, c], root, a, false)).toBeNull();
    expect(wrapTarget([a, b, c], root, b, true)).toBeNull();
  });
  it('enters at the first or last from the dialog itself or from outside', () => {
    expect(wrapTarget([a, b, c], root, root, false)).toBe(a);
    expect(wrapTarget([a, b, c], root, root, true)).toBe(c);
    expect(wrapTarget([a, b, c], root, outside, false)).toBe(a);
    expect(wrapTarget([a, b, c], root, null, true)).toBe(c);
  });
  it('keeps focus on the dialog when nothing inside can take it', () => {
    expect(wrapTarget([], root, root, false)).toBe(root);
  });
});

describe('tabbable, modalRoots and behindModal', () => {
  it('skips disabled, hidden, inert and tabindex -1 elements', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <button id="one">1</button><button disabled>x</button>
      <input type="hidden"><div tabindex="-1">x</div>
      <div hidden><button>x</button></div><div inert><a href="/x">x</a></div>
      <a href="/two" id="two">2</a><span tabindex="0" id="three">3</span>`;
    expect(tabbable(root).map(el => el.id)).toEqual(['one', 'two', 'three']);
  });
  it('skips display none and visibility hidden without checkVisibility', () => {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = `
      <div style="display:none"><span><button id="gone">x</button></span></div>
      <button id="ghost" style="visibility:hidden">x</button>
      <div style="visibility:hidden"><button id="ghost2">x</button></div>
      <button id="shown">1</button>`;
    expect('checkVisibility' in root).toBe(false);
    expect(tabbable(root).map(el => el.id)).toEqual(['shown']);
  });
  it('asks checkVisibility where the browser has it', () => {
    const root = document.createElement('div');
    root.innerHTML = '<button id="a">a</button><button id="b">b</button>';
    const proto = HTMLElement.prototype as any;
    proto.checkVisibility = function () { return this.id !== 'b'; };
    try {
      expect(tabbable(root).map(el => el.id)).toEqual(['a']);
    } finally {
      delete proto.checkVisibility;
    }
  });
  it('skips controls disabled by a fieldset', () => {
    const root = document.createElement('div');
    root.innerHTML = `<fieldset disabled><input id="off"><button id="off2">x</button></fieldset><input id="on">`;
    expect(tabbable(root).map(el => el.id)).toEqual(['on']);
  });
  it('reaches one radio per group: the checked one, or the first', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <input type="radio" name="size" id="s1"><input type="radio" name="size" id="s2" checked><input type="radio" name="size" id="s3">
      <input type="radio" name="style" id="t1"><input type="radio" name="style" id="t2">
      <input type="radio" id="lone">`;
    expect(tabbable(root).map(el => el.id)).toEqual(['s2', 't1', 'lone']);
  });

  it('wraps from any radio in an unchecked group at either end, as the browser leaves the group', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <input type="radio" name="when" id="w1"><input type="radio" name="when" id="w2">
      <button id="mid">Save</button>
      <input type="radio" name="who" id="v1"><input type="radio" name="who" id="v2">`;
    document.body.appendChild(root);
    const items = tabbable(root);
    expect(items.map(el => el.id)).toEqual(['w1', 'mid', 'v1']);
    const byId = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;
    expect(wrapTarget(items, root, byId('w2'), true)?.id).toBe('v1');
    expect(wrapTarget(items, root, byId('v2'), false)?.id).toBe('w1');
    expect(wrapTarget(items, root, byId('w2'), false)).toBeNull();
    expect(wrapTarget(items, root, byId('mid'), true)).toBeNull();
  });
  it('moves on to the next item when the target cannot take focus', () => {
    const root = document.body.appendChild(document.createElement('div'));
    root.tabIndex = -1;
    root.innerHTML = '<button id="a">a</button><button id="b">b</button>';
    const detached = document.createElement('button');
    const [a, b] = Array.from(root.querySelectorAll('button'));
    expect(moveFocus([detached, a, b], root, detached, false)).toBe(true);
    expect(document.activeElement).toBe(a);
    expect(moveFocus([a, b, detached], root, detached, true)).toBe(true);
    expect(document.activeElement).toBe(b);
    expect(moveFocus([detached], root, detached, false)).toBe(true);
    expect(document.activeElement).toBe(root);
  });
  it('reads the modal roots after the marker and the page behind them', () => {
    const wrapper = document.body.appendChild(document.createElement('div'));
    wrapper.innerHTML = '<style></style><span hidden></span>'
      + '<div id="m1" style="position:fixed;z-index:200"><button></button></div>'
      + '<div id="m2" style="position:fixed;z-index:201"></div>'
      + '<div><div id="overlay" style="position:fixed;z-index:300"><input></div>'
      + '<div id="menu" style="position:relative;z-index:100"><button></button></div>'
      + '<div class="blurMe" id="page"><button></button></div><a href="/x" id="footer">x</a></div>';
    const marker = wrapper.querySelector('span')!;
    expect(modalRoots(marker, 2).map(el => el.id)).toEqual(['m1', 'm2']);
    const [m1, m2] = modalRoots(marker, 2);
    const portal = document.createElement('div');
    const q = (s: string) => wrapper.querySelector(s);
    expect(behindModal(wrapper, [m1], m2, q('#page button'))).toBe(true);
    expect(behindModal(wrapper, [m1], m2, q('#m1 button'))).toBe(true);
    expect(behindModal(wrapper, [m1], m2, m2)).toBe(false);
    expect(behindModal(wrapper, [m1], m2, portal)).toBe(false);
    // the page outside .blurMe (a header, our footer, a layout without it)
    expect(behindModal(wrapper, [m1], m2, q('#footer'))).toBe(true);
    expect(behindModal(wrapper, [m1], m2, q('#menu button'))).toBe(true);
    // shown above the modal: an overlay with a higher z-index
    expect(behindModal(wrapper, [m1], m2, q('#overlay input'))).toBe(false);
  });
  it('finds the last open aria-modal sheet inside a modal, or the modal itself', () => {
    const root = document.body.appendChild(document.createElement('div'));
    root.innerHTML = '<button></button><div aria-modal="true" id="a" style="display:none"></div>'
      + '<div aria-modal="true" id="b"></div>';
    expect(topLayer(root).id).toBe('b');
    root.querySelector('#b')!.remove();
    expect(topLayer(root)).toBe(root);
  });
});

describe('OursModalFocus in the modal manager', () => {
  it('moves focus into a new modal and marks it as a dialog', () => {
    page();
    open('editor', buttons('first', 'last'));
    const [dialog] = dialogs();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(active()).toBe(dialog);
    tab();
    expect(active().id).toBe('first');
  });

  it("starts Tab at upstream's close button when the modal has one", () => {
    page();
    open('filters', buttons('first'), { withCloseButton: true });
    tab();
    expect(active().tagName).toBe('BUTTON');
    expect(active().closest('[role="dialog"]')).toBe(dialogs()[0]);
    expect(active().id).toBe('');
  });

  it('keeps Tab and Shift+Tab inside the modal', () => {
    page();
    open('editor', buttons('first', 'last'));
    byId('last').focus();
    tab();
    expect(active().id).toBe('first');
    tab(true);
    expect(active().id).toBe('last');
  });

  it('sends focus that reaches the page behind back into the modal', async () => {
    page();
    open('editor', buttons('first', 'last'));
    byId('first').focus();
    byId('source').focus();
    await tick();
    expect(active().id).toBe('first');
  });

  it("leaves upstream's overlays next to the page alone, for keyboard and mouse", async () => {
    page();
    open('editor', buttons('first', 'last'));
    byId('overlay-url').focus();
    await tick();
    expect(active().id).toBe('overlay-url');
    expect(fireEvent.keyDown(active(), { key: 'Tab', code: 'Tab' })).toBe(true);
    fireEvent.mouseDown(byId('overlay-save'));
    byId('overlay-save').focus();
    fireEvent.mouseUp(byId('overlay-save'));
    fireEvent.click(byId('overlay-save'));
    await tick();
    expect(active().id).toBe('overlay-save');
  });

  it('pulls focus back from page chrome outside .blurMe, such as the footer', async () => {
    page();
    open('editor', buttons('first', 'last'));
    byId('first').focus();
    byId('footer').focus();
    await tick();
    expect(active().id).toBe('first');
    tab(true);
    expect(active().id).toBe('last');
    byId('footer').focus();
    expect(fireEvent.keyDown(active(), { key: 'Tab', code: 'Tab' })).toBe(false);
    expect(active().id).toBe('first');
  });

  it('works on a layout with no .blurMe at all', async () => {
    render(h(ModalManager, null, h(Grab), h('a', { id: 'logo', href: '/' }, 'Logo')));
    byId('create').focus();
    open('editor', buttons('first'));
    byId('logo').focus();
    await tick();
    expect(active()).toBe(dialogs()[0]);
  });

  // a press that never ends with a release must not switch the guard off
  for (const [name, press, end] of [
    ['a cancelled touch (a scroll)', 'touchStart', 'touchCancel'],
    ['a drag', 'mouseDown', 'dragEnd'],
  ] as const) {
    it(`guards again after ${name}`, async () => {
      page();
      open('editor', buttons('first'));
      byId('first').focus();
      fireEvent[press](byId('first'));
      fireEvent[end](byId('first'));
      byId('source').focus();
      await tick();
      expect(active().id).toBe('first');
    });
  }

  it('guards again after the window loses focus or a key is pressed mid-press', async () => {
    page();
    open('editor', buttons('first'));
    byId('first').focus();
    fireEvent.mouseDown(byId('first'));
    fireEvent.blur(window);
    byId('source').focus();
    await tick();
    expect(active().id).toBe('first');
    fireEvent.mouseDown(byId('first'));
    fireEvent.keyDown(active(), { key: 'Shift', code: 'ShiftLeft' });
    byId('source').focus();
    await tick();
    expect(active().id).toBe('first');
  });

  it('never pulls focus that a mouse press caused', async () => {
    page();
    open('editor', buttons('media'));
    open('library', buttons('pick'));
    fireEvent.mouseDown(byId('media'));
    byId('media').focus();
    fireEvent.mouseUp(byId('media'));
    await tick();
    expect(active().id).toBe('media');
  });

  it('wraps to the first item when a Tab the browser handled lands behind the modal', async () => {
    page();
    open('editor', buttons('first', 'middle', 'last'));
    byId('middle').focus();
    expect(fireEvent.keyDown(active(), { key: 'Tab', code: 'Tab' })).toBe(true);
    byId('source').focus(); // where the browser would go if our list missed an item
    await tick();
    expect(active().id).toBe('first');
  });

  it('leaves pickers rendered outside the modal manager alone', () => {
    page();
    open('editor', buttons('first', 'last'));
    const picker = document.body.appendChild(document.createElement('input'));
    picker.focus();
    expect(active()).toBe(picker);
    expect(fireEvent.keyDown(picker, { key: 'Tab', code: 'Tab' })).toBe(true);
    expect(active()).toBe(picker);
  });

  it('gives focus back to the opener when the modal closes', () => {
    page();
    open('editor', buttons('first'));
    act(() => modals.closeById('editor'));
    expect(dialogs()).toHaveLength(0);
    expect(active().id).toBe('create');
  });

  it('lets the topmost of nested modals win and returns focus step by step', async () => {
    page();
    open('editor', buttons('media'));
    byId('media').focus();
    open('library', buttons('pick'));
    const [editor, library] = dialogs();
    expect(active()).toBe(library);
    byId('media').focus();
    await tick();
    expect(editor.contains(active())).toBe(false);
    expect(library.contains(active())).toBe(true);
    act(() => modals.closeById('library'));
    expect(active().id).toBe('media');
    act(() => modals.closeById('editor'));
    expect(active().id).toBe('create');
  });

  it('returns focus to the page when everything closes at once', () => {
    page();
    open('editor', buttons('media'));
    byId('media').focus();
    open('library', buttons('pick'));
    act(() => modals.closeAll());
    expect(active().id).toBe('create');
  });

  it('keeps an element that took focus itself, such as an autofocused field', () => {
    page();
    const field = h('input', { id: 'name', autoFocus: true });
    open('rename', field);
    expect(active().id).toBe('name');
    act(() => modals.closeById('rename'));
    expect(active().id).toBe('create');
  });

  it('keeps the page opener when a lower modal closes first', () => {
    page();
    open('editor', buttons('media'));
    byId('media').focus();
    open('library', buttons('pick'));
    act(() => modals.closeById('editor'));
    expect(dialogs()).toHaveLength(1);
    act(() => modals.closeById('library'));
    expect(active().id).toBe('create');
  });

  it('hands the opener on when one modal replaces another in the same render', () => {
    page();
    open('step1', buttons('next'));
    byId('next').focus();
    act(() => {
      modals.closeById('step1');
      modals.openModal({ id: 'step2', title: 'step2', children: buttons('done'), withCloseButton: false });
    });
    expect(dialogs()).toHaveLength(1);
    act(() => modals.closeById('step2'));
    expect(active().id).toBe('create');
  });

  const editorWithText = () =>
    h('div', null, h('div', { id: 'text', contentEditable: true }, 'Hello'), h('div', { id: 'sig' }, 'Signature'));

  it('returns to the last field used when a modal was opened from plain text', () => {
    page();
    open('editor', editorWithText());
    byId('text').focus();
    dialogs()[0].focus(); // a click on the plain div focuses the dialog itself
    open('signature', buttons('insert'));
    act(() => modals.closeById('signature'));
    expect(active().id).toBe('text');
  });

  it('lets a closing modal hand focus to the modal below (inserting a signature)', async () => {
    page();
    open('editor', editorWithText());
    byId('text').focus();
    open('signature', buttons('insert'));
    byId('insert').focus();
    act(() => {
      byId('text').focus(); // editor.commands.focus()
      modals.closeById('signature');
    });
    await tick();
    expect(active().id).toBe('text');
  });

  it('does not throw when nothing inside the modal below ever had focus', () => {
    page();
    open('editor', editorWithText());
    open('signature', buttons('insert'));
    act(() => modals.closeById('signature'));
    expect(active()).toBe(dialogs()[0]);
  });

  it('lets Escape reach upstream, which asks before closing a modal that can lose work', async () => {
    page();
    open('editor', buttons('first'), { askClose: true });
    await act(async () => escape());
    expect(dialogs()).toHaveLength(2);
    expect(document.body.textContent).toContain('Anything you haven’t saved here will be discarded.');
    expect(active()).toBe(dialogs()[1]);
    await act(async () => escape());
    expect(dialogs()).toHaveLength(1);
    expect(active()).toBe(dialogs()[0]);
  });

  it('lets Escape close a modal that does not ask, then returns focus', async () => {
    page();
    open('filters', buttons('first'));
    await act(async () => escape());
    expect(dialogs()).toHaveLength(0);
    expect(active().id).toBe('create');
  });
  // Like the editor on a phone: a bottom sheet opens inside the modal.
  const EditorWithSheet = () => {
    const [sheet, setSheet] = useState(false);
    return h('div', null,
      h('button', { id: 'post' }, 'Post'),
      h('button', { id: 'cog', onClick: () => setSheet(true) }, 'Settings'),
      sheet && h(BottomSheet, { title: 'Settings', onClose: () => setSheet(false) },
        h('button', { id: 'tags' }, 'Add Tag'), h('button', { id: 'repeat' }, 'Repeat Post')));
  };
  const sheet = () => document.querySelector<HTMLElement>('[aria-label="Settings"]');

  it('makes a bottom sheet inside a modal the top layer for focus', async () => {
    page();
    open('editor', h(EditorWithSheet), { askClose: true });
    await act(async () => fireEvent.click(byId('cog')));
    // the sheet's Close loads its translation first
    await waitFor(() => expect(sheet()).not.toBeNull());
    await tick();
    expect(sheet()?.getAttribute('role')).toBe('dialog');
    expect(active()).toBe(sheet());
    // the sheet's own Close comes first, then its content
    const close = () => sheet()!.querySelector<HTMLElement>('[aria-label="Close"]');
    expect(tabbable(sheet()!)).toEqual([close(), byId('tags'), byId('repeat')]);
    tab();
    expect(active()).toBe(close());
    byId('repeat').focus();
    tab();
    expect(active()).toBe(close());
    tab(true);
    expect(active().id).toBe('repeat');
    // the editor behind the sheet
    byId('post').focus();
    await tick();
    expect(active().id).toBe('repeat');
  });

  it('closes just the sheet on Escape, then returns focus to the modal', async () => {
    page();
    open('editor', h(EditorWithSheet), { askClose: true });
    byId('cog').focus();
    await act(async () => fireEvent.click(byId('cog')));
    // the sheet's Close loads its translation first
    await waitFor(() => expect(sheet()).not.toBeNull());
    await tick();
    tab();
    await act(async () => escape());
    await tick();
    expect(sheet()).toBeNull();
    expect(dialogs()).toHaveLength(1);
    expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');
    expect(active().id).toBe('cog');
    // with the sheet gone, Escape is the modal's again
    await act(async () => escape());
    expect(document.body.textContent).toContain('Anything you haven’t saved here will be discarded.');
  });

  it('asks once when Escape is pressed in Edit Time Slots', async () => {
    render(h(ModalManager, null, h(DecisionEverywhere), h(Grab)));
    open('slots', h(TimeTable, { integration: { id: 'i1', time: [{ time: 540 }] } as any, mutate: () => undefined }), {
      askClose: true,
      closeOnEscape: false,
    });
    await act(async () => escape());
    expect(dialogs()).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Are you sure you want to close the window?');
  });

  it('names each time slot delete button with its time', () => {
    render(h(ModalManager, null, h(Grab)));
    open('slots', h(TimeTable, { integration: { id: 'i1', time: [{ time: 540 }] } as any, mutate: () => undefined }));
    const del = dialogs()[0].querySelector<HTMLButtonElement>('button[aria-label^="Delete "]')!;
    const time = del.parentElement!.textContent!.trim();
    expect(time).toMatch(/^\d\d:\d\d$/);
    expect(del.getAttribute('aria-label')).toBe(`Delete ${time}`);
    expect(del.className).toContain('focus-visible:opacity-100');
  });
});
