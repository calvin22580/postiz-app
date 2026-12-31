'use client';
// OURS (2026-12-28): everyone's times were London time until they changed it
// in Settings, and no screen said so. An owner in New York chose 11:00 and the
// post went out at 6 in the morning there. A new owner's own time zone is now
// saved the first time the app opens, before a time is chosen. It is never
// changed after that: an owner who travels keeps the times of their business,
// and the calendar says whose times it shows.
import { FC } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { browserTimezone, getTimezone, isTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { defaultTimezone } from '@gitroom/frontend/ours/locale/locale';

const NEW_OWNER_MS = 60 * 60 * 1000;

const clockAt = (timeZone: string, date: Date) => date.toLocaleString('en-US', { timeZone });
// now, and all year: New York and Bogota differ in the summer only
const sameTimes = (one: string, other: string, dates = [new Date()]) =>
  dates.every((date) => clockAt(one, date) === clockAt(other, date));
const wholeYear = () => [0, 3, 6, 9].map((months) => dayjs().add(months, 'month').toDate());

// A place, such as America/New_York. A browser that hides where it is says UTC.
const isPlace = (timezone: string) =>
  isTimezone(timezone) && timezone.includes('/') && !/^Etc\/|\/Reykjavik$/.test(timezone);

interface Owner {
  id: string;
  role?: string;
  createdAt?: string;
  timezoneName?: string | null;
  // one of us looking at a customer's account
  impersonate?: boolean;
}

// The signed-in user, with their own time zone when they have just signed up.
export const withOwnTimezone = async <T extends Owner>(
  user: T,
  fetch: (url: string, options: RequestInit) => Promise<Response>
): Promise<T> => {
  const own = browserTimezone();
  const usual = defaultTimezone();
  const isNew = Date.now() - new Date(user?.createdAt || 0).getTime() < NEW_OWNER_MS;
  if (!usual || !isNew || user.role !== 'SUPERADMIN' || user.impersonate) return user;
  if (!isPlace(own) || sameTimes(own, usual, wholeYear())) return user;
  // once: "Automatic" in Settings stays what they chose
  const key = `ownTimezone-${user.id}`;
  const remember = () => {
    try {
      localStorage.setItem(key, own);
    } catch (err) {
      // storage is full; it is saved all the same
    }
  };
  // also when the page was left before the save was answered
  if (user.timezoneName) {
    remember();
    return user;
  }
  try {
    if (localStorage.getItem(key)) return user;
    const saved = await fetch('/user/timezone', {
      method: 'POST',
      body: JSON.stringify({ timezoneName: own }),
      // the app opens after this
      signal: AbortSignal.timeout?.(5000),
    });
    if (!saved.ok) return user;
    remember();
    return { ...user, timezoneName: own };
  } catch (err) {
    return user;
  }
};

// "America/Argentina/Buenos_Aires" is Buenos Aires
const placeOf = (timezone: string) => timezone.split('/').pop()!.replace(/_/g, ' ');

// Shown above the calendar while the device keeps other times than it does.
export const WhoseTimes: FC = () => {
  const t = useT();
  const shown = getTimezone();
  if (!isPlace(browserTimezone()) || sameTimes(shown, browserTimezone())) return null;
  return (
    <p className="text-[14px] leading-[1.5] text-newTextColor">
      {t('ours_whose_times', 'Times here are {{place}} time.', { place: placeOf(shown), interpolation: { escapeValue: false } })}{' '}
      <Link href="/settings?tab=global_settings" className="font-[600] underline underline-offset-2">
        {t('ours_change_timezone', 'Change it in Settings')}
      </Link>
    </p>
  );
};
