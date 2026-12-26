'use client';
// OURS (2026-12-22): brings a new owner back to their First week page. Two
// things land on the calendar: the plan screen's "Connect your first channel"
// (/launches?onboarding=true, which opens upstream's pop-up for everyone
// else) and the end of a channel connection, which on a failure comes back
// with nothing in the address at all.
import { useEffect, useMemo } from 'react';
import { ReadonlyURLSearchParams, useRouter } from 'next/navigation';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { useFirstWeek } from '@gitroom/frontend/ours/first-week/first.week.hooks';

const KEY = 'kanosena.firstWeekConnect';
const LIFETIME = 30 * 60_000;

// This tab is off to a platform to connect a channel from the First week page.
export const rememberConnect = (on: boolean) => {
  try {
    if (on) sessionStorage.setItem(KEY, String(Date.now()));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage may be blocked: the owner ends up on the calendar instead.
  }
};

// Set in this tab, however long ago: making a Facebook Page can take a while.
export const rememberedConnect = () => {
  try {
    return !!sessionStorage.getItem(KEY);
  } catch {
    return false;
  }
};

const connecting = () => {
  try {
    const since = Number(sessionStorage.getItem(KEY));
    return since > 0 && Date.now() - since < LIFETIME;
  } catch {
    return false;
  }
};

// Upstream's onboarding pop-up reads the address through this. While we find
// out whether this owner has a First week, and when they do, it doesn't see
// ?onboarding, so it stays shut. For everyone else, and if that can't be
// found out, it gets the address as it is.
export const useFirstWeekArrival = (query: ReadonlyURLSearchParams) => {
  const router = useRouter();
  const user = useUser();
  const { data, error } = useFirstWeek();
  const invited = !!query.get('onboarding');
  const checking = invited && user?.role === 'SUPERADMIN' && !data && !error;
  const ours = !!data?.on && !data.dismissed;

  useEffect(() => {
    if (!ours) return;
    const back = connecting();
    if (!invited && !back) return;
    const added = query.get('added');
    router.replace('/first-week' + (added ? `?added=${encodeURIComponent(added)}` : back ? '?problem=1' : ''));
  }, [ours, invited, query, router]);

  return useMemo(() => {
    if (!checking && !(ours && invited)) return query;
    const rest = new URLSearchParams(query.toString());
    rest.delete('onboarding');
    return rest;
  }, [query, checking, ours, invited]);
};
