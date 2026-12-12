'use client';
// OURS: data for the business profile screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import type { ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

export type ProfileStatus = 'CRAWLING' | 'EXTRACTING' | 'READY' | 'FAILED';

export interface BusinessProfile {
  websiteUrl: string;
  status: ProfileStatus;
  progress: { stage: 'checking' | 'reading' | 'writing'; done: number; total: number } | null;
  errorMessage: string | null;
  fields: ProfileFields;
  pages: { url: string; title: string }[];
  demo: boolean;
  updatedAt: string;
}

// The profile, and which business and version of it this is ("context").
// A write sends the context back, so it can't land on another business
// (switched in another tab) or on a version the owner hasn't seen.
export interface ProfileResponse {
  profile: BusinessProfile | null;
  context?: string;
}

export type SavedProfile = { profile: BusinessProfile; context: string };

export const isBuilding = (p?: BusinessProfile | null) =>
  p?.status === 'CRAWLING' || p?.status === 'EXTRACTING';

export const useBusinessProfile = () => {
  const fetch = useFetch();
  return useSWR<ProfileResponse>(
    'ours-business-profile',
    async () => {
      const res = await fetch('/ours/business-profile');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      refreshInterval: (data) => (isBuilding(data?.profile) ? 1500 : 0),
      revalidateOnFocus: false,
    }
  );
};

export const readError = async (res: Response) => {
  try {
    const body = await res.json();
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message;
    return typeof msg === 'string' && msg ? msg : null;
  } catch {
    return null;
  }
};

// What a form on the profile screen needs to save. It keeps the context it
// was opened on, never one that arrived later; latest() moves it on only past
// changes this screen saved itself (another field, say), so nothing typed for
// one business or version is sent for another without the owner choosing to.
export interface ProfileWrites {
  context?: string;
  latest: (opened?: string) => string | undefined;
  onSaved: (sent: string | undefined, saved: SavedProfile) => void;
  onShowLatest: () => void;
}

// Why a write from the profile screen didn't go through. "changed": the
// profile or the business changed since the form was opened.
export interface SaveProblem {
  text: string;
  changed?: boolean;
}

// For a save whose answer never came, or wasn't a saved profile.
export const UNCONFIRMED =
  'We couldn’t confirm that was saved. What you typed is still here: check your connection and try again.';

// Sends a write from the profile screen. A dropped connection, or an answer
// that isn't a saved profile, can't be confirmed either way: the owner is
// told so, and nothing they typed is lost or sent again for them.
export const sendProfileWrite = async (
  fetch: ReturnType<typeof useFetch>,
  url: string,
  init: RequestInit,
  messages: { failed: string; unconfirmed: string }
): Promise<{ saved: SavedProfile } | { problem: SaveProblem }> => {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    return { problem: { text: messages.unconfirmed } };
  }
  if (!res.ok) {
    return {
      problem: {
        text: (await readError(res)) || messages.failed,
        changed: res.status === 409,
      },
    };
  }
  try {
    const body = await res.json();
    if (
      body?.profile &&
      typeof body.profile.status === 'string' &&
      body.profile.fields &&
      typeof body.context === 'string'
    ) {
      return { saved: body as SavedProfile };
    }
  } catch {
    // not JSON: unconfirmed, below
  }
  return { problem: { text: messages.unconfirmed } };
};
