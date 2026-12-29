// OURS (2026-12-15): a Calendar write commits per channel, even when several
// channels share one response. All progress belongs to one open editor.
import { v4 as uuidv4 } from 'uuid';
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
  settings?: Record<string, unknown>;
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

// The editor is read-only while a save runs, so a setting that first appears
// after Update was registered by a panel that finished loading late, like the
// internal plugs of LinkedIn, LinkedIn Page and X, not set by the owner.
// Each channel's text, media and the settings it had at Update still count.
export function sameEdits(captured: string, values: unknown) {
  if (!captured) return false;
  const before = JSON.parse(captured);
  const now = JSON.parse(JSON.stringify(values) ?? 'null');
  if (Array.isArray(before) && Array.isArray(now)) {
    now.forEach((channel, i) => {
      const had = before[i]?.settings;
      const settings = channel?.settings;
      if (before[i]?.id !== channel?.id || !had || typeof had !== 'object' || !settings || typeof settings !== 'object') return;
      for (const key of Object.keys(settings)) if (!(key in had)) delete settings[key];
    });
  }
  return captured === JSON.stringify(now);
}

// An internal plug that is off, picks no account, waits no time and has no
// text does nothing (checkInternalPlug in posts.service.ts). Its keys appear
// once the panel loads, so a retry would otherwise see a saved channel change.
function withoutEmptyPlugs(settings: Record<string, unknown>) {
  const empty = (field: string, value: unknown) => value === undefined || value === null || value === '' ||
    (field === 'active' && value === false) || (field === 'delay' && (value === 0 || value === '0')) ||
    (field === 'integrations' && Array.isArray(value) && !value.length);
  const plugs = new Map<string, string[]>();
  for (const key of Object.keys(settings)) {
    const [prefix, name] = key.split('--');
    if (prefix === 'plug' && name) plugs.set(name, [...(plugs.get(name) ?? []), key]);
  }
  const kept = { ...settings };
  for (const keys of plugs.values()) {
    if (keys.every(key => empty(key.split('--')[2], settings[key]))) for (const key of keys) delete kept[key];
  }
  return kept;
}

export function channelSaves(data: Save, loaded: Loaded[], action: (id: string) => Action) {
  const { posts, ...shared } = data;
  return calendarEdit(posts, loaded).map(post => {
    const id = post.integration.id;
    const type = action(id);
    // Match the effective wire payload, including settings, automation,
    // media and every reply. A sibling's own date overrides the main date.
    // Only the comparison leaves out empty plugs; the post is sent as it is.
    const compared = post.settings ? { ...post, settings: withoutEmptyPlugs(post.settings) } : post;
    const fingerprint = JSON.stringify({ ...shared, type, date: post.date || data.date, post: compared });
    return { id, type, post, fingerprint };
  });
}

type Channel = ReturnType<typeof channelSaves>[number];

export function saveBatches(channels: Channel[]) {
  // Each request reserves its whole selection and links new siblings.
  // Keep that boundary on retry, even when only some IDs have been used.
  const order: Action[] = ['update', 'schedule', 'now', 'draft'];
  return order.map(type => channels.filter(c => c.type === type)).filter(batch => batch.length);
}

export async function sendChannels(
  fetch: (url: string, options: RequestInit) => Promise<Response>, data: Save, channels: Channel[],
  loaded: Loaded[], saveIds: Map<string, string>
) {
  // Assign before dispatch, including when fetch throws. Never put these
  // IDs into the editor values, validation, or the content comparison.
  const posts = channels.map(({ id, post }) => {
    const calendarSaveId = saveIds.get(id) ?? crypto.randomUUID?.() ??
      uuidv4({ random: crypto.getRandomValues(new Uint8Array(16)) });
    saveIds.set(id, calendarSaveId);
    return { ...post, calendarSaveId };
  });
  const body = JSON.stringify({ ...data, type: channels[0].type, posts });
  try {
    const response = await fetch('/posts', { method: 'POST', body });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 409 && result?.calendarAlreadySaved === true) {
        const ids: unknown = result.savedIntegrationIds;
        // A legacy marker is unambiguous only for a single channel.
        if (ids === undefined && channels.length === 1) {
          return { status: 'earlier', ids: [channels[0].id] } as const;
        }
        const requested = new Set(channels.map(c => c.id));
        if (Array.isArray(ids) && ids.length && new Set(ids).size === ids.length &&
            ids.every((id): id is string => typeof id === 'string' && requested.has(id))) {
          return { status: 'earlier', ids } as const;
        }
      }
      // OURS (2026-12-22): this editor's copy is older than the saved post.
      // Refused before any write when only one channel was sent, or when the
      // server says so; a later channel's refusal may follow an earlier commit.
      if (response.status === 409 && result?.calendarStale === true) {
        const refused = channels.length === 1 || result.calendarRefused === true;
        return { status: refused ? 'refused' : 'uncertain', message: '', stale: true } as const;
      }
      // The server marks a plan limit refusal made before any write, which is
      // safe to retry for any number of channels (calendar.service.ts).
      if (response.status === 403 && result?.calendarRefused === true) {
        return { status: 'refused', message: typeof result.message === 'string' ? result.message : '' } as const;
      }
      // A later channel can fail even with a 4xx after an earlier commit.
      // Check conflicts against the original version before another attempt.
      // A 401 comes from the auth middleware, before any channel is written.
      // OURS (2026-12-22): so does a 402, from PoliciesGuard before the route
      // runs, and a 406, upstream's trial gate, which no save raises itself.
      // The server marks a refusal made before any write (a time that has
      // passed, or a busy database), which is safe to retry for any number of
      // channels.
      const signedOut = response.status === 401;
      const refused = signedOut || [402, 406].includes(response.status) ||
        (channels.length === 1 && [400, 402, 403, 404, 422].includes(response.status)) ||
        ([400, 503].includes(response.status) && result?.calendarRefused === true);
      return {
        status: refused ? 'refused' : 'uncertain',
        message: typeof result?.message === 'string' ? result.message : '',
        signedOut,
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
      // which posts they became, for a screen that can take them back (ours/many-posts)
      return { status: 'saved', posts: result.map(row => row.postId as string) } as const;
    }
  } catch {
    // Transport loss or unreadable response, possibly after a commit.
  }
  return { status: 'uncertain', message: '' } as const;
}
