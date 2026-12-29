'use client';
// OURS: data for "Photos to posts". The same calls the phone apps make
// (ours/docs/photo-posts.md).
import { useCallback, useEffect, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { watchAnswer } from '@gitroom/frontend/ours/calendar/calendar.answer';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export interface PhotoPostsChannel {
  id: string;
  name: string;
  identifier: string;
  picture: string | null;
  // what keeps it from being used, in plain words
  why: string | null;
  chosen: boolean;
  // chosen, and these can't go there now
  missing: boolean;
}

export type PhotoBatchState = 'writing' | 'done' | 'failed' | 'undone';

export interface PhotoBatchSummary {
  id: string;
  state: PhotoBatchState;
  startedAt: string;
  photos: number;
  posts: number;
  needsYou: number;
  first: string | null;
  replaces: string | null;
}

export type PhotoPostsOverview =
  | { on: false }
  | {
      on: true;
      organizationId: string;
      demo: boolean;
      most: number;
      noteMax: number;
      about: { question: string; max: number } | null;
      channels: PhotoPostsChannel[];
      everyDays: number;
      askPeople: boolean;
      askAll: boolean;
      // the day the first post would go out with the usual choices, YYYY-MM-DD
      next: string | null;
      // newest first
      batches: PhotoBatchSummary[];
    };
export type PhotoPostsReady = Extract<PhotoPostsOverview, { on: true }>;

export interface PhotoBatchPost {
  key: string;
  photos: { id: string; path: string }[];
  channels: {
    id: string;
    name: string;
    identifier: string;
    date: string | null;
    state: 'scheduled' | 'sent' | 'failed' | 'removed' | 'draft' | 'waiting';
    problem: string | null;
    text: string;
  }[];
  // unused: left out for a reason that needs no answer
  held: { reason: string; question: boolean; unused?: boolean } | null;
}

export interface PhotoBatch {
  id: string;
  organizationId: string;
  state: PhotoBatchState;
  reason: string | null;
  demo: boolean;
  photos: number;
  first: string | null;
  posts: PhotoBatchPost[];
  // the batch whose question this one answers, and those that answer one of
  // its own, by id
  replaces: string | null;
  again: string[];
  // days and times in the owner's note that no post mentions
  unsaid: string[];
  // after "Undo all": posts that had already gone out, and any that wouldn't
  // come off the calendar
  gone?: number;
  still?: number;
}

const useOrg = () => {
  const user = useUser();
  return typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
};

export const usePhotoPosts = () => {
  const fetch = useFetch();
  const orgId = useOrg();
  return useSWR<PhotoPostsOverview>(
    orgId ? `ours-photo-posts:${orgId}` : null,
    async () => {
      const res = await fetch('/ours/photo-posts');
      if (!res.ok) throw new Error('load failed');
      const body: PhotoPostsOverview = await res.json();
      if (body.on && body.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    { revalidateOnFocus: false }
  );
};

const batchKey = (id: string) => `ours-photo-batch:${id}`;

export const usePhotoBatch = (id: string | null) => {
  const fetch = useFetch();
  const orgId = useOrg();
  return useSWR<PhotoBatch>(
    id && orgId ? batchKey(id) : null,
    async () => {
      const res = await fetch(`/ours/photo-posts/${encodeURIComponent(id!)}`);
      if (!res.ok) throw new Error('load failed');
      const body: PhotoBatch = await res.json();
      if (body.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    { refreshInterval: (batch) => (batch?.state === 'writing' ? 2000 : 0) }
  );
};

export interface PhotoPostsBody {
  id: string;
  media: { id: string; path: string }[];
  timezone: string;
  note?: string;
  about?: string;
  channels?: string[];
  everyDays?: number;
  askPeople?: boolean;
  askAll?: boolean;
  replaces?: { batch: string; post: string };
  // the batch this one takes the place of
  instead?: string;
}

const NO_ANSWER = 'We couldn’t reach Kanosena. Check your connection and try again.';

const FIRST_STAYS = 'Your first try still stands: see “Your last photos” when you open this page again.';

type Answer = { batch: PhotoBatch } | { error: string; unanswered?: boolean };
// sent: the photos it was made from, which can be fewer than are chosen now
type Started = { batch: PhotoBatch; sent: string[] } | { error: string };

// the same photos and choices are the same batch, however often they are sent,
// also from this page opened again. One for the pile and one for each question.
const tried = new Map<string, { id: string; what: string; sent: string[]; instead?: string; unanswered?: boolean }>();

// Each call answers with the batch as it now is, or with what went wrong in
// words for the owner.
export const usePhotoPostsActions = () => {
  const fetch = useFetch();
  const orgId = useOrg();
  const { mutate } = useSWRConfig();
  const send = useCallback(
    async (path: string, body?: object): Promise<Answer> => {
      const init: RequestInit = { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) };
      const res = await new Promise<Response | null>((resolve) => {
        // the answer itself: useFetch keeps a refusal while it asks about it
        watchAnswer(init, resolve);
        fetch(`/ours/photo-posts${path}`, init).then(resolve, () => resolve(null));
      });
      if (!res) return { error: NO_ANSWER, unanswered: true };
      if (!res.ok) {
        return { error: (await readError(res)) || 'Something went wrong. Please try again.', unanswered: res.status >= 500 };
      }
      const batch: PhotoBatch | null = await res.json().catch((): null => null);
      if (!batch) return { error: NO_ANSWER, unanswered: true };
      await mutate(batchKey(batch.id), batch, { revalidate: false });
      void mutate(`ours-photo-posts:${orgId}`);
      return { batch };
    },
    [fetch, mutate, orgId]
  );
  const start = useCallback(
    async (body: Omit<PhotoPostsBody, 'id'>): Promise<Started> => {
      const about = body.replaces ? `${body.replaces.batch} ${body.replaces.post}` : '';
      const before = tried.get(about);
      const isIn = (id: string) => body.media.some((m) => m.id === id);
      let instead: string | undefined;
      // with none of its photos this is another pile, and that one stays
      if (before?.unanswered && (about || before.sent.some(isIn))) {
        // it may have arrived, and been changed here since: never send it twice
        const res = await fetch(`/ours/photo-posts/${before.id}`).catch((): null => null);
        const batch: PhotoBatch | null = res?.ok ? await res.json().catch((): null => null) : null;
        const choices = ({ note, channels, everyDays, askPeople, askAll }: Partial<PhotoPostsBody>) =>
          JSON.stringify([note, channels, everyDays, askPeople, askAll]);
        const isChanged = choices(JSON.parse(before.what)) !== choices(body) || !before.sent.every(isIn);
        if (batch && !body.replaces && isChanged) {
          // made with choices the owner has changed since, or with a photo they
          // have taken out: only what they see now counts
          instead = batch.id;
        } else if (batch) {
          tried.delete(about);
          return { batch, sent: before.sent };
        } else if (res?.status !== 404) return { error: NO_ANSWER };
        else instead = before.instead;
      }
      const what = JSON.stringify(body);
      const now: NonNullable<typeof before> = {
        id: before?.what === what ? before.id : crypto.randomUUID(), what, sent: body.media.map((m) => m.id), instead,
      };
      tried.set(about, now);
      const answer = await send('/', { id: now.id, ...body, ...(instead ? { instead } : {}) });
      if ('batch' in answer) {
        tried.delete(about);
        return { ...answer, sent: now.sent };
      }
      now.unanswered = answer.unanswered;
      if (!instead || answer.unanswered) return answer;
      // refused, so the one before still stands, unless it failed or was undone
      tried.set(about, before!);
      const res = await fetch(`/ours/photo-posts/${instead}`).catch((): null => null);
      const first: PhotoBatch | null = res?.ok ? await res.json().catch((): null => null) : null;
      const stands = first?.state === 'writing' || first?.state === 'done';
      return stands ? { error: `${answer.error} ${FIRST_STAYS}` } : answer;
    },
    [fetch, send]
  );
  // what the owner sees may no longer be so: it was done, and only the answer
  // was lost, or somebody else did it
  const change = async (id: string, path: string) => {
    const answer = await send(`/${id}${path}`);
    if ('error' in answer) await mutate(batchKey(id));
    return answer;
  };
  return {
    start: async (body: Omit<PhotoPostsBody, 'id'>) => {
      const answer = await start(body);
      // a channel may have stopped working since the page was opened
      if ('error' in answer) void mutate(`ours-photo-posts:${orgId}`);
      // the post these photos were sent again for may no longer wait
      if (body.replaces) await mutate(batchKey(body.replaces.batch));
      return answer;
    },
    undo: (id: string) => change(id, '/undo'),
    schedule: (id: string, key: string) => change(id, `/posts/${key}/schedule`),
    leave: (id: string, key: string) => change(id, `/posts/${key}/leave`),
  };
};

// Photos chosen on the calendar, for this page to pick up when it opens.
let handedOver: File[] = [];
export const handOverPhotos = (files: File[]) => {
  handedOver = files;
};
export const takePhotos = () => {
  const files = handedOver;
  handedOver = [];
  return files;
};

// What a batch was made from, kept while it is written: its pictures are shown
// meanwhile, and everything comes back if it fails.
export interface Sent {
  id: string;
  photos: PickedPhoto[];
  note: string;
  about: string;
  choices: { channels: string[]; everyDays: number; askPeople: boolean; askAll: boolean };
  // why there is no batch. Empty when the photos themselves say so
  error?: string;
}

// Photos on their way. They carry on when the owner opens another page of the
// app, and what went wrong waits here for them. shown: a page is saying so.
interface OnTheirWay {
  orgId: string;
  outcome: Promise<Sent>;
  shown: boolean;
}
let onTheirWay: OnTheirWay | null = null;
export const photosOnTheirWay = (orgId: string) => (onTheirWay?.orgId === orgId ? onTheirWay : null);
export const photosArrived = () => {
  onTheirWay = null;
};
export const sendPhotos = (orgId: string, outcome: Promise<Sent>, tell: (sent: Sent) => void) => {
  const now: OnTheirWay = { orgId, outcome, shown: true };
  onTheirWay = now;
  // closing the tab now would lose them
  const ask = (e: BeforeUnloadEvent) => e.preventDefault();
  window.addEventListener('beforeunload', ask);
  void outcome.then((sent) => {
    window.removeEventListener('beforeunload', ask);
    if (now.shown) return;
    if (sent.id) photosArrived();
    tell(sent);
  });
  return now;
};

// as large as any channel shows a photo
const LONGEST_SIDE = 1920;

// A smaller copy, the right way up and without the camera's details (where it
// was taken, above all), so it uploads in a second or two on a phone.
export const smallerCopy = async (file: File): Promise<Blob> => {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no copy'))), 'image/jpeg', 0.85)
  );
};

export interface PickedPhoto {
  key: string;
  file: File;
  preview: string | null;
  copy: Blob | null;
  state: 'sending' | 'ready' | 'lost' | 'unreadable';
  media: { id: string; path: string } | null;
}

const AT_ONCE = 3;
const TRIES = 3;

// The chosen photos, sent as soon as they are chosen, so that by the time the
// owner presses the button there is little or nothing left to wait for.
export const usePickedPhotos = (most: number) => {
  const fetch = useFetch();
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const list = useRef<PickedPhoto[]>([]);
  const working = useRef(0);
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const show = useCallback((next: PickedPhoto[]) => {
    list.current = next;
    setPhotos(next);
  }, []);
  const change = useCallback(
    (key: string, to: Partial<PickedPhoto>) => show(list.current.map((p) => (p.key === key ? { ...p, ...to } : p))),
    [show]
  );

  const upload = useCallback(
    async (key: string) => {
      const photo = list.current.find((p) => p.key === key);
      if (!photo) return;
      let copy = photo.copy;
      if (!copy) {
        try {
          copy = await smallerCopy(photo.file);
        } catch {
          change(key, { state: 'unreadable' });
          return;
        }
        const preview = URL.createObjectURL(copy);
        previews.current.push(preview);
        change(key, { copy, preview });
      }
      for (let tries = 1; tries <= TRIES; tries++) {
        // taken out meanwhile
        if (!list.current.some((p) => p.key === key)) return;
        const body = new FormData();
        body.append('file', copy, 'photo.jpg');
        const res = await fetch('/media/upload-simple', { method: 'POST', body }).catch((): null => null);
        const media = res?.ok ? await res.json().catch((): null => null) : null;
        if (media?.id && media?.path) {
          change(key, { state: 'ready', media: { id: media.id, path: media.path } });
          return;
        }
        if (tries < TRIES) await new Promise((r) => setTimeout(r, tries * 1000));
      }
      change(key, { state: 'lost' });
    },
    [change, fetch]
  );

  const waiting = useRef<string[]>([]);
  const work = useCallback(async () => {
    if (working.current >= AT_ONCE) return;
    working.current++;
    for (let key = waiting.current.shift(); key; key = waiting.current.shift()) await upload(key);
    working.current--;
  }, [upload]);
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  const queue = useCallback(
    (keys: string[]) => {
      waiting.current.push(...keys);
      sending.current = Promise.all([sending.current, ...Array.from({ length: AT_ONCE }, () => work())]);
    },
    [work]
  );
  // These photos, once none of them is still being sent.
  const whenSent = useCallback(async (keys: string[]) => {
    const these = () => list.current.filter((p) => keys.includes(p.key));
    while (these().some((p) => p.state === 'sending')) await sending.current;
    return these();
  }, []);

  // Answers how many didn't fit.
  const add = useCallback(
    (files: File[]) => {
      const keyOf = (f: File) => `${f.name}-${f.size}-${f.lastModified}`;
      const fresh = files.filter(
        (f, i) => files.findIndex((x) => keyOf(x) === keyOf(f)) === i && !list.current.some((p) => p.key === keyOf(f))
      );
      const taken = fresh.slice(0, Math.max(0, most - list.current.length));
      show([
        ...list.current,
        ...taken.map((file) => ({ key: keyOf(file), file, preview: null, copy: null, state: 'sending' as const, media: null })),
      ]);
      queue(taken.map(keyOf));
      return fresh.length - taken.length;
    },
    [most, queue, show]
  );
  const remove = useCallback((keys: string[]) => show(list.current.filter((p) => !keys.includes(p.key))), [show]);
  // Those taken out before, first again. Their previews went with the page
  // they were chosen on. Answers how many didn't fit.
  const putBack = useCallback(
    (before: PickedPhoto[]) => {
      const back = before.map((p) => {
        const preview = p.copy && URL.createObjectURL(p.copy);
        if (preview) previews.current.push(preview);
        return { ...p, preview };
      });
      const all = [...back, ...list.current.filter((p) => !before.some((b) => b.key === p.key))];
      show(all.slice(0, most));
      return Math.max(0, all.length - most);
    },
    [most, show]
  );
  const again = useCallback(() => {
    const lost = list.current.filter((p) => p.state === 'lost').map((p) => p.key);
    show(list.current.map((p) => (p.state === 'lost' ? { ...p, state: 'sending' as const } : p)));
    queue(lost);
  }, [queue, show]);
  return { photos, add, remove, putBack, again, whenSent };
};
