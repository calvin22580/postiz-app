'use client';
// OURS: data for "What this brought you".
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { usePostsToReview } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { MonthAnswer } from '@gitroom/nestjs-libraries/ours/brought/brought.config';

export interface CountedLink {
  id: string;
  // where the owner uses it
  label: string;
  // the page it opens
  url: string;
  // the address to copy
  address: string;
  // we switched it off
  blocked: boolean;
}

export interface Brought {
  organizationId: string;
  // YYYY-MM
  month: string;
  // the month isn't over
  soFar: boolean;
  earlier: string | null;
  later: string | null;
  posts: {
    out: number;
    failed: number;
    sandbox: number;
    // names, the busiest first
    channels: string[];
    // posts we ask the platforms about, how many have numbers, and their sum
    checked: number;
    reported: number;
    interactions: number | null;
    list: {
      id: string;
      // YYYY-MM-DD
      day: string;
      channel: string;
      text: string;
      url: string | null;
      repeats: boolean;
      reach: number | null;
      interactions: number | null;
    }[];
  };
  // null: there was no counted link that month, so nothing to count with
  // since: YYYY-MM-DD
  clicks: { total: number; since: string | null; links: (CountedLink & { clicks: number })[] } | null;
  question: {
    answer: MonthAnswer | null;
    note: string | null;
    isOwner: boolean;
    canAnswer: boolean;
    // answered before the month was over, so it is asked once more
    early: boolean;
  };
  // last month, when its question is still open
  askAbout: string | null;
  links: CountedLink[];
  linksLeft: number;
}

// The menu's answer: is the page switched on at all?
export const useBroughtStatus = () => {
  const fetch = useFetch();
  return useSWR<{ on: boolean }>(
    'ours-brought-status',
    async () => {
      const res = await fetch('/ours/brought/status');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false }
  );
};

const isBrought = (body: unknown): body is Brought =>
  !!body && !!(body as Brought).organizationId && !!(body as Brought).posts && !!(body as Brought).question;

const noPolling = () => 0;

// month: null for the one the server picks
export const useBrought = (month: string | null) =>
  usePostsToReview({
    enabled: true,
    key: (orgId) => `ours-brought:${orgId}:${month || 'latest'}`,
    path: `/ours/brought${month ? `?month=${month}` : ''}`,
    valid: isBrought,
    pollEvery: noPolling,
  });
