// OURS (2026-12-22): never publish twice. Upstream's fetch repeats a request
// after a 500, and the frozen workflows repeat the whole send after a lost
// answer, though the platform may already have published. While a run is
// sending (post.send.ts), a provider that declares `sending` has each request
// judged by what it does:
// - a request that publishes is repeated only when the platform surely didn't
//   take it. A lost or unreadable answer, or a server error, ends the send
//   with a message asking the owner to look first.
// - any other request (uploads, status reads) is safe to repeat. A platform
//   that stays busy is reported as busy, so the workflow can wait and retry.
import { ApplicationFailure } from '@temporalio/activity';
import { timer } from '@gitroom/helpers/utils/timer';
import { currentSend } from './post.send';
import { LostAnswer, neverSent, NotAllowed, PlatformBusy } from './send.errors';
import { sendOutcome } from './send.outcome';

export interface SendRules {
  // This request puts something in front of the public.
  publishes(url: string, options: RequestInit): boolean;
  // runStreamedUpload sends the post itself, not a file for it. It must go out
  // through axios: a failed `fetch` in there is taken for reading our own media.
  uploads?: boolean;
  // The request only starts the post (its video follows). Refused after that,
  // it isn't live.
  starts?: boolean;
  // The platform turned the request away for now, so nothing was published.
  busy?(body: string, status: number): boolean;
  // The answer doesn't say whether it was published, whatever its status code.
  unsure?(body: string): boolean;
  // The answer that proves it was published. Any JSON, unless said otherwise.
  confirms?(response: Response): boolean;
  // The platform charges us for each one, so a workspace has this many a month
  // (charged.posts.ts).
  monthly?: number;
  // Why these words can't be sent, if they can't, and where they are in the request.
  refuses?(text: string): string | undefined;
  wording?(options: RequestInit): string;
  // What else to tell the owner when the answer to this request was lost.
  hint?(options: RequestInit): string;
}

type Sender = {
  identifier: string;
  sending?: SendRules;
  handleErrors(body: string, status: number): { type: string } | undefined;
};

const ATTEMPTS = 3;
const PAUSE = 5000;

const readable = (body: string) => {
  try {
    const answer = JSON.parse(body);
    return !!answer && typeof answer === 'object';
  } catch {
    return false;
  }
};

// 'refused' keeps the platform's own verdict for upstream's classification.
function judge(sender: Sender, publishing: boolean, body: string, status: number) {
  if (status === 429 || sender.sending!.busy?.(body, status)) return 'busy';
  const unsure = status >= 500 || sender.sending!.unsure?.(body);
  // a server error can follow a post that went out, even with a known message
  if (publishing && unsure) return 'lost';
  const known = sender.handleErrors(body || '{}', status);
  if (known) return known.type === 'retry' ? 'busy' : 'refused';
  return unsure ? 'busy' : 'refused';
}

// Upstream's fetch, unless this provider is sending a post.
export function sendingFetch(sender: Sender): typeof fetch {
  const send = currentSend();
  const rules = sender.sending;
  if (!send || !rules) return fetch;
  return async (input, init = {}) => {
    const publishing = rules.publishes(String(input), init);
    const reason = publishing && rules.wording && rules.refuses?.(rules.wording(init));
    if (reason) throw new NotAllowed(sender.identifier, reason);
    for (let attempt = 1; ; attempt++) {
      if (attempt > 1) await timer(PAUSE);
      if (publishing) await send.claim();
      let response: Response;
      let body = '';
      try {
        response = await fetch(input, init);
        // Half an answer is no answer.
        if (publishing || !response.ok) body = await response.text();
      } catch (err) {
        if (publishing && !neverSent(err)) throw new LostAnswer(sender.identifier, rules.hint?.(init));
        if (publishing) await send.release();
        // The caller's own deadline, not a busy platform.
        if (init.signal?.aborted) throw err;
        if (attempt === ATTEMPTS) throw new PlatformBusy(sender.identifier);
        continue;
      }
      if (response.ok) {
        if (!publishing) return response;
        if (!readable(body) && !rules.confirms?.(response)) throw new LostAnswer(sender.identifier, rules.hint?.(init));
        send.landed = true;
        return new Response(body, response);
      }
      const verdict = judge(sender, publishing, body, response.status);
      if (verdict === 'lost') throw new LostAnswer(sender.identifier, rules.hint?.(init));
      if (publishing) await send.release();
      if (verdict === 'refused') return new Response(body || null, response);
      if (attempt === ATTEMPTS) throw new PlatformBusy(sender.identifier);
    }
  };
}

// The same for a post sent through runStreamedUpload. Each attempt builds the
// upload again, so what fails before the post is sent keeps its own error.
export function sendingUpload<T>(sender: Sender, upload: () => Promise<T>): () => Promise<T> {
  const send = currentSend();
  if (!send || !sender.sending?.uploads) return upload;
  return async () => {
    for (let attempt = 1; ; attempt++) {
      if (attempt > 1) await timer(PAUSE);
      await send.claim();
      try {
        const result = await upload();
        send.landed = true;
        return result;
      } catch (err: any) {
        const { data, status } = err?.response || {};
        const ownMedia = err instanceof TypeError && err.message === 'fetch failed';
        const verdict = status
          ? judge(sender, true, typeof data === 'string' ? data : JSON.stringify(data ?? {}), status)
          : sendOutcome(err) === 'unconfirmed' ? 'lost'
          : err instanceof ApplicationFailure ? 'refused' : ownMedia || neverSent(err) ? 'busy' : 'lost';
        if (verdict === 'lost') throw new LostAnswer(sender.identifier);
        await send.release();
        if (verdict === 'refused') throw err;
        if (attempt === ATTEMPTS) throw new PlatformBusy(sender.identifier);
      }
    }
  };
}
