// OURS: many posts at once: an owner's list or spreadsheet, looked through and
// scheduled into the next free times. Off unless OURS_MANY_POSTS=true.
export const isManyPostsEnabled = (env: Record<string, string | undefined> = process.env) =>
  (env.OURS_MANY_POSTS || '').trim().toLowerCase() === 'true';

export const MAX_MANY_POSTS = 100;
// longer than any channel allows, so the owner is told what is too long
export const MAX_POST_CHARACTERS = 10000;
export const MAX_POST_PICTURES = 20;
// how many posts one check may hold: its body stays under the server's limit
export const CHECK_AT_ONCE = 10;
export const UNDO_AT_ONCE = 20;
// a post every free time, every day, every other day or every week
export const PACES = [0, 1, 2, 7] as const;
// how far back a post already published counts as the same words again
export const REPEAT_DAYS = 90;
