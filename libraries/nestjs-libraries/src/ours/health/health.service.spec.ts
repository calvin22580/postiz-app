import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ping = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: { ping } }));
import { HealthService } from './health.service';

const since = new Date('2026-12-21T09:00:00Z');
const setup = (overdue: () => Promise<number>, channels: [string | null, number][] = []) =>
  new HealthService({
    overdue,
    failedSince: async () =>
      channels.map(([, _count], index) => ({ integrationId: `${index}`, _count })),
    platforms: async (ids: string[]) =>
      channels.flatMap(([providerIdentifier], index) =>
        providerIdentifier && ids.includes(`${index}`) ? [{ id: `${index}`, providerIdentifier }] : []),
  } as never);

describe('health for the operator', () => {
  beforeEach(() => {
    ping.mockResolvedValue('PONG');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('has no problems when everything answers', async () => {
    expect(await setup(async () => 0).check(since)).toEqual({ problems: [], overdue: 0, failed: {} });
  });

  it('counts late posts, and failed ones by platform', async () => {
    expect(await setup(async () => 2, [['facebook', 1200], ['x', 1], ['facebook', 1], [null, 1]]).check(since))
      .toEqual({ problems: ['overdue'], overdue: 2, failed: { facebook: 1201, x: 1, unknown: 1 } });
  });

  it('names each part that fails, or never answers', async () => {
    vi.useFakeTimers();
    ping.mockReturnValue(new Promise(() => undefined));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const checking = setup(async () => { throw new Error('no database'); }).check(since);
    await vi.advanceTimersByTimeAsync(8000);
    expect((await checking).problems).toEqual(['database', 'redis', 'worker']);
  });
});
