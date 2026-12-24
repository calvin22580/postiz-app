// OURS (2026-12-24): a repeating post keeps its time of day when the clocks change.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { repeatFrom, repeatLast, repeatsBetween, repeatZone } from './repeat.dates';

const LONDON = 'Europe/London';
const between = (publishDate: string, intervalInDays: number, zone: string, from: string, to: string) =>
  repeatsBetween({ publishDate, intervalInDays }, zone, new Date(from), new Date(to)).map((date) => date.toISOString().slice(0, 16));

describe('the dates of a repeating post', () => {
  it('stay at the same time on the clock', () => {
    // the clocks go forward on 28/03/2027
    expect(between('2027-03-20T09:00:00Z', 7, LONDON, '2027-03-01', '2027-04-10')).toEqual(['2027-03-20T09:00', '2027-03-27T09:00', '2027-04-03T08:00']);
    // and back on 31/10/2027
    expect(between('2027-10-29T08:00:00Z', 1, LONDON, '2027-10-30', '2027-11-01T12:00Z')).toEqual(['2027-10-30T08:00', '2027-10-31T09:00', '2027-11-01T09:00']);
  });

  it('stay on their day around midnight', () => {
    // half past eleven at night
    expect(between('2027-03-22T23:30:00Z', 7, LONDON, '2027-03-28', '2027-04-06')).toEqual(['2027-03-29T22:30', '2027-04-05T22:30']);
    // half past midnight in summer is the day before in UTC
    expect(between('2027-03-23T00:30:00Z', 7, LONDON, '2027-03-29', '2027-04-07')).toEqual(['2027-03-29T23:30', '2027-04-05T23:30']);
  });

  it('that the clocks jump over go out an hour later that day, and once when an hour comes twice', () => {
    expect(between('2027-03-27T01:30:00Z', 1, LONDON, '2027-03-27', '2027-03-30')).toEqual(['2027-03-27T01:30', '2027-03-28T01:30', '2027-03-29T00:30']);
    expect(between('2027-10-30T00:30:00Z', 1, LONDON, '2027-10-30', '2027-11-02')).toEqual(['2027-10-30T00:30', '2027-10-31T00:30', '2027-11-01T01:30']);
  });

  it('follow the rules of the zone, also one without a change or with half an hour', () => {
    expect(between('2027-03-13T14:00:00Z', 1, 'America/New_York', '2027-03-13', '2027-03-14T23:00Z')).toEqual(['2027-03-13T14:00', '2027-03-14T13:00']);
    expect(between('2027-03-27T04:30:00Z', 1, 'Asia/Kolkata', '2027-03-27', '2027-03-28T23:00Z')).toEqual(['2027-03-27T04:30', '2027-03-28T04:30']);
    expect(between('2027-04-03T22:00:00Z', 1, 'Australia/Lord_Howe', '2027-04-03', '2027-04-04T23:59Z')).toHaveLength(2);
    expect(between('2027-03-27T04:30:00Z', 1, 'UTC', '2027-03-27', '2027-03-28T23:00Z')).toEqual(['2027-03-27T04:30', '2027-03-28T04:30']);
  });

  it('come one after another for years, whatever the range starts with', () => {
    for (const zone of [LONDON, 'America/New_York', 'Australia/Sydney']) for (const hour of ['00:30', '01:30', '02:30', '09:00', '23:30']) {
      const post = { publishDate: `2026-06-10T${hour}:00Z`, intervalInDays: 1 };
      const dates = repeatsBetween(post, zone, new Date('2026-06-01'), new Date('2028-06-10T23:59Z')).map(Number);
      expect(dates).toHaveLength(732);
      for (let i = 1; i < dates.length; i++) {
        const gap = dates[i] - dates[i - 1];
        expect(gap).toBeGreaterThanOrEqual(22 * 3_600_000);
        expect(gap).toBeLessThanOrEqual(26 * 3_600_000);
        // the list and the workflow find the same dates as the calendar
        expect(+repeatFrom(post, zone, dates[i - 1] + 1)).toBe(dates[i]);
        expect(+repeatFrom(post, zone, dates[i])).toBe(dates[i]);
      }
      expect(repeatLast(post, zone, dates[300])).toBe(dates[300]);
      expect(repeatLast(post, zone, dates[300] - 1)).toBe(dates[299]);
      expect(repeatLast(post, zone, 0)).toBe(dates[0]);
    }
  });
});

describe('the time zone', () => {
  afterEach(() => vi.unstubAllEnvs());
  const zone = (timezoneName?: string | null) => {
    const findFirst = vi.fn(async (_: unknown) => (timezoneName === undefined ? null : { user: { timezoneName } }));
    return { findFirst, answer: repeatZone({ userOrganization: { findFirst } } as never, 'org-a') };
  };

  it('is the owner’s own choice, read for this organisation only', async () => {
    const { findFirst, answer } = zone('America/New_York');
    expect(await answer).toBe('America/New_York');
    expect(findFirst.mock.calls[0][0]).toMatchObject({ where: { organizationId: 'org-a', role: 'SUPERADMIN', disabled: false } });
  });

  it('is the service’s own without a choice, or with one nobody knows', async () => {
    for (const choice of [undefined, null, '', 'Nowhere/Land']) expect(await zone(choice).answer).toBe(LONDON);
    vi.stubEnv('OURS_DEFAULT_TIMEZONE', 'Europe/Dublin');
    expect(await zone(null).answer).toBe('Europe/Dublin');
  });
});
