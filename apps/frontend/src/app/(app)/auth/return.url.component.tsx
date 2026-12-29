'use client';

import { useSearchParams } from 'next/navigation';
import { FC, useCallback, useEffect } from 'react';
import { takeLoginReturn, takeTrialReturn } from '@gitroom/frontend/ours/sign-in/auth.return'; // OURS (2026-12-27): tab-scoped returns
import { useVariables } from '@gitroom/react/helpers/variable.context'; // OURS (2026-12-14): distinguish the public trial form

// Only an address on this app, so signing in can never send someone to
// another site or run a javascript: URL
const sameOriginUrl = (url: string | null) => {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url);
    return parsed.origin === window.location.origin &&
      parsed.protocol === window.location.protocol
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
};

const ReturnUrlComponent: FC = () => {
  const { publicTrials } = useVariables(); // OURS (2026-12-14): the trial form handles its own return
  const params = useSearchParams();
  const url = params.get('returnUrl');
  useEffect(() => {
    // OURS (2026-12-14): never copy these forms' returns to shared storage.
    const path = window.location.pathname;
    if (path === '/auth/login' || path === '/auth/trial' ||
        (path === '/auth' && publicTrials && !params.get('provider'))) return;
    const returnUrl = sameOriginUrl(url);
    if (returnUrl) {
      localStorage.setItem('returnUrl', returnUrl);
    }
  }, [url, publicTrials, params]);
  return null;
};
export const useReturnUrl = () => {
  return {
    getAndClear: useCallback(() => {
      if (window.location.pathname === '/auth/login') return takeLoginReturn(); // OURS (2026-12-14): only the current sign-in
      const trial = takeTrialReturn(); if (trial) return trial; // OURS (2026-12-27): an account signed in as it was created
      const data = localStorage.getItem('returnUrl');
      localStorage.removeItem('returnUrl');
      // also on read: localStorage can hold a value saved before this check
      return sameOriginUrl(data);
    }, []),
  };
};
export default ReturnUrlComponent;
