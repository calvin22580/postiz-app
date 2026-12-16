// OURS (2026-12-16): fake pollers and providers, real single-use filesystem latch.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getTemporalModule } from '@gitroom/nestjs-libraries/temporal/temporal.module';
import type { WorkerDefinition } from 'nestjs-temporal-core';
import { managedWorker } from '@gitroom/nestjs-libraries/ours/maintenance/workers';
import { prepareHostedWorkers, runOnce } from './maintenance';

vi.mock('nestjs-temporal-core', () => ({
  TemporalWorkerManagerService: class {},
  TemporalModule: { register: (options: unknown) => options },
}));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({
  socialIntegrationList: [{ identifier: 'instagram' }, { identifier: 'instagram-standalone' }],
}));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(tmpdir() + '/hold-');
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(dir, { force: true, recursive: true });
});

function pollers() {
  const workers = new Map(['main', 'instagram', 'email'].map(queue => {
    let state = 'INITIALIZED';
    let pending = 0;
    const status = {
      activityPollerState: 'POLLING', hasOutstandingActivityPoll: true,
      workflowPollerState: queue === 'main' ? 'POLLING' : 'SHUTDOWN',
      hasOutstandingWorkflowPoll: queue === 'main',
    };
    return [queue, {
      status,
      getStatus: () => ({ ...status, runState: state }),
      getState: () => state,
      start() { state = 'RUNNING'; },
      fail() { state = 'FAILED'; },
      shutdown() { state = pending ? 'DRAINING' : 'STOPPED'; },
      async dispatch(task: () => Promise<void>) {
        if (state !== 'RUNNING') return;
        pending++;
        await task();
        if (!--pending && this.getState() === 'DRAINING') state = 'STOPPED';
      },
    }] as const;
  }));
  const manager = {
    getAllWorkers: () => ({ workers }),
    getWorker: (queue: string) => workers.get(queue),
    startWorkerByTaskQueue: vi.fn(async (queue: string) => workers.get(queue)!.start()),
  };
  return { manager: manager as unknown as Parameters<typeof runOnce>[0], workers };
}

it('applies one-shot settings to the full Temporal registration, including both email queues', () => {
  vi.stubEnv('OURS_MANAGED_BOOT', 'managed');
  const { workers } = getTemporalModule(true, 'workflows', []) as unknown as { workers: WorkerDefinition[] };
  expect(workers.map(w => w.taskQueue)).toEqual(['main', 'instagram', 'email', 'email-bulk']);
  for (const worker of workers) expect(worker).toMatchObject({ autoStart: false, autoRestart: false });
  expect(workers[3].workerOptions?.maxTaskQueueActivitiesPerSecond).toBe(2);
});

it('keeps self-host options and switches off both hosted restart paths for every queue', () => {
  for (const queue of ['main', 'instagram', 'email']) {
    const worker = {
      taskQueue: queue, autoStart: true, workerOptions: { maxConcurrentActivityTaskExecutions: 2 },
    };
    vi.stubEnv('OURS_MANAGED_BOOT', '');
    expect(managedWorker(worker)).toBe(worker);
    vi.stubEnv('OURS_MANAGED_BOOT', 'managed');
    expect(managedWorker(worker)).toMatchObject({
      autoStart: false, autoRestart: false,
      workerOptions: { shutdownGraceTime: '24h', maxConcurrentActivityTaskExecutions: 2 },
    });
  }
});

it('stops every queue and waits for an outstanding effect without admitting later tasks', async () => {
  const { manager, workers } = pollers();
  await runOnce(manager, dir);
  const send = vi.fn();
  let finish!: () => void;
  const call = workers.get('instagram')!.dispatch(async () => {
    send();
    await new Promise<void>(r => { finish = r; });
  });
  writeFileSync(dir + '/kanosena-hold', '');
  vi.advanceTimersByTime(5000);
  expect(existsSync(dir + '/kanosena-stopped')).toBe(false);
  for (const queue of ['main', 'main', 'instagram', 'email']) {
    await workers.get(queue)!.dispatch(send); // sweep, repeat, provider retry, email
  }
  finish();
  await call;
  vi.advanceTimersByTime(1000);
  expect(existsSync(dir + '/kanosena-stopped')).toBe(true);
  expect(send).toHaveBeenCalledOnce();
  const restart = pollers();
  await expect(runOnce(restart.manager, dir)).rejects.toThrow('EEXIST');
  expect(restart.manager.startWorkerByTaskQueue).not.toHaveBeenCalled();
});

