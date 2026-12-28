'use client';
// OURS: data for the business profile screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { PROFILE_FIELD_KEYS, type ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';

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

// The profile, which business it belongs to, and which version of it this is
// ("context"). A write sends the context back, so it can't land on another
// business (switched in another tab) or on a version the owner hasn't seen.
export interface ProfileResponse {
  profile: BusinessProfile | null;
  context?: string;
  organizationId?: string;
}

export type SavedProfile = {
  profile: BusinessProfile;
  context: string;
  organizationId: string;
  // what we learned that posts no longer use, because of what they just typed
  insteadOf?: string[];
};

export const isBuilding = (p?: BusinessProfile | null) =>
  p?.status === 'CRAWLING' || p?.status === 'EXTRACTING';

// Wrapper so browser reload can be verified in tests without mutating Location.
export const profileNavigation = {
  reload: () => window.location.reload(),
};

export const isProfileResponse = (body: unknown): body is ProfileResponse => {
  if (!body || typeof body !== 'object') return false;
  const candidate = body as Record<string, unknown>;
  if (
    typeof candidate.context !== 'string' ||
    !candidate.context ||
    typeof candidate.organizationId !== 'string' ||
    !candidate.organizationId
  ) {
    return false;
  }
  if (candidate.profile === null) return true;
  const profile = candidate.profile as BusinessProfile | undefined;
  if (!profile || !['CRAWLING', 'EXTRACTING', 'READY', 'FAILED'].includes(profile.status)) {
    return false;
  }
  const { fields, pages, progress } = profile;
  return (
    typeof profile.websiteUrl === 'string' &&
    (profile.errorMessage === null || typeof profile.errorMessage === 'string') &&
    (progress === null ||
      (typeof progress?.done === 'number' && typeof progress.total === 'number' &&
        ['checking', 'reading', 'writing'].includes(progress.stage))) &&
    Array.isArray(pages) &&
    pages.every((p) => typeof p?.url === 'string' && typeof p.title === 'string') &&
    PROFILE_FIELD_KEYS.every((key) => {
      const claims = fields?.[key]?.claims;
      return (
        Array.isArray(claims) &&
        claims.every((claim) =>
          typeof claim?.value === 'string' &&
          (claim.origin === 'owner' || claim.origin === 'website') &&
          Array.isArray(claim.sources) &&
          claim.sources.every((source) =>
            typeof source?.quote === 'string' && typeof source.url === 'string'
          )
        )
      );
    })
  );
};

export class BusinessSwitchedError extends Error {
  constructor() {
    super('switched business');
  }
}

const SWITCHED_ERROR = new BusinessSwitchedError();

export const useBusinessProfile = (options?: {
  revalidateOnMount?: boolean;
  poll?: boolean;
}) => {
  const fetch = useFetch();
  const user = useUser();
  const orgId =
    typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
  const currentOrg = useRef(orgId);
  useEffect(() => {
    currentOrg.current = orgId;
  }, [orgId]);
  const [switchedOrg, setSwitchedOrg] = useState<string | null>(null);
  const switched = !!orgId && switchedOrg === orgId;
  const allowPoll = options?.poll ?? true;
  const load = useCallback(async (): Promise<ProfileResponse> => {
    const res = await fetch('/ours/business-profile');
    if (!res.ok) throw new Error('load failed');
    const body = await res.json();
    if (!isProfileResponse(body)) throw new Error('load failed');
    if (body.organizationId !== orgId) throw new BusinessSwitchedError();
    return body;
  }, [fetch, orgId]);
  const swr = useSWR<ProfileResponse>(
    orgId && !switched ? `ours-business-profile:${orgId}` : null,
    load,
    {
      onError: (error) => {
        if (
          orgId &&
          currentOrg.current === orgId &&
          error instanceof BusinessSwitchedError
        ) {
          setSwitchedOrg(orgId);
        }
      },
      refreshInterval:
        allowPoll && !switched
          ? (data?: ProfileResponse) =>
              isBuilding(data?.profile) && data?.organizationId === orgId
                ? 1500
                : 0
          : 0,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      revalidateOnMount: options?.revalidateOnMount ?? true,
    }
  );
  // Use the same checked read for a form opening or an explicit refresh.
  // Start the mutation *before* the request so SWR discards out-of-order
  // results, including an earlier poll, without reusing a cached response.
  const { mutate } = swr;
  // The page checks whether this explicit read is still the newest before
  // handling a changed business. Changing the key here can cancel that check.
  const loadLatest = useCallback(
    () => (orgId && !switched ? mutate(load, { revalidate: false }) : undefined),
    [mutate, load, orgId, switched]
  );
  return { ...swr, error: switched ? SWITCHED_ERROR : swr.error, loadLatest };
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
  onSaved: (sent: string | undefined, saved: SavedProfile) => boolean;
  onShowLatest: () => Promise<string | null>;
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
    if (isProfileResponse(body) && body.profile) {
      return { saved: body as SavedProfile };
    }
  } catch {
    // not JSON: unconfirmed, below
  }
  return { problem: { text: messages.unconfirmed } };
};
