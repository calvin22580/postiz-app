'use client';
// OURS: data for the hands-off month screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { type Caption, usePostsToReview } from '@gitroom/frontend/ours/captions/captions.hooks';
import { toDataUrl } from '@gitroom/frontend/ours/graphics/graphics.hooks';

export type MonthPost = Caption & {
  // what our fact check wasn't sure about in this wording
  doubts: string[];
  // why something they told us since makes it wrong, until they've dealt with it
  madeWrong: string[];
};

export interface MonthIdea {
  id: string;
  // a calendar date (YYYY-MM-DD), not an instant
  date: string;
  kind: string;
  title: string;
  format: 'text' | 'picture' | 'video';
  // what goes out of date, or speaks for the owner
  prices: string[];
  dates: string[];
  advice: string;
  // what our fact check wasn't sure about in its picture or video
  doubts: string[];
  // one for each channel it goes to
  posts: MonthPost[];
}

// Something the owner told us since the month was written. The post about it,
// if any, is the idea with the same id.
export interface MonthNews {
  id: string;
  text: string;
  at: string;
  status: 'WRITING' | 'READY' | 'FAILED';
  errorMessage: string | null;
  // what we have to ask before it can be a post
  needs: string;
}

export interface Month {
  id: string;
  monthStart: string;
  lastDay: string;
  timezone: string;
  status: 'WRITING' | 'READY' | 'FAILED';
  errorMessage: string | null;
  demo: boolean;
  droppedCount: number;
  // posts closer than this to their time can't be approved any more
  minLeadMs: number;
  // what didn't go in, and the one thing each is waiting for
  held: { what: string; needs: string }[];
  questions: string[];
  // about the whole month
  doubts: string[];
  ideas: MonthIdea[];
  // newest first
  news: MonthNews[];
  canAddNews: boolean;
}

// The channels a month can be written for, and the ones it is for unless the
// owner picks others.
export interface MonthChannels {
  connected: Caption['platform'][];
  chosen: Caption['platform'][];
  atMost: number;
}

// The latest month the owner can use, and which business it belongs to (the
// signed-in session's), as for the weekly posts.
export interface MonthResponse {
  enabled: boolean;
  organizationId: string;
  month: Month | null;
  // when the next month starts, the day it can be written from, whether
  // there is a go left, why the last one stopped, and what it can be for
  next: { start: string; from: string; canWrite: boolean; errorMessage: string | null; channels: MonthChannels } | null;
  usesTemplates: boolean;
}

export const monthKey = (orgId: string) => `ours-month:${orgId}`;

export const isMonthResponse = (body: unknown): body is MonthResponse => {
  if (!body || typeof body !== 'object') return false;
  const { enabled, organizationId, month } = body as Partial<MonthResponse>;
  return (
    typeof enabled === 'boolean' &&
    typeof organizationId === 'string' &&
    !!organizationId &&
    (month === null || (!!month && Array.isArray(month.ideas)))
  );
};

// a month takes minutes, not seconds, and so does a piece of news
const pollMonth = (data: MonthResponse) =>
  data.month?.status === 'WRITING' || data.month?.news[0]?.status === 'WRITING' ? 5000 : 0;

export const useMonth = (enabled = true) =>
  usePostsToReview({ enabled, key: monthKey, path: '/ours/month', valid: isMonthResponse, pollEvery: pollMonth });

// A post's finished video, which is made when it is first asked for: null
// while that goes on, so it is asked for again. One that couldn't be made
// isn't tried again until the owner says so.
export const useMonthVideo = (postId: string, version: string | null) => {
  const fetch = useFetch();
  return useSWR<string | null>(
    version === null ? null : `ours-month-video-${postId}-${version}`,
    async () => {
      const res = await fetch(`/ours/month/posts/${postId}/video`);
      if (!res.ok) throw new Error('load failed');
      return res.status === 202 ? null : toDataUrl(await res.blob());
    },
    { revalidateOnFocus: false, shouldRetryOnError: false, refreshInterval: (film) => (film === null ? 3000 : 0) }
  );
};