it('refuses a second worker even after a process crash and never equates failure to stopped', async () => {
  const { manager, workers } = pollers();
  await runOnce(manager, dir);
  workers.get('instagram')!.fail();
  writeFileSync(dir + '/kanosena-hold', '');
  vi.advanceTimersByTime(10_000);
  expect(existsSync(dir + '/kanosena-stopped')).toBe(false);
  await expect(runOnce(pollers().manager, dir)).rejects.toThrow('EEXIST');
});

it('honours a hold delivered during startup without polling', async () => {
  const { manager } = pollers();
  writeFileSync(dir + '/kanosena-hold', '');
  await runOnce(manager, dir);
  expect(manager.startWorkerByTaskQueue).not.toHaveBeenCalled();
  expect(existsSync(dir + '/kanosena-stopped')).toBe(true);
});

it('keeps the internal probe off self-hosts and marks a hosted boot pending before startup', async () => {
  const app = { use: vi.fn(), get: vi.fn() };
  vi.stubEnv('OURS_MANAGED_BOOT', '');
  await prepareHostedWorkers(app as never)();
  expect(app.use).not.toHaveBeenCalled();
  vi.stubEnv('OURS_MANAGED_BOOT', 'boot-id');
  prepareHostedWorkers(app as never);
  const [path, handle] = app.use.mock.calls[0];
  expect(path).toBe('/kanosena-ready');
  const res = { set: vi.fn().mockReturnThis(), status: vi.fn().mockReturnThis(), end: vi.fn() };
  handle({}, res);
  expect(res.set).toHaveBeenCalledWith('X-Managed-Boot', 'boot-id');
  expect(res.status).toHaveBeenCalledWith(202);
  expect(app.get).not.toHaveBeenCalled();
});

it('requires a real poll on each queue and the main workflow loop, then checks live state', async () => {
  const { manager, workers } = pollers();
  const activity = workers.get('email')!.status;
  const main = workers.get('main')!.status;
  activity.hasOutstandingActivityPoll = false;
  main.hasOutstandingWorkflowPoll = false;
  const check = await runOnce(manager, dir);
  expect(check()).toBe(202);
  activity.hasOutstandingActivityPoll = true;
  expect(check()).toBe(202);
  main.hasOutstandingWorkflowPoll = true;
  expect(check()).toBe(204);
  activity.hasOutstandingActivityPoll = false; // between polls
  expect(check()).toBe(204);
  main.workflowPollerState = 'FAILED';
  expect(check()).toBe(503);
  main.workflowPollerState = 'POLLING';
  expect(check()).toBe(503);
  vi.advanceTimersByTime(1000);
  expect(workers.get('email')!.getState()).toBe('STOPPED');
  expect(existsSync(dir + '/kanosena-stopped')).toBe(false);
});

it('drains the other queues on a background run failure without a false stop acknowledgement', async () => {
  const { manager, workers } = pollers();
  const check = await runOnce(manager, dir);
  workers.get('instagram')!.fail();
  vi.advanceTimersByTime(2000);
  expect(check()).toBe(503);
  expect(workers.get('main')!.getState()).toBe('STOPPED');
  expect(existsSync(dir + '/kanosena-stopped')).toBe(false);
});

it('retains hold monitoring for a partially rejected startup', async () => {
  const { manager, workers } = pollers();
  vi.mocked(manager.startWorkerByTaskQueue).mockRejectedValueOnce(Error('startup'));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const check = await runOnce(manager, dir);
    expect(check()).toBe(503);
    vi.advanceTimersByTime(1000);
    expect(workers.get('email')!.getState()).toBe('STOPPED');
    expect(existsSync(dir + '/kanosena-stopped')).toBe(false);
  } finally {
    log.mockRestore();
  }
});
