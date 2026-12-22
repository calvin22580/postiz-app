import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrainService } from './drain.service';

const setup = (states: Record<string, string>) => {
  const manager = {
    getAllWorkers: () => ({ workers: new Map(Object.keys(states).map((queue) => [queue, {}])) }),
    getWorker: (queue: string) => ({ getState: () => states[queue] }),
    stopWorkerByTaskQueue: vi.fn(async (queue: string) => {
      if (states[queue] === 'RUNNING') states[queue] = 'DRAINING';
    }),
  };
  let stopped = false;
  const service = new DrainService({ worker: manager } as never);
  const stopping = service.onModuleDestroy().then(() => { stopped = true; });
  return { manager, stopping, stopped: () => stopped };
};

describe('stopping the orchestrator', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('stops every queue and waits for the one still publishing', async () => {
    const states: Record<string, string> = { main: 'RUNNING', facebook: 'RUNNING', x: 'STOPPED' };
    const { manager, stopping, stopped } = setup(states);
    states.main = 'STOPPED';
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.stopWorkerByTaskQueue.mock.calls.flat()).toEqual(['main', 'facebook', 'x']);
    expect(stopped()).toBe(false);

    states.facebook = 'STOPPED';
    await vi.advanceTimersByTimeAsync(250);
    await stopping;
    expect(stopped()).toBe(true);
  });

  it('gives up after three minutes', async () => {
    const { stopping, stopped } = setup({ facebook: 'RUNNING' });
    await vi.advanceTimersByTimeAsync(179_000);
    expect(stopped()).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    await stopping;
    expect(stopped()).toBe(true);
  });
});
