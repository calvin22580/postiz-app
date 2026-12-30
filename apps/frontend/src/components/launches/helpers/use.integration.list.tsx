'use client';

import { reviewListPath } from '@gitroom/frontend/ours/connector/draft.link'; // OURS (2026-12-15): no scope repair on review
import { answered } from '@gitroom/frontend/ours/calendar/did.not.load'; // OURS (2026-12-28)
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useCallback } from 'react';
import useSWR from 'swr';

export const useIntegrationList = () => {
  const fetch = useFetch();

  const load = useCallback(async (path: string) => {
    return (await answered(await fetch(reviewListPath(path)))).integrations; // OURS (2026-12-28): an error is not an empty list
  }, []);

  return useSWR('/integrations/list', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
    revalidateOnMount: true,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    fallbackData: [],
  });
};