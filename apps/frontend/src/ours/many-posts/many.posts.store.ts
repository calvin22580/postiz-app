'use client';
// OURS: the list an owner is looking through, kept while the app is open so
// that a look at the calendar doesn't lose it. Never stored: a reload, or
// another business, starts afresh.
import type { Dayjs } from 'dayjs';
import { create } from 'zustand';
import type { ReadPost } from '@gitroom/frontend/ours/many-posts/many.posts.read';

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
  // an assistant's lines that aren't for the post
  aside: string;
  // the owner wants these words again
  again: boolean;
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

// the post that was being written when its text turned out to be a list
// (many.posts.offer.tsx), as the editor had it
export interface FromEditor {
  content: string;
  channels: { id: string; settings: unknown }[];
  date: Dayjs;
  tags: { label: string; value: string }[];
  repeater?: number;
}

interface State {
  orgId: string;
  step: Step;
  pasted: string;
  // until the list is saved, or the owner goes back to it
  post: FromEditor | null;
  rows: Row[];
  unused: string[];
  sheets: string[];
  // what an assistant said around the posts, left out of them
  said: string[];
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
  orgId: '', step: 'start', pasted: '', post: null, rows: [], unused: [], sheets: [], said: [], left: 0, channels: null, choices: {}, every: 0,
  kind: 'schedule', going: [], finished: [], stopped: '', busy: false, gone: 0, lost: 0,
};

export const useManyPostsStore = create<State>(() => fresh);
export const setManyPosts = useManyPostsStore.setState;
export const startAfresh = (orgId: string) => setManyPosts({ ...fresh, orgId });
// A text out of the editor. A list already being looked through stays.
export const takeFromEditor = (orgId: string, pasted: string, post: FromEditor) => {
  if (useManyPostsStore.getState().orgId !== orgId) startAfresh(orgId);
  setManyPosts({ step: 'start', pasted, post });
};

// A list for the first week: a post a day, where three at each day's free times
// would leave the rest of the week empty. The owner can still change it, and
// has if there is a list already.
export const takeForFirstWeek = (orgId: string) => {
  if (useManyPostsStore.getState().orgId !== orgId) startAfresh(orgId);
  if (!useManyPostsStore.getState().rows.length) setManyPosts({ every: 1 });
};

export const changeRow = (key: string, to: Partial<Row> | ((row: Row) => Partial<Row>)) =>
  setManyPosts((s) => ({
    rows: s.rows.map((r) => (r.key === key ? { ...r, ...(typeof to === 'function' ? to(r) : to) } : r)),
  }));

export const changePicture = (row: string, key: string, to: Partial<Picture>) =>
  changeRow(row, (r) => ({ pictures: r.pictures.map((p) => (p.key === key ? { ...p, ...to } : p)) }));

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
  aside: post.aside || '',
  again: false,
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

