'use client';
// OURS: data and saving for "Add many posts". Each post is saved by the
// calendar's own route, one after another, with the calendar's own saved-once
// keys (ours/calendar/calendar.save.ts), so a lost answer never makes a second
// post and the plan's limits are the calendar's.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { getTimezone, newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { watchAnswer } from '@gitroom/frontend/ours/calendar/calendar.answer';
import { channelSaves, Save, sendChannels } from '@gitroom/frontend/ours/calendar/calendar.save';
import {
  CHECK_AT_ONCE,
  MAX_POST_CHARACTERS,
  UNDO_AT_ONCE,
} from '@gitroom/nestjs-libraries/ours/many-posts/many.posts.config';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import {
  changePicture,
  changeRow,
  Goes,
  Kind,
  newKey,
  Row,
  savedOn,
  setManyPosts,
  useManyPostsStore,
} from '@gitroom/frontend/ours/many-posts/many.posts.store';

export interface ManyPostsChannel {
  id: string;
  name: string;
  suffix: string | null;
  identifier: string;
  // what keeps it from being used, in plain words
  why: string | null;
  needsPicture: boolean;
  choose: { setting: string; list: string; label: string } | null;
  settings: Record<string, unknown>;
}

export type ManyPostsOverview =
  | { on: false }
  | {
      on: true;
      organizationId: string;
      most: number;
      stopped: string | null;
      room: number | null;
      channels: ManyPostsChannel[];
    };
export type ManyPostsReady = Extract<ManyPostsOverview, { on: true }>;

const NO_ANSWER = 'We couldn’t reach Kanosena. Check your connection and try again.';
const SWITCHED = 'You’ve switched to another business. Reload this page.';
const UNSAID = 'Something went wrong. Please try again.';
const NOT_ALL_GONE = 'We couldn’t take them all off your calendar. Try again.';

const useOrg = () => {
  const user = useUser();
  return typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
};
const overviewKey = (orgId?: string) => (orgId ? `ours-many-posts:${orgId}` : null);

export const useManyPosts = () => {
  const fetch = useFetch();
  const orgId = useOrg();
  return useSWR<ManyPostsOverview>(
    overviewKey(orgId),
    async () => {
      const res = await fetch('/ours/many-posts');
      if (!res.ok) throw new Error('load failed');
      const body: ManyPostsOverview = await res.json();
      if (body.on && body.organizationId !== orgId) throw new BusinessSwitchedError();
      return body;
    },
    { revalidateOnFocus: false }
  );
};

// What the calendar's line (many.posts.link.tsx) or First week has already
// asked. This never asks by itself.
export const useKnownManyPosts = () => useSWR<ManyPostsOverview>(overviewKey(useOrg()), null);

// Reloading or closing the page asks first
export const useAskToLeave = (unfinished: boolean) =>
  useEffect(() => {
    if (!unfinished) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unfinished]);

// The answer itself, before the dashboard asks anything about it
const useAsk = () => {
  const fetch = useFetch();
  return useCallback(
    async <T>(path: string, body: object): Promise<{ data: T } | { error: string; status?: number }> => {
      const init: RequestInit = { method: 'POST', body: JSON.stringify(body) };
      const res = await new Promise<Response | null>((resolve) => {
        watchAnswer(init, resolve);
        fetch(`/ours/many-posts${path}`, init).then(resolve, () => resolve(null));
      });
      if (!res) return { error: NO_ANSWER };
      if (!res.ok) return { error: (await readError(res)) || UNSAID, status: res.status };
      const data = await res.json().catch((): null => null);
      if (!data) return { error: NO_ANSWER };
      // answered for a business this list isn't for
      if (data.organizationId && data.organizationId !== useManyPostsStore.getState().orgId) return { error: SWITCHED };
      return { data };
    },
    [fetch]
  );
};

// a wall clock in the owner's time zone, as the calendar saves it
export const utcOf = (date: string, time: string) => newDayjs(`${date}T${time}:00`).utc().format('YYYY-MM-DDTHH:mm:ss');

// ------------------------------------------------------------------ times

