'use client';
// OURS (2026-12-15): keep the intent in the click's closure only. The
// review page can unmount while either the editor or its data is loading.
import { useLayoutEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useToaster } from '@gitroom/react/toaster/toaster';
import type { useConnector, WaitingPost } from './connector.hooks';
import { draftHandle } from './draft.link';

const modalId = 'assistant-draft-editor';

export function linkedDraft(posts: WaitingPost[], handle: string) {
  const matches = posts.filter(p => p.handle === handle);
  return matches.length === 1 ? matches[0] : undefined;
}

export function useDraftEditor(
  userId: string, orgId: string, post: WaitingPost | undefined,
  review: ReturnType<typeof useConnector>
) {
  const { openModal, closeById } = useModals();
  const fetch = useFetch();
  const toaster = useToaster();
  const [busy, setBusy] = useState(false);
  const check = post?.editorCheck;
  // The layout's modal manager outlives the review route.
  useLayoutEffect(() => {
    if (check) return () => closeById(modalId);
  }, [closeById, check, post?.id, post?.group, post?.channel.id, post?.channel.disabled]);

  if (!post || post.channel.disabled !== false || !check || !/^[a-f0-9]{64}$/.test(check)) return;
  const open = async () => {
    const current = review.begin();
    const started = Date.now();
    const active = () => !document.hidden && draftHandle(window.location.hash) === post.handle;
    if (busy || !active()) return;
    setBusy(true);
    const warning = () => toaster.show(
      'We couldn’t verify this draft. Check the latest details or view the day in the calendar.', 'warning'
    );
    try {
      const [editor, result] = await Promise.all([
        import('./draft.editor'),
        fetch('/ours/connector/editor', {
          method: 'POST',
          body: JSON.stringify({ userId, orgId, handle: post.handle, updatedAt: post.updatedAt, editorCheck: check }),
        }).then(res => res.ok ? res.json() : null),
      ]);
      if (!current() || !active()) return;
      // Check again *after* loading. A slow reply must not carry the old
      // session, a resolved draft or a displaced list entry into the modal.
      const latest = await review.refresh();
      if (!latest?.on || !active()) return;
      const match = linkedDraft(latest.waiting, post.handle);
      const elapsed = Date.now() - started;
      if (elapsed >= 0 && elapsed < 30000 && match && match.editorCheck === check &&
          match.text === post.text && match.image === post.image &&
          match.id === post.id && match.group === post.group && match.updatedAt === post.updatedAt &&
          match.publishDate === post.publishDate && match.channel.disabled === false &&
          match.channel.id === post.channel.id && match.channel.name === post.channel.name &&
          match.channel.identifier === post.channel.identifier && result &&
          editor.openDraft(openModal, modalId, orgId, match, result, review.refresh)) return;
    } catch {
      if (!current() || !active()) return;
      void review.refresh();
    } finally {
      setBusy(false);
    }
    warning();
  };
  return { busy, open };
}
