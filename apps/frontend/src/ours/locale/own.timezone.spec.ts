// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { WhoseTimes, withOwnTimezone } from './own.timezone';

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, text: string, values: Record<string, string> = {}) =>
    text.replace(/{{(\w+)}}/g, (_, name) => values[name]),
}));

const browser = (timeZone: string) => {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone };
  });
};
const owner = { id: 'user', role: 'SUPERADMIN', createdAt: new Date().toISOString(), timezoneName: null as string | null };
const fetch = vi.fn();

beforeEach(() => {
  localStorage.clear();
  fetch.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  setUserTimezone(null);
});

it('saves the time zone of a new owner outside the UK, once', async () => {
  browser('America/New_York');
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: 'America/New_York' });
  expect(fetch).toHaveBeenCalledWith('/user/timezone', expect.objectContaining({ method: 'POST', body: '{"timezoneName":"America/New_York"}' }));
  // "Automatic" chosen in Settings since
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: null });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps “Automatic” when the page was left before the save was answered', async () => {
  browser('America/New_York');
  await withOwnTimezone({ ...owner, timezoneName: 'America/New_York' }, fetch);
  // "Automatic" chosen in Settings since
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: null });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['an owner who has been here longer', 'America/New_York', { createdAt: '2026-12-01T10:00:00.000Z' }],
  ['one who chose a time zone', 'America/New_York', { timezoneName: 'Asia/Dubai' }],
  ['someone in another owner’s team', 'Asia/Manila', { role: 'USER' }],
  ['a customer’s account one of us is looking at', 'America/New_York', { impersonate: true }],
  ['London', 'Europe/London', {}],
  ['the same times all year', 'Europe/Jersey', {}],
  ['a browser that hides its place', 'UTC', {}],
  ['a browser that hides its place under a city', 'Atlantic/Reykjavik', {}],
])('leaves %s alone', async (_who, zone, changes) => {
  browser(zone);
  const user = { ...owner, ...changes };
  expect(await withOwnTimezone(user, fetch)).toBe(user);
  expect(fetch).not.toHaveBeenCalled();
});

it('knows a time zone an hour from London’s', async () => {
  browser('Africa/Lagos');
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: 'Africa/Lagos' });
});

it('opens the app as before when the time zone can’t be saved', async () => {
  browser('Australia/Sydney');
  fetch.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error('offline'));
  expect(await withOwnTimezone(owner, fetch)).toBe(owner);
  expect(await withOwnTimezone(owner, fetch)).toBe(owner);
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: 'Australia/Sydney' });
});

it('opens with the saved time zone when the browser’s storage is full', async () => {
  browser('America/New_York');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  expect(await withOwnTimezone(owner, fetch)).toMatchObject({ timezoneName: 'America/New_York' });
});

it('says whose times the calendar shows only while the device keeps others', () => {
  browser('Asia/Dubai');
  // worked out again for that browser, not for the clock of the machine the tests run on
  setUserTimezone(null);
  const { container, rerender } = render(createElement(WhoseTimes));
  expect(container.textContent).toBe('Times here are London time. Change it in Settings');
  setUserTimezone('Asia/Dubai');
  rerender(createElement(WhoseTimes));
  expect(container.textContent).toBe('');
});

it('says so in the hour the clocks skip too', () => {
  vi.stubEnv('TZ', 'America/New_York');
  vi.useFakeTimers({ now: new Date('2027-03-14T07:30:00Z') });
  browser('America/New_York');
  setUserTimezone('America/Bogota');
  expect(render(createElement(WhoseTimes)).container.textContent).toBe('Times here are Bogota time. Change it in Settings');
});
