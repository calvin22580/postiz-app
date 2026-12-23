// OURS: fal.ai through its official SDK, against a stand-in for the network:
// nothing here ever reaches fal.ai.
import { describe, expect, it, vi } from 'vitest';
import { falApiKey, FalCallError, FalClient, falImage, FalUnansweredError, submitOnce } from '@gitroom/nestjs-libraries/ours/fal/fal.client';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const QUEUE = 'https://queue.fal.run/some/model';
const TICKET = {
  request_id: 'r1',
  status: 'IN_QUEUE',
  queue_position: 0,
  status_url: `${QUEUE}/requests/r1/status`,
  response_url: `${QUEUE}/requests/r1`,
  cancel_url: `${QUEUE}/requests/r1/cancel`,
};

interface Script {
  submit?: () => Promise<Response> | Response;
  status?: (signal?: AbortSignal | null) => Promise<Response> | Response;
  result?: () => Promise<Response> | Response;
}
const network = (script: Script = {}) => {
  const calls: { method: string; url: string; headers: Headers; body: any }[] = [];
  const send = vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method || 'GET').toUpperCase();
    calls.push({ method, url, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (method === 'POST') return script.submit ? script.submit() : json(TICKET);
    if (method === 'PUT') return json({ status: 'CANCELLATION_REQUESTED' });
    if (url.includes('/status')) return script.status ? script.status(init?.signal) : json({ ...TICKET, status: 'COMPLETED', logs: [] });
    return script.result ? script.result() : json({ images: [{ url: 'data:image/png;base64,AAAA' }], usage: { cost: 0.0684 } });
  });
  return { calls, send: send as unknown as typeof fetch, posts: () => calls.filter((c) => c.method === 'POST') };
};
const REQUEST = { endpoint: 'some/model', input: { prompt: 'x' }, timeoutMs: 20_000, estimateUsd: 0.08, cost: (o: any) => o.usage?.cost };
const failed = async (send: typeof fetch, request = REQUEST) => {
  const e = await new FalClient('key', send).run(request).then(
    () => null,
    (error) => error
  );
  expect(e).toBeInstanceOf(FalCallError);
  return e as FalCallError;
};

