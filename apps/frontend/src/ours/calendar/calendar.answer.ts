// OURS (2026-12-22): upstream's fetch (custom.fetch.func.ts) waits for the
// dashboard's afterRequest (layout.context.tsx) before it settles. That can
// hold a question open (signed out, payment required) for as long as the
// owner reads it, and once it sends the owner on (to billing after a 402,
// after the 406 question about ending the trial) the request never settles
// at all. A Calendar save needs only the server's answer, so it hears that
// answer as it arrives, before any question about it (use.calendar.save.tsx).
// Called with one line from layout.context.tsx. Every request, the save's
// included, still gets what afterRequest returns, unchanged.
type After = (url: string, options: RequestInit, response: Response) => Promise<boolean>;

// Keyed by the request's own options object, which upstream's fetch passes
// unchanged to afterRequest, so no other request is heard.
const watched = new WeakMap<RequestInit, (response: Response) => void>();

export function watchAnswer(options: RequestInit, hear: (response: Response) => void) {
  watched.set(options, hear);
}

export const watchAnswers = (after: After): After => (url, options, response) => {
  const hear = watched.get(options);
  watched.delete(options);
  // A copy, so the save reading it never takes the body afterRequest reads.
  hear?.(response.clone());
  return after(url, options, response);
};
