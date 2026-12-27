'use client';
// OURS (2026-12-21): the question upstream asks when a single scheduled post
// is saved with a date that has passed while it still waits for its own time.
// Upstream said it "will be posted now", but "Just update the post details"
// keeps the post at the time it is queued for (keepQueuedDates in
// libraries/nestjs-libraries/src/ours/plans/calendar.service.ts) and only
// "Post Now" sends it straight away, so the question names both and the
// queued time. manage.modal.tsx draws this in place of upstream's sentence;
// published posts keep upstream's republish question.
// OURS (2026-12-27): a post whose time passed while posts were paused hasn't
// gone out either, and "Just update" leaves it waiting for a new time.
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useWaitingPost } from '@gitroom/frontend/ours/post-pause/post.pause.hooks';

export const OursPastDateQuestion: FC<{
  posts: { posts?: { id?: string; publishDate?: string | Date }[] }[];
}> = ({ posts }) => {
  const t = useT();
  const isWaiting = useWaitingPost();
  const queued = posts.find((p) => p.posts?.[0]?.publishDate)?.posts?.[0]?.publishDate;
  if (posts.some((p) => isWaiting(p.posts?.[0]?.id))) {
    return (
      <>
        {t(
          'ours_post_paused_choose',
          'This post hasn’t gone out, because its time passed while your posts were paused. Post now to send it straight away, or just update the details and it keeps waiting for you to choose a new time.'
        )}
      </>
    );
  }
  return (
    <>
      {queued
        ? t(
            'ours_post_date_passed_choose',
            'That date has already passed. Post now to send it straight away, or just update the details and it stays scheduled for {{time}}.',
            {
              time: fromUtc(queued).format('L LT'),
              interpolation: { escapeValue: false },
            }
          )
        : t(
            'ours_post_date_passed_choose_no_time',
            'That date has already passed. Post now to send it straight away, or just update the details and it stays scheduled for its current time.'
          )}
    </>
  );
};
