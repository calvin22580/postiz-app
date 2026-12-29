// @vitest-environment jsdom
// OURS: error reporting is fetched only when it is set up.
import { beforeEach, expect, it, vi } from 'vitest';

const start = vi.fn();
vi.mock('../../../../../libraries/react-shared-libraries/src/sentry/initialize.sentry.client', () => ({
  initializeSentryClient: start,
  setSentryUser: vi.fn(),
}));

beforeEach(() => {
  vi.resetModules();
  start.mockReset();
});

const client = () => import('@gitroom/frontend/ours/speed/sentry.client');

it('has started once upstream’s Sentry has', async () => {
  const { initializeSentryClient, sentryStarted } = await client();
  initializeSentryClient('test', 'https://key@sentry.example.test/1');
  await expect(sentryStarted()).resolves.toBeUndefined();
  expect(start).toHaveBeenCalledWith('test', 'https://key@sentry.example.test/1');
});

it('is fetched again after a lost connection', async () => {
  let tries = 0;
  vi.doMock('@gitroom/frontend/ours/speed/try.again', async (original) => {
    const { tryAgain } = await original<typeof import('@gitroom/frontend/ours/speed/try.again')>();
    return {
      tryAgain: (load: () => Promise<unknown>) =>
        tryAgain(() => (++tries === 1 ? Promise.reject(new Error('lost')) : load()), [0, 0]),
    };
  });
  const { initializeSentryClient, sentryStarted } = await client();
  initializeSentryClient('test', 'https://key@sentry.example.test/1');
  await expect(sentryStarted()).resolves.toBeUndefined();
  expect(tries).toBe(2);
  expect(start).toHaveBeenCalledTimes(1);
  vi.doUnmock('@gitroom/frontend/ours/speed/try.again');
});

it('has not started without an address, or when starting failed', async () => {
  const { initializeSentryClient, sentryStarted } = await client();
  initializeSentryClient('test', '');
  await expect(sentryStarted()).rejects.toThrow('has not started');

  start.mockImplementation(() => {
    throw new Error('no');
  });
  initializeSentryClient('test', 'https://key@sentry.example.test/1');
  await expect(sentryStarted()).rejects.toThrow('no');
  await expect(sentryStarted()).rejects.toThrow('has not started');
});
