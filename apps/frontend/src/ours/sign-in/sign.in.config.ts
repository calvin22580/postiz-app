// OURS: what the server tells the sign-in screens, as yes/no answers only.
// Both are worked out from settings the frontend server already has. It never
// needs, reads or passes on a sign-in provider's client ID or secret: those
// belong to the backend, which may run as a separate service.
type Env = Record<string, string | undefined>;

// Our hosted app, as FRONTEND_URL names it. Only this exact host gets our own
// choice below. Every other deployment keeps upstream's.
const HOSTED_APP_HOST = 'app.kanosena.com';

const isHostedApp = (env: Env) => {
  try {
    return new URL(env.FRONTEND_URL || '').host === HOSTED_APP_HOST;
  } catch {
    return false;
  }
};

// Upstream's sign-in and sign-up forms always draw "Continue with Google".
// Our hosted app leaves it out until an operator switches it on with
// OURS_GOOGLE_SIGN_IN=true. That is a decision of its own: connecting or
// testing a Google channel (YouTube, Google Business Profile) never puts a
// sign-in button in front of the public.
export const googleSignInHidden = (env: Env = process.env) =>
  isHostedApp(env) && env.OURS_GOOGLE_SIGN_IN !== 'true';

// The same setting upstream's sign-up page and proxy read.
export const registrationClosed = (env: Env = process.env) =>
  env.DISABLE_REGISTRATION === 'true';

// Strict UTC ISO-8601 timestamp (e.g. 2030-05-21T11:15:00Z, or .000Z).
// Rejects offsets, lowercase t/z, whitespace and calendar rollovers.
const STRICT_UTC_ISO =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/;

export const parseTrialTestUntil = (value: string | undefined): number | null => {
  if (typeof value !== 'string') return null;
  const match = STRICT_UTC_ISO.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const millisecond = match[7] ? Number(match[7]) : 0;
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second ||
    date.getUTCMilliseconds() !== millisecond
  ) {
    return null;
  }
  return ms;
};

const hasPublicTrialTriple = (env: Env) =>
  env.OURS_PUBLIC_TRIALS === 'true' &&
  env.OURS_TRIAL_ONLY === 'true' &&
  env.DISABLE_REGISTRATION === 'true';

// Self-service public trial sign-up for normal visitors (/auth and sign-in
// links) is active only when all three server flags are strictly 'true' and
// OURS_TRIAL_TEST_UNTIL is absent. Never reads any secret.
export const publicTrialsEnabled = (env: Env = process.env) =>
  hasPublicTrialTriple(env) && env.OURS_TRIAL_TEST_UNTIL === undefined;

// Direct /auth/trial route: follows publicTrialsEnabled() when
// OURS_TRIAL_TEST_UNTIL is absent. When OURS_TRIAL_TEST_UNTIL is defined
// (controlled one-place rehearsal), renders only while all three flags are
// strictly 'true', OURS_PUBLIC_TRIAL_CAP is exactly '1', and
// OURS_TRIAL_TEST_UNTIL is a valid, unexpired UTC ISO timestamp. Never reads
// OURS_TRIAL_TEST_EMAIL_SHA256 or any other secret.
export const trialPageEnabled = (env: Env = process.env, now = Date.now()) => {
  if (!hasPublicTrialTriple(env)) return false;
  const untilRaw = env.OURS_TRIAL_TEST_UNTIL;
  if (untilRaw === undefined) return true;
  if (env.OURS_PUBLIC_TRIAL_CAP !== '1') return false;
  const untilMs = parseTrialTestUntil(untilRaw);
  return untilMs !== null && now < untilMs;
};
