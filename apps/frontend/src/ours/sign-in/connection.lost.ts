// OURS (2026-12-24): what upstream's sign-up and sign-in forms
// (components/auth/register.tsx and login.tsx) say when the request never got
// an answer, for example while the device is offline (QA R23-001). The form
// stops its spinner and keeps what was typed, so the owner can try again.
export const CONNECTION_LOST =
  'We couldn’t reach the server. Check your connection and try again.';
