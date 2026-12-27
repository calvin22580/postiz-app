'use client';
// OURS (2026-12-27): data for the owner's sign-off (ours/sign-off on the
// server). While it is off the server answers `on: false`, and nothing about it
// shows anywhere.
import { useCallback } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export type SignOffStatus = 'WAITING' | 'CHANGES';

export interface SignOffPerson {
  id: string;
  email: string;
  name: string | null;
  role: 'USER' | 'ADMIN';
  waits: boolean;
}

export interface SignOff {
  organizationId: string;
  on: boolean;
  // the person signed in: the owner, or someone whose posts wait
  owner: boolean;
  waits: boolean;
  // the plan has team members
  included: boolean;
  people: SignOffPerson[];
  // `batch` is shared by the posts saved together for several channels
  marks: { postId: string; status: SignOffStatus; batch: string; mine: boolean }[];
}

export interface SignOffPost {
  id: string;
  batch: string;
  status: SignOffStatus;
  askedAt: string;
  askedBy: string;
  mine: boolean;
  asap: boolean;
  date: string;
  past: boolean;
  repeats: number | null;
  channel: { id: string; name: string; picture: string | null; providerIdentifier: string; disabled: boolean };
  title: string;
  more: boolean;
  version: string;
  parts: { id: string; text: string; images: { path: string; alt?: string }[] }[];
  notes: { id: string; text: string; at: string; by: string; mine: boolean }[];
}

const OVERVIEW = '/ours/sign-off';
const POSTS = '/ours/sign-off/posts';

// The overview is on every screen, so only the list on the page stays live.
const useOurs = <T extends { organizationId: string }>(path: string, wanted: boolean) => {
  const fetch = useFetch();
  const orgId = useUser()?.orgId;
  return useSWR<T>(
    wanted && orgId ? [path, orgId] : null,
    async () => {
      const res = await fetch(path);
      if (!res.ok) throw new Error('load failed');
      const data = await res.json();
      if (data.organizationId !== orgId) throw new BusinessSwitchedError();
      return data;
    },
    { shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError), revalidateOnFocus: path === POSTS }
  );
};

// Only a business that can have a team has anyone's posts to check.
export const useSignOff = () => useOurs<SignOff>(OVERVIEW, !!useVariables().teamInvites);

export const useSignOffPosts = (wanted: boolean) =>
  useOurs<{ organizationId: string; posts: SignOffPost[] }>(POSTS, wanted);

// After a post was saved, approved or sent back: every screen that shows it.
export const useSignOffRefresh = () => {
  const { mutate } = useSWRConfig();
  return useCallback(
    () => mutate((key) => Array.isArray(key) && (key[0] === OVERVIEW || key[0] === POSTS)),
    [mutate]
  );
};

// Who has something to look at on the Approvals page, and how much.
export const approvalsFor = (data?: Pick<SignOff, 'on' | 'owner' | 'waits' | 'people' | 'marks'>) => {
  if (!data?.on) return { shown: false, count: 0 };
  const count = new Set(data.marks.filter((mark) => mark.status === 'WAITING').map((mark) => mark.batch)).size;
  if (data.owner) return { shown: data.people.some((person) => person.waits) || data.marks.length > 0, count };
  // also once nobody checks them, for what they sent before
  return { shown: data.waits || data.marks.some((mark) => mark.mine), count: 0 };
};

// One card on the page: the same post for one or more channels. A post whose
// words, date or state differ on a channel has its own card. What the person
// reading has to answer comes first: the owner's waiting posts, or the changes
// they asked somebody for.
export const inCards = (posts: SignOffPost[], owner: boolean) => {
  const cards = new Map<string, SignOffPost[]>();
  for (const post of posts) {
    const key = JSON.stringify([
      post.batch, post.status, post.askedBy, post.date, post.asap, post.repeats, post.title, post.more,
      post.parts.map((part) => [part.text, part.images.map((image) => image.path)]),
      post.notes.map((note) => note.text),
    ]);
    cards.set(key, [...(cards.get(key) || []), post]);
  }
  const first = owner ? 'WAITING' : 'CHANGES';
  return [...cards.values()].sort((a, b) => +(b[0].status === first) - +(a[0].status === first));
};
