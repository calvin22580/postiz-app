'use client';
// OURS: the list an owner is looking through, kept while the app is open so
// that a look at the calendar doesn't lose it. Never stored: a reload, or
// another business, starts afresh.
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
  // the owner wants these words again
  again: boolean;
  // one key for each channel, sent with every try, so a post is saved once
  saveIds: Map<string, string>;
  // once it is saved anywhere: where it was to go, when and as what, the
  // channels it is saved on, and the posts it became there
  went: { to: string[]; date: string; as: Kind; saved: string[]; posts: string[] } | null;
  // what the calendar said when it turned this post down
  problem: string;
}

export type Step = 'start' | 'look' | 'saving' | 'done' | 'undone';
export type Kind = 'schedule' | 'draft';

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
  left: number;
  channels: string[] | null;
  choices: Record<string, string>;
  every: number;
  // what is being saved, and how far it has got
  kind: Kind;
  going: Goes[];
  finished: string[];
  stopped: string;
  gone: number;
}

const fresh: State = {
  orgId: '', step: 'start', pasted: '', rows: [], unused: [], left: 0, channels: null, choices: {}, every: 0,
  kind: 'schedule', going: [], finished: [], stopped: '', gone: 0,
};

export const useManyPostsStore = create<State>(() => fresh);
export const setManyPosts = useManyPostsStore.setState;
export const startAfresh = (orgId: string) => setManyPosts({ ...fresh, orgId });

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
  again: false,
  saveIds: new Map(),
  went: null,
  problem: '',
});