describe('fal.ai client', () => {
  it('uses its own key, never upstream’s', () => {
    expect(falApiKey({ FAL_KEY: 'upstream' })).toBeNull();
    expect(falApiKey({ OURS_FAL_API_KEY: ' ours ' })).toBe('ours');
  });

  it('sends the job once, asks fal to keep nothing, and says what it cost', async () => {
    const { send, calls, posts } = network();
    const { output, cost } = await new FalClient('key', send).run<any>(REQUEST);
    expect(output.images[0].url).toBe('data:image/png;base64,AAAA');
    expect(cost).toEqual({ provider: 'fal', endpoint: 'some/model', costUsd: 0.0684 });
    expect(posts()).toHaveLength(1);
    const { url, headers, body } = posts()[0];
    expect(new URL(url).origin + new URL(url).pathname).toBe(QUEUE);
    expect(body).toEqual({ prompt: 'x' });
    expect(headers.get('authorization')).toBe('Key key');
    expect(headers.get('x-fal-store-io')).toBe('0');
    expect(headers.get('x-app-fal-disable-fallback')).toBe('true');
    expect(headers.get('x-fal-request-start-timeout')).toBe('10');
    expect(headers.get('x-fal-object-lifecycle-preference') || '').toContain('3600');
    for (const call of calls) expect(new URL(call.url).hostname).toBe('queue.fal.run');
  });

  it('logs our own estimate when fal doesn’t say what it charged', async () => {
    for (const usage of [undefined, { cost: 'free' }, { cost: -1 }, { cost: 0 }]) {
      const { send } = network({ result: () => json({ images: [], usage }) });
      expect((await new FalClient('key', send).run(REQUEST)).cost.costUsd).toBe(0.08);
    }
  });

  it('never sends a job again that may have reached fal, and counts it as charged', async () => {
    const dropped = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
    const answers = [500, 502, 503, 504, 524].map((status) => () => json({ detail: 'gateway' }, status));
    // accepted, then the connection drops before the answer has been read
    const cutOff = () => new Response(new ReadableStream({ pull: (c) => c.error(dropped) }), { status: 200 });
    for (const submit of [() => Promise.reject(dropped), cutOff, ...answers]) {
      const { send, posts } = network({ submit });
      const e = await failed(send);
      expect(posts()).toHaveLength(1);
      expect([e.reason, e.cost.costUsd]).toEqual(['failed', 0.08]);
    }
  });

  it('may send it again when it can’t have arrived', async () => {
    const send = vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    });
    await expect(submitOnce(send as never)('https://queue.fal.run/x', { method: 'POST' })).rejects.not.toBeInstanceOf(FalUnansweredError);
    // reading a status is always safe to repeat, so the SDK sees the answer as it is
    const gateway = await submitOnce((async () => json({}, 502)) as never)('https://queue.fal.run/x', { method: 'GET' });
    expect(gateway.status).toBe(502);
  });

  it('tells an account problem, a refusal and a failed job apart, and what each may have cost', async () => {
    const cases: [Script, string, number][] = [
      [{ submit: () => json({ detail: 'bad key' }, 401) }, 'account', 0],
      [{ submit: () => json({ detail: 'User is locked. Reason: Exhausted balance.' }, 403) }, 'account', 0],
      [{ submit: () => json({ detail: 'bad input' }, 422) }, 'refused', 0],
      [{ result: () => json({ detail: [{ msg: 'flagged', type: 'content_policy_violation' }] }, 422) }, 'refused', 0.08],
      [{ result: () => json({ detail: 'crashed' }, 500) }, 'failed', 0],
      // the job is done and charged for, but we couldn't fetch it
      [{ result: () => json({ detail: 'who are you' }, 401) }, 'account', 0.08],
      [{ result: () => json({ detail: 'gone' }, 404) }, 'failed', 0.08],
    ];
    for (const [script, reason, costUsd] of cases) {
      const { send, calls } = network(script);
      const e = await failed(send);
      expect([e.reason, e.cost.costUsd]).toEqual([reason, costUsd]);
      // a job that never arrived, or has finished, has nothing to cancel
      expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    }
  });

  it('cancels a job it can no longer follow, and counts it as charged', async () => {
    for (const status of [401, 403, 404]) {
      const { send, calls } = network({ status: () => json({ detail: 'no' }, status) });
      const e = await failed(send);
      expect([e.reason, e.cost.costUsd]).toEqual([status === 404 ? 'failed' : 'account', 0.08]);
      expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    }
  });

  it('gives a job that never started back as busy, for nothing', async () => {
    const { send } = network({ result: () => json({ detail: 'Request timed out' }, 504, { 'x-fal-request-timeout-type': 'user' }) });
    const e = await failed(send);
    expect([e.reason, e.cost.costUsd]).toEqual(['busy', 0]);
  });

  it('stops waiting on time, cancels the job, and counts it as charged', async () => {
    const { send, calls } = network({ status: () => json({ ...TICKET, status: 'IN_PROGRESS', logs: [] }) });
    // twenty seconds, twenty times as fast
    const real = AbortSignal.timeout.bind(AbortSignal);
    const clock = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => real(ms / 20));
    const e = await failed(send);
    expect(clock).toHaveBeenCalledWith(REQUEST.timeoutMs);
    clock.mockRestore();
    expect([e.reason, e.cost.costUsd]).toEqual(['timeout', 0.08]);
    expect(calls.some((c) => c.method === 'PUT' && c.url.includes('/requests/r1/cancel'))).toBe(true);
  });

  it('never puts the photo in an error message', async () => {
    const secret = 'data:image/png;base64,' + 'A'.repeat(5000);
    const e = await failed(network({ submit: () => json({ detail: [{ loc: ['body', 'image_url'], type: 'image_too_small', msg: 'bad', input: secret }] }, 422) }).send);
    expect(e.message).toContain('image_too_small');
    expect(e.message).not.toContain('AAAA');
    expect(e.message.length).toBeLessThan(500);
  });
});

describe('an image in a fal.ai result', () => {
  it('reads one inside the result, or a file on fal’s own servers, and nothing else', async () => {
    const send = vi.fn(async () => new Response(Buffer.from('file')));
    expect(await falImage('data:image/png;base64,' + Buffer.from('hi').toString('base64'), send as never)).toEqual(Buffer.from('hi'));
    expect(send).not.toHaveBeenCalled();
    expect(await falImage('https://v3.fal.media/files/a.png', send as never)).toEqual(Buffer.from('file'));
    send.mockClear();
    for (const url of [undefined, '', 'http://v3.fal.media/a.png', 'https://fal.media.evil.test/a.png', 'https://evilfal.media/a.png', 'http://169.254.169.254/', 'data:text/html;base64,AAAA']) {
      await expect(falImage(url, send as never)).rejects.toThrow();
    }
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(new Response('gone', { status: 404 }));
    await expect(falImage('https://v3.fal.media/files/a.png', send as never)).rejects.toThrow('404');
    // too big to be a picture, wherever it is
    const big = Buffer.alloc(41 * 1024 * 1024);
    await expect(falImage('data:image/png;base64,' + big.toString('base64'), send as never)).rejects.toThrow('too large');
    send.mockResolvedValueOnce(new Response(big));
    await expect(falImage('https://v3.fal.media/files/a.png', send as never)).rejects.toThrow('too large');
  });
});
