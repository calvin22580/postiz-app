// Upstream's sign-in route with our attempt limits: the real route metadata
// of upstream's AuthController, the Redis script modelled line for line (as
// in trial.signup.spec.ts). No network, database or signing key.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_INTERCEPTOR, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { lastValueFrom, defer } from 'rxjs';
import type { Request, Response } from 'express';

const redis = vi.hoisted(() => ({ status: 'ready', eval: vi.fn(), del: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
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
import { TRIAL_ATTEMPT } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import { LoginLimitRepository } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.repository';
import { LoginLimitService, loginLimits } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.service';
import { LOGIN_UNAVAILABLE } from '@gitroom/nestjs-libraries/ours/sign-in/unavailable';
import { LoginLimitInterceptor, TOO_MANY_LOGINS } from './login.limit.interceptor';

// TRIAL_ATTEMPT as one atomic step: counts only when every key has room.
const counters = new Map<string, number>();
function modelRedis(script: string, count: number, ...args: (string | number)[]) {
  if (script !== TRIAL_ATTEMPT) return Promise.reject(new Error('unknown script'));
  const keys = args.slice(0, count).map(String);
  const limits = args.slice(count, count * 2).map(Number);
  if (keys.some((key, i) => (counters.get(key) || 0) >= limits[i])) return Promise.resolve(0);
  for (const key of keys) counters.set(key, (counters.get(key) || 0) + 1);
  return Promise.resolve(1);
}

const interceptor = new LoginLimitInterceptor(new Reflector(), new LoginLimitService(new LoginLimitRepository()));

function attempt(
  body: Record<string, unknown>,
  { source = '203.0.113.7', headers = {}, outcome = 400, handler = AuthController.prototype.login } = {}
) {
  const req = { body, ip: '127.0.0.1', headers: { 'cf-connecting-ip': source, ...headers } } as unknown as Request;
  const sent: { status?: number; type?: string; body?: unknown } = {};
  const res = {
    statusCode: 200,
    status(code: number) { sent.status = code; this.statusCode = code; return this; },
    type(value: string) { sent.type = value; return this; },
    send(value: unknown) { sent.body = value; return this; },
  } as unknown as Response;
  const ran = vi.fn(async () => { res.statusCode = outcome; });
  const context = new ExecutionContextHost([req, res], AuthController, handler);
  return {
    sent, ran,
    run: async () => lastValueFrom(await interceptor.intercept(context, { handle: () => defer(ran) }), { defaultValue: undefined }),
  };
}

const login = async (email: string, options = {}) => {
  const call = attempt({ email, password: 'wrong', provider: 'LOCAL' }, options);
  await call.run();
  return call;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  process.env.REDIS_URL = 'redis://localhost:6379';
  redis.status = 'ready';
  redis.eval.mockImplementation(modelRedis);
  redis.del.mockImplementation(async (key: string) => Number(counters.delete(key)));
});

afterEach(() => {
  counters.clear();
  vi.clearAllMocks();
  delete process.env.OURS_LOGIN_ACCOUNT_LIMIT;
  delete process.env.OURS_LOGIN_SOURCE_LIMIT;
  delete process.env.OURS_LOGIN_CEILING;
});

describe('sign-in attempt limits', () => {
  it('lets one network try one account 10 times in the window, then refuses before upstream runs', async () => {
    for (let i = 0; i < 10; i++) {
      expect((await login('owner@example.com')).ran).toHaveBeenCalledOnce();
    }
    const refused = await login('Owner@Example.com');
    expect(refused.ran).not.toHaveBeenCalled();
    expect(refused.sent).toEqual({ status: 400, type: 'text/plain', body: TOO_MANY_LOGINS });
    // the owner on another network, and another account here, are unaffected
    expect((await login('owner@example.com', { source: '198.51.100.1' })).ran).toHaveBeenCalledOnce();
    expect((await login('someone@example.com')).ran).toHaveBeenCalledOnce();
  });

  it('counts a right password as right when two-step login still wants the code', async () => {
    for (let i = 0; i < 12; i++) {
      expect((await login('owner@example.com', { outcome: 403 })).ran).toHaveBeenCalledOnce();
    }
  });

  it('lets one account be tried 50 times from anywhere, then refuses everywhere', async () => {
    for (let n = 0; n < 5; n++) {
      for (let i = 0; i < 10; i++) {
        expect((await login('owner@example.com', { source: `198.51.100.${n}` })).ran).toHaveBeenCalledOnce();
      }
    }
    expect((await login('owner@example.com', { source: '198.51.100.99' })).ran).not.toHaveBeenCalled();
    expect((await login('someone@example.com', { source: '198.51.100.99' })).ran).toHaveBeenCalledOnce();
  });

  it('lets one network try 30 times across accounts, then refuses', async () => {
    for (let i = 0; i < 30; i++) {
      expect((await login(`person${i}@example.com`)).ran).toHaveBeenCalledOnce();
    }
    expect((await login('new@example.com')).ran).not.toHaveBeenCalled();
    expect((await login('new@example.com', { source: '203.0.113.8' })).ran).toHaveBeenCalledOnce();
  });

  it('counts an IPv6 /64 as one network', async () => {
    for (let i = 0; i < 30; i++) {
      await login(`person${i}@example.com`, { source: `2001:db8:1:2::${i.toString(16)}` });
    }
    expect((await login('new@example.com', { source: '2001:db8:1:2:ffff::1' })).ran).not.toHaveBeenCalled();
  });

  it("uses Cloudflare's address, not a forwarded address the visitor can write", async () => {
    for (let i = 0; i < 30; i++) {
      await login(`person${i}@example.com`, { headers: { 'x-forwarded-for': `10.0.0.${i}` } });
    }
    const spoofed = await login('new@example.com', { headers: { 'x-forwarded-for': '10.9.9.9' } });
    expect(spoofed.ran).not.toHaveBeenCalled();
  });

  it('lets simultaneous attempts through only up to the limit', async () => {
    const calls = await Promise.all(Array.from({ length: 25 }, () => login('owner@example.com')));
    expect(calls.filter(c => c.ran.mock.calls.length).length).toBe(10);
  });

  it("starts the account's counts again after a correct password, not the network's", async () => {
    for (let i = 0; i < 9; i++) await login('owner@example.com');
    const ok = attempt({ email: 'owner@example.com', password: 'right', provider: 'LOCAL' }, { outcome: 200 });
    await ok.run();
    expect(ok.ran).toHaveBeenCalledOnce();
    expect(redis.del).toHaveBeenCalledOnce();
    expect(redis.del.mock.calls[0]).toHaveLength(2);
    for (let i = 0; i < 10; i++) expect((await login('owner@example.com')).ran).toHaveBeenCalledOnce();
    expect((await login('owner@example.com')).ran).not.toHaveBeenCalled();
  });

  it('still counts the network when the body has no address', async () => {
    for (let i = 0; i < 30; i++) {
      const call = attempt({ password: 'wrong', provider: 'LOCAL' });
      await call.run();
      expect(call.ran).toHaveBeenCalledOnce();
    }
    expect((await login('owner@example.com')).ran).not.toHaveBeenCalled();
  });

  it('leaves sign-ins without a password alone, even without Redis', async () => {
    redis.status = 'end';
    for (let i = 0; i < 40; i++) {
      const call = attempt({ email: 'owner@example.com', provider: 'GOOGLE', providerToken: 'x' });
      await call.run();
      expect(call.ran).toHaveBeenCalledOnce();
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('tries again when Redis drops out while clearing, and logs without the account', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      redis.del.mockRejectedValueOnce(new Error('gone'));
      const ok = attempt({ email: 'owner@example.com', password: 'right', provider: 'LOCAL' }, { outcome: 200 });
      await ok.run();
      await vi.runAllTimersAsync();
      expect(redis.del).toHaveBeenCalledTimes(2);
      expect(warn).not.toHaveBeenCalled();

      redis.del.mockRejectedValue(new Error('gone'));
      const again = attempt({ email: 'owner@example.com', password: 'right', provider: 'LOCAL' }, { outcome: 200 });
      await again.run();
      await vi.runAllTimersAsync();
      expect(redis.del).toHaveBeenCalledTimes(5);
      expect(warn).toHaveBeenCalledOnce();
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/owner|example|203\.0/);
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  it('refuses sign-in without Redis, in the shape the sign-in form shows', async () => {
    redis.status = 'end';
    const call = await login('owner@example.com');
    expect(call.ran).not.toHaveBeenCalled();
    expect(call.sent).toEqual({ status: 400, type: 'text/plain', body: LOGIN_UNAVAILABLE });
  });

  it('leaves every other route alone', async () => {
    for (const handler of [AuthController.prototype.forgot, AuthController.prototype.register, AuthController.prototype.activate]) {
      const call = attempt({ email: 'owner@example.com' }, { handler });
      await call.run();
      expect(call.ran).toHaveBeenCalledOnce();
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('never puts an address or an IP in a Redis key', async () => {
    await login('owner@example.com');
    const keys = redis.eval.mock.calls[0].slice(2, 5).join(' ');
    expect(keys).not.toMatch(/owner|example|203\.0/);
    expect(keys).toMatch(/^ours:login:v1:source:[a-f0-9]{64} ours:login:v1:account:[a-f0-9]{64} ours:login:v1:ceiling:[a-f0-9]{64}$/);
  });

  it('reads its limits from the environment, keeping the defaults for anything else', () => {
    expect(loginLimits({}).map(l => [l.name, l.limit, l.seconds]))
      .toEqual([['source', 30, 900], ['account', 10, 900], ['ceiling', 50, 900]]);
    expect(loginLimits({ OURS_LOGIN_SOURCE_LIMIT: '100', OURS_LOGIN_ACCOUNT_LIMIT: '5', OURS_LOGIN_CEILING: '20' })
      .map(l => l.limit)).toEqual([100, 5, 20]);
    expect(loginLimits({ OURS_LOGIN_SOURCE_LIMIT: '0', OURS_LOGIN_ACCOUNT_LIMIT: 'ten', OURS_LOGIN_CEILING: '2.5' })
      .map(l => l.limit)).toEqual([30, 10, 50]);
  });
});

// Nest's real pipeline over HTTP, with upstream's controller and a stand-in
// for its sign-in: the refusal is the only response, and the handler never runs.
describe('sign-in attempt limits through Nest', () => {
  it('answers once over the limit, in the shape the sign-in form shows', async () => {
    const routeAuth = vi.fn(async (_provider: string, body: { password: string }) => {
      if (body.password !== 'right') throw new Error('Invalid user name or password');
      return { jwt: 'session', addedOrg: false };
    });
    const moduleRef = await Test.createTestingModule({
      // upstream's Farcaster routes on the same controller use a throttler guard
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 1000 }])],
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: { routeAuth, getOrgFromCookie: () => false } },
        { provide: EmailService, useValue: {} },
        { provide: AttributionService, useValue: {} },
        { provide: TrackService, useValue: {} },
        LoginLimitService, LoginLimitRepository,
        { provide: APP_INTERCEPTOR, useClass: LoginLimitInterceptor },
      ],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.listen(0, '127.0.0.1');
    const url = `${await app.getUrl()}/auth/login`;
    const post = (password: string) => fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify({ email: 'owner@example.com', password, provider: 'LOCAL' }),
    });
    try {
      process.env.NOT_SECURED = 'true';
      const ok = await post('right');
      expect(ok.status).toBe(200);
      expect(redis.del).toHaveBeenCalledOnce();
      for (let i = 0; i < 10; i++) {
        const wrong = await post('wrong');
        expect([wrong.status, await wrong.text()]).toEqual([400, 'Invalid user name or password']);
      }
      const refused = await post('right');
      expect(refused.status).toBe(400);
      expect(refused.headers.get('content-type')).toMatch(/^text\/plain/);
      expect(await refused.text()).toBe(TOO_MANY_LOGINS);
      expect(refused.headers.get('auth')).toBeNull();
      expect(routeAuth).toHaveBeenCalledTimes(11);
    } finally {
      delete process.env.NOT_SECURED;
      await app.close();
    }
  });
});
