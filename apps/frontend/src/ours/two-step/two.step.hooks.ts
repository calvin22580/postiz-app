'use client';
// OURS (2026-12-27): data for two-step login.
import { useCallback, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { CONNECTION_LOST, SERVER_UNAVAILABLE } from '@gitroom/frontend/ours/sign-in/connection.lost';

export const formatMoment = (date: string) => newDayjs(date).format('DD/MM/YYYY [at] HH:mm');

export type TwoStepStatus =
  | { available: false }
  | { available: true; on: boolean; codesLeft: number; offAt: string | null };

export const useTwoStep = () => {
  const fetch = useFetch();
  const userId = useUser()?.id;
  return useSWR<TwoStepStatus>(userId ? ['/ours/two-step', userId] : null, async () => {
    const res = await fetch('/ours/two-step');
    if (!res.ok) throw new Error('load failed');
    return res.json();
  });
};

// Sends one change. Answers what came back, or null with the reason kept.
export const useTwoStepChange = () => {
  const fetch = useFetch();
  const { mutate } = useTwoStep();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const change = useCallback(async <T,>(step: 'start' | 'on' | 'off' | 'recovery-codes' | 'keep', body: object = {}) => {
    setBusy(true);
    setProblem('');
    const res = await fetch(`/ours/two-step/${step}`, { method: 'POST', body: JSON.stringify(body) }).catch((): null => null);
    const answer: T | null = res?.ok ? await res.json().catch((): null => null) : null;
    if (!answer) setProblem(!res ? CONNECTION_LOST : (!res.ok && (await readError(res))) || SERVER_UNAVAILABLE);
    // it may be on or off by now, whatever this answer was
    if (step !== 'start') await mutate();
    setBusy(false);
    return answer;
  }, [fetch, mutate]);
  return { change, busy, problem };
};
