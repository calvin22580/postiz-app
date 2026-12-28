// OURS (2026-12-27): a phone reloads a page it put to sleep, and the new post
// being written there was gone. While the page is hidden or being left with
// the editor open, the post is kept in this tab's own storage, and the
// calendar offers it back (kept.post.notice.tsx). Coming back to the open
// editor, or closing it, drops the copy. A channel's settings aren't kept.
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

// The editor starts with one blank value; the kept ones take its place before
// it is drawn. Call it just before the editor opens.
export const putBack = (kept: KeptPost) => {
  const stop = useLaunchStore.subscribe(({ global, integrations }) => {
    if (!global.length) return;
    stop();
    const ready = readyChannels(integrations);
    const gone = kept.internal.find(({ id }) => !ready.some((channel) => channel.id === id));
    const blank = kept.global.every(({ content, media }) => !content?.replace(/<[^>]*>/g, '').trim() && !media?.length);
    useLaunchStore.setState({
      // words written only for a channel no longer connected aren't lost
      global: blank && gone ? gone.value : kept.global,
      internal: kept.internal.flatMap(({ id, value }) => {
        const integration = ready.find((channel) => channel.id === id);
        return integration ? [{ integration, integrationValue: value }] : [];
      }),
      repeater: kept.repeater,
      tags: kept.tags,
    });
  });
};
