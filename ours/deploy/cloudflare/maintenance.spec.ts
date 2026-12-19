// OURS (2026-12-16): offline rehearsal. No Temporal or Cloudflare connection.
// OURS (2026-12-18): exercises the unwired prototype entry, not the deployed index.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppContainer } from './src/maintenance.worker';
import type { SettlementAuthority } from './src/maintenance';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));

const candidate = 'a'.repeat(64);
const fallback = 'b'.repeat(64);
const image = (sha: string) => 'example.invalid/app@sha256:' + sha;
const request = () => new Request('https://app.invalid/api/posts', { method: 'POST' });

// The legacy worker is deliberately outside DO control. An independent fake
// dispatcher journals BEFORE each send and accounts for completion separately.
function fleet() {
  let storage = new Map<string, unknown>([['fingerprint', 'legacy']]);
  let serial = Promise.resolve();
  let running = true;
  let actual = { image: 'legacy', labels: {} as Record<string, string> };
  let fenced = false;
  let attempts = 0, reconciled = 0, ambiguous = 0;
  let sdkStopped = false;
  const provider = vi.fn();
  const publish = async (completion: Promise<void>) => {
    if (fenced || !running) return;
    attempts++;
    provider();
    try {
      await completion;
      reconciled++;
    } catch {
      ambiguous++;
    }
  };
  const authority: SettlementAuthority = {
    confirm: async challenge => challenge,
    async claim(challenge) {
      if (!fenced) return null;
      return {
        challenge, expires: Date.now() + 30_000, dispatch: 'fenced',
        candidateSha256: candidate, fallbackSha256: fallback,
        evidenceSha256: 'c'.repeat(64), attempts, reconciled, ambiguous,
      };
    },
  };
  const proxy = vi.fn(async () => new Response('proxied'));
  const health = { pollers: 204, backend: 200, frontend: 200, boot: '' };
  const probe = vi.fn(async (port: number, url: string) => {
    if (port === 3002 && url === 'http://localhost/kanosena-ready') {
      return new Response(null, {
        status: health.pollers, headers: { 'x-managed-boot': health.boot || actual.labels.boot },
      });
    }
    if (port === 5000 && url === 'http://localhost/api/') {
      return new Response('App is running!', { status: health.backend });
    }
    if (port === 5000 && url === 'http://localhost/favicon.ico') {
      return new Response('icon', { status: health.frontend });
    }
    throw new Error('Unexpected probe');
  });
  const container = {
    images: { base: image(candidate) },
    get running() { return running; },
    inspect: async () => running ? actual : null,
    setInactivityTimeout: vi.fn(async () => {}),
    exec: vi.fn(async ([cmd]: string[]) => ({
      exitCode: Promise.resolve(cmd === 'touch' || sdkStopped ? 0 : 1),
    })),
    start: vi.fn((opts: typeof actual) => {
      if (running) throw new Error('Already running');
      actual = { image: opts.image, labels: opts.labels };
      running = true;
      sdkStopped = false;
    }),
    destroy: vi.fn(async () => { running = false; }),
    getTcpPort: (port: number) => ({
      fetch: (input: string | Request) => typeof input === 'string' ? probe(port, input) : proxy(),
    }),
  };
  const ctx = {
    container,
    storage: {
      get: async (k: string) => structuredClone(storage.get(k)),
      kv: {
        get: (k: string) => structuredClone(storage.get(k)),
        list: ({ prefix, limit }: { prefix: string; limit: number }) =>
          [...storage].filter(([k]) => k.startsWith(prefix)).slice(0, limit),
        put: vi.fn((k: string, v: unknown) => { storage.set(k, structuredClone(v)); }),
      },
      transactionSync<T>(fn: () => T) {
        const original = storage;
        storage = structuredClone(original);
        try {
          return fn();
        } catch (error) {
          storage = original;
          throw error;
        }
      },
      sync: vi.fn(async () => {}),
    },
    waitUntil: (task: Promise<void>) => { void task; },
    blockConcurrencyWhile<T>(fn: () => Promise<T>) {
      const next = serial.then(fn);
      serial = next.then(() => {}, () => {});
      return next;
    },
  };
  const env = { SETTLEMENT: undefined as SettlementAuthority | undefined };
  const restart = () => new AppContainer(ctx as never, env as never);
  return {
    ctx, container, proxy, publish, provider, restart, env, authority, probe, health,
    get actual() { return actual; },
    loseStorage() { storage.clear(); },
    fence() { fenced = true; env.SETTLEMENT = authority; },
    release() { fenced = false; },
    stopSDK() { sdkStopped = true; },
    crash() { running = false; },
  };
}

