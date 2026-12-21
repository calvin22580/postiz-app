// Upstream's OAuth client registration with our limits: the real route
// metadata of upstream's OAuthController, the Redis script modelled as in
// login.limit.spec.ts, and Nest's real pipeline over HTTP. No network
// beyond localhost, no database or signing key.
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_INTERCEPTOR, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { HttpException, ValidationPipe } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { lastValueFrom, defer } from 'rxjs';
import type { Request } from 'express';

const redis = vi.hoisted(() => ({ status: 'ready', eval: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({ OAuthService: class {} }));
vi.mock('@gitroom/nestjs-libraries/chat/mcp.relay.service', () => ({ McpRelayService: class {} }));

import { OAuthController, OAuthAuthorizedController } from '@gitroom/backend/api/routes/oauth.controller';
import { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import { McpRelayService } from '@gitroom/nestjs-libraries/chat/mcp.relay.service';
import { TRIAL_ATTEMPT } from '@gitroom/nestjs-libraries/ours/trial-signup/trial.signup.repository';
import {
  ClientRegistrationLimitRepository,
  ClientRegistrationLimitService,
  clientRegistrationLimits,
  MAX_FIELD_LENGTH,
  MAX_LIST_LENGTH,
} from '@gitroom/nestjs-libraries/ours/oauth/client.registration.limit';
import { ClientRegistrationInterceptor } from './client.registration.interceptor';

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

const interceptor = new ClientRegistrationInterceptor(
  new Reflector(),
  new ClientRegistrationLimitService(new ClientRegistrationLimitRepository())
);

const client = { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' };

async function register(
  body: unknown = client,
  { source = '203.0.113.7', headers = {}, controller = OAuthController as unknown, handler = OAuthController.prototype.register as unknown } = {}
) {
  const req = { body, ip: '127.0.0.1', headers: { 'cf-connecting-ip': source, ...headers } } as unknown as Request;
  const sentHeaders: Record<string, string> = {};
  const res = { setHeader: (name: string, value: string) => { sentHeaders[name] = value; } };
  const ran = vi.fn(async () => ({ client_id: 'new' }));
  const context = new ExecutionContextHost([req, res], controller as never, handler as never);
  try {
    await lastValueFrom(await interceptor.intercept(context, { handle: () => defer(ran) }), { defaultValue: undefined });
    return { ran, status: 201 as number, body: undefined as unknown, headers: sentHeaders };
  } catch (e) {
    if (!(e instanceof HttpException)) throw e;
    return { ran, status: e.getStatus(), body: e.getResponse(), headers: sentHeaders };
  }
}

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  process.env.REDIS_URL = 'redis://localhost:6379';
  redis.status = 'ready';
  redis.eval.mockImplementation(modelRedis);
});

afterEach(() => {
  counters.clear();
  vi.clearAllMocks();
  delete process.env.OURS_OAUTH_REGISTER_SOURCE_LIMIT;
  delete process.env.OURS_OAUTH_REGISTER_HOURLY_LIMIT;
});

describe('OAuth client registration limits', () => {
  it('lets one network register 60 times in 15 minutes, then answers 429 before upstream runs', async () => {
    for (let i = 0; i < 60; i++) expect((await register()).ran).toHaveBeenCalledOnce();
    const refused = await register();
    expect(refused.ran).not.toHaveBeenCalled();
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ error: 'too_many_requests' });
    expect(refused.headers['Retry-After']).toBe('900');
    // another network still can
    expect((await register(client, { source: '198.51.100.1' })).ran).toHaveBeenCalledOnce();
  });

  it('caps the whole service at 1,000 an hour', async () => {
    for (let i = 0; i < 1000; i++) {
      expect((await register(client, { source: `198.51.${Math.floor(i / 50)}.${i % 50}` })).status).toBe(201);
    }
    expect((await register(client, { source: '192.0.2.1' })).status).toBe(429);
  });

  it('counts an IPv6 /64 as one network, and keeps no address in Redis', async () => {
    process.env.OURS_OAUTH_REGISTER_SOURCE_LIMIT = '2';
    await register(client, { source: '2001:db8:1:2::1' });
    await register(client, { source: '2001:db8:1:2::2' });
    expect((await register(client, { source: '2001:db8:1:2:ffff::9' })).status).toBe(429);
    const keys = [...counters.keys()];
    expect(keys).toHaveLength(2);
    for (const key of keys) expect(key).toMatch(/^ours:oauth-register:v1:(source:[0-9a-f]{64}|all)$/);
  });

  it('has defaults, takes settings, and keeps the default for anything that is not a sensible whole number', () => {
    expect(clientRegistrationLimits({}).map((l) => [l.name, l.limit, l.seconds])).toEqual([['source', 60, 900], ['all', 1000, 3600]]);
    expect(clientRegistrationLimits({ OURS_OAUTH_REGISTER_SOURCE_LIMIT: '200', OURS_OAUTH_REGISTER_HOURLY_LIMIT: '5000' })
      .map((l) => l.limit)).toEqual([200, 5000]);
    for (const value of ['0', '-1', '2.5', '100001', 'lots', '']) {
      expect(clientRegistrationLimits({ OURS_OAUTH_REGISTER_SOURCE_LIMIT: value, OURS_OAUTH_REGISTER_HOURLY_LIMIT: value })
        .map((l) => l.limit), value).toEqual([60, 1000]);
    }
  });

  it('applies the settings to requests', async () => {
    process.env.OURS_OAUTH_REGISTER_SOURCE_LIMIT = '2';
    process.env.OURS_OAUTH_REGISTER_HOURLY_LIMIT = '3';
    expect((await register()).status).toBe(201);
    expect((await register()).status).toBe(201);
    expect((await register()).status).toBe(429);
    expect((await register(client, { source: '198.51.100.1' })).status).toBe(201);
    expect((await register(client, { source: '198.51.100.2' })).status).toBe(429);
  });

  it("uses Cloudflare's address, not a forwarded address the caller can write", async () => {
    process.env.OURS_OAUTH_REGISTER_SOURCE_LIMIT = '1';
    await register(client, { headers: { 'x-forwarded-for': '10.0.0.1' } });
    expect((await register(client, { headers: { 'x-forwarded-for': '10.0.0.2' } })).status).toBe(429);
  });

  it('refuses without Redis or without the signing key, in the OAuth shape, before upstream runs', async () => {
    redis.status = 'end';
    const noRedis = await register();
    expect(noRedis.ran).not.toHaveBeenCalled();
    expect([noRedis.status, noRedis.body, noRedis.headers['Retry-After']])
      .toEqual([503, expect.objectContaining({ error: 'temporarily_unavailable' }), '60']);
    redis.status = 'ready';
    delete process.env.JWT_SECRET;
    const noKey = await register();
    expect(noKey.ran).not.toHaveBeenCalled();
    expect(noKey.status).toBe(503);
  });

  it('refuses a registration with an oversized field with 400, uncounted', async () => {
    const tooMany = await register({ redirect_uris: Array.from({ length: MAX_LIST_LENGTH + 1 }, (_, i) => `https://a.example/${i}`) });
    expect([tooMany.status, tooMany.body]).toEqual([400, expect.objectContaining({ error: 'invalid_redirect_uri' })]);
    expect(tooMany.ran).not.toHaveBeenCalled();
    expect((await register({ ...client, redirect_uris: [`https://a.example/${'x'.repeat(MAX_FIELD_LENGTH)}`] })).status).toBe(400);
    const longName = await register({ ...client, client_name: 'x'.repeat(MAX_FIELD_LENGTH + 1) });
    expect([longName.status, longName.body]).toEqual([400, expect.objectContaining({ error: 'invalid_client_metadata' })]);
    expect((await register({ ...client, grant_types: Array(MAX_LIST_LENGTH + 1).fill('authorization_code') })).status).toBe(400);
    expect((await register({ ...client, response_types: Array(MAX_LIST_LENGTH + 1).fill('code') })).status).toBe(400);
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('ignores fields upstream does not read, and never names them', async () => {
    const signed = await register({ ...client, software_statement: 'x'.repeat(5000), ['<b>' + 'y'.repeat(3000)]: 'z'.repeat(3000) });
    expect(signed.status).toBe(201);
  });

  it('passes the largest allowed registration, counted', async () => {
    const largest = { ...client, redirect_uris: Array.from({ length: MAX_LIST_LENGTH }, () => `https://a.example/${'x'.repeat(MAX_FIELD_LENGTH - 20)}`) };
    expect((await register(largest)).status).toBe(201);
    expect(redis.eval).toHaveBeenCalledOnce();
  });

  it('leaves a body upstream will reject to its validation, uncounted', async () => {
    for (const body of [null, 'text', {}, [], ['x'.repeat(5000)], { redirect_uris: 'one' }, { redirect_uris: [] }, { redirect_uris: [1] }]) {
      expect((await register(body)).ran, JSON.stringify(body)).toHaveBeenCalledOnce();
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('leaves every other route alone, including the signed-in OAuth routes', async () => {
    for (const handler of [OAuthController.prototype.token, OAuthController.prototype.authorize]) {
      expect((await register(client, { handler })).ran).toHaveBeenCalledOnce();
    }
    for (const name of Object.getOwnPropertyNames(OAuthAuthorizedController.prototype).filter((n) => n !== 'constructor')) {
      const handler = (OAuthAuthorizedController.prototype as unknown as Record<string, unknown>)[name];
      expect((await register(client, { controller: OAuthAuthorizedController, handler })).ran, name).toHaveBeenCalledOnce();
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });
});

// Nest's real pipeline over HTTP, with upstream's controller and validation:
// what a client actually receives.
describe('OAuth client registration limits through Nest', () => {
  it('answers 201, 400, 429 and 503 on the wire, in the OAuth shape', async () => {
    const registerDynamicClient = vi.fn(async () => ({ client_id: 'new' }));
    const moduleRef = await Test.createTestingModule({
      // upstream's token route on the same controller uses a throttler guard
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 1000 }])],
      controllers: [OAuthController],
      providers: [
        { provide: OAuthService, useValue: { registerDynamicClient } },
        { provide: McpRelayService, useValue: {} },
        ClientRegistrationLimitService, ClientRegistrationLimitRepository,
        { provide: APP_INTERCEPTOR, useClass: ClientRegistrationInterceptor },
      ],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.listen(0, '127.0.0.1');
    const url = `${await app.getUrl()}/oauth/register`;
    const post = (body: unknown) => fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
      body: JSON.stringify(body),
    });
    try {
      process.env.OURS_OAUTH_REGISTER_SOURCE_LIMIT = '1';
      const ok = await post(client);
      expect([ok.status, await ok.json()]).toEqual([201, { client_id: 'new' }]);

      const invalid = await post({ client_name: 'no addresses' });
      expect(invalid.status).toBe(400);

      const big = await post({ redirect_uris: Array(MAX_LIST_LENGTH + 1).fill('https://a.example/cb') });
      expect([big.status, await big.json()]).toEqual([400, expect.objectContaining({ error: 'invalid_redirect_uri' })]);

      const limited = await post(client);
      expect([limited.status, limited.headers.get('retry-after'), await limited.json()])
        .toEqual([429, '900', expect.objectContaining({ error: 'too_many_requests' })]);

      redis.status = 'end';
      const down = await post(client);
      expect([down.status, down.headers.get('retry-after'), await down.json()])
        .toEqual([503, '60', expect.objectContaining({ error: 'temporarily_unavailable' })]);

      expect(registerDynamicClient).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });
});
