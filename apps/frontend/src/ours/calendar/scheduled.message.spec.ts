// OURS (2026-12-27): what the editor says once a new post is saved.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
dayjs.extend(utc);

const mock = vi.hoisted(() => ({ us: false }));
vi.mock('@gitroom/frontend/components/launches/helpers/isuscitizen.utils', () => ({ isUSCitizen: () => mock.us }));

import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { scheduledMessage } from './scheduled.message';

const t = ((_key: string, text: string, values: Record<string, unknown> = {}) =>
  text.replace(/{{(\w+)}}/g, (_match, name) => String(values[name]))) as Parameters<typeof scheduledMessage>[0];
const say = (over: Partial<Parameters<typeof scheduledMessage>[1]> = {}) =>
  scheduledMessage(
    t,
    { type: 'schedule', date: '2027-07-01T08:00:00', posts: [{ integration: { id: 'York' } }, { integration: { id: 'Hull' } }], ...over },
    (ids) => ids.join(', ')
  );

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T10:00:00Z') });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  setUserTimezone('Europe/London');
  mock.us = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says when and where, on the owner’s clock', () => {
  expect(say()).toBe('Scheduled for 01/07/2027 at 09:00 on York, Hull');
  mock.us = true;
  expect(say()).toBe('Scheduled for 07/01/2027 at 09:00 AM on York, Hull');
});

it('says when the next one goes out if there are more times than one', () => {
  expect(say({ inter: 7 })).toBe('Scheduled for York, Hull. The next one goes out on 01/07/2027 at 09:00.');
  expect(say({ posts: [{ integration: { id: 'York' } }, { integration: { id: 'Hull' }, date: '2027-01-02T09:30:00' }] })).toBe(
    'Scheduled for Hull, York. The next one goes out on 02/01/2027 at 09:30.'
  );
});

it('says a repeating post waits for its next date, unless it is only just late', () => {
  expect(say({ inter: 7, date: '2026-12-24T09:00:00' })).toBe(
    'Scheduled for York, Hull. The next one goes out on 31/12/2026 at 09:00.'
  );
  expect(say({ inter: 7, date: '2026-12-27T09:00:00' })).toBe('Posting now to York, Hull');
});

it('says which goes now and which later', () => {
  expect(say({ posts: [{ integration: { id: 'York' }, date: '2026-12-27T09:00:00' }, { integration: { id: 'Hull' } }] })).toBe(
    'Posting now to York. Scheduled for 01/07/2027 at 09:00 on Hull'
  );
});

it('doesn’t call a post scheduled when it goes out now, or not at all', () => {
  expect(say({ type: 'now' })).toBe('Posting now to York, Hull');
  expect(say({ date: '2026-12-27T09:00:00' })).toBe('Posting now to York, Hull');
  expect(say({ type: 'draft' })).toBe('Saved as a draft. It won’t go out until you schedule it.');
});
