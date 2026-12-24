// @vitest-environment jsdom
// OURS (2026-12-23): the Back button and a reload while the editor is open.
// The test's modal stands in for upstream's editor (components/new-launch/
// manage.modal.tsx), opened the way calendar.tsx opens it.
import { createElement, useState } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { closeEditorQuestion, useOursLeaveGuard } from '@gitroom/frontend/ours/editor/leave.guard';

const h = createElement;
let modals: ReturnType<typeof useModals>;
const Grab = () => {
  modals = useModals();
  return null;
};
let sheet: (open: boolean) => void;
const Editor = ({ off = false, saved = false }) => {
  const [open, setOpen] = useState(false);
  sheet = setOpen;
  useOursLeaveGuard({ off, saved });
  return h('div', { id: 'editor' }, open && h(BottomSheet, { title: 'Settings', onClose: () => setOpen(false) }, 'Tags'));
};
const editor = () => document.getElementById('editor');
const asked = () => document.body.textContent?.includes('Anything you haven’t saved here will be discarded.');
const answer = (label: string) =>
  act(async () => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === label)!.click());
const settle = () => act(() => new Promise((r) => setTimeout(r, 60)));
const back = async () => {
  history.back();
  await settle();
};
const open = async (props: { off?: boolean; saved?: boolean } = {}) => {
  await act(async () =>
    modals.openModal({ id: 'add-edit-modal', askClose: true, removeLayout: true, fullScreen: true, children: h(Editor, props) })
  );
  await settle();
};
const write = (content: string, media: { id: string; path: string }[] = []) =>
  act(() => useLaunchStore.getState().addGlobalValue(0, [{ id: '1', delay: 0, content, media }]));
const reload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

// Next.js's own listener, which would leave the page
const next = vi.fn();
beforeEach(() => {
  history.pushState({ page: 'media' }, '', '/media');
  history.pushState({ page: 'calendar' }, '', '/launches?display=week');
  render(h(ModalManager, null, h(Grab)));
  window.addEventListener('popstate', next);
  next.mockClear();
});
afterEach(async () => {
  act(() => modals.closeAll());
  await settle();
  window.removeEventListener('popstate', next);
  cleanup();
  useLaunchStore.getState().reset();
});

