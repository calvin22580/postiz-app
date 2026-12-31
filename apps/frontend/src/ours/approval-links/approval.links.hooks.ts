'use client';
// OURS (2026-12-24): data for approving posts by a link: the owner's links,
// and what the person with one sees (ours/docs/approval-links.md).
import { useCallback } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { toDataUrl } from '@gitroom/frontend/ours/graphics/graphics.hooks';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export interface ApprovalAnswer {
  kind: 'APPROVED' | 'CHANGE';
  by: string | null;
  note: string | null;
  // the owner has changed the post since they were asked to
  changedSince: boolean;
}

export interface LinkPost {
  id: string;
  // the channel it goes to, settled when the link was made. null: not
  // connected any more. real: a yes publishes it
  place: string | null;
  real: boolean;
  // still waiting, but its time has passed or its channel has gone
  closed: boolean;
  // it was changed since the owner shared it, so it can't be approved by
  // this link until they share it again. pictureOnly: the words are the same
  changed: boolean;
  pictureOnly: boolean;
  answer: ApprovalAnswer | null;
}

export interface ApprovalLink {
  id: string;
  name: string;
  expiresAt: string;
  openedAt: string | null;
  // stopped: switched off. locked: too many wrong codes. ended: out of time.
  // left: whoever made it isn't an owner or admin any more.
  state: 'working' | 'stopped' | 'locked' | 'ended' | 'left';
  // this person made it: only they can share a new version on it
  mine: boolean;
  posts: LinkPost[];
}

export interface ApprovalLinks {
  organizationId: string;
  // false for a team member who isn't the owner or an admin
  on: boolean;
  links: ApprovalLink[];
}

export const useApprovalLinks = () => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<ApprovalLinks>(
    typeof orgId === 'string' && orgId ? `ours-approval-links:${orgId}` : null,
    async () => {
      const res = await fetch('/ours/approval-links');
      if (!res.ok) throw new Error('load failed');
      const body = await res.json();
      if (body?.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    // answers arrive while the owner is on another page or app
    { revalidateOnFocus: true, shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError) }
  );
};

export interface SharedPost {
  id: string;
  version: string;
  platform: string;
  // null: the channel isn't there any more
  channel: string | null;
  // a Sandbox channel: nothing is published
  test: boolean;
  // its time has come and it went out
  sent: boolean;
  when: string;
  // null: changed since the owner shared it, and not shared again yet
  text: string | null;
  // approved, then changed in the calendar
  edited: boolean;
  // the address of the picture on an approved post; true: fetch it (useSharedPicture)
  picture: string | boolean;
  photoVersion: number | null;
  // details the business profile doesn't have
  checkFirst: string[];
  state: 'waiting' | 'changed' | 'approved' | 'closed';
  answer: ApprovalAnswer | null;
}

export interface SharedPosts {
  businessName: string;
  timezone: string | null;
  writtenByAi: boolean;
  posts: SharedPost[];
}

// What the person types before they see anything. Kept in the page only, so
// closing it forgets the code.
export interface Entry {
  token: string;
  code: string;
}

export const UNREACHABLE = 'We couldn’t connect. Check your internet connection and try again.';
const TRY_AGAIN = 'Something went wrong. Please try again.';

// Every request is a POST with the token and code in its body, so neither is
// ever part of an address.
export const useApproveByLink = (entry: Entry | null) => {
  const fetch = useFetch();
  return useCallback(
    (path: 'open' | 'picture' | 'approve' | 'change', body: object = {}) =>
      fetch(`/ours/approve-by-link/${path}`, { method: 'POST', body: JSON.stringify({ ...entry, ...body }) }),
    [fetch, entry]
  );
};

const sharedPostsKey = ({ token, code }: Entry) => ['ours-shared-posts', token, code];

export const useSharedPosts = (entry: Entry | null) => {
  const send = useApproveByLink(entry);
  return useSWR<SharedPosts, Error>(
    entry ? sharedPostsKey(entry) : null,
    async () => {
      const res = await send('open').catch((): null => null);
      if (!res) throw new Error(UNREACHABLE);
      if (!res.ok) throw new Error((res.status < 500 && (await readError(res))) || TRY_AGAIN);
      return res.json().catch(() => {
        throw new Error(TRY_AGAIN);
      });
    },
    // never tries a wrong code again by itself: each try is counted
    { shouldRetryOnError: false, revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false }
  );
};

// The picture isn't there to load: its post changed, or left the link
class PostChangedError extends Error {}

// The picture of a post that is still waiting, in the version shown
export const useSharedPicture = (entry: Entry, post: SharedPost) => {
  const send = useApproveByLink(entry);
  const { mutate } = useSWRConfig();
  return useSWR<string>(
    post.picture === true ? ['ours-shared-picture', entry.token, post.id, post.version, post.photoVersion] : null,
    async () => {
      const res = await send('picture', { id: post.id });
      if (res.status === 409 || res.status === 404) {
        // show the posts as they are now
        void mutate(sharedPostsKey(entry));
        throw new PostChangedError();
      }
      if (!res.ok) throw new Error('load failed');
      return toDataUrl(await res.blob());
    },
    { revalidateOnFocus: false, shouldRetryOnError: (error) => !(error instanceof PostChangedError) }
  );
};
