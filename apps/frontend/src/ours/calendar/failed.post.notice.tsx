'use client';
// OURS (2026-12-23): why a post failed, inside its editor. The calendar only
// tells it on hover, which a phone doesn't have. The reason is the calendar
// card's own (the server sends it curated), so both always read the same; the
// post opened in the editor holds the raw failure, which is never shown.
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useExistingData } from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { failedPostName } from '@gitroom/frontend/ours/a11y/calendar.card';

// the post as loaded for the editor, with the reason its calendar card has
export const withFailedReason = <T extends object>(
  data: T,
  card: { error?: string | null }
): T & { failedReason: string | null } => ({
  ...data,
  failedReason: card.error || null,
});

export const FailedPostNotice: FC = () => {
  const t = useT();
  const { posts, failedReason } = useExistingData() as ReturnType<
    typeof useExistingData
  > & { failedReason?: string | null };
  if (posts?.[0]?.state !== 'ERROR') {
    return null;
  }
  return (
    <div
      role="status"
      data-testid="failed-post-notice"
      className="max-h-[25vh] overflow-y-auto px-[20px] py-[12px] mobile:px-[16px] text-[14px] text-textColor border-b border-newBorder break-words"
    >
      {failedPostName(t, failedReason)}
    </div>
  );
};
