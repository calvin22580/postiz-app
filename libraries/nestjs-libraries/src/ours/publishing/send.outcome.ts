// OURS (2026-12-22): what the workflow, the activities and the calendar all
// need to know about a send. No imports: the workflow bundle loads this file.

// The workflow every new run uses. Runs already on postWorkflowV113 finish there.
export const POST_WORKFLOW = 'oursPostWorkflowV1';

// - unconfirmed: the platform may have published it. Never sent again by us.
// - busy: the platform didn't take it. Safe to try again later.
// - withdrawn: the owner deleted, moved or changed it before it was sent.
export type SendOutcome = 'unconfirmed' | 'busy' | 'withdrawn';

export const sendOutcome = (failure?: { details?: unknown[] | null }) =>
  (failure?.details as { outcome?: SendOutcome }[] | undefined)?.[0]?.outcome;

// A post this late no longer goes out by itself: the owner decides. The same
// two hours upstream allows a repeating post (REANCHOR_GRACE_MS).
export const LATE_MS = 2 * 60 * 60 * 1000;

// Stored in Post.error and shown to the owner as they are (curatedError).
export const missedMessage =
  'This post couldn’t go out on time and is now more than two hours late, so we held it back. Choose a new time, or use Post now.';
export const notSentMessage =
  'Something went wrong on our side, so this post wasn’t sent. Try again, or contact support if it keeps happening.';
