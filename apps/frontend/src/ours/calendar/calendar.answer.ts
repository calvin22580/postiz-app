// OURS (2026-12-22): upstream's fetch (custom.fetch.func.ts) waits for the
// dashboard's afterRequest (layout.context.tsx) before it settles. That can
// hold a question open (signed out, payment required) for as long as the
// owner reads it, and once it sends the owner on (to billing after a 402,
// after the 406 question about ending the trial) the request never settles
// at all. A Calendar save gives up on a request with no answer after a while
// (use.calendar.save.tsx), so it needs to know when the server did answer,
// and what that answer was when the dashboard kept it to itself. Called with
// one line from layout.context.tsx. Nothing changes for any other request.
type After = (url: string, options: RequestInit, response: Response) => Promise<boolean>;
type Watcher = {
  // The server has answered. A question about it may follow.
  answered: () => void;
  // The dashboard kept this answer from the caller, which never gets it.
  declined: (response: Response) => void;
};

// Keyed by the request's own options object, which upstream's fetch passes
// unchanged to afterRequest.
const watched = new WeakMap<RequestInit, Watcher>();

export function watchAnswer(options: RequestInit, watcher: Watcher) {
  watched.set(options, watcher);
}

export const watchAnswers = (after: After): After => async (url, options, response) => {
  const watcher = watched.get(options);
  watched.delete(options);
  watcher?.answered();
  const passed = await after(url, options, response);
  if (!passed) watcher?.declined(response);
  return passed;
};
