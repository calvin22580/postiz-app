'use client';
// OURS: data for the hands-off month screen.
import { type Caption, usePostsToReview } from '@gitroom/frontend/ours/captions/captions.hooks';
import { useImage } from '@gitroom/frontend/ours/graphics/graphics.hooks';

export type MonthPost = Caption & {
  // what our fact check wasn't sure about in this wording
  doubts: string[];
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
  notice: boolean;
  advice: string;
  // what our fact check wasn't sure about in its picture or video
  doubts: string[];
  // one for each channel it goes to
  posts: MonthPost[];
}

export interface Month {
  id: string;
  monthStart: string;
  lastDay: string;
  timezone: string;
  status: 'WRITING' | 'READY' | 'FAILED';
  errorMessage: string | null;
  canRetry: boolean;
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
}

// The latest month, and which business it belongs to (the signed-in
// session's), as for the weekly posts.
export interface MonthResponse {
  enabled: boolean;
  organizationId: string;
  month: Month | null;
  // when the next month starts, and the day it can be written from
  next: { start: string; from: string } | null;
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

// a month takes minutes, not seconds
const pollMonth = (data: MonthResponse) => (data.month?.status === 'WRITING' ? 5000 : 0);

export const useMonth = (enabled = true) =>
  usePostsToReview({ enabled, key: monthKey, path: '/ours/month', valid: isMonthResponse, pollEvery: pollMonth });

// a post's finished video, which is made when it is first asked for
export const useMonthVideo = (postId: string, version: string | null) =>
  useImage(version === null ? null : `ours-month-video-${postId}-${version}`, `/ours/month/posts/${postId}/video`);
