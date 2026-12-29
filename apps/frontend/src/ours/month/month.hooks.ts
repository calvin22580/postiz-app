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
  // what its posts say that the owner never told us
  added: string[];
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
  // it was for us alone, so there is no post about it
  forUs: boolean;
  // a closure they told us under "What we've learned", not here
  closure: boolean;
}

// An idea the last thing they told us makes wrong, in this month or the other
// one: off our calendar, still going out, already gone, or waiting for a yes.
export interface NewsChange {
  monthId: string;
  id: string;
  title: string;
  date: string;
  why: string[];
  off: boolean;
  goingOut: boolean;
  gone: boolean;
  // they changed it while we were checking, so it's still on their calendar
  kept: boolean;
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
  // in a free trial, the last day whose posts go out in it: the rest goes on
  // the calendar once the paid plan has started
  approveTo: string | null;
  // what didn't go in, and the one thing each is waiting for
  held: { what: string; needs: string }[];
  questions: string[];
  // about the whole month
  doubts: string[];
  ideas: MonthIdea[];
  // newest first
  news: MonthNews[];
  newsChanged: NewsChange[];
  canAddNews: boolean;
  // they have told us as much as one month takes
  newsFull: boolean;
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
  // the other month, while two overlap: the next one can be written before
  // this one ends
  others: (Pick<Month, 'id' | 'monthStart' | 'lastDay'> & { writing: boolean; checking: boolean })[];
  // when the next month starts, the day it can be written from, whether
  // there is a go left, why the last one stopped, and what it can be for
  next: { start: string; from: string; canWrite: boolean; errorMessage: string | null; channels: MonthChannels } | null;
  usesTemplates: boolean;
  // on a free trial that doesn't come with one: written once they pay
  afterTrial: boolean;
}

export const monthKey = (orgId: string, monthId = '') => `ours-month:${orgId}:${monthId}`;

export const isMonthResponse = (body: unknown): body is MonthResponse => {
  if (!body || typeof body !== 'object') return false;
  const { enabled, organizationId, month } = body as Partial<MonthResponse>;
  return (
    typeof enabled === 'boolean' &&
    typeof organizationId === 'string' &&
    !!organizationId &&
    (month === null || (!!month && Array.isArray(month.ideas) && Array.isArray(month.news)))
  );
};

// a month takes minutes, not seconds, and so does a piece of news
export const MONTH_POLL_MS = 5000;
const pollMonth = (data: MonthResponse) => (data.month?.status === 'WRITING' ? MONTH_POLL_MS : 0);

// The latest month, or the one asked for by its id.
export const useMonth = (enabled = true, monthId?: string) =>
  usePostsToReview({
    enabled,
    key: (orgId) => monthKey(orgId, monthId),
    path: `/ours/month${monthId ? `?month=${encodeURIComponent(monthId)}` : ''}`,
    valid: isMonthResponse,
    pollEvery: pollMonth,
  });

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
