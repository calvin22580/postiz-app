// OURS (2026-12-21): a month cell stands for a whole day (its date is the end
// of that day), so a post dragged onto it keeps its own time of day. Week and
// day cells are one hour and keep upstream's slot. Dates stay in the user's
// time zone because they are set on the cell's own date.
import type { Dayjs } from 'dayjs';
import { useCallback } from 'react';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useToaster } from '@gitroom/react/toaster/toaster';

// the editor opens the current hour ten minutes ahead; the same margin here
const SOON = 10 * 60 * 1000;

export function calendarDropDate(cell: Dayjs, display: string, post?: Dayjs, now = Date.now()) {
  if (display !== 'month' || !post?.isValid()) return cell;

  const kept = cell.hour(post.hour()).minute(post.minute()).second(post.second()).millisecond(0);
  if (kept.valueOf() > now) return kept;

  // That time has already passed on this day (today): ten minutes from now,
  // to the minute, unless that runs past the day, where upstream's end of
  // the day stays. Never a time in the past. The minute is rounded on the
  // instant, not the wall clock: on the autumn clock change a wall clock
  // inside the repeated hour would be read as the earlier one, up to an hour
  // ago. Time zone offsets are whole minutes, so the wall clock is too.
  const target = Math.floor((now + SOON) / 60000) * 60000;
  const soon = cell.add(target - cell.valueOf(), 'millisecond');
  return soon.valueOf() < cell.valueOf() ? soon : cell;
}

type Translate = (key: string, fallback: string) => string;

// Upstream's "already published" question can stay open past a time of day
// kept above (dropped at 10:04 for 10:05, answered at 10:06). Before the date
// is sent, a passed time is worked out again and shown for the owner to
// accept, so a time they haven't seen is never sent. Null when they decline,
// or when even the new date has passed (the day is over). Week and day
// cells are upstream's and left alone.
export async function recheckDropDate(
  shown: Dayjs, again: () => Dayjs, display: string, t: Translate, now = () => Date.now()
) {
  while (display === 'month' && shown.valueOf() <= now()) {
    const next = again();
    if (next.valueOf() <= now()) return null;
    const accepted = await deleteDialog(
      t('ours_drop_time_passed', 'The time you chose passed while this question was open. Use the new time instead?') +
        ' ' + next.format('DD/MM/YYYY HH:mm'),
      t('ours_drop_time_use', 'Use the new time'),
      t('ours_drop_time_passed_title', 'That time has passed'),
      t('ours_drop_time_cancel', 'Don’t move it')
    );
    if (!accepted) return null;
    shown = next;
  }
  return shown;
}

// OURS (2026-12-22): QA R13-003. A drag the server refuses (a channel
// disabled since, or a time that has passed) left the card where it was with
// no word of why. The calendar cell's move (useCalendarMove) goes through
// this, so a refusal meant for the owner (calendarRefused, the editor's own
// words) is shown.
export function useShownRefusals<F extends (...args: any[]) => Promise<Response>>(fetch: F): F {
  const { show } = useToaster(); // a new object every render; show is the same
  return useCallback(
    (async (...args: Parameters<F>) => {
      const response = await fetch(...args);
      if (response.status === 400) {
        const body = await response.clone().json().catch(() => null);
        if (body?.calendarRefused && typeof body.message === 'string') show(body.message, 'warning');
      }
      return response;
    }) as F,
    [fetch, show]
  );
}
