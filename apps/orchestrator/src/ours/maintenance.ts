// OURS (2026-12-16): one-way drain of all hosted pollers, including main,
// eager activities and email queues. No provider or workflow changes.
import { statSync, mkdirSync, writeFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { TemporalWorkerManagerService } from 'nestjs-temporal-core';

export async function manageHostedWorkers(app: INestApplication) {
  if (!process.env.OURS_MANAGED_BOOT) return;
  const manager = app.get(TemporalWorkerManagerService);
  await runOnce(manager, '/run');
}

export async function runOnce(
  manager: Pick<TemporalWorkerManagerService, 'getAllWorkers' | 'getWorker' | 'startWorkerByTaskQueue'>,
  dir: string,
) {
  // Exclusive even across process restarts within this container. No stale
  // lease expiry. Only the Durable Object may launch another container.
  mkdirSync(dir + '/kanosena-pollers');
  const queues = [...manager.getAllWorkers().workers.keys()];
  if (!queues.includes('main')) throw new Error('Combined worker requires main');
  const workers = queues.map(queue => {
    const worker = manager.getWorker(queue);
    if (worker?.getState() !== 'INITIALIZED') throw new Error('Unexpected worker state');
    return worker;
  });

  let holding = false;
  const requested = () => {
    if (!holding) {
      try {
        holding = !!statSync(dir + '/kanosena-hold', { throwIfNoEntry: false });
      } catch {
        holding = true;
      }
    }
    return holding;
  };
  const stopped = () => writeFileSync(dir + '/kanosena-stopped', '', { flag: 'wx' });
  if (requested()) return stopped();
  await Promise.all(queues.map(queue => manager.startWorkerByTaskQueue(queue)));

  const timer = setInterval(() => {
    if (!requested()) return;
    for (const worker of workers) {
      if (worker.getState() === 'RUNNING') {
        try {
          worker.shutdown();
        } catch {
          // Keep the process and other in-flight activities alive. Retry
          // the shutdown request if the SDK still reports RUNNING.
          console.error('Worker shutdown not confirmed');
        }
      }
    }
    // The Nest manager marks a worker idle as soon as it *requests*
    // shutdown. Only the SDK's STOPPED state finishes this local check.
    if (workers.every(worker => worker.getState() === 'STOPPED')) {
      clearInterval(timer);
      stopped();
    }
  }, 1000);
}
