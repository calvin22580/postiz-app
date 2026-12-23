'use client';
// OURS (2026-12-23): the editor opens over the calendar without an address of
// its own, so the browser's Back button (or a phone's back swipe) left the
// page and the post being written went with it, and a reload or a closed tab
// lost it without a word. While the editor is open, Back now does what Escape
// does: it closes whatever is on top (a sheet, the media library, a question),
// and for the editor itself upstream's "Are you sure?" comes first. Reloading
// or closing the tab with unsaved words or media brings up the browser's own
// "Leave site?" question.
//
// How Back is caught: opening the editor adds one history entry for the same
// address. Back returns to the entry before it, so we put ours back and pass
// the press on. Closing the editor steps back off the extra entry.
import { useEffect } from 'react';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { leavingToSignIn, unsavedText } from '@gitroom/frontend/ours/editor/signed.out';
import { topLayer, topModal } from '@gitroom/frontend/ours/modal/modal.focus';

const MARK = 'oursEditor';
let guards = 0;

// The words and media the open editor would save. Pictures can also sit among
// the words, where a channel takes them (a blog), and those have no text.
const written = () => {
  const { global, internal, selectedIntegrations } = useLaunchStore.getState();
  const media = [...global, ...internal.flatMap((item) => item.integrationValue)].flatMap((value) => [
    ...(value.media ?? []).map((item) => item.path),
    ...Array.from((value.content || '').matchAll(/<img\b[^>]*?\ssrc="([^"]*)"/gi), ([, src]) => src),
  ]);
  return [unsavedText({ global, internal, selectedIntegrations }), ...media].join('\n');
};

// QA R20-005: upstream asked "Are you sure you want to close this modal? (all
// data will be lost)" even when only a preview was read, which sounds as if a
// saved post goes too. Say what closing discards: changes not yet saved (words,
// media, date, repeat, settings), never what was saved before. The arguments
// of upstream's deleteDialog: message, confirm, title, cancel.
type Translate = (key: string, fallback: string) => string;
export const closeEditorQuestion = (t: Translate, saved: boolean): [string, string, string, string] => [
  saved
    ? t('ours_close_editor_saved', 'Any changes you haven’t saved will be discarded. What you saved before stays as it is.')
    : t('ours_close_editor_new', 'Nothing here has been saved yet, so closing discards it.'),
  t('ours_close_editor_discard', 'Discard changes'),
  t('ours_close_editor_title', 'Close without saving?'),
  t('ours_close_editor_keep', 'Keep editing'),
];

// off: the editor's preview for developers, which holds nothing to lose.
// saved: an existing post or set is only worth asking about once it was changed.
export const useOursLeaveGuard = ({ off, saved }: { off: boolean; saved: boolean }) => {
  useEffect(() => {
    // no modal to close: the browser extension draws the editor as a page
    if (off || !topModal()) return;
    const before = saved ? written() : '';
    const href = window.location.href;
    const page = window.history.state;
    const entry = { ...page, [MARK]: true };

    guards++;
    if (!page?.[MARK]) window.history.pushState(entry, '', href);

    // First in line, so that Next.js never acts on this press.
    const onBack = (event: PopStateEvent) => {
      event.stopImmediatePropagation();
      // A second press in a row can skip our entry (browsers do this when
      // nothing was clicked in between) and land a page further back.
      if (window.location.href !== href) window.history.pushState(page, '', href);
      window.history.pushState(entry, '', href);
      topLayer(topModal() ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
      );
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!leavingToSignIn() && written() !== before) event.preventDefault();
    };
    window.addEventListener('popstate', onBack, true);
    window.addEventListener('beforeunload', onUnload);

    return () => {
      guards--;
      window.removeEventListener('popstate', onBack, true);
      window.removeEventListener('beforeunload', onUnload);
      // after anything else that happens as the editor closes: another editor
      // opening in its place keeps the entry, and a new page has its own
      setTimeout(() => {
        if (guards || !window.history.state?.[MARK]) return;
        // This step arrives a moment later. An editor opened by then uses the
        // entry too, so it gets it back, and doesn't take our step for a press.
        const onStep = (event: PopStateEvent) => {
          stop();
          if (!guards) return;
          event.stopImmediatePropagation();
          window.history.pushState(entry, '', href);
        };
        const stop = () => window.removeEventListener('popstate', onStep, true);
        window.addEventListener('popstate', onStep, true);
        // a step the browser dropped never arrives
        setTimeout(stop, 1000);
        window.history.back();
      });
    };
  }, []);
};
