// OURS (2026-12-27): the posts to fill in for each line of work, as on
// kanosena.com's guides. trade.posts.json is written by the website's build
// (ours/site/build-pages.mjs), so change the words in ours/site/pages and
// build again. Loaded only once somebody is choosing a post.
import { useEffect, useState } from 'react';
import type { Starter } from '@gitroom/frontend/ours/first-week/first.week.content';

export interface Trade {
  slug: string;
  name: string;
  group: string;
  // title, words with [gaps], photo, when to post it, what to check first
  posts: string[][];
}

// Null until they are here. Without them the four general starters still work.
export const useTrades = () => {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  useEffect(() => {
    let gone = false;
    import('./trade.posts.json').then(
      (file) => { if (!gone) setTrades(file.default as Trade[]); },
      () => undefined
    );
    return () => { gone = true; };
  }, []);
  return trades;
};

const gapKey = (index: number) => `gap-${index}`;

const fill = (sentences: string[][]): Starter['lines'] => (value) =>
  [sentences.map((parts) => parts.map((part, i) => (i % 2 ? value[part] : part)).join('')).join(' ')];

// Each sentence as its words and the keys of its gaps in turn: words, gap,
// words, gap, words. A gap that comes up twice is asked for twice, because
// "[number]" can be tables in one place and a telephone in the next.
export const tradeStarter = (trade: Trade, [title, text, photo, when, check]: string[]): Starter => {
  const fields: Starter['fields'] = [];
  const sentences = text.split(/(?<=[.!?]) (?=[^a-z])/).map((sentence) =>
    sentence.split(/\[([^\]]+)\]/).map((part, index) => {
      if (index % 2 === 0) return part;
      fields.push({ key: gapKey(fields.length), label: part });
      return gapKey(fields.length - 1);
    })
  );
  return {
    key: `${trade.slug}: ${title}`, title, hint: when, photo, check, fields, sentences, lines: fill(sentences),
  };
};

// The same post without the sentences that still have a gap. Null when that
// leaves nothing.
export const withoutUnfinished = (starter: Starter, missing: string[]): Starter | null => {
  const sentences = starter.sentences?.filter((parts) => !parts.some((part, i) => i % 2 && missing.includes(part)));
  if (!sentences?.length) return null;
  return { ...starter, sentences, fields: starter.fields.filter(({ key }) => sentences.flat().includes(key)), lines: fill(sentences) };
};
