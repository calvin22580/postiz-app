// OURS: drafted replies. What the owner pastes in and what comes back. The
// person who left the comment can have written anything, so what they say is
// never a fact about the business: only the profile and the owner's own note
// are. Shared with the screen; the rules a reply has to pass are in
// reply.checks.ts.
import { CaptionFact } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { cleanBlogText } from '@gitroom/nestjs-libraries/ours/blog/blog.text';

export const REPLY_PLACES = ['google', 'facebook', 'instagram', 'other'] as const;
export type ReplyPlace = (typeof REPLY_PLACES)[number];

export const COMMENT_MAX = 4000;
export const NOTE_MAX = 1000;
// a public reply people read to the end
export const REPLY_MAX = 800;
const MISSING_MAX = 3;

export interface ReplyAsk {
  place: ReplyPlace;
  // out of five, for a review
  stars?: number;
  // what the person wrote; a review can be stars alone
  comment: string;
  // what the owner told us about it
  note?: string;
  // the reply on the screen, when they ask for another
  before?: string;
  // the owner says it isn't spam, after we said it looked like it
  notSpam?: boolean;
}

// What makes a reply one to stop and think about before posting it.
export const REPLY_CARES = ['harm', 'legal', 'staff', 'private', 'spam'] as const;
export type ReplyCare = (typeof REPLY_CARES)[number];

export interface DraftedReply {
  // empty when none is needed (spam)
  reply: string;
  // questions neither the profile nor the note answers
  missing: string[];
  cares: ReplyCare[];
}

export const NOTE_FIELD = 'note' as const;
export type ReplyFact = Pick<CaptionFact, 'id' | 'value'> & { field: CaptionFact['field'] | typeof NOTE_FIELD };

const text = (s: unknown) => cleanBlogText(String(s ?? ''));

export const cleanAsk = (ask: ReplyAsk): ReplyAsk => ({
  place: ask.place,
  ...(ask.stars ? { stars: ask.stars } : {}),
  comment: text(ask.comment),
  ...(text(ask.note) ? { note: text(ask.note) } : {}),
  ...(text(ask.before) ? { before: text(ask.before) } : {}),
  ...(ask.notSpam ? { notSpam: true } : {}),
});

export const askProblem = (ask: ReplyAsk) =>
  ask.comment || ask.stars ? null : 'Paste in what they wrote, or say how many stars they gave.';

export const factsForReply = (ask: ReplyAsk, profileFacts: CaptionFact[]): ReplyFact[] => [
  ...(ask.note ? [{ id: 'note.0', field: NOTE_FIELD, value: ask.note }] : []),
  ...profileFacts,
];

// What a writer returned, tidied: unknown values are left out, never guessed.
export const tidyReply = (raw: { reply?: unknown; missing?: unknown; cares?: unknown }): DraftedReply => ({
  reply: text(raw.reply),
  missing: (Array.isArray(raw.missing) ? raw.missing : [])
    .map((m) => text(m).replace(/\s+/g, ' ').slice(0, 200))
    .filter(Boolean)
    .slice(0, MISSING_MAX),
  cares: REPLY_CARES.filter((c) => Array.isArray(raw.cares) && raw.cares.includes(c)),
});
