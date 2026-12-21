// OURS (2026-12-21): dragging a post onto a month cell keeps its time of day,
// in the user's time zone, and never lands in the past.
import { beforeAll, expect, it } from 'vitest';
import { calendarDropDate } from './calendar.drop';

// A machine outside the zones below, so every date here goes through our
// time zone support rather than the machine's clock.
process.env.TZ = 'America/Los_Angeles';

let tz: typeof import('@gitroom/frontend/components/layout/set.timezone');
beforeAll(async () => {
  tz = await import('@gitroom/frontend/components/layout/set.timezone');
});

// what MonthView passes for a day, and what the calendar shows for a post
const cell = (day: string) => tz.newDayjs(day).endOf('day');
const drop = (day: string, publishDate: string, now: string, display = 'month') =>
  calendarDropDate(cell(day), display, tz.fromUtc(publishDate), Date.parse(now))
    .utc().format('YYYY-MM-DDTHH:mm:ss');

it('keeps 07:15 when a post moves from 24/12 to 25/12 (R02-003)', () => {
  tz.setUserTimezone('Europe/London');
  expect(drop('2026-12-25', '2026-12-24T07:15:00', '2026-12-21T09:00:00Z')).toBe('2026-12-25T07:15:00');
});

it('keeps the wall clock of the user time zone, not UTC or the machine', () => {
  tz.setUserTimezone('Asia/Tokyo');
  // 07:15 in Tokyo is 22:15 UTC the day before
  expect(drop('2026-12-25', '2026-12-23T22:15:00', '2026-12-21T09:00:00Z')).toBe('2026-12-24T22:15:00');
  tz.setUserTimezone('Europe/London');
  // 09:30 in July (BST) moved to a winter day is still 09:30 there
  expect(drop('2026-12-28', '2026-07-01T08:30:00', '2026-12-21T09:00:00Z')).toBe('2026-12-28T09:30:00');
});

it('keeps a time later today when that time is still ahead', () => {
  tz.setUserTimezone('Europe/London');
  expect(drop('2026-12-21', '2026-12-22T16:00:00', '2026-12-21T09:00:00Z')).toBe('2026-12-21T16:00:00');
});

it('moves a time already passed today to ten minutes from now', () => {
  tz.setUserTimezone('Europe/London');
  // tomorrow 04:00 dropped on today at 10:03:30
  expect(drop('2026-12-21', '2026-12-22T04:00:00', '2026-12-21T10:03:30Z')).toBe('2026-12-21T10:13:00');
});

it('keeps the end of the day when ten minutes from now is tomorrow', () => {
  tz.setUserTimezone('Europe/London');
  expect(drop('2026-12-21', '2026-12-22T04:00:00', '2026-12-21T23:55:00Z')).toBe('2026-12-21T23:59:59');
});

it('never returns a time in the past for any minute of today', () => {
  tz.setUserTimezone('Europe/London');
  const start = Date.parse('2026-12-21T00:00:00Z');
  for (let minute = 0; minute < 24 * 60; minute += 7) {
    const now = start + minute * 60000 + 30000;
    const date = calendarDropDate(cell('2026-12-21'), 'month', tz.fromUtc('2026-12-22T04:00:00'), now);
    expect(date.valueOf()).toBeGreaterThan(now);
    expect(date.format('YYYY-MM-DD')).toBe('2026-12-21');
  }
});

it('follows the clocks going forward like the rest of the calendar', () => {
  tz.setUserTimezone('Europe/London');
  // 01:30 does not exist in London on 28/03/2027; it moves forward to 02:30 BST
  expect(drop('2027-03-28', '2027-03-20T01:30:00', '2026-12-21T09:00:00Z')).toBe('2027-03-28T01:30:00');
});

it('leaves week and day cells and unknown posts as upstream had them', () => {
  tz.setUserTimezone('Europe/London');
  const hour = tz.newDayjs('2026-12-25T11:00:00');
  expect(calendarDropDate(hour, 'week', tz.fromUtc('2026-12-24T07:15:00'))).toBe(hour);
  expect(calendarDropDate(hour, 'day', tz.fromUtc('2026-12-24T07:15:00'))).toBe(hour);
  const day = cell('2026-12-25');
  expect(calendarDropDate(day, 'month', undefined)).toBe(day);
});
