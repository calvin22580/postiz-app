// OURS (2026-12-24): Month shows six whole weeks, Monday to Sunday, so its
// first and last rows hold days of the months either side (28–31 December
// when viewing January). Upstream fetched only the month itself, so those
// days looked free even when posts were due on them (QA R21-001). Month now
// fetches every day its grid shows. The grid is worked out as upstream's
// MonthView does it: from the Monday on or before the 1st, 42 days. Day, Week
// and List keep upstream's range. The calendar's own startDate and endDate
// (the URL, the title, moving between months) stay the month itself.
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import utc from 'dayjs/plugin/utc';

dayjs.extend(isoWeek);
dayjs.extend(utc);

export const MONTH_GRID_DAYS = 42;

// Dates are calendar days (YYYY-MM-DD) in and out. The arithmetic runs on UTC
// days so neither the machine's nor the user's time zone, nor a clock change,
// can shift a day; the caller turns them into instants in the user's zone.
export function calendarFetchRange(filters: {
  display: string;
  startDate: string;
  endDate: string;
}) {
  if (filters.display !== 'month') {
    return { startDate: filters.startDate, endDate: filters.endDate };
  }
  const first = dayjs.utc(filters.startDate).startOf('month');
  const gridStart = first.subtract(first.isoWeekday() - 1, 'day');
  return {
    startDate: gridStart.format('YYYY-MM-DD'),
    endDate: gridStart.add(MONTH_GRID_DAYS - 1, 'day').format('YYYY-MM-DD'),
  };
}
