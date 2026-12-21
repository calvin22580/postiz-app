'use client';
// OURS (2026-12-21): the question upstream asks when a single scheduled post
// is saved with a date that has passed while it still waits for its own time.
// Upstream said it "will be posted now", but "Just update the post details"
// keeps the post at the time it is queued for (keepQueuedDates in
// libraries/nestjs-libraries/src/ours/plans/calendar.service.ts) and only
// "Post Now" sends it straight away, so the question names both and the
// queued time. manage.modal.tsx draws this in place of upstream's sentence;
// published posts keep upstream's republish question.
import { FC } from 'react';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';

export const OursPastDateQuestion: FC<{
  posts: { posts?: { publishDate?: string | Date }[] }[];
}> = ({ posts }) => {
  const t = useT();
  const queued = posts.find((p) => p.posts?.[0]?.publishDate)?.posts?.[0]?.publishDate;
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
