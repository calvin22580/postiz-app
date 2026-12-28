'use client';
// OURS (2026-12-27): upstream's "Shortlink Preference" does nothing until the
// server has a link shortener (DUB_TOKEN and the like), so the settings screen
// leaves it out until then. What a business chose before is kept.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import ShortlinkPreferenceComponent from '@gitroom/frontend/components/settings/shortlink-preference.component';

// The editor's own question: would this post's link be shortened?
export const useHasShortener = () => {
  const fetch = useFetch();
  return useSWR<boolean>(
    'ours-has-shortener',
    async () => {
      const res = await fetch('/posts/should-shortlink', {
        method: 'POST',
        body: JSON.stringify({ messages: ['https://example.com/page'] }),
      });
      if (!res.ok) throw new Error('load failed');
      return (await res.json()).ask === true;
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

const OursShortlinkPreference = () => {
  const { data } = useHasShortener();
  return data ? <ShortlinkPreferenceComponent /> : null;
};

export default OursShortlinkPreference;
