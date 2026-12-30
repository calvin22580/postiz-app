// OURS (2026-12-27): a phone reloads a page it put to sleep, and the new post
// being written there was gone. While the page is hidden or being left with
// the editor open, the post is kept in this tab's own storage, and the
// calendar offers it back (kept.post.notice.tsx). Coming back to the open
// editor, or closing it, drops the copy. A channel's settings aren't kept.
import type { Integrations } from '@gitroom/frontend/components/launches/calendar.context';
import { readyChannels } from '@gitroom/frontend/ours/editor/only.channel';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';

const KEY = 'ours-kept-posts';
type Store = ReturnType<typeof useLaunchStore.getState>;
export type KeptPost = Pick<Store, 'global' | 'repeater' | 'tags'> & {
  // whose it is: another login or business in this tab never sees it
  owner: string;
  // which editor it was written in
  editor: number;
  // UTC
  date: string;
  channels: string[];
  internal: { id: string; value: Store['global'] }[];
};
type Owner = { id: string; orgId: string } | undefined;
const ownerKey = (user: Owner) => (user?.id && user.orgId ? `${user.id}:${user.orgId}` : '');

// Anything that isn't a whole post, such as one from an older version, is
// left out: it could stop the calendar opening.
const whole = (kept: KeptPost) =>
  typeof kept?.owner === 'string' &&
  typeof kept.date === 'string' &&
  [kept.channels, kept.tags, kept.internal].every(Array.isArray) &&
  [kept.global, ...kept.internal.map((own) => own?.value)].every((value) => Array.isArray(value) && value.every(Boolean));

// Storage can be full or switched off: then nothing is kept, and the browser's
// own "Leave site?" question (leave.guard.ts) is all there is.
const read = (): KeptPost[] => {
  try {
    const posts = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    return Array.isArray(posts) ? posts.filter(whole) : [];
  } catch {
    return [];
  }
};
const store = (editor: number, post?: KeptPost) => {
  try {
    const posts = [...read().filter((kept) => kept.editor !== editor), ...(post ? [post] : [])];
    if (posts.length) sessionStorage.setItem(KEY, JSON.stringify(posts));
    else sessionStorage.removeItem(KEY);
  } catch {
    // as above
  }
};
export const dropKeptPost = ({ editor }: { editor: number }) => store(editor);
export const keptPosts = (user: Owner) => read().filter(({ owner }) => owner && owner === ownerKey(user));

// Once any of it may have reached the server (use.calendar.save.tsx) a post
// isn't kept: offered back, it could go out twice. Saving can go on after the
// page is hidden, so the open editor's copy is dropped or made again at once.
let sent = false;
let update = () => {};
export const setSent = (now: boolean) => {
  sent = now;
  update();
};

// written: the words and media the open editor would save (leave.guard.ts).
export const keepWhenHidden = (user: Owner, written: () => string) => {
  const owner = ownerKey(user);
  const editor = Date.now();
  sent = false;
  const keep = () => {
    if (!owner || sent || document.visibilityState === 'visible' || !written()) return store(editor);
    const { global, internal, selectedIntegrations, date, repeater, tags } = useLaunchStore.getState();
    store(editor, {
      owner,
      editor,
      date: date.utc().format('YYYY-MM-DDTHH:mm:ss'),
      channels: selectedIntegrations.map(({ integration }) => integration.id),
      global,
      internal: internal.map(({ integration, integrationValue }) => ({ id: integration.id, value: integrationValue })),
      repeater,
      tags,
    });
  };
  update = keep;
  document.addEventListener('visibilitychange', keep);
  return () => {
    if (update === keep) update = () => {};
    document.removeEventListener('visibilitychange', keep);
    store(editor);
  };
};

// a picture among the words of a blog post is something too
const isBlank = (values: Store['global']) =>
  values.every(({ content, media }) => !content?.replace(/<(?!img\b)[^>]*>/g, '').trim() && !media?.length);

// The channels chosen for it that it can't go to now, and which of those had
// words of their own that nothing else in the post holds. ticked: the others,
// but none that would take over words written only for one of those.
export const leftOut = (kept: KeptPost, channels: Integrations[]) => {
  const ready = readyChannels(channels).map(({ id }) => id);
  const own = kept.internal.filter(({ id, value }) => !ready.includes(id) && !isBlank(value));
  const moved = isBlank(kept.global) && !!own.length;
  return {
    channels: kept.channels.filter((id) => !ready.includes(id)),
    ticked: kept.channels.filter((id) => ready.includes(id) && (!moved || kept.internal.some((version) => version.id === id))),
    // the first of them takes the place of a shared post without words
    words: (moved ? own.slice(1) : own).map(({ id }) => id).filter((id) => kept.channels.includes(id)),
  };
};

// The editor starts with one blank value; the kept ones take its place before
// it is drawn. Call it just before the editor opens.
export const putBack = (kept: KeptPost) => {
  const stop = useLaunchStore.subscribe(({ global, integrations }) => {
    if (!global.length) return;
    stop();
    const ready = readyChannels(integrations).map(({ id }) => id);
    const gone = kept.internal.find(({ id, value }) => !ready.includes(id) && !isBlank(value));
    useLaunchStore.setState({
      // words written only for a channel no longer connected aren't lost
      global: isBlank(kept.global) && gone ? gone.value : kept.global,
      // also those of one switched off: they come back with it
      internal: kept.internal.flatMap(({ id, value }) => {
        const integration = integrations.find((channel) => channel.id === id);
        return integration ? [{ integration, integrationValue: value }] : [];
      }),
      repeater: kept.repeater,
      tags: kept.tags,
    });
  });
};