// A free time for each post without its own, asked for again whenever the
// posts, the pace or the channels change.
export const useFreeTimes = (rows: Row[], channels: string[], every: number) => {
  const ask = useAsk();
  const [times, setTimes] = useState<{ asked: string; found: Map<string, string | null>; error: string }>({
    asked: '', found: new Map(), error: '',
  });
  const [tries, setTries] = useState(0);
  const open = rows.filter((r) => !(r.date && r.time));
  const body = useMemo(
    () => ({
      channels,
      timezone: getTimezone(),
      every,
      wants: open.map((r) => r.date || (r.time && `T${r.time}`)),
      taken: rows.filter((r) => r.date && r.time).map((r) => utcOf(r.date, r.time)),
    }),
    [open, rows, channels, every]
  );
  const asked = JSON.stringify([open.map((r) => r.key), body, tries]);
  const latest = useRef(asked);
  latest.current = asked;
  useEffect(() => {
    if (!open.length || times.asked === asked) return;
    const timer = setTimeout(async () => {
      const answer = await ask<{ times: (string | null)[] }>('/times', body);
      if (latest.current !== asked) return;
      if ('error' in answer) setTimes((t) => ({ ...t, asked, error: answer.error }));
      else setTimes({ asked, found: new Map(open.map((r, i) => [r.key, answer.data.times[i]])), error: '' });
    }, times.asked ? 300 : 0);
    return () => clearTimeout(timer);
  }, [asked, times.asked, ask, body, open]);

  const settled = !open.length || (times.asked === asked && !times.error);
  return {
    settled,
    error: open.length ? times.error : '',
    again: () => setTries((n) => n + 1),
    // UTC, or null when there is none to be had; undefined while asking
    of: (row: Row) => {
      if (row.date && row.time) return utcOf(row.date, row.time);
      return times.found.get(row.key);
    },
  };
};

// ----------------------------------------------------------------- checks

export interface Checked {
  already: string | null;
  problems: { channel: string; problem: string }[];
}
// the server takes 100 kB in one go, and a letter can be three bytes of it
const CHECK_BYTES = 60_000;
const bytesOf = (text: string) => new TextEncoder().encode(text).length;

const checkOf = (row: Row, channels: string[], choices: Record<string, string>) =>
  JSON.stringify([
    row.text, row.pictures.flatMap((p) => (p.media ? [p.media] : [])), channels, channels.map((id) => choices[id] || ''),
  ]);

// What stands in a post's way. Each version of a post is asked about once.
export const useChecks = (rows: Row[], channelsOf: (row: Row) => string[], choices: Record<string, string>) => {
  const ask = useAsk();
  const [known, setKnown] = useState<Map<string, Checked>>(new Map());
  const [error, setError] = useState('');
  const asking = useRef(new Set<string>());
  const wanted = rows
    .filter((row) => row.text.length <= MAX_POST_CHARACTERS)
    .map((row) => ({ row, key: checkOf(row, channelsOf(row), choices) }))
    .filter(({ key }) => !known.has(key));
  const waiting = wanted.map((w) => w.key).join('\n');
  useEffect(() => {
    if (!waiting || error) return;
    const timer = setTimeout(async () => {
      const todo = wanted.filter(({ key }, i) => !asking.current.has(key) && wanted.findIndex((w) => w.key === key) === i);
      const mine = todo.map((t) => t.key);
      mine.forEach((key) => asking.current.add(key));
      // how many of the next ones to ask about one by one
      let alone = 0;
      while (todo.length) {
        const batch = [todo.shift()!];
        while (
          !alone && todo.length && batch.length < CHECK_AT_ONCE &&
          [...batch, todo[0]].reduce((sum, b) => sum + bytesOf(b.key), 0) < CHECK_BYTES
        ) batch.push(todo.shift()!);
        const answer = await ask<{ posts: Checked[] }>('/check', {
          posts: batch.map(({ row }) => ({
            text: row.text,
            image: row.pictures.flatMap((p) => (p.media ? [p.media] : [])),
            channels: channelsOf(row),
          })),
          choices,
        });
        if ('error' in answer && (answer.status === 400 || answer.status === 413)) {
          // one post the server won't look at mustn't hold up the others
          if (batch.length > 1) {
            alone = batch.length;
            todo.unshift(...batch);
            continue;
          }
          const problem = 'This post can’t go as it is. Try fewer words or other pictures.';
          setKnown((now) => new Map([...now, [batch[0].key, { already: null, problems: [{ channel: '', problem }] }]]));
          alone = Math.max(0, alone - 1);
          continue;
        }
        if ('error' in answer) {
          mine.forEach((key) => asking.current.delete(key));
          setError(answer.error);
          return;
        }
        setKnown((now) => new Map([...now, ...batch.map((b, i) => [b.key, answer.data.posts[i]] as const)]));
        alone = Math.max(0, alone - 1);
      }
    }, 500);
    return () => clearTimeout(timer);
    // the keys say all that a check depends on
  }, [waiting, error, ask]);
  return {
    error,
    again: () => setError(''),
    of: (row: Row) => known.get(checkOf(row, channelsOf(row), choices)),
  };
};