async function traffic(app: AppContainer) {
  const requests = Array.from({ length: 12 }, () => app.fetch(request()));
  await app.keepAlive();
  for (const response of await Promise.all(requests)) expect(response.status).toBe(503);
}

async function advance(app: AppContainer, epoch: string) {
  const status = await app.maintenance();
  return app.advance(status.epoch === epoch ? status.challenge : 'stale');
}

async function launch() {
  const f = fleet();
  f.fence();
  const app = f.restart();
  const retired = await advance(app, (await app.maintenance()).epoch);
  await advance(app, retired);
  await app.keepAlive();
  expect((await app.maintenance()).mode).toBe('serving');
  f.release();
  return { f, app };
}

describe('combined container admission', () => {
  it('retains the unmanaged baseline without inferring a dispatch fence from a hold', async () => {
    const f = fleet();
    const app = f.restart();
    const epoch = await app.hold();
    await traffic(app);
    await traffic(f.restart());
    await f.publish(Promise.resolve()); // old poller is still free to send
    expect(f.provider).toHaveBeenCalledOnce();
    await expect(advance(app, epoch)).rejects.toThrow();
    expect(f.container.exec).not.toHaveBeenCalled();
    expect(f.container.destroy).not.toHaveBeenCalled();
    f.crash();
    await traffic(f.restart());
    await expect(advance(f.restart(), epoch)).rejects.toThrow();
    expect(f.container.start).not.toHaveBeenCalled();
  });

  it('waits for a slow publish and retires and launches separately with fresh epochs', async () => {
    const f = fleet();
    let resolve!: () => void;
    const call = f.publish(new Promise<void>(r => { resolve = r; }));
    f.fence();
    const app = f.restart();
    const epoch = await app.hold();
    await expect(advance(app, epoch)).rejects.toThrow();
    expect(f.container.destroy).not.toHaveBeenCalled();
    resolve();
    await call;
    const retired = await advance(app, epoch);
    await traffic(f.restart());
    await expect(advance(app, epoch)).rejects.toThrow();
    const results = await Promise.allSettled([advance(app, retired), advance(app, retired)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(f.container.start).toHaveBeenCalledOnce();
    expect(f.container.destroy).toHaveBeenCalledOnce();
    expect((await f.restart().fetch(request())).status).toBe(200);
    expect(f.provider).toHaveBeenCalledOnce();
  });

  it('awaits timeout installation on a fresh controller after retirement', async () => {
    const f = fleet();
    f.fence();
    const first = f.restart();
    const epoch = await advance(first, await first.hold());
    const app = f.restart();
    f.container.setInactivityTimeout.mockClear();
    let release!: () => void;
    f.container.setInactivityTimeout.mockImplementationOnce(() =>
      new Promise<void>(resolve => { release = resolve; }));
    const pending = advance(app, epoch);
    await vi.waitFor(() => expect(release).toBeDefined());
    expect(f.container.start).toHaveBeenCalledBefore(f.container.setInactivityTimeout);
    expect(f.container.setInactivityTimeout).toHaveBeenCalledWith(1_800_000);
    expect(await f.ctx.storage.get('maintenance-v1')).toMatchObject({ mode: 'held' });
    const incoming = app.fetch(request());
    expect(f.proxy).not.toHaveBeenCalled();
    release();
    await pending;
    expect((await incoming).status).toBe(200);
    expect((await app.maintenance()).mode).toBe('serving');
  });

  it('keeps a failed timeout installation held across restart', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const epoch = await advance(app, await app.hold());
    f.container.setInactivityTimeout.mockRejectedValueOnce(new Error('timeout failed'));
    await expect(advance(app, epoch)).rejects.toThrow('timeout failed');
    await traffic(f.restart());
    expect((await app.maintenance()).mode).toBe('held');
    expect(f.container.start).toHaveBeenCalledOnce();
  });

  it('waits across empty startup images, app startup and late polling without draining', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const retired = await advance(app, await app.hold());
    const epoch = await advance(app, retired);
    f.actual.image = '';
    await traffic(app);
    await traffic(f.restart());
    expect(await app.maintenance()).toMatchObject({ epoch, mode: 'starting', local: 'starting' });
    await expect(advance(app, epoch)).rejects.toThrow();
    expect(f.probe).not.toHaveBeenCalled();
    expect(f.container.exec).not.toHaveBeenCalled();
    f.actual.image = image(candidate);
    f.health.frontend = 502;
    await traffic(f.restart());
    f.health.frontend = 200;
    f.health.backend = 503;
    await traffic(app);
    f.health.backend = 200;
    f.health.pollers = 202;
    await traffic(app);
    expect(f.proxy).not.toHaveBeenCalled();
    expect(f.container.exec).not.toHaveBeenCalledWith(['touch', '/run/kanosena-hold']);
    expect((await app.maintenance()).mode).toBe('starting');
    f.health.pollers = 204;
    expect((await f.restart().fetch(request())).status).toBe(200);
    expect((await app.maintenance()).mode).toBe('serving');
    expect(f.container.start).toHaveBeenCalledOnce();
  });

  it.each(['image', 'boot', 'orchestrator', 'crash', 'poller'])(
    'latches a confirmed startup failure (%s)', async failure => {
      const f = fleet();
      f.fence();
      const app = f.restart();
      await advance(app, await advance(app, await app.hold()));
      const original = structuredClone(f.actual);
      if (failure === 'image') f.actual.image = image(fallback);
      if (failure === 'boot') f.actual.labels.boot = 'different';
      if (failure === 'orchestrator') f.health.boot = 'different';
      if (failure === 'crash') f.crash();
      if (failure === 'poller') f.health.pollers = 503;
      await traffic(f.restart());
      Object.assign(f.actual, original);
      Object.assign(f.health, { boot: '', pollers: 204 });
      await traffic(f.restart());
      expect((await app.maintenance()).mode).toBe('held');
      expect(f.proxy).not.toHaveBeenCalled();
      expect(f.container.start).toHaveBeenCalledOnce();
    },
  );

  it.each(['missing', 'unreachable', 'stale', 'poller lost'])(
    'never reopens on restored authority or readiness (%s)', async failure => {
      const { f, app } = await launch();
      const confirm = f.authority.confirm;
      if (failure === 'missing') f.env.SETTLEMENT = undefined;
      if (failure === 'unreachable') f.authority.confirm = async () => { throw Error('offline'); };
      if (failure === 'stale') f.authority.confirm = async () => 'old';
      if (failure === 'poller lost') f.health.pollers = 503;
      await traffic(app);
      f.fence();
      f.health.pollers = 204;
      f.authority.confirm = confirm;
      await traffic(f.restart());
      expect((await f.restart().maintenance()).mode).toBe('held');
      expect(f.proxy).not.toHaveBeenCalled();
    },
  );

  it('allows a hold to supersede pending boot confirmation', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    await advance(app, await advance(app, await app.hold()));
    let release!: () => void;
    f.authority.confirm = async challenge => {
      await new Promise<void>(r => { release = r; });
      return challenge;
    };
    const pending = app.fetch(request());
    await vi.waitFor(() => expect(release).toBeDefined());
    await app.hold();
    release();
    expect((await pending).status).toBe(503);
    expect(f.proxy).not.toHaveBeenCalled();
    expect((await app.maintenance()).mode).toBe('held');
  });

  it('discards a delayed approval when authority vanishes before launch', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const epoch = await advance(app, await app.hold());
    const claim = f.authority.claim;
    f.authority.claim = async challenge => {
      const approved = await claim(challenge);
      f.env.SETTLEMENT = undefined;
      return approved;
    };
    await expect(advance(app, epoch)).rejects.toThrow();
    expect(f.container.start).not.toHaveBeenCalled();
    expect((await f.restart().maintenance()).mode).toBe('held');
  });

  it('ignores a late pending probe after a concurrent successful promotion', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    await advance(app, await advance(app, await app.hold()));
    let release!: () => void;
    f.probe.mockImplementationOnce(async () => {
      await new Promise<void>(r => { release = r; });
      return new Response(null, { status: 202, headers: { 'x-managed-boot': f.actual.labels.boot } });
    });
    const pending = app.fetch(request());
    await vi.waitFor(() => expect(release).toBeDefined());
    await app.keepAlive();
    release();
    expect((await pending).status).toBe(503);
    expect((await app.maintenance()).mode).toBe('serving');
    expect(f.proxy).not.toHaveBeenCalled();
  });

  it('pins both ordered digests across retirement, repeated holds and restarts', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    await advance(app, await app.hold());
    const claim = f.authority.claim;
    for (const change of [
      { fallbackSha256: 'd'.repeat(64) },
      { candidateSha256: fallback, fallbackSha256: candidate },
      { candidateSha256: 'd'.repeat(64), fallbackSha256: candidate },
    ]) {
      f.authority.claim = async text => ({ ...(await claim(text))!, ...change });
      const epoch = await f.restart().hold();
      expect((await f.restart().maintenance()).pair).toEqual({
        candidateSha256: candidate, fallbackSha256: fallback,
      });
      await expect(advance(f.restart(), epoch)).rejects.toThrow('release pair');
    }
    expect(f.container.start).not.toHaveBeenCalled();
    f.authority.claim = claim;
    f.container.images.base = image(fallback);
    await advance(f.restart(), await app.hold());
    expect(f.container.start).toHaveBeenCalledOnce();
    expect(f.actual.image).toBe(image(fallback));
  });

  it('blocks an accepted post with lost completion before heartbeat, even after a crash', async () => {
    const f = fleet();
    await f.publish(Promise.reject(new Error('lost acknowledgement')));
    f.fence();
    const epoch = await f.restart().hold();
    for (const target of [candidate, fallback]) {
      f.container.images.base = image(target);
      await traffic(f.restart());
      await expect(advance(f.restart(), epoch)).rejects.toThrow();
      f.crash();
    }
    expect(f.provider).toHaveBeenCalledOnce();
    expect(f.container.start).not.toHaveBeenCalled();
    expect(f.container.destroy).not.toHaveBeenCalled();
  });

  it('latches on a settings change, even if reverted, and drains before a compatible rollback', async () => {
    const { f } = await launch();
    Object.assign(f.env, { SETTING: 'changed' });
    await traffic(f.restart());
    Reflect.deleteProperty(f.env, 'SETTING');
    await traffic(f.restart());
    expect(f.container.exec).toHaveBeenCalledWith(['touch', '/run/kanosena-hold']);
    f.fence();
    const app = f.restart();
    const epoch = await app.hold();
    f.container.images.base = image(fallback);
    await expect(advance(app, epoch)).rejects.toThrow();
    f.stopSDK();
    f.container.images.base = image('d'.repeat(64));
    await expect(advance(app, epoch)).rejects.toThrow();
    f.container.images.base = 'latest';
    await expect(advance(app, epoch)).rejects.toThrow();
    f.container.images.base = image(fallback);
    const next = await advance(app, epoch);
    await advance(f.restart(), next);
    expect(f.container.start.mock.calls.map(([b]) => b.image)).toEqual([image(candidate), image(fallback)]);
  });

  it('keeps an ambiguous candidate held even if every SDK poller stopped', async () => {
    const { f, app } = await launch();
    await f.publish(Promise.reject(new Error('timeout after accept')));
    f.fence();
    const epoch = await app.hold();
    await app.keepAlive();
    f.stopSDK();
    await expect(advance(f.restart(), epoch)).rejects.toThrow();
    await traffic(f.restart());
    expect(f.container.destroy).toHaveBeenCalledTimes(1);
    expect(f.container.start).toHaveBeenCalledTimes(1);
    expect(f.provider).toHaveBeenCalledOnce();
  });

  it('supersedes delayed claims and never forwards new requests after hold returns', async () => {
    const { f, app } = await launch();
    let finish!: (response: Response) => void;
    f.proxy.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    const earlier = app.fetch(request());
    await vi.waitFor(() => expect(f.proxy).toHaveBeenCalledOnce());
    await app.hold();
    await traffic(app);
    expect(f.proxy).toHaveBeenCalledOnce();
    finish(new Response('done'));
    expect(await (await earlier).text()).toBe('done');
    f.fence();
    f.stopSDK();
    const claim = f.authority.claim;
    let allow!: () => void;
    f.authority.claim = async text => {
      await new Promise<void>(r => { allow = r; });
      return claim(text);
    };
    const delayed = advance(app, (await app.maintenance()).epoch);
    await vi.waitFor(() => expect(allow).toBeDefined());
    await app.hold();
    allow();
    await expect(delayed).rejects.toThrow('state changed');
    expect(f.container.destroy).toHaveBeenCalledTimes(1);
  });

  it('does not retry a launch interrupted after container creation', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const epoch = await advance(app, (await app.maintenance()).epoch);
    const start = f.container.start.getMockImplementation()!;
    f.container.start.mockImplementationOnce(opts => {
      start(opts);
      throw new Error('reply lost');
    });
    await expect(advance(app, epoch)).rejects.toThrow();
    await traffic(f.restart());
    await expect(advance(f.restart(), epoch)).rejects.toThrow();
    expect(f.container.start).toHaveBeenCalledOnce();
  });

  it('holds on a serving container crash and does not cold start from concurrent POSTs', async () => {
    const { f } = await launch();
    f.crash();
    await traffic(f.restart());
    await traffic(f.restart());
    expect((await f.restart().maintenance()).mode).toBe('held');
    expect(f.container.start).toHaveBeenCalledOnce();
  });

  it('keeps an interrupted retirement held even if the old process is gone', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const { challenge } = await app.maintenance();
    f.container.destroy.mockImplementationOnce(async () => {
      f.crash();
      throw new Error('retirement reply lost');
    });
    await expect(app.advance(challenge)).rejects.toThrow();
    await traffic(f.restart());
    await expect(f.restart().advance(challenge)).rejects.toThrow();
    expect(f.container.start).not.toHaveBeenCalled();
  });

  it('rejects conflicting, incomplete or replayed settlement evidence', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const { challenge } = await app.maintenance();
    const claim = f.authority.claim;
    for (const change of [
      { challenge: 'old' }, { attempts: -1, reconciled: -1 }, { ambiguous: 1 },
      { evidenceSha256: '' }, { fallbackSha256: candidate }, { expires: Date.now() + 120_000 },
    ]) {
      f.authority.claim = async text => ({ ...(await claim(text))!, ...change });
      await expect(app.advance(challenge)).rejects.toThrow();
    }
    expect(f.container.destroy).not.toHaveBeenCalled();
  });

  it('never converts a delayed retirement request to a launch after a crash', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const { challenge } = await app.maintenance();
    f.crash();
    await expect(app.advance(challenge)).rejects.toThrow();
    expect(f.container.start).not.toHaveBeenCalled();
  });

  it('fails closed on an expired receipt or a failed durable write', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const claim = f.authority.claim;
    f.authority.claim = async text => ({ ...(await claim(text))!, expires: 1 });
    await expect(advance(app, await app.hold())).rejects.toThrow();
    f.authority.claim = claim;
    const epoch = await app.hold();
    f.ctx.storage.sync.mockRejectedValueOnce(new Error('disk'));
    await expect(advance(app, epoch)).rejects.toThrow();
    expect(f.container.destroy).not.toHaveBeenCalled();
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

async function starting() {
  const f = fleet();
  f.fence();
  const app = f.restart();
  await advance(app, await advance(app, await app.hold()));
  return { f, app };
}

describe('admission deadline', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('discards a 90s confirmation after readiness even when the timer has not fired', async () => {
    const { f, app } = await launch();
    const reply = deferred<void>();
    const received = deferred<void>();
    f.authority.confirm = async text => {
      received.resolve();
      await reply.promise;
      return text;
    };
    const pending = app.fetch(request());
    await received.promise;
    await new Promise(resolve => setTimeout(resolve, 0));
    f.health.pollers = 503;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000);
    reply.resolve();
    expect((await pending).status).toBe(503);
    expect(f.proxy).not.toHaveBeenCalled();
    expect((await f.restart().maintenance()).mode).toBe('held');
  });

  it.each(['poller', 'authority', 'backend', 'upstream'])(
    'holds immediately on %s failure even when a peer never settles', async failure => {
      const { f, app } = failure === 'upstream' ? await launch() : await starting();
      const probe = f.probe.getMockImplementation()!;
      f.probe.mockImplementation(async (port, url) => {
        if (url.endsWith('favicon.ico')) return new Promise<Response>(() => {});
        if (failure === 'backend' && url.endsWith('/api/')) return new Response('wrong');
        return probe(port, url);
      });
      if (failure === 'poller') f.health.pollers = 503;
      if (failure === 'upstream') f.health.backend = 502;
      f.authority.confirm = async () => failure === 'authority' ? null : new Promise(() => {});
      expect((await app.fetch(request())).status).toBe(503);
      expect((await f.restart().maintenance()).mode).toBe('held');
      expect(f.proxy).not.toHaveBeenCalled();
    }, 1000,
  );

  it.each(['confirmation', 'probe', 'first identity', 'last identity', 'first lock', 'last lock'])(
    'bounds the whole request on stalled %s and ignores late completion', async stage => {
      const { f, app } = await starting();
      vi.useFakeTimers();
      const blocked = deferred<void>();
      const release = deferred<void>();
      const stall = async () => {
        blocked.resolve();
        await release.promise;
      };
      if (stage === 'first lock') void f.ctx.blockConcurrencyWhile(stall);
      if (stage === 'confirmation') f.authority.confirm = async text => { await stall(); return text; };
      if (stage === 'probe') {
        const probe = f.probe.getMockImplementation()!;
        f.probe.mockImplementationOnce(async (...args) => { await stall(); return probe(...args); });
      }
      const inspect = f.container.inspect;
      let calls = 0;
      f.container.inspect = async () => {
        calls++;
        if (stage === 'last lock' && calls === 2) void f.ctx.blockConcurrencyWhile(stall);
        if (stage === 'first identity' && calls === 1 || stage === 'last identity' && calls === 2) {
          await stall();
        }
        return inspect();
      };
      const pending = app.fetch(request());
      await blocked.promise;
      await vi.advanceTimersByTimeAsync(5000);
      expect((await pending).status).toBe(503);
      release.resolve();
      await vi.advanceTimersByTimeAsync(1);
      expect((await f.restart().maintenance()).mode).toBe(stage === 'confirmation' ? 'held' : 'starting');
      expect(f.proxy).not.toHaveBeenCalled();
      if (stage === 'probe') expect((await app.fetch(request())).status).toBe(200);
    },
  );

  it('holds on a never-settling serving probe', async () => {
    const { f, app } = await launch();
    vi.useFakeTimers();
    const blocked = deferred<void>();
    f.probe.mockImplementationOnce(() => {
      blocked.resolve();
      return new Promise<Response>(() => {});
    });
    const pending = app.fetch(request());
    await blocked.promise;
    await vi.advanceTimersByTimeAsync(5000);
    expect((await pending).status).toBe(503);
    expect((await f.restart().maintenance()).mode).toBe('held');
    expect(f.proxy).not.toHaveBeenCalled();
  });

  it('checks time at dispatch even when promotion consumes the remaining budget', async () => {
    const { f, app } = await starting();
    const put = f.ctx.storage.kv.put.getMockImplementation()!;
    f.ctx.storage.kv.put.mockImplementationOnce((key, value) => {
      put(key, value);
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    });
    expect((await app.fetch(request())).status).toBe(503);
    expect(f.proxy).not.toHaveBeenCalled();
    expect((await f.restart().maintenance()).mode).toBe('held');
  });

  it('does not queue an operator hold behind inspection or replace its epoch on timeout', async () => {
    const { f, app } = await launch();
    vi.useFakeTimers();
    const blocked = deferred<void>();
    const inspect = f.container.inspect;
    vi.spyOn(f.container, 'inspect').mockImplementationOnce(() => {
      blocked.resolve();
      return new Promise<Awaited<ReturnType<typeof inspect>>>(() => {});
    });
    const pending = app.fetch(request());
    await blocked.promise;
    const epoch = await app.hold();
    await vi.advanceTimersByTimeAsync(5000);
    expect((await pending).status).toBe(503);
    expect(await app.maintenance()).toMatchObject({ mode: 'held', epoch });
    expect(f.proxy).not.toHaveBeenCalled();
  });
});

