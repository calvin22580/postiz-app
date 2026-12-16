// OURS (2026-12-16): offline rehearsal. No Temporal or Cloudflare connection.
import { describe, expect, it, vi } from 'vitest';
import { AppContainer } from './src/index';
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
  const storage = new Map<string, unknown>([['fingerprint', 'legacy']]);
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
    getTcpPort: () => ({ fetch: proxy }),
  };
  const ctx = {
    container,
    storage: {
      get: async (k: string) => structuredClone(storage.get(k)),
      put: async (k: string, v: unknown) => { storage.set(k, structuredClone(v)); },
      sync: vi.fn(async () => {}),
    },
    blockConcurrencyWhile<T>(fn: () => Promise<T>) {
      const next = serial.then(fn);
      serial = next.then(() => {}, () => {});
      return next;
    },
  };
  const env = { SETTLEMENT: undefined as SettlementAuthority | undefined };
  const restart = () => new AppContainer(ctx as never, env as never);
  return {
    ctx, container, proxy, publish, provider, restart, env, authority,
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
