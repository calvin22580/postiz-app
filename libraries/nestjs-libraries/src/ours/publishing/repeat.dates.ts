// OURS (2026-12-24): the dates of a repeating post. Upstream adds 24 hours for
// every day of the interval, so a post at 09:00 went out at 10:00 once the
// clocks went forward. It now keeps its time of day: every date is the first
// one's time, that many days later, on the owner's clock. The calendar, the list
// and the workflow all ask here, so they agree.
import type { PrismaClient } from '@prisma/client';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export type Repeat = { publishDate: Date | string; intervalInDays?: number | null };

// Kept, because making one is slow and the calendar asks for many dates.
const clocks = new Map<string, Intl.DateTimeFormat>();
const clock = (zone: string) => {
  if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'longOffset' }));
  return clocks.get(zone)!;
};
// How far the zone is ahead of UTC at that moment: "GMT", "GMT+01:00".
const offsetAt = (zone: string, at: number) => {
  const name = clock(zone).formatToParts(at).find(({ type }) => type === 'timeZoneName')!.value;
  const [, sign, hours, minutes] = name.match(/([+-])(\d\d):(\d\d)/) || [];
  return sign ? (sign === '-' ? -1 : 1) * (+hours * 60 + +minutes) * MINUTE : 0;
};

// The day it is in the zone, as a number.
export const dayIn = (zone: string, at: number) => Math.floor((at + offsetAt(zone, at)) / DAY);

const known = (zone?: string | null) => {
  try {
    return !!zone && !!clock(zone);
  } catch {
    return false;
  }
};

// The time zone the owner chose in Settings, or the service's own. A post has
// one set of dates, whoever of the team looks at it.
export async function repeatZone(db: Pick<PrismaClient, 'userOrganization'>, organizationId: string) {
  const owner = await db.userOrganization.findFirst({
    where: { organizationId, role: 'SUPERADMIN', disabled: false },
    orderBy: { createdAt: 'asc' },
    select: { user: { select: { timezoneName: true } } },
  });
  const zone = owner?.user?.timezoneName;
  return known(zone) ? zone! : captionTimezone();
}

function datesOf({ publishDate, intervalInDays }: Repeat, zone: string) {
  const offset = (at: number) => offsetAt(zone, at);
  const first = +new Date(publishDate);
  const before = offset(first);
  const step = intervalInDays! * DAY;
  // The first date's time on the clock, `index` intervals later.
  const date = (index: number) => {
    const local = first + before + index * step;
    const after = offset(local - before);
    if (after === before) return local - before;
    // A time the clocks jump over is an hour later that day.
    return offset(local - after) === after ? local - after : local - Math.min(before, after);
  };
  // The first one from `from` on.
  const indexFrom = (from: number) => {
    let index = Math.max(0, Math.floor((from - first) / step) - 1);
    while (date(index) < from) index++;
    return index;
  };
  return { date, indexFrom };
}

export function repeatFrom(post: Repeat, zone: string, from: Date | number) {
  const { date, indexFrom } = datesOf(post, zone);
  return new Date(date(indexFrom(+from)));
}

export function repeatsBetween(post: Repeat, zone: string, from: Date | number, to: Date | number) {
  const { date, indexFrom } = datesOf(post, zone);
  const dates: Date[] = [];
  for (let index = indexFrom(+from); date(index) <= +to; index++) dates.push(new Date(date(index)));
  return dates;
}

// The last one up to `until`, or the first of all.
export function repeatLast(post: Repeat, zone: string, until: number) {
  const { date, indexFrom } = datesOf(post, zone);
  return date(Math.max(0, indexFrom(until + 1) - 1));
}
