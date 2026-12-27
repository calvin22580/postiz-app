// OURS (2026-12-27): a phone reloads a page it put to sleep, and the new post
// being written there was gone. When the page is hidden or left with the
// editor open, the post is kept in this tab's own storage, and the calendar
// offers it back (kept.post.notice.tsx). Closing the editor, by saving or by
// leaving it, drops the copy. A channel's settings aren't kept.
import { fromUtc } from '@gitroom/frontend/components/layout/set.timezone';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';

const KEY = 'ours-kept-post';
type Store = ReturnType<typeof useLaunchStore.getState>;
export type KeptPost = Pick<Store, 'global' | 'repeater' | 'tags'> & {
  // whose it is: another login or business in this tab never sees it
  owner: string;
  editor: number;
  // UTC
  date: string;
  channels: string[];
  internal: { id: string; value: Store['global'] }[];
};
type Owner = { id: string; orgId: string } | undefined;
const ownerKey = (user: Owner) => (user?.id && user.orgId ? `${user.id}:${user.orgId}` : '');

const read = (): KeptPost | undefined => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null') || undefined;
  } catch {
    return undefined;
  }
};
export const dropKeptPost = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // no storage: nothing was kept
  }
};
export const keptPost = (user: Owner) => {
  const kept = read();
  return kept && kept.owner === ownerKey(user) ? kept : undefined;
};

// While a post is on its way to the server (use.calendar.save.tsx) it isn't
// kept: offered back, it could go out twice.
let sending = false;
export const setSending = (now: boolean) => {
  sending = now;
};

// written: the words and media the open editor would save (leave.guard.ts).
export const keepWhenHidden = (user: Owner, written: () => string) => {
  const owner = ownerKey(user);
  const editor = Date.now();
  const keep = () => {
    if (!owner || document.visibilityState === 'visible') return;
    if (sending) return dropKeptPost();
    const { global, internal, selectedIntegrations, date, repeater, tags } = useLaunchStore.getState();
    if (!written()) return;
    const kept: KeptPost = {
      owner,
      editor,
      date: date.utc().format('YYYY-MM-DDTHH:mm:ss'),
      channels: selectedIntegrations.map(({ integration }) => integration.id),
      global,
      internal: internal.map(({ integration, integrationValue }) => ({ id: integration.id, value: integrationValue })),
      repeater,
      tags,
    };
    try {
      sessionStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      // full or switched off: the browser's "Leave site?" question is still there
    }
  };
  document.addEventListener('visibilitychange', keep);
  return () => {
    document.removeEventListener('visibilitychange', keep);
    if (read()?.editor === editor) dropKeptPost();
  };
};

// The editor starts with one blank value; the kept ones take its place before
// it is drawn. Call it just before the editor opens.
export const putBack = (kept: KeptPost) => {
  const stop = useLaunchStore.subscribe(({ global, selectedIntegrations }) => {
    if (!global.length) return;
    stop();
    useLaunchStore.setState({
      global: kept.global,
      // only the channels that are still connected
      internal: kept.internal.flatMap(({ id, value }) => {
        const channel = selectedIntegrations.find(({ integration }) => integration.id === id);
        return channel ? [{ integration: channel.integration, integrationValue: value }] : [];
      }),
      repeater: kept.repeater,
      tags: kept.tags,
    });
  });
  return { date: fromUtc(kept.date), selectedChannels: kept.channels };
};
