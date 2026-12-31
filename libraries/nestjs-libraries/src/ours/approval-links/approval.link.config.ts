// OURS (2026-12-24): the settings of approving posts by a link
// (ours/docs/approval-links.md). Off unless OURS_APPROVAL_LINKS=true. Publish
// the privacy wording it needs before setting it.

export const approvalLinksOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_APPROVAL_LINKS === 'true';

// Working links one business can have at a time.
export const MAX_LINKS = 10;

// After this many wrong codes the link stops for good.
export const MAX_WRONG_CODES = 10;

// The code is said or sent apart from the link, so it leaves out letters and
// numbers that look or sound alike (0 and O, 1, I and L).
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export const NAME_LENGTH = 60;
export const NOTE_LENGTH = 500;
// every note about one post that is still to do
export const MAX_NOTES_LENGTH = 2000;
