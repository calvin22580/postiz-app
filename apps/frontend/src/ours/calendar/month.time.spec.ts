// OURS (2026-12-27): clicking a day in Month opens the editor at that day's
// first free posting time, never at a random hour and never in the past.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { monthDayTime } from './month.time';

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

// what a channel gets when it is connected (integration.repository.ts): 09:20,
// 14:10 and 19:00 at the owner's offset, in minutes of the UTC day
const channel = (offset = 0) => ({
  time: [560, 850, 1140].map((time) => ({ time: time - offset })),
});
const BEFORE = '2026-01-01T09:00:00Z';
type Options = { channels?: Parameters<typeof monthDayTime>[1]; taken?: string[]; now?: string };
const open = (day: string, { channels = [channel()], taken = [], now = BEFORE }: Options = {}) =>
  monthDayTime(tz.newDayjs(day).endOf('day'), channels, taken.map((date) => tz.fromUtc(date)), Date.parse(now));
const shown = (...args: Parameters<typeof open>) => open(...args).format('YYYY-MM-DD HH:mm:ss');
const sent = (...args: Parameters<typeof open>) => open(...args).utc().format('YYYY-MM-DDTHH:mm:ss');

describe('a day clicked in Month', () => {
  it('opens at the day’s first posting time, every time', () => {
    tz.setUserTimezone('Europe/London');
    for (let i = 0; i < 20; i++) expect(shown('2027-01-06')).toBe('2027-01-06 09:20:00');
  });

  it('takes the next one when a post is already on it', () => {
    tz.setUserTimezone('Europe/London');
    expect(shown('2027-01-06', { taken: ['2027-01-06T09:20:00'] })).toBe('2027-01-06 14:10:00');
    // a post on another day, or at another minute, leaves it free
    expect(shown('2027-01-06', { taken: ['2027-01-07T09:20:00', '2027-01-06T09:25:00'] })).toBe('2027-01-06 09:20:00');
  });

  it('opens at ten when every posting time is taken, or there are none', () => {
    tz.setUserTimezone('Europe/London');
    const taken = ['2027-01-06T09:20:00', '2027-01-06T14:10:00', '2027-01-06T19:00:00'];
    expect(shown('2027-01-06', { taken })).toBe('2027-01-06 10:00:00');
    expect(shown('2027-01-06', { channels: [{ time: [] }] })).toBe('2027-01-06 10:00:00');
  });

  it('gives each further post on a full day a time of its own', () => {
    tz.setUserTimezone('Europe/London');
    const unset = { time: [{ time: 120 }, { time: 400 }, { time: 700 }] };
    for (const [channels, first] of [
      [[channel()], ['09:20', '14:10', '19:00', '10:00', '11:00', '12:00']],
      [[unset], ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00']],
    ] as const) {
      const taken: string[] = [];
      for (let i = 0; i < 60; i++) taken.push(sent('2027-01-06', { channels: [...channels], taken }));
      expect(taken.slice(0, 6).map((at) => at.slice(11, 16))).toEqual(first);
      expect(new Set(taken).size).toBe(60);
      expect(taken.every((at) => at.startsWith('2027-01-06T'))).toBe(true);
    }
    // late today: never earlier than ten minutes from now
    const now = '2027-01-06T20:03:30Z';
    expect(shown('2027-01-06', { now, taken: ['2027-01-06T20:13:00'] })).toBe('2027-01-06 21:13:00');
    expect(shown('2027-01-06', { now: '2027-01-06T23:30:00Z', taken: ['2027-01-06T23:40:00'] })).toBe('2027-01-06 23:41:00');
  });

  it('leaves out a switched-off channel, and the 02:00 no owner chose', () => {
    tz.setUserTimezone('Europe/London');
    const early = { time: [{ time: 300 }] };
    const unset = { time: [{ time: 120 }, { time: 400 }, { time: 700 }] };
    expect(shown('2027-01-06', { channels: [{ ...early, disabled: true }, channel()] })).toBe('2027-01-06 09:20:00');
    expect(shown('2027-01-06', { channels: [unset, channel()] })).toBe('2027-01-06 09:20:00');
    expect(shown('2027-01-06', { channels: [unset] })).toBe('2027-01-06 10:00:00');
    // the first time the owner adds sits beside those three
    expect(shown('2027-01-06', { channels: [{ time: [...unset.time, { time: 540 }] }] })).toBe('2027-01-06 09:00:00');
    // an early time the owner did choose is theirs to have
    expect(shown('2027-01-06', { channels: [early] })).toBe('2027-01-06 05:00:00');
  });

  it('knows upstream’s unset times', () => {
    const schema = readFileSync(join(__dirname, '../../../../../libraries/nestjs-libraries/src/database/prisma/schema.prisma'), 'utf8');
    expect(schema).toContain(String.raw`@default("[{\"time\":120}, {\"time\":400}, {\"time\":700}]")`);
  });
});

describe('today', () => {
  it('opens at the next posting time still ahead', () => {
    tz.setUserTimezone('Europe/London');
    expect(shown('2027-01-06', { now: '2027-01-06T10:03:30Z' })).toBe('2027-01-06 14:10:00');
    // no time to write it before 14:10
    expect(shown('2027-01-06', { now: '2027-01-06T14:05:00Z' })).toBe('2027-01-06 19:00:00');
  });

  it('opens ten minutes from now once the last one has passed', () => {
    tz.setUserTimezone('Europe/London');
    expect(shown('2027-01-06', { now: '2027-01-06T20:03:30Z' })).toBe('2027-01-06 20:13:00');
  });

  it('is never in the past and always on the minute, at any minute of any day', () => {
    for (const [zone, day, start] of [
      ['Europe/London', '2027-01-06', '2027-01-06T00:00:30Z'],
      ['Europe/London', '2027-03-28', '2027-03-28T00:00:30Z'],
      ['Europe/London', '2027-10-31', '2027-10-30T23:00:30Z'],
      ['America/New_York', '2027-11-07', '2027-11-07T04:00:30Z'],
    ]) {
      tz.setUserTimezone(zone);
      const cell = tz.newDayjs(day).endOf('day').valueOf();
      for (const channels of [[channel()], [{ time: [] }]]) {
        for (let now = Date.parse(start); now <= cell; now += 60000) {
          const at = open(day, { channels, now: new Date(now).toISOString() });
          expect(at.valueOf()).toBeGreaterThan(now + 9 * 60000);
          expect(at.valueOf() % 60000).toBe(0);
        }
      }
    }
  });
});

describe('time zones and the days the clocks change', () => {
  it('stays on the day clicked, wherever the owner is', () => {
    // 09:20 in Tokyo is 00:20 UTC; in Auckland it is the evening before
    tz.setUserTimezone('Asia/Tokyo');
    expect(shown('2027-01-06', { channels: [channel(540)] })).toBe('2027-01-06 09:20:00');
    tz.setUserTimezone('Pacific/Auckland');
    expect(shown('2027-01-06', { channels: [channel(780)] })).toBe('2027-01-06 09:20:00');
    expect(sent('2027-01-06', { channels: [channel(780)] })).toBe('2027-01-05T20:20:00');
    // 19:00 in Honolulu is 05:00 UTC the day after
    tz.setUserTimezone('Pacific/Honolulu');
    const taken = ['2027-01-06T19:20:00', '2027-01-07T00:10:00'];
    expect(sent('2027-01-06', { channels: [channel(-600)], taken })).toBe('2027-01-07T05:00:00');
  });

  it('offers the instant Create Post would, before and after the clocks change', () => {
    tz.setUserTimezone('Europe/London');
    // posting times are kept in UTC, so in summer they are an hour later here,
    // as in Day view and find-slot
    for (const day of ['2027-03-27', '2027-03-28', '2027-03-29', '2027-10-30', '2027-10-31', '2027-11-01']) {
      expect(sent(day)).toBe(`${day}T09:20:00`);
    }
    expect(shown('2027-03-27')).toBe('2027-03-27 09:20:00');
    expect(shown('2027-03-28')).toBe('2027-03-28 10:20:00');
    expect(shown('2027-10-31')).toBe('2027-10-31 09:20:00');
  });

  it('opens at ten by the owner’s clock on those days too', () => {
    tz.setUserTimezone('Europe/London');
    expect(sent('2027-03-28', { channels: [] })).toBe('2027-03-28T09:00:00');
    expect(sent('2027-10-31', { channels: [] })).toBe('2027-10-31T10:00:00');
  });

  it('is the same when the owner’s time zone is the machine’s own', () => {
    process.env.TZ = 'Europe/London';
    tz.setUserTimezone('Europe/London');
    try {
      expect(shown('2027-03-28')).toBe('2027-03-28 10:20:00');
      expect(shown('2027-10-31', { channels: [] })).toBe('2027-10-31 10:00:00');
    } finally {
      process.env.TZ = 'America/Los_Angeles';
    }
  });
});

// Upstream's Month cell opens the editor. Day and Week keep upstream's time.
it('is what a Month cell opens the editor with', () => {
  const calendar = readFileSync(join(__dirname, '../../components/launches/calendar.tsx'), 'utf8');
  expect(calendar).toMatch(/randomHour\s*\? monthDayTime\(getDate, integrations, postDates\.values\(\)\)/);
  expect(calendar).not.toContain('Math.random');
  expect(calendar.match(/randomHour=\{true\}/g)).toHaveLength(1);
});
