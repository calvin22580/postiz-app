// OURS: calendar months in the business's time zone, for "What this brought
// you". A month is written YYYY-MM.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export const isMonth = (s: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);

export const monthOf = (date: Date, tz: string) => dayjs(date).tz(tz).format('YYYY-MM');
export const dayOf = (date: Date, tz: string) => dayjs(date).tz(tz).format('YYYY-MM-DD');

export const monthPlus = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

// From its first moment up to, not including, the next month's.
export const monthRange = (month: string, tz: string) => ({
  from: dayjs.tz(`${month}-01`, tz).toDate(),
  to: dayjs.tz(`${monthPlus(month, 1)}-01`, tz).toDate(),
});

const DAY = 24 * 60 * 60 * 1000;

// When a post went out in this month, or null. A repeating post is one row,
// with its first date, its interval and when it last went out; each time in
// between isn't kept, so it counts once in a month one of its dates falls in.
export const outIn = (
  post: { publishDate: Date; publishedAt: Date | null; intervalInDays: number | null },
  { from, to }: { from: Date; to: Date }
): Date | null => {
  const last = post.publishedAt ?? post.publishDate;
  const step = (post.intervalInDays || 0) * DAY;
  if (last >= from && last < to) return last;
  if (step <= 0 || last < from) return null;
  // the latest of its dates before the month ends
  const n = Math.floor((to.getTime() - 1 - post.publishDate.getTime()) / step);
  const date = new Date(post.publishDate.getTime() + n * step);
  return n >= 0 && date >= from ? date : null;
};
