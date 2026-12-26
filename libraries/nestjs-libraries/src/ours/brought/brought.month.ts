// OURS: calendar months in the business's time zone, for "What this brought
// you". A month is written YYYY-MM.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezone);

export const isMonth = (s: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(s);

export const monthOf = (date: Date, tz: string) => dayjs(date).tz(tz).format('YYYY-MM');

export const monthPlus = (month: string, n: number) => dayjs(`${month}-01`).add(n, 'month').format('YYYY-MM');

export const dayStart = (day: string, tz: string) => dayjs.tz(day, tz).toDate();

// From its first moment up to, not including, the next month's.
export const monthRange = (month: string, tz: string) => ({
  from: dayStart(`${month}-01`, tz),
  to: dayStart(`${monthPlus(month, 1)}-01`, tz),
});
