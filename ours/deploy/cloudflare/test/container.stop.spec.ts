import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));
import { AppContainer } from '../src/index';

// A stand-in for ctx.container: it runs until the test lets it exit.
const fakeContainer = () => {
  let exit: () => void = () => undefined;
  let exited = new Promise<void>((resolve) => { exit = resolve; });
  const container = {
    running: false,
    broken: false,
    images: { base: 'image-1' },
    start: vi.fn(() => {
      container.running = true;
      exited = new Promise<void>((resolve) => { exit = resolve; });
    }),
    stopped: () => { container.running = false; exit(); },
    signal: vi.fn(),
    exec: vi.fn(async () => ({ output: async () => ({ stdout: new ArrayBuffer(0), exitCode: 0 }) })),
    destroy: vi.fn(async () => container.stopped()),
    monitor: vi.fn(() => exited),
    setInactivityTimeout: vi.fn(async () => undefined),
    getTcpPort: () => ({
      fetch: async () => {
        if (!container.running || container.broken) throw new Error('no answer');
        return new Response(`served by start ${container.start.mock.calls.length}`);
      },
    }),
  };
  return container;
};

const running = async () => {
  const container = fakeContainer();
  const stored = new Map<string, unknown>();
  const open = () => new AppContainer(ctx as never, { APP: {}, A_SECRET: 'one' } as never);
  const pending: Promise<unknown>[] = [];
  const ctx = {
    container,
    storage: {
      get: async (key: string) => stored.get(key),
      put: async (key: string, value: unknown) => { stored.set(key, value); },
    },
    waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
    blockConcurrencyWhile: (run: () => Promise<unknown>) => run(),
  };
  const app = open();
  const visit = async (to = app) => (await to.fetch(new Request('https://app.example.test/'))).text();
  await app.keepAlive();
  expect(await visit()).toBe('served by start 1');
  return { app, container, visit, open };
};

// The settings hash is real async work, so wait for the signal, not a time.
const askedToStop = (container: ReturnType<typeof fakeContainer>) =>
  vi.waitFor(() => expect(container.signal.mock.calls).toEqual([[15]]));