// --------------------------------------------------------------- pictures

// as large as any channel shows a photo
const LONGEST_SIDE = 1920;
// a smaller copy, without the camera's details (where it was taken, above all)
const smallerCopy = async (file: File): Promise<Blob> => {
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
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no copy'))), 'image/jpeg', 0.9)
  );
};

const AT_ONCE = 3;
let working = 0;
const queue: (() => Promise<void>)[] = [];
const inTurn = <T>(work: () => Promise<T>) =>
  new Promise<T>((resolve, reject) => {
    queue.push(() => work().then(resolve, reject));
    const next = () => {
      if (working >= AT_ONCE) return;
      const job = queue.shift();
      if (!job) return;
      working++;
      void job().finally(() => {
        working--;
        next();
      });
    };
    next();
  });

export const usePictures = () => {
  const fetch = useFetch();
  const ask = useAsk();
  // a photo from the owner's device, into their media library
  const send = useCallback(
    (file: File) =>
      inTurn(async (): Promise<{ data: { id: string; path: string } } | { error: string }> => {
        if (file.type.startsWith('video/')) return { error: 'This is a video. Add it to your media first, then choose it here.' };
        let copy: Blob;
        try {
          copy = await smallerCopy(file);
        } catch {
          return { error: 'We can’t open this photo here. Save it as a JPEG first.' };
        }
        const body = new FormData();
        body.append('file', copy, `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`);
        const res = await fetch('/media/upload-simple', { method: 'POST', body }).catch((): null => null);
        const media = res?.ok ? await res.json().catch((): null => null) : null;
        return media?.id && media?.path ? { data: { id: media.id, path: media.path } } : { error: 'This photo didn’t send.' };
      }),
    [fetch]
  );
  // a picture the list links to. The same link is fetched once
  const links = useRef(new Map<string, ReturnType<typeof ask<{ id: string; path: string }>>>());
  const collect = useCallback(
    (url: string) => {
      const before = links.current.get(url);
      if (before) return before;
      const now = inTurn(() => ask<{ id: string; path: string }>('/picture', { url }));
      links.current.set(url, now);
      void now.then((answer) => 'error' in answer && links.current.delete(url));
      return now;
    },
    [ask]
  );
  const put = useCallback(async (key: string, from: Promise<{ data: { id: string; path: string } } | { error: string }>) => {
    changePicture(key, { state: 'sending', problem: undefined });
    const answer = await from;
    changePicture(key, 'data' in answer ? { state: 'ready', media: answer.data } : { state: 'lost', problem: answer.error });
  }, []);
  return { send, collect, put };
};

// ----------------------------------------------------------------- saving

const picturesOf = (row: Row) => row.pictures.flatMap((p) => (p.media ? [p.media.id] : []));

const TRIES = 3;
const PATIENCE = 45_000;
// saves we stopped waiting for that may still be on their way: until each is
// over, "not in the calendar" isn't the last word on it
const onTheWay = new Set<string[]>();
const isOnTheWay = (saveId: string) => [...onTheWay].some((ids) => ids.includes(saveId));

