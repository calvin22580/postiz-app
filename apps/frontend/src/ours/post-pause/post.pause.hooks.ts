'use client';
// OURS (2026-12-27): what is paused, and the posts that wait because of it. The
// server answers { on: false } while pausing isn't offered and nothing is
// paused or waiting.
import { useCallback } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export interface WaitingPost {
  id: string;
  channelId: string;
  publishDate: string;
  content: string;
}

export interface PostPause {
  on: true;
  organizationId: string;
  // a new pause can be started
  offered: boolean;
  canManage: boolean;
  all: boolean;
  // channels paused on their own
  channels: string[];
  // posts whose time passed: while still paused, and since it ended
  passed: number;
  waiting: number;
  posts: WaitingPost[];
  ids: string[];
}

export type Settled = PostPause & { done: number; skipped: string[] };
export type PostPauseOverview = PostPause | { on: false };

const read = async (res: Response, orgId: string): Promise<PostPauseOverview> => {
  if (!res.ok) throw new Error('load failed');
  const data = await res.json();
  if (data?.on !== true) return { on: false };
  if (data.organizationId !== orgId) throw new BusinessSwitchedError();
  if (!Array.isArray(data.channels) || !Array.isArray(data.posts) || !Array.isArray(data.ids)) throw new Error('load failed');
  return data;
};

const paused = (data?: PostPauseOverview) => !!data?.on && (data.all || data.channels.length > 0);

// live: the notice above the calendar, which keeps up while something is paused
export const usePostPause = (live = false) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<PostPauseOverview>(
    orgId ? ['ours-post-pause', orgId] : null,
    async () => read(await fetch('/ours/post-pause'), orgId!),
    {
      revalidateOnFocus: live,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
      // more posts can start waiting while the calendar is open
      refreshInterval: (latest) => (live && paused(latest) ? 60000 : 0),
    }
  );
};

// Whether a post's time passed while it was paused: it hasn't gone out.
export const useWaitingPost = () => {
  const { data } = usePostPause();
  return useCallback((id?: string) => !!id && !!data?.on && data.ids.includes(id), [data]);
};

// Each answers with the new overview; undefined when it didn't go through.
export const usePostPauseActions = () => {
  const fetch = useFetch();
  const user = useUser();
  const { mutate } = usePostPause();
  const send = async (path: string, body: object) => {
    try {
      const next = await read(
        await fetch('/ours/post-pause' + path, {
          method: 'POST',
          // the business on this screen: the server refuses if it isn't the session's any more
          body: JSON.stringify({ ...body, organizationId: user!.orgId }),
        }),
        user!.orgId
      );
      await mutate(next, { revalidate: false });
      return next;
    } catch {
      void mutate();
      return undefined;
    }
  };
  return {
    pause: (channelId?: string) => send('/pause', { channelId }),
    start: (channelId?: string) => send('/start', { channelId }),
    // a few posts at a time: ask again while some are left and any were changed
    settle: (choice: 'move' | 'draft') => send('/waiting', { choice }) as Promise<Settled | undefined>,
  };
};
