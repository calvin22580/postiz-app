// OURS: fal.ai (22/12/2026), through its official SDK. Every call goes through
// fal's queue, on Kanosena's own key, and says what it cost, whether it worked
// or not, so the caller can log it. Images go in and come back inside the
// request itself: nothing of the owner's is left at a public address, and fal
// is asked not to keep the request in its history. This file knows nothing
// about what is being made: what to ask for belongs to the tool that asks.
import { ApiError, createFalClient } from '@fal-ai/client';
import { parseDataUrl } from '@gitroom/nestjs-libraries/upload/data.url';

// Kanosena's own fal.ai key. Backend only, never sent to the app. Upstream's
// FAL_KEY belongs to its own image and video features, and isn't used here.
export const falApiKey = (env: NodeJS.ProcessEnv = process.env) => (env.OURS_FAL_API_KEY || '').trim() || null;

export interface FalCost {
  provider: 'fal';
  endpoint: string;
  costUsd: number;
}

export interface FalRequest<Output> {
  endpoint: string;
  input: Record<string, unknown>;
  // from sending the request to having the result
  timeoutMs: number;
  // the most the call should cost: logged when fal may have charged us
  // without saying how much
  estimateUsd: number;
  // the charge, when the result says it
  cost?: (output: Output) => number | null | undefined;
}

// refused: fal or the model won't do it, and would refuse it again.
// busy: it never started, so trying again later is worth it.
export type FalFailure = 'refused' | 'busy' | 'timeout' | 'account' | 'failed';

export class FalCallError extends Error {
  constructor(message: string, public readonly reason: FalFailure, public readonly cost: FalCost) {
    super(message);
  }
}

// A submission that may have reached fal, though no answer came back. The name
// is one the SDK never retries.
export class FalUnansweredError extends Error {
  readonly name = 'AbortError';
}

const NEVER_ARRIVED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'];

// The SDK sends a request again after a dropped connection or a server error.
// For a submission that can start, and charge for, the same job twice. So it is
// only ever sent again when the first one can't have arrived, or was turned
// away (429). The answer is read here in full: a connection dropped half-way
// through it is one of those the SDK would send again.
export const submitOnce =
  (send: typeof fetch): typeof fetch =>
  async (url, init) => {
    if ((init?.method || 'GET').toUpperCase() !== 'POST') return send(url, init);
    let res: Response;
    try {
      const answer = await send(url, init);
      res = new Response(await answer.text(), answer);
    } catch (e) {
      const { code, cause } = (e || {}) as { code?: string; cause?: { code?: string } };
      if (NEVER_ARRIVED.includes(cause?.code || code || '')) throw e;
      throw new FalUnansweredError(`no answer to a submission: ${(e as Error)?.message}`);
    }
    if (res.status >= 500) {
      throw new FalUnansweredError(`the server answered ${res.status} to a submission`);
    }
    return res;
  };

// How far the job got: `queued` once fal has given it a number, `finished`
// once fal says it is done and only the result is left to fetch.
type FalStage = 'unsent' | 'queued' | 'finished';

const reasonOf = (e: unknown): FalFailure => {
  if (!(e instanceof ApiError)) return 'failed';
  if (e.isUserTimeout || e.status === 429) return 'busy';
  if (e.status === 401 || e.status === 403) return 'account';
  return e.status === 400 || e.status === 422 ? 'refused' : 'failed';
};

// Once fal has the job we count it as charged, whatever went wrong after that:
// better to log too much than to miss a real cost. Only two endings are known
// to be free: a job that never started, and a model that crashed.
const chargedFor = (e: unknown, stage: FalStage, timedOut: boolean) => {
  if (timedOut || e instanceof FalUnansweredError) return true;
  if (stage === 'unsent' || (e instanceof ApiError && e.isUserTimeout)) return false;
  return !(stage === 'finished' && e instanceof ApiError && e.status === 500);
};

// What fal said was wrong, for the log. Its answer repeats what we sent, so
// the photo itself is left out.
const saidBy = (e: ApiError<any>) => {
  const detail = e.body?.detail;
  const said = Array.isArray(detail) ? detail.map(({ loc, type, msg }) => ({ loc, type, msg })) : detail;
  return `${e.status} ${JSON.stringify(said ?? '').slice(0, 300)}`;
};

const CANCEL_TIMEOUT_MS = 5000;

export class FalClient {
  private _fal: ReturnType<typeof createFalClient>;

  constructor(apiKey: string, send: typeof fetch = fetch) {
    this._fal = createFalClient({ credentials: apiKey, fetch: submitOnce(send) });
  }

  async run<Output>(request: FalRequest<Output>): Promise<{ output: Output; cost: FalCost }> {
    const { endpoint } = request;
    const cost = (costUsd: number): FalCost => ({ provider: 'fal', endpoint, costUsd });
    // one clock for the whole call: sending, waiting and fetching the result
    const abortSignal = AbortSignal.timeout(request.timeoutMs);
    let requestId: string | null = null;
    let stage: FalStage = 'unsent';
    try {
      const { request_id } = await this._fal.queue.submit(endpoint, {
        input: request.input,
        abortSignal,
        // still waiting for a machine after half the time: not worth starting
        startTimeout: Math.floor(request.timeoutMs / 2000),
        // should fal store a file after all, it goes within the hour
        storageSettings: { expiresIn: '1h' },
        headers: {
          // don't keep the photo or the result in fal's request history
          'X-Fal-Store-IO': '0',
          // never hand the photo to a different model or provider
          'x-app-fal-disable-fallback': 'true',
        },
      });
      requestId = request_id;
      stage = 'queued';
      await this._fal.queue.subscribeToStatus(endpoint, { requestId, abortSignal });
      stage = 'finished';
      const { data } = await this._fal.queue.result(endpoint, { requestId, abortSignal });
      const charge = request.cost?.(data as Output);
      return {
        output: data as Output,
        // nothing we call is free, so a charge of 0 is one it didn't tell us
        cost: cost(typeof charge === 'number' && Number.isFinite(charge) && charge > 0 ? charge : request.estimateUsd),
      };
    } catch (e) {
      const timedOut = abortSignal.aborted;
      if (requestId && stage === 'queued') {
        // one that hasn't started yet is never charged
        await this._fal.queue
          .cancel(endpoint, { requestId, abortSignal: AbortSignal.timeout(CANCEL_TIMEOUT_MS) })
          .catch((): null => null);
      }
      const reason = timedOut ? 'timeout' : reasonOf(e);
      const detail = e instanceof ApiError ? saidBy(e) : (e as Error)?.message;
      throw new FalCallError(
        `${endpoint} ${reason}: ${detail}`,
        reason,
        cost(chargedFor(e, stage, timedOut) ? request.estimateUsd : 0)
      );
    }
  }
}

const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

// An image in a result: inside it, as we ask (sync_mode), or else a file on
// fal's own servers.
export const falImage = async (url: string | undefined, send: typeof fetch = fetch): Promise<Buffer> => {
  const inline = /^data:image\//i.test(url || '') ? parseDataUrl(url!)?.buffer : null;
  const image = inline || (await falFile(url || '', send));
  if (image.length > MAX_IMAGE_BYTES) throw new Error('image from fal too large');
  return image;
};

const falFile = async (url: string, send: typeof fetch) => {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !hostname.endsWith('.fal.media')) {
    throw new Error(`unexpected image address on ${hostname}`);
  }
  const res = await send(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
  if (!res.ok) throw new Error(`fal file answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
