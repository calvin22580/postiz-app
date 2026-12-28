'use client';
// OURS: data for the weekly captions screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export type CaptionWeekStatus = 'WRITING' | 'READY' | 'FAILED';
export type CaptionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export interface Caption {
  id: string;
  // QA R11-003: this version of the post, sent back when the owner approves
  // it, so a change made since (in another tab) is never approved unseen
  version: string;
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
  // which of a hands-off month's ideas it belongs to; none for a weekly post
  monthIdea?: string | null;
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
    // its wording now, and whether the owner changed it there after
    // approving (QA R12-004)
    text?: string;
    edited?: boolean;
  } | null;
  approvedAt: string | null;
  // a month's post they said yes to in their free trial, and when: it goes on
  // the calendar once their paid plan has started
  approvedAhead?: string | null;
  // it has changed since that yes, so they are asked again
  askAgain?: boolean;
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
    // QA R11-003: when the brand kit it is drawn with last changed, as of
    // this version of the post (null: none chosen)
    brandVersion: number | null;
    // the same for the owner's photos in a month's picture or video
    photosVersion?: string | null;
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
// that can't be read, the time it was planned for. One whose calendar post isn't
// saved yet is only approved.
export type ApprovedState = 'approved' | 'scheduled' | 'edited' | 'sent' | 'failed' | 'draft' | 'deleted';

export const approvedState = (
  caption: Pick<Caption, 'scheduledFor' | 'calendar'> & Partial<Pick<Caption, 'postId'>>
): { state: ApprovedState; at: string } => {
  const calendar = caption.calendar;
  if (!calendar) return { state: caption.postId === null ? 'approved' : 'scheduled', at: caption.scheduledFor };
  const at = calendar.publishDate;
  if (calendar.deleted) return { state: 'deleted', at };
  if (calendar.state === 'PUBLISHED') return { state: 'sent', at };
  if (calendar.state === 'ERROR') return { state: 'failed', at };
  if (calendar.state === 'DRAFT') return { state: 'draft', at };
  // still going out, with wording changed in the calendar after approval
  if (calendar.edited) return { state: 'edited', at };
  return { state: 'scheduled', at };
};

// The words an approved post has now: the calendar's when the owner changed
// them there (QA R12-004), unless it was deleted; otherwise the approved ones.
export const approvedWording = (caption: Pick<Caption, 'status' | 'text' | 'calendar'>) => {
  const calendar = caption.calendar;
  return caption.status === 'APPROVED' && calendar?.edited && !calendar.deleted && typeof calendar.text === 'string'
    ? { text: calendar.text, edited: true }
    : { text: caption.text, edited: false };
};

// The week, and which business it belongs to (the signed-in session's). The
// screen sends organizationId back when it starts a week, so nothing starts
// for a business it wasn't showing.
export interface CaptionWeekResponse {
  week: CaptionWeek | null;
  nextWeekStart: string;
  // Older servers omit this. Never infer it from saved drafts or rewrites.
  nextWeekUsesTemplates?: boolean;
  organizationId: string;
}

// One cache entry per business, so one business's week (or a late answer
// for it) never shows as another's.
export const captionWeekKey = (orgId: string) => `ours-caption-week:${orgId}`;

export const isCaptionWeekResponse = (body: unknown): body is CaptionWeekResponse => {
  if (!body || typeof body !== 'object') return false;
  const candidate = body as Record<string, unknown>;
  return (
    typeof candidate.organizationId === 'string' &&
    !!candidate.organizationId &&
    typeof candidate.nextWeekStart === 'string' &&
    (candidate.week === null || (!!candidate.week && typeof candidate.week === 'object'))
  );
};

// The posts in what a reload answered: a week's, or a hands-off month's.
export const captionsIn = (body: unknown): Caption[] | null => {
  if (isCaptionWeekResponse(body)) return body.week?.captions || [];
  const month = (body as { month?: { ideas?: { posts: Caption[] }[] } | null } | undefined)?.month;
  return month?.ideas ? month.ideas.flatMap((idea) => idea.posts) : null;
};

// A refusal to start a week because the session is on another business
// than the screen showed (switched in another tab or window).
export const isBusinessSwitchedRefusal = async (res: Response) => {
  if (res.status !== 409) return false;
  try {
    const body = await res.clone().json();
    return body?.businessSwitched === true;
  } catch {
    return false;
  }
};