// Saves the posts one after another, first to last. A post the calendar turns
// down waits with its reason, and the rest go on. When none can go on (the
// plan is used up, signed out, no connection) it stops there and says so, and
// going on later never saves one twice.
export const useSaving = (channels: ManyPostsChannel[]) => {
  const fetch = useFetch();
  const ask = useAsk();

  const rowNow = (key: string) => useManyPostsStore.getState().rows.find((r) => r.key === key);
  const settled = useCallback((key: string, ids: string[], posts: string[], lost = 0) => {
    changeRow(key, ({ went, sent, doubt }) => {
      // the rest of a post can be saved later, changed or as a draft
      const same = went.find((w) => w.text === sent!.text && w.date === sent!.date && w.as === sent!.as);
      const now = {
        ...sent!,
        saved: [...(same?.saved || []), ...ids],
        posts: [...(same?.posts || []), ...posts],
        lost: (same?.lost || 0) + lost,
      };
      return { doubt: doubt.filter((id) => !ids.includes(id)), went: [...went.filter((w) => w !== same), now] };
    });
  }, []);

  // Finds out whether the calendar has the channels whose answer never came.
  // Answers what went wrong, or nothing.
  const settle = useCallback(
    async (key: string) => {
      const { doubt, sent, saveIds } = rowNow(key)!;
      // before asking: an answer can overtake a save that ends meanwhile
      const open = doubt.map((id) => isOnTheWay(saveIds.get(id)!));
      const found = await Promise.all(
        doubt.map((id) =>
          ask<{ saved: boolean; id: string | null }>('/find', { channel: id, saveId: saveIds.get(id), date: sent!.date, text: sent!.text, pictures: sent!.pictures })
        )
      );
      let error = '';
      found.forEach((answer, i) => {
        if ('error' in answer) error = answer.error;
        else if (answer.data.saved) settled(key, [doubt[i]], answer.data.id ? [answer.data.id] : [], answer.data.id ? 0 : 1);
        else if (!open[i]) changeRow(key, (r) => ({ doubt: r.doubt.filter((id) => id !== doubt[i]) }));
      });
      return error;
    },
    [ask, settled]
  );
  // One of these at a time, and no run beside them
  const alone = useCallback(async (work: () => Promise<string>) => {
    if (useManyPostsStore.getState().busy) return '';
    setManyPosts({ busy: true });
    try {
      return await work();
    } finally {
      setManyPosts({ busy: false });
    }
  }, []);

  const settleAll = useCallback(async () => {
    let error = '';
    for (const row of useManyPostsStore.getState().rows) {
      if (row.doubt.length) error = (await settle(row.key)) || error;
      if (error) break;
    }
    return error;
  }, [settle]);

  const save = useCallback(
    async (row: Row, goes: Goes, kind: Kind, choices: Record<string, string>): Promise<{ stop?: string; problem?: string }> => {
      // an earlier version may be in the calendar after all, and that one stays
      if (row.doubt.length) {
        const error = await settle(row.key);
        if (error) return { stop: error };
        // still on its way: only the very same post can be sent beside it
        const { sent, doubt } = rowNow(row.key)!;
        const isSame = sent!.text === row.text && sent!.date === goes.date && sent!.as === kind && sent!.pictures.join() === picturesOf(row).join();
        if (doubt.length && !isSame) return { stop: NO_ANSWER };
      }
      const missing = () => {
        const saved = savedOn(rowNow(row.key)!);
        return goes.channels.filter((id) => !saved.includes(id));
      };
      let left = missing();
      changeRow(row.key, { sent: { to: goes.channels, text: row.text, pictures: picturesOf(row), date: goes.date, as: kind } });
      let said = '';
      for (let tries = 0; left.length && tries < TRIES; tries++) {
        if (tries) await new Promise((r) => setTimeout(r, tries * 1500));
        const data: Save = {
          type: kind,
          shortLink: false,
          tags: [],
          date: goes.date,
          posts: left.map((id) => {
            const channel = channels.find((c) => c.id === id)!;
            return {
              integration: { id },
              group: newKey(),
              settings: { ...channel.settings, ...(channel.choose ? { [channel.choose.setting]: choices[id] } : {}) },
              value: [
                {
                  id: newKey(),
                  content: htmlOf(row.text),
                  delay: 0,
                  image: row.pictures.flatMap((p) => (p.media ? [p.media] : [])),
                },
              ],
            };
          }),
        };
        let status = 0;
        const request = (url: string, options: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('no answer')), PATIENCE);
            const ids = left.map((id) => row.saveIds.get(id)!);
            onTheWay.add(ids);
            const over = () => {
              clearTimeout(timer);
              onTheWay.delete(ids);
            };
            const hear = (res: Response) => {
              over();
              status = res.status;
              resolve(res);
            };
            watchAnswer(options, hear);
            fetch(url, options).then(hear, (e) => {
              over();
              reject(e);
            });
          });
        const answer = await sendChannels(request, data, channelSaves(data, [], () => kind), [], row.saveIds);
        if (answer.status === 'saved') {
          settled(row.key, left, [...answer.posts]);
          left = [];
        } else if (answer.status === 'earlier') {
          // an earlier try had saved these after all
          const { ids } = answer;
          changeRow(row.key, (r) => ({ doubt: [...new Set([...r.doubt, ...ids])] }));
          if (!(await settle(row.key))) {
            left = missing();
            tries = -1;
          }
        } else {
          said = answer.message;
          if (answer.status === 'uncertain') changeRow(row.key, (r) => ({ doubt: [...new Set([...r.doubt, ...left])] }));
          if (status === 401) return { stop: 'You’ve been signed out. Sign in again in another tab, then carry on here.' };
          if (status === 402 || status === 403) return { stop: said || UNSAID };
          if (answer.status === 'refused') return { problem: said || UNSAID };
        }
      }
      if (!left.length) return {};
      return said ? { problem: said } : { stop: NO_ANSWER };
    },
    [channels, fetch, settle, settled]
  );

  const run = useCallback(async () => {
    const { orgId, going, finished, kind, choices, busy } = useManyPostsStore.getState();
    if (busy) return;
    setManyPosts({ step: 'saving', stopped: '' });
    for (const goes of going) {
      if (finished.includes(goes.key)) continue;
      const now = useManyPostsStore.getState();
      const row = now.rows.find((r) => r.key === goes.key);
      // another business, or a new list
      if (now.orgId !== orgId || now.going !== going || !row) return;
      changeRow(row.key, { problem: '' });
      const { stop, problem } = await save(row, goes, kind, choices);
      if (useManyPostsStore.getState().going !== going) return;
      if (stop) {
        setManyPosts({ stopped: stop });
        return;
      }
      if (problem) changeRow(row.key, { problem });
      setManyPosts((s) => ({ finished: [...s.finished, goes.key] }));
    }
    // whatever can be found out now needn't be asked of the owner
    await settleAll();
    setManyPosts({ step: 'done' });
  }, [save, settleAll]);

  const stopHere = useCallback(async () => {
    await alone(settleAll);
    setManyPosts({ step: 'done' });
  }, [alone, settleAll]);

  const start = useCallback(
    (kind: Kind, going: Goes[]) => {
      // the post it came from is in the calendar now, as these. Another list leaves it
      setManyPosts((s) => ({ kind, going, finished: [], stopped: '', post: s.ofPost ? null : s.post }));
      return run();
    },
    [run]
  );

  // Takes back every post of this list that hasn't gone out. Answers what
  // went wrong, or nothing.
  const takeBack = useCallback(async () => {
    const error = await settleAll();
    if (error) return error;
    const { orgId, rows } = useManyPostsStore.getState();
    if (rows.some((r) => r.doubt.length)) return NOT_ALL_GONE;
    const posts = rows.flatMap((r) => r.went.flatMap((w) => w.posts));
    const gone = new Set<string>();
    for (let at = 0; at < posts.length; at += UNDO_AT_ONCE) {
      const answer = await ask<{ gone: string[]; left: string[] }>('/undo', { posts: posts.slice(at, at + UNDO_AT_ONCE) });
      if ('error' in answer) return answer.error;
      if (answer.data.left.length) return NOT_ALL_GONE;
      answer.data.gone.forEach((id) => gone.add(id));
    }
    // another business by now
    if (useManyPostsStore.getState().orgId !== orgId) return '';
    const isLost = (r: Row) => r.went.some((w) => w.lost);
    setManyPosts({
      step: 'undone',
      gone: rows.filter((r) => r.went.some((w) => w.posts.some((id) => gone.has(id)))).length,
      lost: rows.filter(isLost).length,
      // looked through again, they are new posts. One that is still out there isn't
      rows: rows
        .filter((r) => !r.dropped || isLost(r))
        .map((r) => (isLost(r) ? { ...r, dropped: true } : { ...r, went: [], sent: null, again: false, saveIds: new Map() })),
    });
    return '';
  }, [ask, settleAll]);

  return { start, carryOn: run, stopHere, checkNow: () => alone(settleAll), undo: () => alone(takeBack) };
};

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// as the post editor stores it (captionToHtml in caption.service.ts, which
// can't be loaded here)
const htmlOf = (text: string) => text.split('\n').map((line) => `<p>${escapeHtml(line)}</p>`).join('');
