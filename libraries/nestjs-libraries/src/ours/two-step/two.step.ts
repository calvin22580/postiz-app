// OURS (2026-12-27): two-step login, a code from an authenticator app after
// the password. Optional, on every plan, and off for everyone until
// OURS_TWO_STEP=true. Switching it off again asks nobody for a code, and keeps
// what people set up for when it is back on. ours/docs/two-step-login.md
// The sign-in page reads this file too, so nothing of the server's belongs here.

export const twoStepOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_TWO_STEP === 'true';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
export const DAY_MS = 24 * HOUR * 1000;

// between the password and the code, and to finish setting it up
export const TICKET_SECONDS = 10 * MINUTE;
export const SETUP_SECONDS = 30 * MINUTE;

// An authenticator's code is one of a million and three are good at any time,
// so 30 tries a day give a stranger who has the password 1 chance in 11,000.
export const TICKET_TRIES = 5;
export const CODE_LIMITS = [
  { name: 'hour', limit: 10, seconds: HOUR },
  { name: 'day', limit: 30, seconds: 24 * HOUR },
] as const;

export const RECOVERY_CODES = 10;

// Without the phone and the recovery codes: how long the owner has to stop
// it, then how long the password alone is enough to turn it off.
export const LOST_WAIT_DAYS = 3;
export const LOST_OPEN_DAYS = 7;
