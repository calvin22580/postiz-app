// OURS (2026-12-16): every queue in the hosted combined image is one-shot.
import type { WorkerDefinition } from 'nestjs-temporal-core';

export function managedWorker(worker: WorkerDefinition): WorkerDefinition {
  if (!process.env.OURS_MANAGED_BOOT) return worker;
  return {
    ...worker,
    autoStart: false,
    autoRestart: false,
    workerOptions: {
      ...worker.workerOptions,
      // The SDK default is immediate activity cancellation. No force timer.
      // Exceeding the grace period still requires external reconciliation.
      shutdownGraceTime: '24h',
    },
  };
}
