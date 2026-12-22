// OURS (2026-12-21): let posts that are being published finish before the
// orchestrator stops. nestjs-temporal-core tells its workers to stop but does
// not wait for them, so a deploy or restart cut a publish off part-way and its
// result was lost: the owner was told we couldn't confirm the post, or saw it
// as still queued until a retry. Nest stops the root module's providers first,
// so the database is still connected while this waits.
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';

// A little less than start.sh waits, which is less than the Worker waits.
const DRAIN_LIMIT = 3 * 60 * 1000;

@Injectable()
export class DrainService implements OnModuleDestroy {
  private _logger = new Logger(DrainService.name);
  constructor(private _temporalService: TemporalService) {}

  async onModuleDestroy() {
    const manager = this._temporalService.worker;
    const queues = [...manager.getAllWorkers().workers.keys()];
    const workers = queues.map((queue) => manager.getWorker(queue));
    // No new work is picked up from here on. Temporal keeps it for the next start.
    await Promise.all(
      queues.map((queue) => manager.stopWorkerByTaskQueue(queue))
    );

    const busy = () =>
      workers.filter((worker) =>
        ['STOPPING', 'DRAINING', 'DRAINED'].includes(worker?.getState() || '')
      ).length;
    const deadline = Date.now() + DRAIN_LIMIT;
    while (busy() && Date.now() < deadline) {
      await timer(250);
    }

    if (busy()) {
      this._logger.warn(`Stopping with ${busy()} queues still working`);
      return;
    }
    this._logger.log('All queues finished their work');
  }
}
