// OURS (2026-12-21): is the app working, for the operator's alerts
// (ours/deploy/cloudflare/src/alerts.ts asks every minute).
import { Injectable } from '@nestjs/common';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { HealthRepository } from '@gitroom/nestjs-libraries/ours/health/health.repository';

const TIMEOUT = 8000;

// Undefined when it fails or takes too long. Redis, for one, waits for ever.
const answered = async <T>(check: Promise<T>): Promise<T | undefined> => {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      check,
      new Promise<undefined>((resolve) => {
        timeout = setTimeout(() => resolve(undefined), TIMEOUT);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
};

@Injectable()
export class HealthService {
  constructor(private _healthRepository: HealthRepository) {}

  async check(since: Date) {
    const [posts, redis, worker] = await Promise.all([
      answered(this.posts(since)),
      answered(this.redis()),
      answered(this.worker()),
    ]);
    return {
      problems: [
        ...(posts ? [] : ['database']),
        ...(redis ? [] : ['redis']),
        ...(worker ? [] : ['worker']),
        ...(posts?.overdue ? ['overdue'] : []),
      ],
      overdue: posts?.overdue || 0,
      failed: posts?.failed || {},
    };
  }

  private async posts(since: Date) {
    const [overdue, channels] = await Promise.all([
      this._healthRepository.overdue(),
      this._healthRepository.failedSince(since),
    ]);
    const platforms = channels.length
      ? await this._healthRepository.platforms(channels.map(({ integrationId }) => integrationId))
      : [];
    const failed: Record<string, number> = {};
    for (const { integrationId, _count } of channels) {
      const platform = platforms.find(({ id }) => id === integrationId)?.providerIdentifier || 'unknown';
      failed[platform] = (failed[platform] || 0) + _count;
    }
    return { overdue, failed };
  }

  private async redis() {
    return ioRedis.ping();
  }

  // Upstream's own check in the orchestrator: it runs, and reaches Temporal.
  private async worker() {
    const port = process.env.ORCHESTRATOR_PORT || 3002;
    const response = await fetch(`http://localhost:${port}/health/status`, {
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return response.ok;
  }
}
