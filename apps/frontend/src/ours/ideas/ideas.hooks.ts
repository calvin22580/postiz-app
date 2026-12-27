'use client';
// OURS (2026-12-27): data for the Ideas screen and the saved words button in
// the editor.
import useSWR from 'swr';
import { v4 as uuidv4 } from 'uuid';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

export interface IdeaMedia {
  id: string;
  path: string;
  thumbnail?: string | null;
  alt?: string | null;
}

export interface Idea {
  id: string;
  text: string;
  media: IdeaMedia[];
  // when a post was last made from it
  usedAt: string | null;
  createdAt: string;
}

export type WordsKind = 'CAPTION' | 'HASHTAGS';

export interface SavedWords {
  id: string;
  kind: WordsKind;
  // may be empty
  name: string;
  text: string;
}

export interface Signature {
  id: string;
  content: string;
}

type Answer<T> = { on: false } | ({ on: true; organizationId: string } & T);

const load = async <T>(res: Response, orgId: string): Promise<Answer<T>> => {
  if (!res.ok) throw new Error('load failed');
  const data: Answer<T> = await res.json();
  if (data.on && data.organizationId !== orgId) throw new BusinessSwitchedError();
  return data;
};

const options = {
  revalidateOnFocus: false,
  shouldRetryOnError: (error: Error) => !(error instanceof BusinessSwitchedError),
};

export const useIdeas = (orgId: string | undefined) => {
  const fetch = useFetch();
  return useSWR(
    orgId ? ['ours-ideas', orgId] : null,
    async () => load<{ ideas: Idea[] }>(await fetch('/ours/ideas'), orgId!),
    options
  );
};

export const useSavedWords = (orgId: string | undefined) => {
  const fetch = useFetch();
  return useSWR(
    orgId ? ['ours-saved-words', orgId] : null,
    async () => load<{ words: SavedWords[] }>(await fetch('/ours/saved-words'), orgId!),
    options
  );
};

// upstream's signatures, under the key its own screen keeps them by, so a
// change made there shows here too
export const useSignatures = () => {
  const fetch = useFetch();
  return useSWR<Signature[]>('signatures', async () => (await fetch('/signatures')).json());
};

// The caller makes the id, so a save that is sent again is never saved twice.
// Browsers only offer randomUUID on a secure page.
export const newId = () =>
  crypto.randomUUID?.() ?? uuidv4({ random: crypto.getRandomValues(new Uint8Array(16)) });

// Sends a change. Answers with the message to show when it didn't work.
export const useIdeasAction = () => {
  const fetch = useFetch();
  return async (path: string, method: 'POST' | 'PUT' | 'DELETE', body?: object): Promise<string | null> => {
    const res = await fetch(`/ours${path}`, {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    if (res?.ok) return null;
    return (res && (await readError(res))) || 'We couldn’t save that. Check your connection and try again.';
  };
};
