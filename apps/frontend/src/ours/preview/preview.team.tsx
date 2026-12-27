'use client';

// OURS (2026-12-27): on a post's preview page, what a visitor writes goes only
// to the business's own team. The team reads it all, signed in, and can delete
// a comment with its replies.
import { FC, useCallback, useState } from 'react';
import { create } from 'zustand';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { PreviewComment, usePreviewComments } from '@gitroom/frontend/components/preview/preview.comments.context';

type T = ReturnType<typeof useT>;

const sentWords = (t: T) =>
  t('ours_preview_comment_sent', 'Sent to the business. Only their team can read your comment, so it isn’t shown here.');

// What the visitor wrote isn't shown to them, so the page goes on saying where
// it went, also once the message at the top is gone.
const useSent = create(() => ({ sent: false }));
export const sentToTeam = (show: (text: string) => void, t: T) => {
  useSent.setState({ sent: true });
  show(sentWords(t));
};
// What to say when a comment wasn't saved; an earlier one's "sent" goes.
export const notSent = (status: number, message: string | undefined, t: T) => {
  useSent.setState({ sent: false });
  return status === 429 ? t('ours_preview_comment_too_many', 'Too many comments have been sent. Please try again later.') : message;
};

const useInTeam = (organizationId: string) => {
  const user = useUser();
  return !!user?.id && user.orgId === organizationId;
};

export const usePreviewCommentsAddress = (previewId: string, organizationId: string) =>
  useInTeam(organizationId) ? `/ours/preview-comments/${previewId}` : `/public/posts/${previewId}/comments`;

export const PreviewVisitorNote: FC = () => {
  const t = useT();
  const { organizationId } = usePreviewComments();
  const { sent } = useSent();
  if (useInTeam(organizationId)) return null;
  return (
    <div role="status" className="text-[13px] text-textItemBlur">
      {sent
        ? sentWords(t)
        : t('ours_preview_visitor_note', 'Your comment goes only to the business’s own team. It won’t be shown on this page.')}
    </div>
  );
};

export const PreviewTeamTools: FC<{ comment: PreviewComment & { visitor?: boolean } }> = ({ comment }) => {
  const t = useT();
  const fetch = useFetch();
  const toast = useToaster();
  const { organizationId, mutate } = usePreviewComments();
  const inTeam = useInTeam(organizationId);
  const [deleting, setDeleting] = useState(false);

  const remove = useCallback(async () => {
    const sure = await deleteDialog(
      comment.parentId
        ? t('ours_preview_delete_reply', 'Delete this reply?')
        : t('ours_preview_delete_comment', 'Delete this comment and any replies to it?'),
      t('delete', 'Delete'),
      undefined,
      t('cancel', 'Cancel'),
      true
    );
    if (!sure) return;
    setDeleting(true);
    const res = await fetch(`/ours/preview-comments/${comment.id}`, { method: 'DELETE' }).catch(() => null);
    // 404: a teammate deleted it first
    if (res?.ok || res?.status === 404) {
      await mutate();
    } else {
      toast.show(t('ours_preview_delete_failed', 'We couldn’t delete it. Please try again.'), 'warning');
    }
    setDeleting(false);
  }, [comment.id, comment.parentId, mutate, t]);

  if (!inTeam) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-[12px] text-[12px] text-textItemBlur">
      {!!comment.visitor && (
        <span>
          {comment.parentId
            ? t('ours_preview_only_team_reply', 'Only your team can see this')
            : t('ours_preview_only_team', 'Only your team can see this and any replies')}
        </span>
      )}
      <button
        type="button"
        className="hover:text-newTextColor"
        aria-label={`${t('delete', 'Delete')}: ${comment.name || t('reviewer', 'Reviewer')}, ${comment.content.slice(0, 40)}`}
        disabled={deleting}
        onClick={remove}
      >
        {t('delete', 'Delete')}
      </button>
    </div>
  );
};
