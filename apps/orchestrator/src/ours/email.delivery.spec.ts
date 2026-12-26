// OURS (2026-12-24): an email that can't be sent is kept by the scheduler. The
// real sendEmailSync, with the provider and the activity's clock played here.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { info } = vi.hoisted(() => ({ info: { attempt: 1, scheduledTimestampMs: 0 } }));
vi.mock('@temporalio/activity', async (original) => ({
  ...await original<typeof import('@temporalio/activity')>(), Context: { current: () => ({ info }) },
}));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));

import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { EmailActivity } from '../activities/email.activity';

const HOUR = 60 * 60 * 1000;
const provider = vi.fn();
const away = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ESOCKET', syscall: 'connect' });
const send = (to = 'jo@bakery.test') => {
  const emails = new EmailService({} as never);
  emails.emailService = { name: 'test', validateEnvKeys: [], sendEmail: provider };
  return new EmailActivity(emails, null!, null!).sendEmail(to, 'Your post didn’t go out', '<p>Hi</p>');
};

beforeEach(() => {
  provider.mockReset();
  Object.assign(info, { attempt: 1, scheduledTimestampMs: Date.now() });
  vi.stubEnv('EMAIL_FROM_ADDRESS', 'hello@example.test');
  vi.stubEnv('EMAIL_FROM_NAME', 'Example');
  for (const name of ['log', 'error'] as const) vi.spyOn(console, name).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('is sent once when the provider takes it', async () => {
  provider.mockResolvedValue({});
  expect(await send()).toBe(true);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('is tried again later while email is down, first after a minute and then up to every 15', async () => {
  provider.mockRejectedValue(away);
  await expect(send()).rejects.toMatchObject({ type: 'email_not_sent', nonRetryable: false, nextRetryDelay: '1 minutes' });
  expect(provider).toHaveBeenCalledTimes(3);
  Object.assign(info, { attempt: 40, scheduledTimestampMs: Date.now() - 9 * HOUR });
  await expect(send()).rejects.toMatchObject({ nextRetryDelay: '15 minutes' });
  provider.mockResolvedValue({});
  expect(await send()).toBe(true);
});

it('is given up after a day, or without keeping it when it is refused for good or may have arrived', async () => {
  provider.mockRejectedValue(away);
  info.scheduledTimestampMs = Date.now() - 25 * HOUR;
  expect(await send()).toBeUndefined();
  info.scheduledTimestampMs = Date.now();
  provider.mockRejectedValue(Object.assign(new Error('no such user'), { responseCode: 550 }));
  expect(await send()).toBeUndefined();
  provider.mockRejectedValue(Object.assign(new Error('Connection closed unexpectedly'), { code: 'ECONNECTION' }));
  expect(await send()).toBeUndefined();
  // the first try may have arrived, whatever the later ones say
  provider.mockReset().mockRejectedValue(away)
    .mockRejectedValueOnce(Object.assign(new Error('Connection closed unexpectedly'), { code: 'ECONNECTION' }));
  expect(await send()).toBeUndefined();
  expect(provider).toHaveBeenCalledTimes(3);
  // an address never reaches our own line
  expect(vi.mocked(console.error).mock.calls.flat().join()).not.toContain('@');
});

it('is not kept when there is nobody to send it to or from', async () => {
  expect(await send('nobody')).toBeUndefined();
  vi.stubEnv('EMAIL_FROM_ADDRESS', '');
  expect(await send()).toBeUndefined();
  expect(provider).not.toHaveBeenCalled();
});
