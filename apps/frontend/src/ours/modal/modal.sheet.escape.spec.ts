// @vitest-environment jsdom
// OURS (2026-12-21): Escape in a bottom sheet over a modal, with React rooted
// on `document` as Next.js hydrates it. react-hotkeys-hook (upstream's modal
// Escape in components/layout/new-modal.tsx) listens for keydown on
// `document` too, so the sheet has to stop the key on that same node.
//
// A file of its own: React adds its listeners to `document` only for the
// first root that marks it, so a document root after other roots in the same
// jsdom (modal.focus.spec.ts) would hear no events at all.
import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { BottomSheet } from '@gitroom/frontend/components/ui/bottom.sheet.component';

const h = createElement;
let modals: ReturnType<typeof useModals>;
const Grab = () => {
  modals = useModals();
  return h('button', { id: 'create' }, 'Create Post');
};
// Like the editor on a phone: a bottom sheet opens inside the modal.
const EditorWithSheet = () => {
  const [sheet, setSheet] = useState(false);
  return h('div', null,
    h('button', { id: 'cog', onClick: () => setSheet(true) }, 'Settings'),
    sheet && h(BottomSheet, { title: 'Settings', onClose: () => setSheet(false) },
      h('button', { id: 'tags' }, 'Add Tag')));
};
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const sheet = () => document.querySelector<HTMLElement>('[aria-label="Settings"]');
const dialogs = () => document.querySelectorAll('[role="dialog"]');
const escape = () =>
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape', code: 'Escape' });
const tick = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('bottom sheet Escape with React rooted on document', () => {
  it("closes just the sheet, never reaching the modal's useHotkeys", async () => {
    const root = createRoot(document);
    // React warns about rendering <html> into a root it did not hydrate
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // a keydown listener added to document after React's own, as the hook's is
    const heard: string[] = [];
    const listen = (event: KeyboardEvent) => heard.push(event.key);
    try {
      await act(async () =>
        root.render(
          h('html', null, h('head'), h('body', null,
            h(ModalManager, null, h('div', { className: 'blurMe' }, h(Grab)))))
        )
      );
      await act(async () =>
        modals.openModal({ id: 'editor', title: 'editor', children: h(EditorWithSheet), withCloseButton: false, askClose: true })
      );
      document.addEventListener('keydown', listen);
      byId('cog').focus();
      await act(async () => fireEvent.click(byId('cog')));
      // the sheet's Close loads its translation first
      await waitFor(() => expect(sheet()).not.toBeNull());
      await tick();
      expect(sheet()).not.toBeNull();
      expect(document.activeElement).toBe(sheet());

      await act(async () => escape());
      await tick();
      expect(sheet()).toBeNull();
      expect(heard).toEqual([]);
      expect(dialogs()).toHaveLength(1);
      expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');

      // focus falls to the page's body while the sheet is open (the focused
      // control inside it was removed): Escape still closes just the sheet
      byId('cog').focus();
      await act(async () => fireEvent.click(byId('cog')));
      await waitFor(() => expect(sheet()).not.toBeNull());
      await tick();
      act(() => (document.activeElement as HTMLElement).blur());
      expect(document.activeElement).toBe(document.body);
      await act(async () => escape());
      await tick();
      expect(sheet()).toBeNull();
      expect(heard).toEqual([]);
      expect(dialogs()).toHaveLength(1);
      expect(document.body.textContent).not.toContain('Anything you haven’t saved here will be discarded.');

      // with the sheet gone, upstream's hook on document hears Escape again
      await act(async () => escape());
      expect(heard).toEqual(['Escape']);
      expect(document.body.textContent).toContain('Anything you haven’t saved here will be discarded.');
    } finally {
      document.removeEventListener('keydown', listen);
      act(() => modals?.closeAll());
      act(() => root.unmount());
      errors.mockRestore();
    }
  });
});
