'use client';
// OURS (2026-12-22): a repeating post in Calendar → List is listed once, at its
// next date (ours/publishing/repeating.posts.ts, QA R11-001), so its row says
// how often it repeats, in the words of the composer's Repeat Post choices
// (components/launches/repeat.component.tsx). Called from upstream's calendar
// card by one marked line; renders nothing for a post that doesn't repeat, or
// for a failed one, whose series has stopped (the list shows it at the date
// it failed on).
import { FC } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { RepeatIcon } from '@gitroom/frontend/components/ui/icons';

dayjs.extend(utc);

type T = (key: string, fallback: string, options?: Record<string, unknown>) => string;

export const repeatText = (t: T, intervalInDays?: number | null) => {
  if (!intervalInDays || intervalInDays < 1) return '';
  switch (intervalInDays) {
    case 1: return t('ours_repeats_every_day', 'Repeats every day');
    case 2: return t('ours_repeats_every_two_days', 'Repeats every two days');
    case 3: return t('ours_repeats_every_three_days', 'Repeats every three days');
    case 4: return t('ours_repeats_every_four_days', 'Repeats every four days');
    case 5: return t('ours_repeats_every_five_days', 'Repeats every five days');
    case 6: return t('ours_repeats_every_six_days', 'Repeats every six days');
    case 7: return t('ours_repeats_every_week', 'Repeats every week');
    case 14: return t('ours_repeats_every_two_weeks', 'Repeats every two weeks');
    // the composer's "Month" is every 30 days
    case 30: return t('ours_repeats_every_month', 'Repeats every month (30 days)');
    default:
      return t('ours_repeats_every_n_days', 'Repeats every {{days}} days', { days: intervalInDays });
  }
};

// Whether a List row shows the marker; the card also keeps a line for its
// text below it then.
export const showsRepeat = (intervalInDays?: number | null, state?: string) =>
  state !== 'ERROR' && !!intervalInDays && intervalInDays >= 1;

// Whether this card's own date has gone out: the green tick and ring. A
// repeating post is one row, published from its first date on, shown again at
// each date still to come.
export const hasGoneOut = (post: { state: string; publishDate: string | Date; intervalInDays?: number | null }) =>
  post.state === 'PUBLISHED' && !(post.intervalInDays && dayjs.utc(post.publishDate).isAfter(dayjs()));

export const RepeatMarker: FC<{ intervalInDays?: number | null; state?: string }> = ({ intervalInDays, state }) => {
  const t = useT() as unknown as T;
  const text = showsRepeat(intervalInDays, state) ? repeatText(t, intervalInDays) : '';
  return text ? (
    <div
      className="flex items-center gap-[4px] text-start text-[12px] text-textItemBlur"
      data-testid="repeat-marker"
    >
      <RepeatIcon size={14} aria-hidden="true" />
      <span>{text}</span>
    </div>
  ) : null;
};
