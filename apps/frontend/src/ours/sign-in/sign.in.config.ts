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

// OURS (2026-12-19): one hosted Standard sales switch stands in for
// OURS_TRIAL_ONLY, as on the backend (publicTrialsOn), which decides.
const hasPublicTrialTriple = (env: Env) =>
  env.OURS_PUBLIC_TRIALS === 'true' &&
  (env.OURS_TRIAL_ONLY === 'true' ||
    (env.OURS_STANDARD_TEST_SALES === 'true') !== (env.OURS_STANDARD_LIVE_SALES === 'true') ||
    // OURS (2026-12-21): and while Autumn bills, which only sells Standard
    env.OURS_BILLING_MODE === 'autumn') &&
  env.DISABLE_REGISTRATION === 'true';

// Whether the sign-in screens offer the self-service trial, and whether
// /auth/trial opens. The backend decides each request (publicTrialsOn).
export const publicTrialsEnabled = (env: Env = process.env) => hasPublicTrialTriple(env);
