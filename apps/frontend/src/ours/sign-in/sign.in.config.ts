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

// Self-service public trial sign-up is active only when all three server flags
// are explicitly set to 'true' (unrestricted upstream sign-up stays closed).
export const publicTrialsEnabled = (env: Env = process.env) =>
  env.OURS_PUBLIC_TRIALS === 'true' &&
  env.OURS_TRIAL_ONLY === 'true' &&
  env.DISABLE_REGISTRATION === 'true';
