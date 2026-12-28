// OURS (2026-12-24): what upstream's sign-up and sign-in forms
// (components/auth/register.tsx and login.tsx) say when the request never got
// an answer, for example while the device is offline (QA R23-001). The form
// stops its spinner and keeps what was typed, so the owner can try again.
export const CONNECTION_LOST =
  'We couldn’t reach the server. Check your connection and try again.';

// An answer that isn't the form's own (a 503 while a release starts, a 502,
// a 429): the body is a holding page or a status, never a message to show.
export const SERVER_UNAVAILABLE =
  'Something went wrong on our side. Please try again in a moment.';

// What the form should say about this answer, or null where upstream's own
// handling applies: the 200 of a success, or the 400 that carries the form's
// message (the two answers the API gives, and the two the forms handle).
export const unusableAnswer = (response: Pick<Response, 'status'> | null | undefined) =>
  !response ? CONNECTION_LOST : response.status === 200 || response.status === 400 ? null : SERVER_UNAVAILABLE;

export const TOO_MANY_RESETS =
  'Too many reset links have been asked for. Use the latest one we sent you, or try again later.';

// OURS (2026-12-24): "Forgot password" said "we have sent you an email" whatever
// the server answered. What it should say instead, or null once the request was
// taken.
export async function resetNotSent(request: Promise<Pick<Response, 'ok' | 'status' | 'json'>>) {
  const response = await request.catch((): null => null);
  if (!response) return CONNECTION_LOST;
  if (response.ok) return null;
  if (response.status === 429) return TOO_MANY_RESETS;
  // our API's own words, such as "We can't send emails right now"; a holding
  // page has none, and a bare status only repeats its name
  const body = await response.json().catch((): null => null);
  return typeof body?.message === 'string' && body.message.trim() && body.error ? body.message : SERVER_UNAVAILABLE;
}