describe('Back while the editor is open', () => {
  it('asks first, and stays when the answer is no', async () => {
    await open();
    expect(asked()).toBe(false);
    await back();
    expect(asked()).toBe(true);
    await answer('Keep editing');
    expect(editor()).not.toBeNull();
    expect(location.pathname).toBe('/launches');
    // and again, as often as it is pressed
    await back();
    expect(asked()).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('takes a second press as a no to the question', async () => {
    await open();
    await back();
    await back();
    expect(asked()).toBe(false);
    expect(editor()).not.toBeNull();
    expect(location.pathname).toBe('/launches');
  });

  it('closes the editor when the answer is yes, and the next Back leaves the calendar as before', async () => {
    await open();
    await back();
    await answer('Discard changes');
    await settle();
    expect(editor()).toBeNull();
    expect(location.search).toBe('?display=week');
    expect(history.state).toEqual({ page: 'calendar' });
    await back();
    expect(location.pathname).toBe('/media');
  });

  it('closes just a sheet that is open over it', async () => {
    await open();
    await act(async () => sheet(true));
    await waitFor(() => expect(document.querySelector('[aria-label="Settings"]')).not.toBeNull());
    await back();
    expect(document.querySelector('[aria-label="Settings"]')).toBeNull();
    expect(asked()).toBe(false);
    expect(editor()).not.toBeNull();
  });

  it('asks even when a sheet was left open on the page behind it', async () => {
    const closed = vi.fn();
    render(h(BottomSheet, { title: 'Channels', onClose: closed }, 'Access Bakery'));
    await open();
    await back();
    expect(asked()).toBe(true);
    expect(closed).not.toHaveBeenCalled();
  });

  it('stays when the browser skips its entry and lands a page further back', async () => {
    await open();
    history.go(-2);
    await settle();
    expect(asked()).toBe(true);
    expect(location.pathname + location.search).toBe('/launches?display=week');
    await answer('Discard changes');
    await settle();
    expect(history.state).toEqual({ page: 'calendar' });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('asks nothing in an editor opened while the last one steps back, and Back still works there', async () => {
    await open();
    const step = vi.spyOn(history, 'back').mockImplementationOnce(() => {});
    act(() => modals.closeAll());
    await settle();
    expect(step).toHaveBeenCalledTimes(1);
    // the step is on its way when the next editor opens
    await open();
    await back();
    expect(asked()).toBe(false);
    expect(editor()).not.toBeNull();
    expect(next).not.toHaveBeenCalled();
    // and this one is the owner's
    await back();
    expect(asked()).toBe(true);
    await answer('Discard changes');
    await settle();
    expect(history.state).toEqual({ page: 'calendar' });
  });

  it('leaves the history alone when a new page opened as the editor closed', async () => {
    await open();
    act(() => modals.closeAll());
    history.pushState({ page: 'plan' }, '', '/plan');
    await settle();
    expect(location.pathname).toBe('/plan');
  });

  it('does nothing for the developers’ preview', async () => {
    const entries = history.length;
    await open({ off: true });
    expect(history.length).toBe(entries);
    write('<p>Half-written post</p>');
    expect(reload()).toBe(false);
  });
});

describe('reloading or closing the tab', () => {
  it('asks once a new post has words or media, not before', async () => {
    await open();
    expect(reload()).toBe(false);
    write('<p>Half-written post</p>');
    expect(reload()).toBe(true);
    act(() => useLaunchStore.getState().reset());
    expect(reload()).toBe(false);
    write('', [{ id: 'm', path: '/photo.jpg' }]);
    expect(reload()).toBe(true);
  });

  it('asks about a picture placed among the words', async () => {
    await open();
    write('<p></p>');
    expect(reload()).toBe(false);
    write('<img src="https://media.example.invalid/loaf.jpg" alt="A loaf">');
    expect(reload()).toBe(true);
  });

  it('asks when a saved post has another picture among its words', async () => {
    const post = (photo: string) => `<p>Our loaves</p><img src="https://media.example.invalid/${photo}.jpg">`;
    write(post('loaf'));
    await open({ saved: true });
    expect(reload()).toBe(false);
    act(() => useLaunchStore.getState().setGlobalValueText(0, post('roll')));
    expect(reload()).toBe(true);
  });

  it("asks about a chosen channel's own words and media", async () => {
    const integration = { id: 'page', name: 'Ferry Lane Bakery' } as any;
    const own = (content: string, media: { id: string; path: string }[] = []) =>
      act(() => {
        useLaunchStore.getState().addOrRemoveSelectedIntegration(integration, {});
        useLaunchStore.getState().addInternalValue(0, 'page', [{ id: '1', delay: 0, content, media }]);
      });
    await open();
    own('<p>Only for our Page</p>');
    expect(reload()).toBe(true);
    act(() => useLaunchStore.getState().reset());
    expect(reload()).toBe(false);
    own('', [{ id: 'm', path: '/photo.jpg' }]);
    expect(reload()).toBe(true);
  });

  it('asks about a saved post only once it was changed', async () => {
    write('<p>Saved post</p>');
    await open({ saved: true });
    expect(reload()).toBe(false);
    act(() => useLaunchStore.getState().setGlobalValueText(0, '<p>Saved post, changed</p>'));
    expect(reload()).toBe(true);
  });

  it('stops asking once the editor is closed', async () => {
    await open();
    write('<p>Half-written post</p>');
    act(() => modals.closeAll());
    expect(reload()).toBe(false);
  });
});

// QA R20-005
describe('closing the editor', () => {
  const t = (_: string, fallback: string) => fallback;
  it('says only unsaved changes go, never what was saved before', () => {
    const [message, confirm, title, cancel] = closeEditorQuestion(t, true);
    expect(message).toBe('Any changes you haven’t saved will be discarded. What you saved before stays as it is.');
    expect([confirm, title, cancel]).toEqual(['Discard changes', 'Close without saving?', 'Keep editing']);
    expect(closeEditorQuestion(t, false)[0]).toBe('Nothing here has been saved yet, so closing discards it.');
    expect(closeEditorQuestion(t, true).join(' ')).not.toMatch(/all data will be lost/);
  });
});
