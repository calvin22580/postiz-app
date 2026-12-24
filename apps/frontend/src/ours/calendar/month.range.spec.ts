// OURS (2026-12-24): Month fetches every day its six-week grid shows, so the
// days of the months either side show their posts (QA R21-001).
import { afterAll, describe, expect, it } from 'vitest';
import { calendarFetchRange, MONTH_GRID_DAYS } from './month.range';

// A machine far from London, so a local-time slip would move a day.
const machineTimezone = process.env.TZ;
process.env.TZ = 'Pacific/Kiritimati';
afterAll(() => {
  if (machineTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = machineTimezone;
});

const month = (startDate: string, endDate: string) =>
  calendarFetchRange({ display: 'month', startDate, endDate });

describe('calendarFetchRange', () => {
  it('fetches from the Monday before January to the last day of its grid', () => {
    // 1 January 2027 is a Friday: the first row starts on Monday 28 December
    expect(month('2027-01-01', '2027-01-31')).toEqual({
      startDate: '2026-12-28',
      endDate: '2027-02-07',
    });
  });

  // second review: a startDate given as an instant is read as MonthView
  // reads it, in the user's time zone (London by default)
  it('reads an instant in the user\'s time zone, as MonthView does', () => {
    expect(month('2027-01-01T00:30:00Z', '2027-01-31')).toEqual({
      startDate: '2026-12-28',
      endDate: '2027-02-07',
    });
  });

  it('includes the January days shown under December', () => {
    // 1 December 2026 is a Tuesday; the sixth row ends on Sunday 10 January
    expect(month('2026-12-01', '2026-12-31')).toEqual({
      startDate: '2026-11-30',
      endDate: '2027-01-10',
    });
  });

  it('starts on the 1st when the month starts on a Monday', () => {
    expect(month('2027-02-01', '2027-02-28')).toEqual({
      startDate: '2027-02-01',
      endDate: '2027-03-14',
    });
  });

  it('starts six days back when the month starts on a Sunday', () => {
    // 1 August 2027 is a Sunday
    expect(month('2027-08-01', '2027-08-31').startDate).toBe('2027-07-26');
  });

  it('always covers the 42 days MonthView draws, across the clock changes', () => {
    for (const first of ['2027-03-01', '2027-10-01', '2028-02-01']) {
      const { startDate, endDate } = month(first, first);
      const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
      expect(days).toBe(MONTH_GRID_DAYS);
    }
  });

  it('works from any day of the month, as an old link may carry', () => {
    expect(month('2027-01-15', '2027-01-15')).toEqual(month('2027-01-01', '2027-01-31'));
  });

  it("leaves Day, Week and List on upstream's range", () => {
    for (const display of ['day', 'week', 'list']) {
      expect(
        calendarFetchRange({ display, startDate: '2026-12-28', endDate: '2027-01-03' })
      ).toEqual({ startDate: '2026-12-28', endDate: '2027-01-03' });
    }
  });
});
