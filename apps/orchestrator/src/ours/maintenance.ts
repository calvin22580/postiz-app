// OURS (2026-12-16): one-way drain of all hosted pollers, including main,
// eager activities and email queues. No provider or workflow changes.
import { statSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Request, Response } from 'express';
import type { INestApplication } from '@nestjs/common';
import { TemporalWorkerManagerService } from 'nestjs-temporal-core';

// The orchestrator port is internal. nginx only proxies frontend and backend.
type Probe = () => 202 | 204 | 503;

export function prepareHostedWorkers(app: INestApplication) {
  const boot = process.env.OURS_MANAGED_BOOT;
  if (!boot) return async () => {};
  let probe: Probe = () => 202;
  app.use('/kanosena-ready', (_req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store').set('X-Managed-Boot', boot).status(probe()).end();
  });
  return async () => {
    probe = await runOnce(app.get(TemporalWorkerManagerService), '/run');
  };
}

export async function runOnce(
  manager: Pick<TemporalWorkerManagerService, 'getAllWorkers' | 'getWorker' | 'startWorkerByTaskQueue'>,
  dir: string,
): Promise<Probe> {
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
  let failed = false;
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
  if (requested()) {
    stopped();
    return () => 503;
  }

  // nestjs-temporal-core starts run() in the background. Its start promise
  // and isRunning flag never establish that either SDK poll loop is active.
  const seenActivities = new Set<string>();
  let seenWorkflow = false;
  const probe: Probe = () => {
    if (requested()) return 503;
    for (const [i, worker] of workers.entries()) {
      const status = worker.getStatus();
      const queue = queues[i];
      if (status.runState !== 'RUNNING' || status.activityPollerState !== 'POLLING' ||
          (queue === 'main' && status.workflowPollerState !== 'POLLING')) {
        failed = true;
        holding = true;
        return 503;
      }
      // POLLING is also the initial SDK value, before the first poll.
      if (status.hasOutstandingActivityPoll) seenActivities.add(queue);
      if (queue === 'main' && status.hasOutstandingWorkflowPoll) seenWorkflow = true;
    }
    return seenWorkflow && seenActivities.size === workers.length ? 204 : 202;
  };

  try {
    await Promise.all(queues.map(queue => manager.startWorkerByTaskQueue(queue)));
  } catch {
    // Keep any successfully started workers alive to drain outstanding work.
    failed = true;
    holding = true;
    console.error('Hosted worker start failed');
  }
  const timer = setInterval(() => {
    if (probe() !== 503) return;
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
      if (!failed) stopped();
    }
  }, 1000);
  return probe;
}
