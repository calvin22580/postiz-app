// OURS (2026-12-21): dragging a post onto a month cell keeps its time of day,
// in the user's time zone, and never lands in the past.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { calendarDropDate, droppedInOwnCell, recheckDropDate } from './calendar.drop';

vi.mock('@gitroom/react/helpers/delete.dialog', () => ({ deleteDialog: vi.fn() }));

// A machine outside the zones below, so every date here goes through our
// time zone support rather than the machine's clock.
const machineTimezone = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';

let tz: typeof import('@gitroom/frontend/components/layout/set.timezone');
beforeAll(async () => {
  tz = await import('@gitroom/frontend/components/layout/set.timezone');
});
afterAll(() => {
  tz.setUserTimezone(null);
  if (machineTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = machineTimezone;
});

// The user's time zone is the machine's own, so dates are plain dayjs ones
// (setUserTimezone keeps no time zone of its own then).
const inMachineTimezone = (timezone: string, run: () => void) => {
  process.env.TZ = timezone;
  tz.setUserTimezone(timezone);
  try {
    run();
  } finally {
    process.env.TZ = 'America/Los_Angeles';
    tz.setUserTimezone(null);
  }
};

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

it('keeps the end of the day in its last minute', () => {
  tz.setUserTimezone('Europe/London');
  expect(drop('2026-12-21', '2026-12-22T04:00:00', '2026-12-21T23:59:30Z')).toBe('2026-12-21T23:59:59');
});

// Every minute of a day, for posts at times around the clock changes: the date
// is later than now (to the second the calendar sends) and on the same day.
const neverPast = (day: string, utcStart: string) => {
  const start = Date.parse(utcStart);
  for (const post of ['00:30', '01:30', '02:30', '04:00', '23:59']) {
    const publishDate = tz.newDayjs(`2020-01-15T${post}:00`).utc().format('YYYY-MM-DDTHH:mm:ss');
    for (let minute = 0; minute < 25 * 60; minute++) {
      const now = start + minute * 60000 + 30000;
      if (tz.newDayjs(now).format('YYYY-MM-DD') !== day) continue;
      const date = calendarDropDate(cell(day), 'month', tz.fromUtc(publishDate), now);
      expect(Math.floor(date.valueOf() / 1000) * 1000, `${post} at ${new Date(now).toISOString()}`).toBeGreaterThan(now);
      expect(date.format('YYYY-MM-DD')).toBe(day);
    }
  }
};

it('never returns a time in the past for any minute of today', () => {
  tz.setUserTimezone('Europe/London');
  neverPast('2026-12-21', '2026-12-21T00:00:00Z');
});

it('never returns a time in the past on either clock change, in the user time zone', () => {
  tz.setUserTimezone('Europe/London');
  neverPast('2026-10-25', '2026-10-24T23:00:00Z');
  neverPast('2027-03-28', '2027-03-28T00:00:00Z');
});

it('never returns a time in the past on either clock change, in the machine time zone', () => {
  inMachineTimezone('Europe/London', () => {
    neverPast('2026-10-25', '2026-10-24T23:00:00Z');
    neverPast('2027-03-28', '2027-03-28T00:00:00Z');
  });
});

it('ten minutes from now inside the repeated hour of the autumn clock change', () => {
  tz.setUserTimezone('Europe/London');
  // 01:55:30 BST, the first 01:55: ten minutes on is 01:05 GMT, the second 01:05
  expect(drop('2026-10-25', '2026-10-26T00:30:00', '2026-10-25T00:55:30Z')).toBe('2026-10-25T01:05:00');
  // 01:15:30 GMT, the second 01:15: 01:25 GMT, not 01:25 BST fifty minutes ago
  expect(drop('2026-10-25', '2026-10-26T00:30:00', '2026-10-25T01:15:30Z')).toBe('2026-10-25T01:25:00');
});

it('ten minutes from now inside the repeated hour when the user time zone is the machine one', () => {
  inMachineTimezone('Europe/London', () => {
    expect(drop('2026-10-25', '2026-10-26T00:30:00', '2026-10-25T00:55:30Z')).toBe('2026-10-25T01:05:00');
    expect(drop('2026-10-25', '2026-10-26T00:30:00', '2026-10-25T01:15:30Z')).toBe('2026-10-25T01:25:00');
  });
});

it('keeps the time of day on the clock-change days when it is still ahead', () => {
  tz.setUserTimezone('Europe/London');
  // a repeated 01:30 is the first one (BST), like the rest of the calendar
  expect(drop('2026-10-25', '2026-10-20T00:30:00', '2026-10-24T09:00:00Z')).toBe('2026-10-25T00:30:00');
  // once the first 01:30 has passed, ten minutes from now rather than the past
  expect(drop('2026-10-25', '2026-10-20T00:30:00', '2026-10-25T01:00:30Z')).toBe('2026-10-25T01:10:00');
  // a skipped 01:30 is 02:30 BST, kept while it is ahead
  expect(drop('2027-03-28', '2027-03-20T01:30:00', '2027-03-28T00:50:30Z')).toBe('2027-03-28T01:30:00');
  expect(drop('2027-03-28', '2027-03-20T01:30:00', '2027-03-28T01:45:30Z')).toBe('2027-03-28T01:55:00');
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

// Upstream asks "already published?" first, and the owner can answer late.
it('shows a kept time that passed during the question again before it is sent', async () => {
  tz.setUserTimezone('Europe/London');
  const ask = vi.mocked(deleteDialog).mockReset();
  const t = (_key: string, fallback: string) => fallback;
  const day = '2026-12-21';
  const kept = () => calendarDropDate(cell(day), 'month', tz.fromUtc('2026-12-21T10:05:00'), clock);
  let clock = Date.parse('2026-12-21T10:04:00Z');
  const shown = kept();
  expect(shown.utc().format('HH:mm')).toBe('10:05');
  // Answered at 10:04:30: still ahead, sent as shown, nothing asked.
  clock = Date.parse('2026-12-21T10:04:30Z');
  expect(await recheckDropDate(shown, kept, 'month', t, () => clock)).toBe(shown);
  // Answered at 10:06: ten minutes from now is offered, and sent once accepted.
  clock = Date.parse('2026-12-21T10:06:00Z');
  ask.mockResolvedValueOnce(true);
  const accepted = await recheckDropDate(shown, kept, 'month', t, () => clock);
  expect(accepted?.utc().format('HH:mm')).toBe('10:16');
  expect(ask).toHaveBeenCalledOnce();
  expect(ask.mock.calls[0][0]).toContain('21/12/2026 10:16');
  // Declined: nothing is sent.
  ask.mockResolvedValueOnce(false);
  expect(await recheckDropDate(shown, kept, 'month', t, () => clock)).toBeNull();
  // The day itself is over: there is no time left to offer.
  clock = Date.parse('2026-12-22T00:00:01Z');
  expect(await recheckDropDate(shown, kept, 'month', t, () => clock)).toBeNull();
  expect(ask).toHaveBeenCalledTimes(2);
  // Week and day slots are upstream's: left as they are.
  expect(await recheckDropDate(shown, kept, 'week', t, () => clock)).toBe(shown);
});

// QA R19-004: what WeekView passes for an hour cell and DayView for a slot
const weekCell = (day: string, hour: number) => tz.newDayjs(day).hour(hour).startOf('hour');
const daySlot = (day: string, time: number) => tz.newDayjs(day).hour(Math.floor(time / 60)).minute(time % 60);

it('does nothing when a Week card at 13:45 is dropped back in its own hour (R19-004)', () => {
  tz.setUserTimezone('Europe/London');
  const post = tz.fromUtc('2026-12-25T13:45:00');
  // the date upstream's hour cell would send: the full hour, 45 minutes early
  expect(calendarDropDate(weekCell('2026-12-25', 13), 'week', post).format('HH:mm')).toBe('13:00');
  expect(droppedInOwnCell(weekCell('2026-12-25', 13), 'week', post)).toBe(true);
  // another hour or another day still moves it to that hour's start
  expect(droppedInOwnCell(weekCell('2026-12-25', 14), 'week', post)).toBe(false);
  expect(droppedInOwnCell(weekCell('2026-12-25', 12), 'week', post)).toBe(false);
  expect(droppedInOwnCell(weekCell('2026-12-26', 13), 'week', post)).toBe(false);
});

it('finds the own hour in the user time zone, not UTC or the machine', () => {
  tz.setUserTimezone('Asia/Tokyo');
  // 13:45 in Tokyo is 04:45 UTC
  const post = tz.fromUtc('2026-12-25T04:45:00');
  expect(droppedInOwnCell(weekCell('2026-12-25', 13), 'week', post)).toBe(true);
  expect(droppedInOwnCell(weekCell('2026-12-25', 4), 'week', post)).toBe(false);
});

it('does nothing when a Day card is dropped back in its own slot', () => {
  tz.setUserTimezone('Europe/London');
  const post = tz.fromUtc('2026-12-25T13:45:00');
  expect(droppedInOwnCell(daySlot('2026-12-25', 13 * 60 + 45), 'day', post)).toBe(true);
  expect(droppedInOwnCell(daySlot('2026-12-25', 13 * 60), 'day', post)).toBe(false);
});

it('does nothing when a Month card is dropped back on its own day, and moves it to another', () => {
  tz.setUserTimezone('Europe/London');
  const post = tz.fromUtc('2026-12-25T13:45:00');
  expect(droppedInOwnCell(cell('2026-12-25'), 'month', post)).toBe(true);
  expect(droppedInOwnCell(cell('2026-12-26'), 'month', post)).toBe(false);
  // a day in another month is another cell too
  expect(droppedInOwnCell(cell('2027-01-25'), 'month', post)).toBe(false);
});

it('treats a card with no known date as dropped elsewhere', () => {
  tz.setUserTimezone('Europe/London');
  expect(droppedInOwnCell(weekCell('2026-12-25', 13), 'week')).toBe(false);
  expect(droppedInOwnCell(weekCell('2026-12-25', 13), 'week', tz.fromUtc('not a date'))).toBe(false);
});

// A daily post at 13:45 shows one card a day, all with the same post id. Each
// card carries the date of the cell it is shown in (CalendarItem's `date`).
it('does nothing when a later occurrence of a repeating post is dropped back in its own cell', () => {
  tz.setUserTimezone('Europe/London');
  const first = tz.fromUtc('2026-12-24T13:45:00');
  // Week: Saturday's card is in Saturday's 13:00 cell, not Thursday's
  const saturday = weekCell('2026-12-26', 13);
  expect(droppedInOwnCell(saturday, 'week', saturday)).toBe(true);
  expect(droppedInOwnCell(saturday, 'week', first)).toBe(false);
  // Day: the card's slot is its own minute
  const slot = daySlot('2026-12-26', 13 * 60 + 45);
  expect(droppedInOwnCell(slot, 'day', slot)).toBe(true);
  // Month: the card's day
  expect(droppedInOwnCell(cell('2026-12-26'), 'month', cell('2026-12-26'))).toBe(true);
});

it('moves a later occurrence dragged onto another occurrence’s cell', () => {
  tz.setUserTimezone('Europe/London');
  const first = tz.fromUtc('2026-12-24T13:45:00');
  // Saturday's card dropped on Thursday's cell, where the first occurrence is
  expect(droppedInOwnCell(weekCell('2026-12-24', 13), 'week', weekCell('2026-12-26', 13))).toBe(false);
  expect(droppedInOwnCell(weekCell('2026-12-24', 13), 'week', first)).toBe(true);
  expect(droppedInOwnCell(daySlot('2026-12-24', 13 * 60 + 45), 'day', daySlot('2026-12-26', 13 * 60 + 45))).toBe(false);
  expect(droppedInOwnCell(cell('2026-12-24'), 'month', cell('2026-12-26'))).toBe(false);
});

it('treats a card date that is not a date as dropped elsewhere', () => {
  tz.setUserTimezone('Europe/London');
  expect(droppedInOwnCell(weekCell('2026-12-25', 13), 'week', '2026-12-25T13:45:00' as never)).toBe(false);
});
