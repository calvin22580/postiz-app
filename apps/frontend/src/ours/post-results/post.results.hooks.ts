'use client';
// OURS: data for "How your posts did".
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type { Metric, Numbers, Period, Sort, Total } from '@gitroom/nestjs-libraries/ours/post-results/post.results.config';

// null for views: more than one platform, and views are never added up across them
export type Totals = Record<Metric, Total | null>;

export interface ChannelResults {
  id: string;
  name: string;
  picture: string | null;
  identifier: string;
  platform: string;
  posts: number;
  // why this channel has no numbers, in a sentence
  noNumbers: string | null;
  // signed out, so nothing new comes in
  reconnect: boolean;
  totals: Totals | null;
}

export interface PostResult extends Numbers {
  id: string;
  group: string;
  channelId: string;
  at: string;
  text: string;
  picture: string | null;
  url: string | null;
  repeats: boolean;
}

export interface PostResults {
  organizationId: string;
  timezone: string;
  days: Period;
  from: string;
  to: string;
  sort: Sort;
  channel: string | null;
  // every post here is a Sandbox post, with made-up numbers
  simulated: boolean;
  channels: ChannelResults[];
  // repeated: a repeating post went out in the period before too, so there is no comparison
  posts: { value: number; before: number; repeated: boolean; counted: number };
  totals: Totals;
  list: PostResult[];
  // posts that aren't in the list
  more: number;
  // posts never asked about, and in how many seconds to look again
  checking: { left: number; again: number | null };
}

// The menu's answer: is the page switched on at all?
export const usePostResultsStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-post-results-status',
    async () => {
      const res = await fetch('/ours/post-results/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

export interface Choice {
  days: Period;
  sort: Sort;
  channel: string | null;
  limit: number;
}

// "What worked" has its own usePostResults (ours/results), of only the posts
// we wrote. One cache entry per business and choice. What was on screen stays while
// another choice loads, but never another business's numbers.
export const useEveryPostResults = ({ days, sort, channel, limit }: Choice) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  const path = `/ours/post-results?days=${days}&sort=${sort}&limit=${limit}${channel ? `&channel=${encodeURIComponent(channel)}` : ''}`;
  const { data, ...swr } = useSWR<PostResults>(
    orgId ? `ours-post-results:${orgId}:${path}` : null,
    async () => {
      const res = await fetch(path);
      if (!res.ok) throw new Error('load failed');
      const body: PostResults = await res.json();
      if (body.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    {
      revalidateOnFocus: false,
      keepPreviousData: true,
      refreshInterval: (latest) => (latest?.checking.again || 0) * 1000,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
    }
  );
  return { ...swr, data: data?.organizationId === orgId ? data : undefined };
};
