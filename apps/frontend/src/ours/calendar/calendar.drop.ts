// OURS (2026-12-21): a month cell stands for a whole day (its date is the end
// of that day), so a post dragged onto it keeps its own time of day. Week and
// day cells are one hour and keep upstream's slot. Dates stay in the user's
// time zone because they are set on the cell's own date.
import type { Dayjs } from 'dayjs';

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
