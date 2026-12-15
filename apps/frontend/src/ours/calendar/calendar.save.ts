// OURS (2026-12-15): a Calendar write commits per channel, even when several
// channels share one response. All progress belongs to one open editor.
import { calendarEdit } from './calendar.edit';

export type Loaded = {
  integration: string;
  group?: string;
  calendarCheck?: string;
  posts: { id: string; updatedAt?: Date | string; creationMethod?: string }[];
};
export type Action = 'update' | 'schedule' | 'now' | 'draft';
type Post = {
  integration: { id: string };
  group: string;
  date?: string;
  value: { id?: string }[];
};
export type Save = {
  type: Action;
  posts: Post[];
  date: string;
  tags: unknown[];
  shortLink: boolean;
  inter?: number;
  republish?: boolean;
};

export function version(channel: Loaded) {
  return JSON.stringify([
    channel.integration, channel.group, channel.calendarCheck,
    channel.posts.map(p => [p.id, p.updatedAt, p.creationMethod]),
  ]);
}

export function sameVersion(opened: Loaded, current: Loaded) {
  // A Calendar write rotates the group. Compare, never adopt, a freshly
  // returned check. Ordinary channels have no check, so compare timestamps too.
  return !!opened.group && !!opened.posts.length &&
    opened.posts.every(p => p.id && p.updatedAt) &&
    (opened.posts[0].creationMethod !== 'MCP' || !!opened.calendarCheck) &&
    version(opened) === version(current);
}

export function channelSaves(data: Save, loaded: Loaded[], action: (id: string) => Action) {
  const { posts, ...shared } = data;
  return calendarEdit(posts, loaded).map(post => {
    const id = post.integration.id;
    const type = action(id);
    // Match the effective wire payload, including settings, automation,
    // media and every reply. A sibling's own date overrides the main date.
    const fingerprint = JSON.stringify({ ...shared, type, date: post.date || data.date, post });
    return { id, type, post, fingerprint };
  });
}

type Channel = ReturnType<typeof channelSaves>[number];

export async function sendChannels(
  fetch: (url: string, options: RequestInit) => Promise<Response>, data: Save, channels: Channel[], loaded: Loaded[]
) {
  const body = JSON.stringify({ ...data, type: channels[0].type, posts: channels.map(c => c.post) });
  try {
    const response = await fetch('/posts', { method: 'POST', body });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      // A later channel can fail even with a 4xx after an earlier commit.
      // Check conflicts against the original version before another attempt.
      const refused = channels.length === 1 && [400, 401, 402, 403, 404, 422].includes(response.status);
      return {
        status: refused ? 'refused' : 'uncertain',
        message: typeof result?.message === 'string' ? result.message : '',
      } as const;
    }
    // A resolved request can return [] instead of the expected receipts.
    // New posts have local IDs which the server replaces on insert.
    if (Array.isArray(result) && result.length === channels.length &&
        new Set(result.map(row => row?.postId)).size === channels.length &&
        channels.every(({ id }) => {
          const receipt = result.find(row => row?.integration === id);
          const original = loaded.find(p => p.integration === id)?.posts[0]?.id;
          return typeof receipt?.postId === 'string' && !!receipt.postId &&
            (!original || receipt.postId === original);
        })) {
      return { status: 'saved' } as const;
    }
  } catch {
    // Transport loss or unreadable response, possibly after a commit.
  }
  return { status: 'uncertain', message: '' } as const;
}
