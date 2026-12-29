'use client';
// OURS (2026-12-22): data for the guided first week. The server answers
// { on: false } for everyone it isn't for: teammates, workspaces from before
// it, and everyone while it is switched off.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export interface FirstWeekChannel {
  id: string;
  name: string;
  // with its platform, where another channel has the same name
  label: string;
  identifier: string;
  // unfinished: signed in, but the Page or account isn't chosen yet
  state: 'ready' | 'unfinished' | 'reconnect' | 'off';
}

export interface FirstWeek {
  on: true;
  organizationId: string;
  // still shown in the menu and under other screens
  active: boolean;
  dismissed: boolean;
  // over: the trial or the plan ended; unpaid: the last payment was declined
  plan: 'none' | 'on' | 'over' | 'unpaid';
  steps: { trial: boolean; channel: boolean; post: boolean; published: boolean; week: boolean };
  channels: FirstWeekChannel[];
  post: {
    state: 'published' | 'waiting' | 'failed';
    at: string;
    url: string | null;
    channel: string;
    channelReady: boolean;
    // where it didn't go out, when it is out elsewhere
    refused: { channel: string; at: string } | null;
  } | null;
  days: number;
  daysNeeded: number;
  reminders: { on: boolean; ask: boolean; wording: string };
  question: {
    key: 'heard' | 'start' | 'stay' | 'leave';
    title: string;
    noteLabel: string;
    choices: { key: string; label: string }[];
    noteLength: number;
  } | null;
}

export type FirstWeekOverview = FirstWeek | { on: false };

const read = async (res: Response, orgId: string): Promise<FirstWeekOverview> => {
  if (!res.ok) throw new Error('load failed');
  const data = await res.json();
  if (data?.on !== true) return { on: false };
  if (data.organizationId !== orgId) throw new BusinessSwitchedError();
  if (!data.steps || !Array.isArray(data.channels)) throw new Error('load failed');
  return data;
};

// live: the First week page itself, which keeps up while a post is on its way
export const useFirstWeek = (live = false) => {
  const fetch = useFetch();
  const user = useUser();
  const orgId = user?.orgId;
  return useSWR<FirstWeekOverview>(
    orgId && user?.role === 'SUPERADMIN' ? ['ours-first-week', orgId] : null,
    async () => read(await fetch('/ours/first-week'), orgId!),
    {
      revalidateOnFocus: live,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
      refreshInterval: (latest) => (live && latest?.on && latest.post?.state === 'waiting' ? 30000 : 0),
    }
  );
};

// The owner's few choices. Each answers with the new overview; false when it
// didn't go through.
export const useFirstWeekActions = () => {
  const fetch = useFetch();
  const user = useUser();
  const { mutate } = useFirstWeek();
  const send = async (path: string, body: object = {}) => {
    try {
      const next = await read(
        await fetch('/ours/first-week' + path, {
          method: 'POST',
          // the business on this screen: the server refuses if it isn't the session's any more
          body: JSON.stringify({ ...body, organizationId: user!.orgId }),
        }),
        user!.orgId
      );
      await mutate(next, { revalidate: false });
      return true;
    } catch {
      void mutate();
      return false;
    }
  };
  return {
    dismiss: () => send('/dismiss'),
    setReminders: (on: boolean) => send('/reminders', { on }),
    answer: (body: { question: string; choice?: string; note?: string }) => send('/answers', body),
  };
};

export interface OfferedChannel {
  identifier: string;
  name: string;
  toolTip?: string;
  isExternal: boolean;
  isWeb3: boolean;
  isChromeExtension?: boolean;
  customFields?: any[];
}

// The channels this workspace may connect, as Add Channel offers them.
export const useOfferedChannels = () => {
  const fetch = useFetch();
  return useSWR<OfferedChannel[]>('ours-first-week-channels', async () => {
    const res = await fetch('/integrations/available');
    const social = res.ok ? (await res.json()).social : undefined;
    if (!Array.isArray(social)) throw new Error('load failed');
    return social;
  }, { revalidateOnFocus: false });
};
