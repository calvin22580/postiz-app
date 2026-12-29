import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));

const instance = (name: string, state: { running: boolean; ready: boolean }) => ({
  state,
  fetch: vi.fn(async () => new Response(name)),
  isRunning: vi.fn(async () => state.running),
  isReady: vi.fn(async () => state.ready),
  keepAlive: vi.fn(async () => state.ready),
  checkHealth: vi.fn(async () => undefined),
  retire: vi.fn(async () => { state.running = false; }),
});

const setup = async (running: boolean) => {
  // A fresh copy of the Worker, as a new isolate has.
  vi.resetModules();
  const { default: worker } = await import('../src/index');
  const old = instance('old', { running, ready: running });
  const current = instance('current', { running: true, ready: false });
  const names: string[] = [];
  const env = {
    APP: {
      getByName: (name: string) => { names.push(name); return old; },
      jurisdiction: (where: string) => ({
        getByName: (name: string) => { names.push(`${where}:${name}`); return current; },
      }),
    },
  } as never;
  const visit = async () => {
    const ctx = { waitUntil: () => undefined } as never;
    return (await worker.fetch(new Request('https://app.example.test/launches') as never, env, ctx)).text();
  };
  const tick = async () => {
    const pending: Promise<unknown>[] = [];
    await worker.scheduled({} as never, env, { waitUntil: (p: Promise<unknown>) => pending.push(p) } as never);
    await Promise.all(pending);
  };
  return { old, current, names, visit, tick };
};

describe('moving the app to the EU', () => {
  beforeEach(() => { vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => undefined } }); });

  it('starts the new instance in the EU and keeps the old one serving until it is ready', async () => {
    const { old, current, names, visit, tick } = await setup(true);
    await tick();
    expect(current.keepAlive).toHaveBeenCalledTimes(1);
    expect(names).toEqual(expect.arrayContaining(['app-2', 'eu:app-3']));
    expect(await visit()).toBe('old');
    expect(old.retire).not.toHaveBeenCalled();

    current.state.ready = true;
    expect(await visit()).toBe('current');
    await tick();
    expect(old.retire).toHaveBeenCalledTimes(1);
    await tick();
    expect(old.retire).toHaveBeenCalledTimes(1);
  });

  it('never goes back to the old instance once it has stopped', async () => {
    const { visit, old } = await setup(false);
    expect(await visit()).toBe('current');
    expect(old.fetch).not.toHaveBeenCalled();
  });

  it('works while the old instance still runs the code from before the deploy', async () => {
    const { old, current, visit, tick } = await setup(true);
    old.isRunning.mockRejectedValue(new TypeError('The RPC receiver does not implement the method "isRunning".'));
    await tick();
    expect(current.keepAlive).toHaveBeenCalledTimes(1);
    expect(await visit()).toBe('old');

    // Stopping it has to wait too, without failing the cron run.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    current.state.ready = true;
    old.retire.mockRejectedValueOnce(new TypeError('The RPC receiver does not implement the method "retire".'));
    await tick();
    expect(warn).toHaveBeenCalledTimes(1);
    await tick();
    expect(old.retire).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('keeps the old instance, and still checks for alerts, while the new one fails', async () => {
    const { old, current, visit, tick } = await setup(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    current.keepAlive.mockRejectedValue(new Error('No container'));
    await tick();
    expect(old.isRunning).toHaveBeenCalled();
    expect(old.retire).not.toHaveBeenCalled();
    expect(current.checkHealth).toHaveBeenCalledTimes(1);
    expect(await visit()).toBe('old');
  });

  it('keeps the old instance when the new one stops during the health check', async () => {
    const { old, current, tick } = await setup(true);
    current.state.ready = true;
    current.checkHealth.mockImplementationOnce(async () => { current.state.ready = false; return undefined; });
    await tick();
    expect(old.retire).not.toHaveBeenCalled();
    current.state.ready = true;
    await tick();
    expect(old.retire).toHaveBeenCalledTimes(1);
  });
});

describe('database connections', () => {
  const script = readFileSync(new URL('../start.sh', import.meta.url), 'utf8');
  const fn = /with_connections\(\) \{[\s\S]*?\n\}/.exec(script)![0];
  const url = (DATABASE_URL: string) =>
    execFileSync('bash', ['-c', `${fn}\nwith_connections 8`], { env: { ...process.env, DATABASE_URL } }).toString().trim();

  it('adds the limit and the wait to the address, and leaves one already set', () => {
    expect(url('postgresql://u:p@db/app')).toBe('postgresql://u:p@db/app?connection_limit=8&pool_timeout=30');
    expect(url('postgresql://u:p@db/app?sslmode=require')).toBe('postgresql://u:p@db/app?sslmode=require&connection_limit=8&pool_timeout=30');
    for (const set of ['?connection_limit=4', '?sslmode=require&connection_limit=4']) {
      expect(url(`postgresql://u:p@db/app${set}`)).toBe(`postgresql://u:p@db/app${set}`);
    }
  });

  it('stays well inside the 25 the database takes', () => {
    const limits = [...script.matchAll(/\$\(with_connections (\d+)\)/g)].map((match) => +match[1]);
    expect(limits).toHaveLength(2);
    expect(limits[0] + limits[1]).toBeLessThanOrEqual(15);
  });
});
