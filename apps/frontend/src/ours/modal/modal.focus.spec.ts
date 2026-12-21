// @vitest-environment jsdom
// OURS (2026-12-21): keyboard focus in upstream's modals (QA R01-015), run
// against upstream's real ModalManager so a change to its markup shows here.
import { createElement, ReactNode } from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { behindModal, modalRoots, tabbable, wrapTarget } from './modal.focus';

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

function page() {
  render(h(ModalManager, null, h(Grab), h('a', { id: 'source', href: '/source' }, 'Source code')));
  byId('create').focus();
}

afterEach(() => {
  act(() => modals?.closeAll());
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
  it('reads the modal roots after the marker and the page behind them', () => {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<style></style><span hidden></span><div id="m1"></div><div id="m2"></div><div id="page"><button></button></div>';
    const marker = wrapper.querySelector('span')!;
    expect(modalRoots(marker, 2).map(el => el.id)).toEqual(['m1', 'm2']);
    const [m1, m2] = modalRoots(marker, 2);
    const portal = document.createElement('div');
    expect(behindModal(wrapper, m2, wrapper.querySelector('#page button'))).toBe(true);
    expect(behindModal(wrapper, m2, m1)).toBe(true);
    expect(behindModal(wrapper, m2, m2)).toBe(false);
    expect(behindModal(wrapper, m2, portal)).toBe(false);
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

  it('sends focus that reaches the page behind back into the modal', () => {
    page();
    open('editor', buttons('first', 'last'));
    byId('first').focus();
    byId('source').focus();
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

  it('lets the topmost of nested modals win and returns focus step by step', () => {
    page();
    open('editor', buttons('media'));
    byId('media').focus();
    open('library', buttons('pick'));
    const [editor, library] = dialogs();
    expect(active()).toBe(library);
    byId('media').focus();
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
  });

  it('lets Escape reach upstream, which asks before closing a modal that can lose work', async () => {
    page();
    open('editor', buttons('first'), { askClose: true });
    await act(async () => escape());
    expect(dialogs()).toHaveLength(2);
    expect(document.body.textContent).toContain('Are you sure you want to close this modal?');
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
});