// QA R11-003: an approval refused because a post changed after this page
// showed it (an edit or rewrite in another tab). Nothing was approved.
export const isChangedSinceSeen = async (res: Response) => {
  if (res.status !== 409) return false;
  try {
    const body = await res.clone().json();
    return body?.changedSinceSeen === true;
  } catch {
    return false;
  }
};

// the English text, also the fallback when a language has no translation
export const CHANGED_SINCE_SEEN_ONE =
  'This post changed after you opened it, so we haven’t approved it. We’ve loaded the latest version. Check it before approving.';
export const CHANGED_SINCE_SEEN_ALL =
  'A post changed after you opened this page, so we stopped before approving it. We’ve loaded the latest versions. Check the changed post before approving.';
// when the latest version couldn't be loaded
export const CHANGED_SINCE_SEEN_RELOAD =
  'This post changed after you opened it, so we haven’t approved it. Reload this page to see the latest version before approving.';

// QA R13-001: an edit refused because the post was changed elsewhere after
// the editor opened. The owner's words stay in the editor.
export const CHANGED_WHILE_EDITING =
  'This post was changed somewhere else, such as in another tab, after you started editing it, so we haven’t saved your changes. Your words are still in the box. Choose Save changes to use them instead, or Cancel to keep the post as it is now.';
export const CHANGED_WHILE_EDITING_RELOAD =
  'This post was changed somewhere else, such as in another tab, after you started editing it, so we haven’t saved your changes. Copy your words, then reload this page to see the latest version.';

const SWITCHED_ERROR = new BusinessSwitchedError();

// review P1: every read of the week is numbered as it starts, on this page
// and across visits to it, and the week is kept with the number of the read
// it came from. SWR keeps a read's answer only to show it, so the number on
// the week held is the read the posts on screen came from: a read SWR drops
// (overtaken by a newer read, or behind a reload that keeps typed words on
// screen) never counts. As the number differs, a read that found nothing
// new still replaces the week held.
let weekReads = 0;
export type Loaded<T> = T & { read?: number };
// the number the next read of the week will get
const nextWeekRead = () => weekReads + 1;

// The posts of the business this page is on (the user's orgId): a week of
// them, or a hands-off month (month.hooks.ts). An answer for another business
// is never shown or kept as this one's: the page asks for a reload instead,
// as the profile screen does.
export const usePostsToReview = <T extends { organizationId: string }>({ enabled, key, path, valid, pollEvery }: {
  enabled: boolean;
  key: (orgId: string) => string;
  path: string;
  valid: (body: unknown) => body is T;
  // how soon to read again, in milliseconds, while posts are being written
  pollEvery: (data: T) => number;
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
  const load = useCallback(async (): Promise<Loaded<T>> => {
    const read = ++weekReads;
    const res = await fetch(path);
    if (!res.ok) throw new Error('load failed');
    const body = await res.json();
    if (!valid(body)) throw new Error('load failed');
    if (body.organizationId !== orgId) throw new BusinessSwitchedError();
    return { ...body, read };
  }, [fetch, orgId, path, valid]);
  const swr = useSWR<Loaded<T>>(
    enabled && orgId && !switched ? key(orgId) : null,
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
        enabled && !switched
          ? (data?: T) => (data?.organizationId === orgId ? pollEvery(data) : 0)
          : 0,
      revalidateOnFocus: false,
    }
  );
  // a write's answer showed the session is on another business than `org`;
  // ignored once this page has moved on to another business itself
  const markSwitched = useCallback((org: string) => {
    if (currentOrg.current === org) setSwitchedOrg(org);
  }, []);
  // QA R13-001: the week as it is now, after a change on one post. Unlike a
  // revalidation, a failed read rejects here and leaves the week on screen,
  // so an owner's unsaved words in an editor are never lost to the error
  // screen. Resolves with the week read, as the profile's loadLatest does.
  const { mutate } = swr;
  const loadLatest = useCallback(async () => {
    if (!orgId || switched) throw new Error('load failed');
    try {
      return await mutate(load, { revalidate: false });
    } catch (error) {
      if (error instanceof BusinessSwitchedError) markSwitched(orgId);
      throw error;
    }
  }, [mutate, load, orgId, switched, markSwitched]);
  return {
    ...swr,
    error: switched ? SWITCHED_ERROR : swr.error,
    markSwitched,
    loadLatest,
    // the read the posts on screen came from (0: none, or not read here)
    loaded: swr.data?.read ?? 0,
    nextRead: nextWeekRead,
  };
};

