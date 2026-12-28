'use client';
// OURS: the list an owner is looking through, kept while the app is open so
// that a look at the calendar doesn't lose it. Never stored: a reload, or
// another business, starts afresh.
import { create } from 'zustand';
import { ReadPost, withoutWhen } from '@gitroom/frontend/ours/many-posts/many.posts.read';

export interface Picture {
  key: string;
  // the file's name or its link, as the list has it
  name: string;
  media: { id: string; path: string } | null;
  state: 'wanted' | 'sending' | 'ready' | 'lost';
  problem?: string;
}

export interface Row {
  key: string;
  text: string;
  pictures: Picture[];
  // null: wherever the list goes
  channels: string[] | null;
  // places the list names that aren't among the owner's channels
  unknown: string;
  // the owner's own day and time. Without them the post takes a free one
  date: string;
  time: string;
  unread: string;
  // the date it may have meant, for the owner to choose
  meant: string;
  // or the nearest day with the weekday it names
  onDay: string;
  // its day in the list's own order, where the list starts with a sooner one
  later: string;
  // an assistant's lines that aren't for the post
  aside: string;
  // what only the owner can say of it (ReadPost), and the day it says
  ask: '' | 'ending' | 'post' | 'when';
  says: string;
  isBeside: boolean;
  // the list it is from is still to be checked as a whole
  check: boolean;
  // the free day and time it had when the owner said they are right, and the
  // time it came with. Another pace makes them free again
  kept: { time: string } | null;
  // the owner wants these words again
  again: boolean;
  // when the calendar already has these words, from another time. "Undo all"
  // leaves that one there
  there: string;
  // one key for each channel, sent with every try, so a post is saved once
  saveIds: Map<string, string>;
  // the version last sent to the calendar, and the channels whose answer never
  // came: whether they have it is found out before anything else happens to it
  sent: Sent | null;
  doubt: string[];
  // each version the calendar has: the channels it is saved on, the posts it
  // became there, and how many of those we couldn't find
  went: Went[];
  // taken out of the list, though the calendar has it or may have it
  dropped: boolean;
  // what the calendar said when it turned this post down
  problem: string;
}

export type Step = 'start' | 'look' | 'saving' | 'done' | 'undone';
export type Kind = 'schedule' | 'draft';

export interface Sent {
  // the channels it was to go to
  to: string[];
  text: string;
  // the media library's ids
  pictures: string[];
  date: string;
  as: Kind;
}

export interface Went extends Sent {
  saved: string[];
  posts: string[];
  lost: number;
}

export interface Goes {
  key: string;
  // UTC, without an offset, as the calendar saves it
  date: string;
  channels: string[];
}

interface State {
  orgId: string;
  step: Step;
  pasted: string;
  rows: Row[];
  unused: string[];
  sheets: string[];
  // what an assistant said around the posts, left out of them
  said: string[];
  checks: string[];
  // how many rows its filter hides
  hidden: number;
  left: number;
  channels: string[] | null;
  choices: Record<string, string>;
  every: number;
  // what is being saved, and how far it has got
  kind: Kind;
  going: Goes[];
  finished: string[];
  stopped: string;
  // finding out about posts, or taking them back: nothing else may start
  busy: boolean;
  // after "Undo all": the posts that had gone out, and those we couldn't find
  gone: number;
  lost: number;
}

const fresh: State = {
  orgId: '', step: 'start', pasted: '', rows: [], unused: [], sheets: [], said: [], checks: [], hidden: 0, left: 0, channels: null, choices: {}, every: 1,
  kind: 'schedule', going: [], finished: [], stopped: '', busy: false, gone: 0, lost: 0,
};

export const useManyPostsStore = create<State>(() => fresh);
export const setManyPosts = useManyPostsStore.setState;
export const startAfresh = (orgId: string) => setManyPosts({ ...fresh, orgId });

export const changeRow = (key: string, to: Partial<Row> | ((row: Row) => Partial<Row>)) =>
  setManyPosts((s) => ({
    rows: s.rows.map((r) => (r.key === key ? { ...r, ...(typeof to === 'function' ? to(r) : to) } : r)),
  }));

// The next free time instead. In a list the owner checks, that is new to them
export const freeAgain = (): Partial<Row> => ({ date: '', time: '', kept: null, check: !!useManyPostsStore.getState().checks.length });

// "Monday 9am" is when it goes, so it leaves the words, or it isn't
export const goesAt = (key: string, isWhen: boolean) =>
  changeRow(key, ({ text, says, isBeside, aside }) => {
    if (!isWhen) return { ask: '', ...freeAgain() };
    // said in a column of its own, it isn't in the words
    const words = isBeside ? text : withoutWhen(text, says);
    return { ask: '', text: words, aside: words === text ? aside : [aside, says].filter(Boolean).join('. ') };
  });

// Another pace: the free days the owner said yes to are free again, and
// checked again
export const goesEvery = (every: number) =>
  setManyPosts((s) => ({ every, rows: s.rows.map((r) => (r.kept ? { ...r, ...freeAgain(), time: r.kept.time } : r)) }));

// wherever it is by now: its post can be joined to another while it is sent
export const changePicture = (key: string, to: Partial<Picture>) =>
  setManyPosts((s) => ({
    rows: s.rows.map((r) =>
      r.pictures.some((p) => p.key === key) ? { ...r, pictures: r.pictures.map((p) => (p.key === key ? { ...p, ...to } : p)) } : r
    ),
  }));

export const newKey = () => crypto.randomUUID();
export const newPicture = (name: string, state: Picture['state'] = 'wanted'): Picture => ({ key: newKey(), name, media: null, state });

export const rowOf = (post: ReadPost, channels: string[] | null, unknown: string): Row => ({
  key: newKey(),
  text: post.text,
  pictures: post.pictures.map((name) => newPicture(name)),
  channels,
  unknown,
  date: post.date,
  time: post.time,
  unread: post.unread,
  meant: post.meant || '',
  onDay: post.onDay || '',
  later: post.later || '',
  aside: post.aside || '',
  ask: post.ask || '',
  says: post.says || '',
  isBeside: !!post.isBeside,
  check: !!post.check,
  kept: null,
  again: false,
  there: '',
  saveIds: new Map(),
  sent: null,
  doubt: [],
  went: [],
  dropped: false,
  problem: '',
});

// the calendar has it, or may have it
export const isOut = (row: Row) => !!row.went.length || !!row.doubt.length;
export const savedOn = (row: Row) => row.went.flatMap((w) => w.saved);

