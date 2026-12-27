'use client';
// OURS (2026-12-27): data for the free "three posts" page, and for the owner
// who signed up from it.
import { useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { THREE_POSTS_TOKEN, ThreePosts } from '@gitroom/helpers/ours/three.posts';
import { useUser } from '@gitroom/frontend/components/layout/user.context';

// The visitor's own link: the secret after the #, which browsers never send.
// undefined until the browser has read the address, null without one in it.
export const useLinkToken = (prefix = '') => {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const read = () => {
      const { hash } = window.location;
      const value = hash.startsWith('#' + prefix) ? hash.slice(prefix.length + 1) : '';
      setToken(THREE_POSTS_TOKEN.test(value) ? value : null);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [prefix]);
  // moves to another set of posts, or back to the empty form
  const go = useCallback((next: string | null) => {
    window.location.hash = next ? prefix + next : '';
    setToken(next);
  }, [prefix]);
  return { token, go };
};

export const useThreePosts = (token?: string | null) => {
  const fetch = useFetch();
  return useSWR<ThreePosts>(
    token ? ['ours-three-posts', token] : null,
    async () => {
      const res = await fetch('/ours/three-posts/status', { method: 'POST', body: JSON.stringify({ token }) });
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      revalidateOnFocus: false,
      refreshInterval: (latest) => (latest?.state === 'reading' || latest?.state === 'writing' ? 2000 : 0),
    }
  );
};

// The posts this business signed up from, if it did.
export const useMyThreePosts = () => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<ThreePosts>(
    orgId ? ['ours-my-three-posts', orgId] : null,
    async () => {
      const res = await fetch('/ours/my-three-posts');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false }
  );
};
