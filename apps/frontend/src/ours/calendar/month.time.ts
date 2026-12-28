// OURS (2026-12-27): the time a new post starts at when a day is clicked in
// Month. Upstream picked a random hour, so posts went out at 03:59. It is now
// that day's first free posting time, the one Create Post would offer
// (GET /posts/find-slot), worked out from what the calendar already has, or
// ten in the morning when the day has none, or the first hour after it that is
// free, so two posts never start at the same minute.
import type { Dayjs } from 'dayjs';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
// time to write the post, as upstream's Week view gives the current hour
const SOON = 10 * MINUTE;
// What a channel has until its own times are set (postingTimes in
// schema.prisma): 02:00, 06:40 and 11:40 UTC. Nobody chose them, and they are
// still there beside the first time an owner adds.
const UNSET = [120, 400, 700];

type Channel = { disabled?: boolean; time: { time: number }[] };

// `cell` is the end of the day, as MonthView passes it.
export function monthDayTime(cell: Dayjs, channels: Channel[], taken: Iterable<Dayjs>, now = Date.now()) {
  const from = Math.max(cell.startOf('day').valueOf(), now + SOON);
  const busy = new Set(Array.from(taken, (date) => Math.floor(date.valueOf() / MINUTE)));
  const times = channels
    .filter((p) => !p.disabled)
    .map((p) => p.time.map(({ time }) => time))
    .flatMap((p) => (UNSET.every((time) => p.includes(time)) ? p.filter((time) => !UNSET.includes(time)) : p));

  // Posting times are minutes of the UTC day, and can run into the days either
  // side of it. As instants they are right on the days the clocks change too.
  const midnight = Math.floor(cell.valueOf() / DAY) * DAY;
  const free = [-2, -1, 0, 1, 2]
    .flatMap((day) => times.map((time) => midnight + day * DAY + time * MINUTE))
    .filter((at) => at >= from && at <= cell.valueOf() && !busy.has(at / MINUTE));

  const ten = cell.hour(10).startOf('hour').valueOf();
  // late today: ten minutes from now, to the minute
  const start = ten >= from ? ten : Math.floor(from / MINUTE) * MINUTE;
  // an hour on for each post already there, or a minute once those run out
  const other = [60 * MINUTE, MINUTE]
    .flatMap((step) => Array.from({ length: Math.ceil((cell.valueOf() - start) / step) }, (_, i) => start + i * step))
    .find((time) => !busy.has(time / MINUTE));
  const at = free.length ? Math.min(...free) : other ?? start;
  // moved by the instant: a wall clock is read as the earlier of two in the
  // hour that repeats when the clocks go back
  return cell.add(at - cell.valueOf(), 'millisecond');
}
