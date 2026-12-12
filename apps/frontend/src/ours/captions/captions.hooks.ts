'use client';
// OURS: data for the weekly captions screen.
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

export type CaptionWeekStatus = 'WRITING' | 'READY' | 'FAILED';
export type CaptionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface Caption {
  id: string;
  // a platform key from the server's platform list (CAPTION_PLATFORMS)
  platform:
    | 'facebook'
    | 'instagram'
    | 'linkedin'
    | 'x'
    | 'threads'
    | 'bluesky'
    | 'gmb'
    | 'pinterest'
    | 'tumblr'
    | 'mastodon'
    | 'telegram'
    | 'discord';
  scheduledFor: string;
  theme: string;
  text: string;
  // a fact with the field "seasonal" is a UK date, with where it was checked
  facts: { field: string; value: string; label?: string; source?: { name: string; url: string } }[];
  status: CaptionStatus;
  channelId: string | null;
  postId: string | null;
  // what became of the approved post in the calendar, when it's known: the
  // owner can move it, send it back to drafts or delete it there
  calendar: {
    publishDate: string;
    state: 'QUEUE' | 'PUBLISHED' | 'ERROR' | 'DRAFT';
    deleted: boolean;
    sandbox: boolean;
  } | null;
  approvedAt: string | null;
  // set when the owner rewrote the text themselves
  editedAt: string | null;
  rejectedAt: string | null;
  // why the owner rejected it, if they said (a REJECT_REASONS key)
  rejectReason: string | null;
  // AI rewrites still allowed for this caption
  rewritesLeft: number;
  // the version before the AI rewrites, while the owner can go back to it
  previousText: string | null;
  // the platform's character limit
  maxLength: number;
  // details in the owner's own wording that the profile doesn't have
  notInProfile: string[];
  graphic: {
    // what the owner chose: automatic, a layout, or no graphic
    choice: string;
    // the layout drawn, or null for no graphic
    layout: string | null;
    size: { width: number; height: number } | null;
    // the image attached to the scheduled post, once approved
    path: string | null;
    profileVersion: number | null;
    // photo touch-ups: the owner's photo this post uses instead of a graphic
    photo: { id: string; edited: boolean; demo: boolean; version: number } | null;
    // the attached image was touched up with AI (the post asked for the label)
    madeWithAi: boolean;
  };
}

export interface CaptionWeek {
  id: string;
  weekStart: string;
  timezone: string;
  status: CaptionWeekStatus;
  errorMessage: string | null;
  demo: boolean;
  droppedCount: number;
  // Milestone 8: what past results steered this week towards
  preferences: {
    favour: { key: string; label: string }[];
    avoid: { key: string; label: string }[];
    simulated: boolean;
    basedOn: number;
  } | null;
  // rewrites use prepared versions, not AI, when no AI service is connected
  demoRewrites: boolean;
  maxRewrites: number;
  // posts closer than this to their time can't be approved any more
  minLeadMs: number;
  captions: Caption[];
}

// Where an approved post stands, from its calendar post (the calendar has the
// last word: the owner may have moved, sent back or deleted it there) or, if
// that can't be read, the time it was planned for.
export type ApprovedState = 'scheduled' | 'sent' | 'failed' | 'draft' | 'deleted';

export const approvedState = (
  caption: Pick<Caption, 'scheduledFor' | 'calendar'>
): { state: ApprovedState; at: string } => {
  const calendar = caption.calendar;
  if (!calendar) return { state: 'scheduled', at: caption.scheduledFor };
  const at = calendar.publishDate;
  if (calendar.deleted) return { state: 'deleted', at };
  if (calendar.state === 'PUBLISHED') return { state: 'sent', at };
  if (calendar.state === 'ERROR') return { state: 'failed', at };
  if (calendar.state === 'DRAFT') return { state: 'draft', at };
  return { state: 'scheduled', at };
};

export interface CaptionWeekResponse {
  week: CaptionWeek | null;
  nextWeekStart: string;
}

// SWR key of the week, for screens that change what its posts show
export const CAPTION_WEEK_KEY = 'ours-caption-week';

export const useCaptionWeek = () => {
  const fetch = useFetch();
  return useSWR<CaptionWeekResponse>(
    CAPTION_WEEK_KEY,
    async () => {
      const res = await fetch('/ours/captions');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    {
      refreshInterval: (data) => (data?.week?.status === 'WRITING' ? 1500 : 0),
      revalidateOnFocus: false,
    }
  );
};

// A channel a post can be approved onto
export interface CaptionChannel {
  id: string;
  name: string;
  picture?: string | null;
  identifier: string;
  // the platform it posts to, or null for a Sandbox channel, which takes
  // posts for any platform
  platform: Caption['platform'] | null;
  // something the owner picks before approving (a Discord channel, a
  // Pinterest board), from the channel's own list
  choose: { list: string; label: string } | null;
}

export const useCaptionChannels = () => {
  const fetch = useFetch();
  return useSWR<{ sandboxEnabled: boolean; realEnabled: boolean; channels: CaptionChannel[] }>(
    'ours-caption-channels',
    async () => {
      const res = await fetch('/ours/captions/channels');
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false }
  );
};

// The channel's own list for a choice (its Discord channels, its Pinterest
// boards), from the same provider function upstream's post settings use.
export const useChannelChoices = (channelId: string | null, list: string | null) => {
  const fetch = useFetch();
  return useSWR<{ id: string; name: string }[]>(
    channelId && list ? `ours-channel-choices-${channelId}-${list}` : null,
    async () => {
      const res = await fetch('/integrations/function', {
        method: 'POST',
        body: JSON.stringify({ id: channelId, name: list }),
      });
      const data = res.ok ? await res.json() : null;
      // the channel answers false when it needs connecting again
      if (!Array.isArray(data)) throw new Error('load failed');
      return data.map((d: { id: string | number; name: string }) => ({ id: String(d.id), name: d.name }));
    },
    { revalidateOnFocus: false }
  );
};