const pollWeek = (data: CaptionWeekResponse) => (data.week?.status === 'WRITING' ? 1500 : 0);

export const useCaptionWeek = (enabled = true) =>
  usePostsToReview({ enabled, key: captionWeekKey, path: '/ours/captions', valid: isCaptionWeekResponse, pollEvery: pollWeek });

// A channel a post can be approved onto
export interface CaptionChannel {
  id: string;
  name: string;
  picture?: string | null;
  // what tells it apart from a channel of the same name on the same platform
  // (its account handle, or a number), worked out by the server over all the
  // organisation's channels as the Calendar does; null when no other channel
  // shares its name (QA R08-003)
  suffix?: string | null;
  identifier: string;
  // the platform it posts to, or null for a Sandbox channel, which takes
  // posts for any platform
  platform: Caption['platform'] | null;
  // something the owner picks before approving (a Discord channel, a
  // Pinterest board), from the channel's own list
  choose: { list: string; label: string } | null;
}

const validChannel = (channel: CaptionChannel, sandbox: boolean, real: boolean) =>
  typeof channel?.id === 'string' &&
  !!channel.id &&
  typeof channel.name === 'string' &&
  typeof channel.identifier === 'string' &&
  (channel.suffix == null || typeof channel.suffix === 'string') &&
  (channel.identifier === 'sandbox'
    ? sandbox && channel.platform === null
    : real && typeof channel.platform === 'string' && !!channel.platform) &&
  (channel.choose === null ||
    (typeof channel.choose?.list === 'string' && !!channel.choose.list.trim() &&
      typeof channel.choose.label === 'string' && !!channel.choose.label.trim()));

export const useCaptionChannels = (enabled = true) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<{ sandboxEnabled: boolean; realEnabled: boolean; channels: CaptionChannel[] }>(
    enabled && typeof orgId === 'string' && orgId ? `ours-caption-channels:${orgId}` : null,
    async () => {
      const res = await fetch('/ours/captions/channels');
      if (!res.ok) throw new Error('load failed');
      const body = await res.json();
      if (typeof body?.organizationId !== 'string' || !body.organizationId) throw new Error('load failed');
      if (body.organizationId !== orgId) throw new BusinessSwitchedError();
      const { sandboxEnabled, realEnabled, channels } = body;
      if (
        typeof sandboxEnabled !== 'boolean' ||
        typeof realEnabled !== 'boolean' ||
        !Array.isArray(channels) ||
        !channels.every((c: CaptionChannel) => validChannel(c, sandboxEnabled, realEnabled))
      ) throw new Error('load failed');
      return body;
    },
    { revalidateOnFocus: false, shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError) }
  );
};

// The channel's own list for a choice (its Discord channels, its Pinterest
// boards), from the same provider function upstream's post settings use.
export const useChannelChoices = (channelId: string, list: string, platform: Caption['platform']) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<{ id: string; name: string }[]>(
    typeof orgId === 'string' && orgId && channelId && list
      ? ['ours-channel-choices', orgId, channelId, list, platform]
      : null,
    async () => {
      const res = await fetch('/integrations/function', {
        method: 'POST',
        body: JSON.stringify({ id: channelId, name: list }),
      });
      const data = res.ok ? await res.json() : null;
      // the channel answers false when it needs connecting again
      if (!Array.isArray(data)) throw new Error('load failed');
      const seen = new Set<string>();
      return data.map((item) => {
        const id = Number.isSafeInteger(item?.id) ? String(item.id) : item?.id;
        if (
          typeof id !== 'string' || !id || id.length > 100 || id !== id.trim() || seen.has(id) ||
          (platform === 'pinterest' && !/^\d+$/.test(id)) ||
          typeof item.name !== 'string' || !item.name.trim()
        ) throw new Error('load failed');
        seen.add(id);
        return { id, name: item.name };
      });
    },
    { revalidateOnFocus: false }
  );
};
