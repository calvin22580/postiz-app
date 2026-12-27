// OURS (2026-12-23): sendEmailSync says whether the provider took the email, which
// a payment reminder waits for (plans/autumn/notices.ts, deliver).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';

vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn().mockResolvedValue(undefined) }));

const setup = () => {
  const service = new EmailService({} as never);
  const send = vi.fn().mockResolvedValue({});
  service.emailService = { name: 'test', validateEnvKeys: [], sendEmail: send };
  return { service, send };
};
beforeEach(() => {
  vi.stubEnv('EMAIL_FROM_ADDRESS', 'hello@example.test');
  vi.stubEnv('EMAIL_FROM_NAME', 'Example');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const send = (service: EmailService, to = 'jo@bakery.test') => service.sendEmailSync(to, 'Hello', '<p>Hi</p>', undefined, true);

it('is true once the provider has accepted the email, on a later try too', async () => {
  const { service, send: provider } = setup();
  expect(await send(service)).toBe(true);
  provider.mockRejectedValueOnce(new Error('busy'));
  expect(await send(service)).toBe(true);
  expect(provider).toHaveBeenCalledTimes(3);
});

it('isn’t true when it was refused three times or couldn’t be tried', async () => {
  const { service, send: provider } = setup();
  provider.mockRejectedValue(new Error('refused'));
  expect(await send(service)).toBeUndefined();
  expect(provider).toHaveBeenCalledTimes(3);
  provider.mockClear();
  expect(await send(service, 'nobody')).toBeUndefined();
  vi.stubEnv('EMAIL_FROM_ADDRESS', '');
  expect(await send(service)).toBeUndefined();
  expect(provider).not.toHaveBeenCalled();
});
