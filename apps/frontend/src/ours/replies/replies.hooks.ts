'use client';
// OURS: data for the "Replies" screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { usePostsToReview } from '@gitroom/frontend/ours/captions/captions.hooks';

export interface RepliesOverview {
  organizationId: string;
  // written from templates, because no AI service is connected
  demo: boolean;
  profileReady: boolean;
}

// The menu's answer: are drafted replies switched on at all?
export const useRepliesStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-replies-status',
    async () => {
      const res = await fetch('/ours/replies/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

const isOverview = (body: unknown): body is RepliesOverview =>
  !!body && typeof (body as RepliesOverview).profileReady === 'boolean' && !!(body as RepliesOverview).organizationId;

const never = () => 0;

export const useReplies = () =>
  usePostsToReview({
    enabled: true,
    key: (orgId) => `ours-replies:${orgId}`,
    path: '/ours/replies',
    valid: isOverview,
    pollEvery: never,
  });
