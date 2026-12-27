// OURS (2026-12-22): what the workflow, the activities and the calendar all
// need to know about a send. No imports: the workflow bundle loads this file.
// Our frozen workflows replay it: a text may change, but nothing they decide by
// (sendOutcome, partIsLive, LATE_MS).

// The workflow every new run uses. Runs already on postWorkflowV113 finish there.
export const POST_WORKFLOW = 'oursPostWorkflowV1';
// Any version of it: runs on an earlier one of ours finish there too.
export const isOurWorkflow = (type?: string) => /^oursPostWorkflowV\d+$/.test(type || '');

// - unconfirmed: the platform may have published it. Never sent again by us.
// - busy: the platform didn't take it. Safe to try again later.
// - withdrawn: the owner deleted, moved or changed it before it was sent.
export type SendOutcome = 'unconfirmed' | 'busy' | 'withdrawn';

type Details = { outcome?: SendOutcome; partly?: boolean };
const detail = (failure?: { details?: unknown[] | null }) => (failure?.details as Details[] | undefined)?.[0];
export const sendOutcome = (failure?: { details?: unknown[] | null }) => detail(failure)?.outcome;
// A part of the post (a story) is out, whatever happens to the rest.
export const partIsLive = (failure?: { details?: unknown[] | null }) => !!detail(failure)?.partly;

// 'linkedin-page' is LinkedIn to its owner. Only names a capital letter alone
// gets wrong are listed: a workflow can't load the providers, so
// send.outcome.spec.ts checks every one of theirs against this.
const SPELLED: Record<string, string> = {
  devto: 'Dev.to', gmb: 'Google Business Profile', linkedin: 'LinkedIn', mewe: 'MeWe', tiktok: 'TikTok',
  vk: 'VK', wordpress: 'WordPress', wrapcast: 'Farcaster', youtube: 'YouTube',
};
export const platformName = (identifier?: string) => {
  const [name] = (identifier || '').split('-');
  return SPELLED[name] || name.charAt(0).toUpperCase() + name.slice(1);
};
// A platform's reason often has no full stop, and more is said after it.
export const sentence = (text: string) => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
// Upstream's text for an error it doesn't know is 'Unknown Error'.
export const refusalReason = (identifier: string, reason?: string) =>
  reason && reason !== 'Unknown Error' ? sentence(reason) : `${platformName(identifier)} didn’t say why.`;
export const partlyLive = (identifier: string, reason?: string) => {
  const name = platformName(identifier);
  return `Some of this is already live on ${name}, but the rest couldn’t be sent: ${refusalReason(identifier, reason)} Check ${name} before you post it again.`;
};

// Shown with the post, and in a notice (Post.note).
export const publishedWithoutId = (identifier: string) =>
  `${platformName(identifier)} published this but didn’t give us its ID, so it may have no link here, and any comments weren’t posted.`;

// A post this late no longer goes out by itself: the owner decides. The same
// two hours upstream allows a repeating post (REANCHOR_GRACE_MS).
export const LATE_MS = 2 * 60 * 60 * 1000;

// Stored in Post.error and shown to the owner as they are (curatedError). The
// first is also sent before the post is marked, so it has to be true as well of
// a post the owner has saved again just then (late.post.ts).
export const missedMessage =
  'This post missed its time by more than two hours, so we didn’t send it late. If you haven’t already, choose a new time or use Post now.';
export const notSentMessage =
  'Something went wrong on our side, so this post wasn’t sent. Try again, or contact support if it keeps happening.';
