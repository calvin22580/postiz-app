'use client';

// OURS (2026-12-27): on a post's preview page, what a visitor writes goes only
// to the business's own team. The team reads it all, signed in, and can delete
// a comment with its replies.
import { FC, useCallback, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { PreviewComment, usePreviewComments } from '@gitroom/frontend/components/preview/preview.comments.context';

type T = ReturnType<typeof useT>;

export const visitorWords = {
  sent: (t: T) =>
    t('ours_preview_comment_sent', 'Sent to the business. Only their team can read your comment, so it isn’t shown here.'),
  tooMany: (t: T) =>
    t('ours_preview_comment_too_many', 'Too many comments have been sent. Please try again later.'),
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
  if (useInTeam(organizationId)) return null;
  return (
    <div className="text-[13px] text-textItemBlur">
      {t('ours_preview_visitor_note', 'Your comment goes only to the business’s own team. It won’t be shown on this page.')}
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
    try {
      const response = await fetch(`/ours/preview-comments/${comment.id}`, { method: 'DELETE' });
      // 404: a teammate deleted it first
      if (!response.ok && response.status !== 404) throw new Error();
      await mutate();
    } catch (e) {
      toast.show(t('ours_preview_delete_failed', 'We couldn’t delete it. Please try again.'), 'warning');
    } finally {
      setDeleting(false);
    }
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
      <button type="button" className="hover:text-newTextColor" disabled={deleting} onClick={remove}>
        {t('delete', 'Delete')}
      </button>
    </div>
  );
};
