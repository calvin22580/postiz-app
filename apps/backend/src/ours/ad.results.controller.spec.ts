// OURS (2026-12-28): changing your mind forgets the advert click of every
// business you own, and of nobody else's, from the app and from kanosena.com.
// Over real HTTP, through upstream's real session check and origins.
import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { Module, type INestApplication, type MiddlewareConsumer } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/organizations/organization.service', () => ({ OrganizationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/ours/ad-results/ad.results.service', () => ({ AdResultsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/chat/mastra.service', () => ({ MastraService: class {} }));
vi.mock('@gitroom/nestjs-libraries/sentry/initialize.sentry', () => ({ setSentryUserContext: vi.fn() }));

import { AuthMiddleware, trustedOrigins } from '@gitroom/backend/services/auth/auth.middleware';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { HttpExceptionFilter } from '@gitroom/nestjs-libraries/services/exception.filter';
import { AdResultsService } from '@gitroom/nestjs-libraries/ours/ad-results/ad.results.service';
import { AdResultsController } from './ad.results.controller';

const FORGET = '/ours/ad-results/forget';
const org = (id: string, role: string, disabled = false) => ({ id, apiKey: 'key', users: [{ role, disabled }] });
const forget = vi.fn();
const people: Record<string, { id: string; activated: boolean; isSuperAdmin?: boolean }> = {
  owner: { id: 'owner', activated: true }, staff: { id: 'staff', activated: true, isSuperAdmin: true },
};
const organisations = {
  getOrgsByUserId: vi.fn(async () => [
    org('mine', 'SUPERADMIN'), org('admin-of', 'ADMIN'), org('member-of', 'USER'), org('left', 'SUPERADMIN', true), org('second', 'SUPERADMIN'),
  ]),
  getUserOrg: async () => ({ user: { ...people.owner }, organization: { ...org('mine', 'SUPERADMIN'), users: [{ userId: 'owner', role: 'SUPERADMIN' }] } }),
};

@Module({
  controllers: [AdResultsController],
  providers: [
    { provide: AdResultsService, useValue: { forget } },
    { provide: OrganizationService, useValue: organisations },
    { provide: UsersService, useValue: { getUserById: async (id: string) => people[id] && { ...people[id] } } },
  ],
})
class TestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware).forRoutes(AdResultsController);
  }
}

let app: INestApplication;
let base = '';
beforeAll(async () => {
  vi.stubEnv('FRONTEND_URL', 'https://app.example.com');
  vi.stubEnv('MAIN_URL', 'https://app.example.com');
  vi.stubEnv('NOT_SECURED', '');
  vi.stubEnv('JWT_SECRET', 'only-for-this-test');
  app = await NestFactory.create(TestModule, {
    logger: false,
    // as main.ts has it
    cors: (req: { url: string }, callback: (error: null, options: object) => void) =>
      callback(null, { credentials: true, origin: trustedOrigins(req.url.split('?')[0]) }),
  });
  app.use(cookieParser());
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});
afterAll(async () => {
  await app?.close();
  vi.unstubAllEnvs();
});
beforeEach(() => {
  vi.clearAllMocks();
  forget.mockReset().mockResolvedValue(undefined);
});

const ask = (origin: string, { as = 'owner', cookie = '', path = FORGET } = {}) => fetch(base + path, {
  method: 'POST',
  headers: { origin, 'sec-fetch-site': 'same-site', cookie: [as && `auth=${AuthService.signJWT({ id: as })}`, cookie].filter(Boolean).join('; ') },
});

describe('a no', () => {
  it.each(['https://app.example.com', 'https://example.com', 'https://www.example.com'])(
    'from %s forgets the click of each business the signed-in person owns, and says so', async (origin) => {
      const response = await ask(origin);
      expect([response.status, await response.json()]).toEqual([200, { forgotten: true }]);
      // so the page can read that it was heard
      expect(response.headers.get('access-control-allow-origin')).toBe(origin);
      expect(response.headers.get('access-control-allow-credentials')).toBe('true');
      expect(organisations.getOrgsByUserId).toHaveBeenCalledWith('owner');
      expect(forget.mock.calls).toEqual([[['mine', 'second']]]);
    });

  it('from any other website is refused, and so is anything else from ours', async () => {
    for (const origin of ['https://example.org', 'https://evil.example.com', 'http://example.com', 'https://example.com.evil.org', 'null']) {
      const response = await ask(origin);
      expect([origin, response.status, response.headers.get('access-control-allow-origin')]).toEqual([origin, 403, null]);
    }
    expect((await ask('https://example.com', { path: FORGET + '/' })).status).toBe(403);
    expect(forget).not.toHaveBeenCalled();
    for (const path of [undefined, '/', '/posts', '/ours/ad-results', '/user/self']) {
      expect(trustedOrigins(path)).not.toContain('https://example.com');
    }
  });

  it('while signed out is answered so, for the page to leave it to the app', async () => {
    const response = await ask('https://example.com', { as: '' });
    expect([response.status, response.headers.get('access-control-allow-origin')]).toEqual([401, 'https://example.com']);
    expect(forget).not.toHaveBeenCalled();
  });

  it('of someone who owns no business isn’t marked as heard: it may be somebody else’s', async () => {
    // once for the session check, once for what they own
    for (let i = 0; i < 2; i++) organisations.getOrgsByUserId.mockResolvedValueOnce([org('member-of', 'USER')]);
    const response = await ask('https://example.com');
    expect([response.status, await response.json()]).toEqual([200, { forgotten: false }]);
  });

  it('of our staff, looking at a customer’s account, is not the customer’s', async () => {
    expect((await ask('https://example.com', { as: 'staff', cookie: 'impersonate=owner' })).status).toBe(403);
    expect(forget).not.toHaveBeenCalled();
    // left behind by somebody else in this browser, it means nothing
    expect((await ask('https://example.com', { cookie: 'impersonate=owner' })).status).toBe(200);
  });

  it('that couldn’t be saved is an error, so the page asks again', async () => {
    forget.mockRejectedValueOnce(new Error('down'));
    const response = await ask('https://example.com');
    expect([response.status, response.headers.get('access-control-allow-origin')]).toEqual([500, 'https://example.com']);
  });
});
