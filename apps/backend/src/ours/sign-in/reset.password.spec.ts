// Upstream's password reset with our password rule: the real route metadata
// of upstream's AuthController and Nest's real pipeline over HTTP, with a
// stand-in for upstream's reset. No network, database or signing key.
import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/notifications/notification.service', () => ({ NotificationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/attribution/attribution.service', () => ({ AttributionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/social/farcaster.provider', () => ({ FarcasterProvider: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/newsletter/newsletter.service', () => ({ NewsletterService: { register: vi.fn() } }));
vi.mock('@gitroom/nestjs-libraries/emails/node.mailer.provider', () => ({ NodeMailerProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/resend.provider', () => ({ ResendProvider: class {} }));
vi.mock('@gitroom/nestjs-libraries/emails/ses.provider', () => ({ SesProvider: class {} }));
vi.mock('@gitroom/helpers/utils/timer', () => ({ timer: vi.fn() }));

import { AuthController } from '@gitroom/backend/api/routes/auth.controller';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { AttributionService } from '@gitroom/nestjs-libraries/services/attribution/attribution.service';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { OursForgotReturnPasswordDto, RESET_PASSWORD_RULE } from '@gitroom/nestjs-libraries/ours/sign-in/reset.password.dto';
import { ResetPasswordRuleInterceptor } from './reset.password.interceptor';

const token = 'reset-link-token';
const form = (password: string, repeatPassword = password) => ({ password, repeatPassword, token });

describe('the reset form rule (OursForgotReturnPasswordDto)', () => {
  const problems = async (body: object) =>
    (await validate(plainToInstance(OursForgotReturnPasswordDto, body))).map((e) => e.property);

  it('needs 12 to 64 characters, at most 72 bytes, never trimmed', async () => {
    expect(await problems(form('abc'))).toEqual(['password']);
    expect(await problems(form('a'.repeat(11)))).toEqual(['password']);
    expect(await problems(form(' '.repeat(5) + 'abcdef'))).toEqual(['password']);
    expect(await problems(form('a'.repeat(12)))).toEqual([]);
    expect(await problems(form('a'.repeat(64)))).toEqual([]);
    expect(await problems(form('a'.repeat(65)))).toEqual(['password']);
    // 30 characters, 90 bytes: bcrypt would ignore the end
    expect(await problems(form('€'.repeat(30)))).toEqual(['password']);
  });

  it("keeps upstream's other checks", async () => {
    expect(await problems(form('a'.repeat(12), 'b'.repeat(12)))).toEqual(['repeatPassword']);
    expect(await problems({ password: 'a'.repeat(12), repeatPassword: 'a'.repeat(12), token: 'x' })).toEqual(['token']);
    const [error] = await validate(plainToInstance(OursForgotReturnPasswordDto, form('short')));
    expect(Object.values(error.constraints ?? {})).toContain(RESET_PASSWORD_RULE);
  });
});

describe('upstream reset route with our rule', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => { await close?.(); close = undefined; });

  async function start() {
    const forgotReturn = vi.fn(async () => ({ id: 'user' }));
    const moduleRef = await Test.createTestingModule({
      // upstream's Farcaster routes on the same controller use a throttler guard
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 1000 }])],
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: { forgotReturn, forgot: vi.fn(async () => undefined) } },
        { provide: EmailService, useValue: {} },
        { provide: AttributionService, useValue: {} },
        { provide: TrackService, useValue: {} },
        { provide: APP_INTERCEPTOR, useClass: ResetPasswordRuleInterceptor },
      ],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.listen(0, '127.0.0.1');
    close = () => app.close();
    const base = await app.getUrl();
    const post = (path: string, body: object) => fetch(`${base}/auth/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { forgotReturn, post };
  }

  it('refuses a short new password before upstream uses the link', async () => {
    const { forgotReturn, post } = await start();
    const refused = await post('forgot-return', form('abc'));
    expect(refused.status).toBe(400);
    expect((await refused.json()).message).toContain(RESET_PASSWORD_RULE);
    expect(forgotReturn).not.toHaveBeenCalled();
  });

  it('refuses a new password that is not valid Unicode with the rule, not a server error', async () => {
    const { forgotReturn, post } = await start();
    const refused = await post('forgot-return', form('\uD800 three random words'));
    expect(refused.status).toBe(400);
    expect((await refused.json()).message).toEqual([RESET_PASSWORD_RULE]);
    expect(forgotReturn).not.toHaveBeenCalled();
  });

  it('lets a new password that meets the rule through to upstream', async () => {
    const { forgotReturn, post } = await start();
    const ok = await post('forgot-return', form('three random words'));
    expect([ok.status, await ok.json()]).toEqual([201, { reset: true }]);
    expect(forgotReturn).toHaveBeenCalledOnce();
  });

  it('leaves the other routes alone', async () => {
    const { post } = await start();
    expect((await post('forgot', { email: 'owner@example.com' })).status).toBe(201);
  });
});