describe('replacing the running container', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('scheduler', { wait: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) });
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('leaves the container alone while nothing changed', async () => {
    const { app, container } = await running();
    await app.keepAlive();
    expect(container.signal).not.toHaveBeenCalled();
    expect(container.start).toHaveBeenCalledTimes(1);
  });

  it('replaces it even when its logs can not be read, and asks for them once at a time', async () => {
    const { app, container } = await running();
    container.exec.mockClear();
    container.exec.mockImplementation(() => new Promise(() => undefined));
    container.images.base = 'image-2';
    const tick = app.keepAlive();
    await vi.advanceTimersByTimeAsync(5_000);
    const other = app.keepAlive();
    expect(container.signal).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    await askedToStop(container);
    expect(container.exec).toHaveBeenCalledTimes(1);
    container.stopped();
    await vi.advanceTimersByTimeAsync(5_000);
    await Promise.all([tick, other]);
    await vi.waitFor(() => expect(container.start).toHaveBeenCalledTimes(2));
  });

  it('reads the logs of an app that does not start', async () => {
    const { app, container } = await running();
    container.images.base = 'image-2';
    const tick = app.keepAlive();
    await askedToStop(container);
    container.exec.mockClear();
    container.broken = true;
    container.stopped();
    await tick;
    await vi.waitFor(() => expect(container.start).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(container.exec).toHaveBeenCalled());
    container.broken = false;
    await vi.advanceTimersByTimeAsync(5_000);
  });

  it('reads them even while a copy from the old container still waits', async () => {
    const { app, container } = await running();
    container.exec.mockImplementation(() => new Promise(() => undefined));
    container.images.base = 'image-2';
    const tick = app.keepAlive();
    await vi.advanceTimersByTimeAsync(10_000);
    await askedToStop(container);
    container.exec.mockClear();
    container.broken = true;
    container.stopped();
    await tick;
    await vi.waitFor(() => expect(container.start).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(container.exec).toHaveBeenCalledTimes(1));
    // The old copy gives up without letting a second one start beside this one.
    await vi.advanceTimersByTimeAsync(80_000);
    expect(container.exec).toHaveBeenCalledTimes(1);
    container.broken = false;
    await vi.advanceTimersByTimeAsync(5_000);
  });

  it('asks it to stop, serves visitors from it until it has, then starts the new one', async () => {
    const { app, container, visit } = await running();
    container.images.base = 'image-2';
    const first = app.keepAlive();
    await askedToStop(container);
    await vi.advanceTimersByTimeAsync(60_000);
    const second = app.keepAlive();
    expect(await visit()).toBe('served by start 1');

    container.stopped();
    await Promise.all([first, second]);
    expect(container.signal).toHaveBeenCalledTimes(1);
    expect(container.destroy).not.toHaveBeenCalled();
    expect(await visit()).toBe('served by start 2');
    expect(container.start).toHaveBeenCalledTimes(2);
    expect(container.start.mock.calls[1]).toMatchObject([{ image: 'image-2' }]);
  });

  it('serves visitors from it after a deploy restarted the object, even if a request failed', async () => {
    const { container, visit, open } = await running();
    container.images.base = 'image-2';
    const app = open();
    const tick = app.keepAlive();
    await askedToStop(container);
    expect(await visit(app)).toBe('served by start 1');
    container.broken = true;
    expect(await visit(app)).toContain('Just a moment');
    container.broken = false;
    expect(await visit(app)).toBe('served by start 1');

    container.stopped();
    await tick;
    expect(await visit(app)).toBe('served by start 2');
  });

  it('ends it after four minutes if it never stops', async () => {
    const { app, container, visit } = await running();
    container.images.base = 'image-2';
    const tick = app.keepAlive();
    await askedToStop(container);
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000 + 30_000);
    expect(container.destroy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
    await tick;
    expect(container.destroy).toHaveBeenCalledTimes(1);
    expect(await visit()).toBe('served by start 2');
  });

  it('does not start a second container for a visitor who arrives as the old one exits', async () => {
    const { app, container, visit } = await running();
    container.images.base = 'image-2';
    const tick = app.keepAlive();
    await askedToStop(container);
    container.running = false;
    expect(await visit()).toContain('Just a moment');
    expect(container.start).toHaveBeenCalledTimes(1);
    container.stopped();
    await tick;
    expect(await visit()).toBe('served by start 2');
    expect(container.start).toHaveBeenCalledTimes(2);
  });

  it('stops for good once another instance has taken over, even for a late visitor', async () => {
    const { app, container, visit, open } = await running();
    const retiring = app.retire();
    await askedToStop(container);
    expect(await visit()).toBe('served by start 1');
    container.stopped();
    await retiring;
    expect(await visit()).toContain('trouble starting');
    // The same after the Durable Object has restarted.
    expect(await visit(open())).toContain('trouble starting');
    expect(container.start).toHaveBeenCalledTimes(1);
  });

  it('does not start for a visitor who was already waiting when another instance took over', async () => {
    const { container, visit, open } = await running();
    container.stopped();
    const app = open();
    const visiting = visit(app);
    await app.retire();
    expect(await visiting).toContain('trouble starting');
    expect(container.start).toHaveBeenCalledTimes(1);
  });
});

describe('start.sh', () => {
  const root = new URL('../../../../', import.meta.url);
  const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

  it('still recognises the orchestrator, and only it, by its start command', () => {
    const pattern = /grep -q '([^']+)'/.exec(read('ours/deploy/cloudflare/start.sh'))![1];
    const start = JSON.parse(read('apps/orchestrator/package.json')).scripts.start as string;
    const command = start.split(' -- ')[1];
    const seen = execFileSync('grep', [pattern], {
      input: [command, `sh -c ${start}`, `node /app/node_modules/.bin/${start}`].join('\n'),
    });
    expect(seen.toString().trim()).toBe(command);
  });
});
