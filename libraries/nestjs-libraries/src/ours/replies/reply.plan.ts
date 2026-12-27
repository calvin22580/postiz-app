// OURS: drafted replies. What the owner pastes in, and the rules a drafted
// reply has to pass before they see it. The person who left the comment can
// have written anything, so what they say is never a fact about the business:
// only the profile and the owner's own note are. Shared with the screen.
import { CaptionFact } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { unsupportedDetails } from '@gitroom/nestjs-libraries/ours/captions/caption.grounding';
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
});

export const askProblem = (ask: ReplyAsk) =>
  ask.comment || ask.stars ? null : 'Paste in what they wrote, or say how many stars they gave.';

export const factsForReply = (ask: ReplyAsk, profileFacts: CaptionFact[]): ReplyFact[] => [
  ...(ask.note ? [{ id: 'note.0', field: NOTE_FIELD, value: ask.note }] : []),
  ...profileFacts,
];

const GAP = /\[[^\]]*\]|\{[^}]*\}|\bxx+\b|\blorem\b/i;
// something for the person's trouble is the owner's to offer
const MAKING_GOOD = /\b(?:refund\w*|compensat\w*|money back|reimburse\w*|on the house|complimentary|free of charge|goodwill gesture|gesture of goodwill)\b/gi;
// asking for a kinder review isn't fair to the next customer, and Google and
// UK consumer law don't allow paying for one
const ABOUT_THE_REVIEW = /\b(?:chang|updat|amend|edit|remov|delet|tak(?:e|ing) down|reconsider|revis)\w*\b[^.!?\n]{0,40}\b(?:review|rating|stars?|comment)\b/i;
// "we've spoken to the team": something done that nobody told us about
const DONE = /\b(?:we|i)(?:['’]ve| have)\s+(?:(?:now|since|already|also|both|just)\s+)*(?:spoken|talked|looked|checked|fixed|changed|updated|investigated|reviewed|retrained|trained|raised|passed|reported|contacted|called|rung|emailed|messaged|sent|refunded|replaced|dealt|sorted|resolved|taken)\b/i;

// Why a reply can't be shown, in words the writer can act on. The first try
// is written again with these; nothing that still has one reaches the owner.
export const replyProblems = (reply: string, facts: ReplyFact[]) => {
  const note = facts.find((f) => f.field === NOTE_FIELD)?.value.toLowerCase() || '';
  const known = facts.map((f) => f.value).join('\n').toLowerCase();
  const problems: string[] = [];
  if (reply.length < 10) problems.push('It is empty or too short.');
  if (reply.length > REPLY_MAX) problems.push(`It is longer than ${REPLY_MAX} characters.`);
  if (GAP.test(reply)) problems.push('It has a gap to fill in.');
  const details = unsupportedDetails(reply, facts);
  if (details.length) problems.push(`These aren’t in the facts: ${details.map((d) => `"${d}"`).join(', ')}.`);
  const offered = (reply.match(MAKING_GOOD) || []).filter((w) => !note.includes(w.toLowerCase()) && !known.includes(w.toLowerCase()));
  if (offered.length) problems.push(`The owner hasn’t offered this: ${offered.map((w) => `"${w}"`).join(', ')}.`);
  if (ABOUT_THE_REVIEW.test(reply)) problems.push('It asks them to change or remove what they wrote.');
  if (!note && DONE.test(reply)) problems.push('It says the business has done something about it, which nobody told you.');
  return problems;
};

// What a writer returned, tidied: unknown values are left out, never guessed.
export const tidyReply = (raw: { reply?: unknown; missing?: unknown; cares?: unknown }): DraftedReply => ({
  reply: text(raw.reply),
  missing: (Array.isArray(raw.missing) ? raw.missing : [])
    .map((m) => text(m).replace(/\s+/g, ' ').slice(0, 200))
    .filter(Boolean)
    .slice(0, MISSING_MAX),
  cares: REPLY_CARES.filter((c) => Array.isArray(raw.cares) && raw.cares.includes(c)),
});
