// OURS (2026-12-24): Month shows six whole weeks, Monday to Sunday, so its
// first and last rows hold days of the months either side (28–31 December
// when viewing January). Upstream fetched only the month itself, so those
// days looked free even when posts were due on them (QA R21-001). Month now
// fetches every day its grid shows. The grid is worked out as upstream's
// MonthView does it: from the Monday on or before the 1st, 42 days. Day, Week
// and List keep upstream's range. The calendar's own startDate and endDate
// (the URL, the title, moving between months) stay the month itself.
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';

export const MONTH_GRID_DAYS = 42;

// Dates are calendar days (YYYY-MM-DD) out. The month is read with upstream's
// newDayjs, in the user's time zone, exactly as MonthView reads it (so a
// startDate given as an instant picks the same month), and the grid's first
// day is found with day(), which needs no plugin: this file extends nothing,
// so it can't change the order upstream's dayjs plugins are set up in.
export function calendarFetchRange(filters: {
  display: string;
  startDate: string;
  endDate: string;
}) {
  if (filters.display !== 'month') {
    return { startDate: filters.startDate, endDate: filters.endDate };
  }
  const first = newDayjs(filters.startDate).startOf('month');
  // day() is 0 on Sunday; the grid starts on the Monday on or before the 1st
  const gridStart = first.subtract((first.day() + 6) % 7, 'day');
  return {
    startDate: gridStart.format('YYYY-MM-DD'),
    endDate: gridStart.add(MONTH_GRID_DAYS - 1, 'day').format('YYYY-MM-DD'),
  };
}
