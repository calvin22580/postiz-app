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
    images: { base: 'image-1' },
    start: vi.fn(() => {
      container.running = true;
      exited = new Promise<void>((resolve) => { exit = resolve; });
    }),
    stopped: () => { container.running = false; exit(); },
    signal: vi.fn(),
    destroy: vi.fn(async () => container.stopped()),
    monitor: vi.fn(() => exited),
    setInactivityTimeout: vi.fn(async () => undefined),
    getTcpPort: () => ({
      fetch: async () => {
        if (!container.running) throw new Error('not running');
        return new Response(`served by start ${container.start.mock.calls.length}`);
      },
    }),
  };
  return container;
};

const running = async () => {
  const container = fakeContainer();
  const stored = new Map<string, unknown>();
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
  const app = new AppContainer(ctx as never, { APP: {}, A_SECRET: 'one' } as never);
  const visit = async () => (await app.fetch(new Request('https://app.example.test/'))).text();
  await app.keepAlive();
  expect(await visit()).toBe('served by start 1');
  return { app, container, visit };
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
});
