// OURS (2026-12-23): the posting times a new channel starts with, through
// upstream's own repository. The browser sends how many minutes it is ahead of
// UTC: 0 in a UK winter, which used to be read as "not known".
import { expect, it, vi } from 'vitest';
import { IntegrationRepository } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';

vi.mock('@gitroom/nestjs-libraries/ours/plans/standard.write', () => ({
  standardConnection: (_model: unknown, _org: string, _channel: unknown, write: (client: unknown) => unknown) => write(null),
}));
vi.mock('@gitroom/nestjs-libraries/ours/publishing/facebook.connection', () => ({
  connectionWrite: (_model: unknown, _org: string, _provider: string, _client: unknown, write: (tx: unknown) => unknown) => write(null),
}));

it.each([
  ['a UK winter', 0, [560, 850, 1140]],
  ['a UK summer', 60, [500, 790, 1080]],
  ['a browser that sent none', NaN, undefined],
])('in %s', async (_name, ahead, times) => {
  const upsert = vi.fn(async ({ create }) => create);
  const integrations = new IntegrationRepository(
    { model: { integration: { findUnique: async (): Promise<null> => null, upsert } } } as never,
    null, null, null, null, null,
    { encrypt: async (value: string) => value, decryptFields: async (row: unknown) => row } as never
  );
  await integrations.createOrUpdateIntegration(
    undefined, false, 'org', 'Shop', undefined, 'social', '1', 'facebook', 'token', '', 60, 'shop', false, undefined, ahead
  );
  const { postingTimes } = upsert.mock.calls[0][0].create;
  expect(postingTimes && JSON.parse(postingTimes).map((slot: { time: number }) => slot.time)).toEqual(times);
});
