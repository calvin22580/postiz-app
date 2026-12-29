'use client';
// OURS: data for business learning on the "What we've learned" screen: the
// read of the owner's website, the facts it found and the owner's answers.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import type {
  FactCategory,
  FactSourceKind,
  FactStatus,
} from '@gitroom/nestjs-libraries/ours/learning/business.facts';

export interface LearnedFact {
  id: string;
  category: FactCategory;
  value: string;
  sourceKind: FactSourceKind;
  sourceUrl: string | null;
  quote: string | null;
  // the date on the page, and the last day it is true (YYYY-MM-DD)
  statedOn: string | null;
  trueUntil: string | null;
  // false when that last day is our estimate
  untilGiven: boolean;
  // being shut: the first day of that, when it was still to come
  trueFrom: string | null;
  // what another page says instead, when the two can't both be right. With an
  // id, it is what the owner said yes to before. With neither, it is in their
  // business profile.
  otherValue: string | null;
  otherUrl: string | null;
  otherUntil: string | null;
  // false when that last day is our estimate
  otherUntilGiven: boolean;
  otherId: string | null;
  status: FactStatus;
  // prices, offers, dates, credentials and pages that disagree are confirmed
  // one by one
  needsOwnYes: boolean;
  // a price that leaves VAT out, or might: posts need the whole one. With
  // wholePrice, these words can be used if the owner says that nothing is.
  leavesOutVat: boolean;
  wholePrice: string | null;
  otherLeavesOutVat: boolean;
  // its last day has passed, so posts no longer use it
  over: boolean;
}

export interface ReadPage {
  url: string;
  title: string;
  kind: 'page' | 'post';
  publishedOn?: string;
}

export interface BusinessReading {
  websiteUrl: string;
  status: 'READING' | 'LEARNING' | 'READY' | 'FAILED';
  progress: { stage: string; done: number; total: number; title?: string } | null;
  errorMessage: string | null;
  pages: ReadPage[];
  demo: boolean;
  finishedAt: string | null;
}

export interface WritingSample {
  id: string;
  text: string;
  createdAt: string;
}

export type BusinessLearning =
  | { on: false }
  | {
      on: true;
      reading: BusinessReading | null;
      facts: { suggested: LearnedFact[]; confirmed: LearnedFact[]; turnedDown: LearnedFact[] };
      // what their business profile says and posts leave out, over an answer
      // given here
      leftOut: string[];
      samples: WritingSample[];
      maxSamples: number;
      maxFactLength: number;
      maxSampleLength: number;
      // the address to offer first
      websiteUrl: string;
      // whether how they sound is learned too
      voice: boolean;
      allowance: { used: number; limit: number; resetsOn: string | null };
      // what came of checking the month against when they are closed; null when
      // there is nothing to say
      month: { status: 'checking' | 'unchecked' | 'going-out' | 'changed' | 'left-off'; posts: number } | null;
    };

export type LearningOn = Extract<BusinessLearning, { on: true }>;

export const isReading = (reading?: BusinessReading | null) =>
  reading?.status === 'READING' || reading?.status === 'LEARNING';

export const useBusinessLearning = () => {
  const fetch = useFetch();
  return useSWR<BusinessLearning>(
    'ours-business-learning',
    async () => {
      const res = await fetch('/ours/learning');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      refreshInterval: (data) => (data?.on && isReading(data.reading) ? 1500 : data?.on && data.month?.status === 'checking' ? 5000 : 0),
      revalidateOnFocus: false,
    }
  );
};

const NOT_SAVED = 'We couldn’t save that. Please try again.';

// Sends a change and reloads what we know. Returns the error to show, if any,
// and which of their answers this one takes the place of.
export const useLearningAction = () => {
  const fetch = useFetch();
  const { mutate } = useBusinessLearning();
  return async (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object, typed = false) => {
    const res = await fetch(`/ours/learning${path}`, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    if (!res) return { problem: NOT_SAVED, insteadOf: '' };
    // what is no longer here goes from the screen too, unless the owner typed
    // something: that stays, with the reason
    if (res.ok || (res.status === 404 && !typed)) await mutate();
    if (!res.ok) return { problem: (await readError(res)) || NOT_SAVED, insteadOf: '' };
    const { insteadOf = [] }: { insteadOf?: string[] } = await res.json().catch(() => ({}));
    return { problem: null, insteadOf: insteadOf.length ? `, instead of “${insteadOf.join('” and “')}”` : '' };
  };
};