describe('atomic maintenance journal', () => {
  it('never touches the container until both records are durable', async () => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    const epoch = await app.hold();
    const syncing = deferred<void>();
    const release = deferred<void>();
    f.ctx.storage.sync.mockImplementationOnce(() => {
      syncing.resolve();
      return release.promise;
    });
    const action = advance(app, epoch);
    await syncing.promise;
    expect(f.ctx.storage.kv.get('claim/' + epoch)).toMatchObject({ action: 'retire' });
    expect(f.ctx.storage.kv.get('maintenance-v1')).toMatchObject({ claimEpoch: epoch, mode: 'held' });
    expect(f.container.destroy).not.toHaveBeenCalled();
    release.resolve();
    await action;
    expect(f.container.destroy).toHaveBeenCalledOnce();
  });

  it('cannot clear a legacy split claim by rotating the unpinned epoch', async () => {
    const f = fleet();
    f.fence();
    const { epoch } = await f.restart().maintenance();
    const kv = f.ctx.storage.kv;
    kv.put('claim/' + epoch, {
      action: 'retire', pair: { candidateSha256: candidate, fallbackSha256: fallback },
      evidenceSha256: 'c'.repeat(64),
    });
    await expect(f.restart().hold()).rejects.toThrow('already spent');
    kv.put('maintenance-v1', { mode: 'held', epoch: crypto.randomUUID() });
    await expect(f.restart().hold()).rejects.toThrow('Orphan');
    expect(f.container.destroy).not.toHaveBeenCalled();
  });

  it('never classifies a managed container with missing storage as a legacy instance', async () => {
    const { f } = await starting();
    f.loseStorage();
    await expect(f.restart().maintenance()).rejects.toThrow('Missing managed boot');
    expect(f.container.destroy).toHaveBeenCalledTimes(1);
  });

  it.each(['retire', 'launch'])('rolls back both writes on an interrupted %s', async action => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    if (action === 'launch') await advance(app, await app.hold());
    const before = await app.maintenance();
    const kv = f.ctx.storage.kv;
    const put = kv.put.getMockImplementation()!;
    kv.put.mockImplementationOnce(put).mockImplementationOnce(() => { throw Error('interrupted'); });
    await expect(app.advance(before.challenge)).rejects.toThrow('interrupted');
    expect(kv.get('claim/' + before.epoch)).toBeUndefined();
    expect(await f.restart().maintenance()).toEqual(before);
    expect(f.container.destroy).toHaveBeenCalledTimes(action === 'launch' ? 1 : 0);
    expect(f.container.start).not.toHaveBeenCalled();
  });

  it.each(['retire', 'launch'])('keeps both digests pinned on a lost %s commit reply', async action => {
    const f = fleet();
    f.fence();
    const app = f.restart();
    if (action === 'launch') f.crash();
    const before = await app.maintenance();
    f.ctx.storage.sync.mockRejectedValueOnce(Error('reply lost'));
    await expect(app.advance(before.challenge)).rejects.toThrow('reply lost');
    const next = f.restart();
    const after = await next.maintenance();
    expect(after.epoch).not.toBe(before.epoch);
    expect(after.mode).toBe('held');
    if (action === 'launch') expect(after.prior?.launchEpoch).toBe(before.epoch);
    await expect(next.advance(before.challenge)).rejects.toThrow();
    const claim = f.authority.claim;
    f.authority.claim = async text => ({ ...(await claim(text))!, fallbackSha256: 'e'.repeat(64) });
    await expect(advance(f.restart(), await next.hold())).rejects.toThrow('release pair');
    expect(f.container.destroy).not.toHaveBeenCalled();
    expect(f.container.start).not.toHaveBeenCalled();
  });

  it.each(['orphan', 'spent', 'missing pair', 'changed fallback', 'missing boot', 'lost claim'])(
    'rejects partial state on restart and repeated hold (%s)', async fault => {
      const { f, app } = await starting();
      const kv = f.ctx.storage.kv;
      const { epoch, prior, pair } = await app.maintenance();
      const state = kv.get('maintenance-v1') as object;
      if (fault === 'orphan') kv.put('maintenance-v1', undefined);
      if (fault === 'spent') kv.put('claim/' + epoch, { pair });
      if (fault === 'missing pair') kv.put('maintenance-v1', { ...state, pair: undefined });
      if (fault === 'changed fallback') {
        kv.put('maintenance-v1', { ...state, pair: { ...pair, fallbackSha256: 'e'.repeat(64) } });
      }
      if (fault === 'missing boot') kv.put('maintenance-v1', { ...state, boot: undefined });
      if (fault === 'lost claim') kv.put('claim/' + prior!.launchEpoch, undefined);
      const next = f.restart();
      expect((await next.fetch(request())).status).toBe(503);
      await expect(next.hold()).rejects.toThrow();
      await expect(next.advance('stale')).rejects.toThrow();
      expect(f.proxy).not.toHaveBeenCalled();
      expect(f.container.destroy).toHaveBeenCalledTimes(1);
      expect(f.container.start).toHaveBeenCalledOnce();
    },
  );
});
