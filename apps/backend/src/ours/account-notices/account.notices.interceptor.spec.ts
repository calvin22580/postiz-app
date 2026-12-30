// The emails about account changes follow upstream's real routes: each route
// they hang on still exists as named, only a success is followed up, and the
// answer upstream gave is never changed or held back by our work.
import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionContext, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';

const redis = vi.hoisted(() => ({ get: vi.fn(async (key: string): Promise<string | null> => (key === 'organization:good' ? 'org-by-state' : null)) }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: redis }));
vi.mock('@gitroom/nestjs-libraries/chat/mcp.relay.service', () => ({ McpRelayService: class {} }));

import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { AuthController } from '@gitroom/backend/api/routes/auth.controller';
import { IntegrationsController } from '@gitroom/backend/api/routes/integrations.controller';
import { NoAuthIntegrationsController } from '@gitroom/backend/api/routes/no.auth.integrations.controller';
import { OAuthAuthorizedController } from '@gitroom/backend/api/routes/oauth.controller';
import { UsersController } from '@gitroom/backend/api/routes/users.controller';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import type { AccountNoticesService } from '@gitroom/nestjs-libraries/ours/account-notices/account.notices.service';
import { AccountNoticesInterceptor } from './account.notices.interceptor';

process.env.JWT_SECRET = 'a-test-secret-for-account-notices';

const before = [{ id: 'one', name: 'One', platform: 'Facebook Page' }];
const notices = {
  passwordChanged: vi.fn(async () => undefined),
  channels: vi.fn(async () => before),
  channelsChanged: vi.fn(async () => undefined),
  assistantConnected: vi.fn(async () => undefined),
  accountDeleted: vi.fn(async () => undefined),
};
const interceptor = new AccountNoticesInterceptor(new Reflector(), notices as unknown as AccountNoticesService);

type Controller = { new (...args: any[]): object };
const run = async (controller: Controller, handler: string, request: object, answer: unknown = { done: true }) => {
  const context = {
    getType: () => 'http',
    getClass: () => controller,
    getHandler: () => controller.prototype[handler],
    switchToHttp: () => ({ getRequest: () => ({ body: {}, ...request }) }),
  } as unknown as ExecutionContext;
  const next = { handle: () => (answer instanceof Error ? throwError(() => answer) : of(answer)) };
  return lastValueFrom(await interceptor.intercept(context, next));
};
const org = { id: 'org-1' };
const user = { id: 'user-1', email: 'owner@example.co.uk' };
const followedUp = () => Object.entries(notices).filter(([name, mock]) => name !== 'channels' && mock.mock.calls.length).map(([name]) => name);

beforeEach(() => { vi.clearAllMocks(); });

it('every route it follows is still upstream’s', () => {
  const routes: [Controller, string, RequestMethod, string, string][] = [
    [AuthController, 'forgotReturn', RequestMethod.POST, '/auth', '/forgot-return'],
    [NoAuthIntegrationsController, 'connectSocialMedia', RequestMethod.POST, '/integrations', '/social-connect/:integration'],
    [NoAuthIntegrationsController, 'saveProviderPage', RequestMethod.POST, '/integrations', '/public/provider/:id/connect'],
    [IntegrationsController, 'saveProviderPage', RequestMethod.POST, '/integrations', '/provider/:id/connect'],
    [IntegrationsController, 'deleteChannel', RequestMethod.DELETE, '/integrations', '/'],
    [PublicIntegrationsController, 'deleteChannel', RequestMethod.DELETE, '/public/v1', '/integrations/:id'],
    [OAuthAuthorizedController, 'approveOrDeny', RequestMethod.POST, '/oauth', '/authorize'],
    [UsersController, 'deleteAccount', RequestMethod.POST, '/user', '/delete-account'],
    [UsersController, 'deleteAccountFromLink', RequestMethod.POST, '/user', '/delete-account-link'],
  ];
  for (const [controller, handler, method, on, path] of routes) {
    expect([
      Reflect.getMetadata(PATH_METADATA, controller),
      Reflect.getMetadata(METHOD_METADATA, controller.prototype[handler]),
      Reflect.getMetadata(PATH_METADATA, controller.prototype[handler]),
    ]).toEqual([on, method, path]);
  }
});

describe('a new password', () => {
  const token = () => AuthService.signJWT({ id: 'user-1', type: 'forgot' });

  it('is followed up before the reset is answered', async () => {
    let finished = false;
    notices.passwordChanged.mockImplementationOnce(async () => { await new Promise((r) => setTimeout(r, 20)); finished = true; return undefined; });
    expect(await run(AuthController, 'forgotReturn', { body: { token: token() } }, { reset: true })).toEqual({ reset: true });
    expect(finished).toBe(true);
    expect(notices.passwordChanged).toHaveBeenCalledWith('user-1');
  });

  it('is followed up when the link ran out while it was being saved, but not for a forged one', async () => {
    const late = AuthService.signJWT({ id: 'user-1', type: 'forgot' }, { expiresIn: -1 });
    await run(AuthController, 'forgotReturn', { body: { token: late } }, { reset: true });
    expect(notices.passwordChanged).toHaveBeenCalledWith('user-1');
    vi.clearAllMocks();
    await run(AuthController, 'forgotReturn', { body: { token: late.slice(0, -4) + 'AAAA' } }, { reset: true });
    expect(followedUp()).toEqual([]);
  });

  it('isn’t when the reset was refused', async () => {
    expect(await run(AuthController, 'forgotReturn', { body: { token: token() } }, { reset: false })).toEqual({ reset: false });
    expect(followedUp()).toEqual([]);
  });
});

describe('channels', () => {
  it('are compared with the ones from before, for the signed-in business', async () => {
    for (const [controller, handler] of [[IntegrationsController, 'saveProviderPage'], [IntegrationsController, 'deleteChannel'], [PublicIntegrationsController, 'deleteChannel']] as [Controller, string][]) {
      vi.clearAllMocks();
      expect(await run(controller, handler, { org })).toEqual({ done: true });
      expect(notices.channelsChanged).toHaveBeenCalledWith('org-1', before);
    }
  });

  it('come from the state of the connection where nobody is signed in', async () => {
    await run(NoAuthIntegrationsController, 'connectSocialMedia', { body: { state: 'good' } });
    expect(notices.channelsChanged).toHaveBeenCalledWith('org-by-state', before);
    vi.clearAllMocks();
    for (const state of ['unknown', undefined, { a: 1 }]) await run(NoAuthIntegrationsController, 'saveProviderPage', { body: { state } });
    redis.get.mockRejectedValueOnce(new Error('down'));
    expect(await run(NoAuthIntegrationsController, 'saveProviderPage', { body: { state: 'good' } })).toEqual({ done: true });
    expect(followedUp()).toEqual([]);
  });
});

it('an assistant that was let in, not one that was turned away', async () => {
  await run(OAuthAuthorizedController, 'approveOrDeny', { org, user, body: { action: 'deny', client_id: 'app' } });
  expect(followedUp()).toEqual([]);
  await run(OAuthAuthorizedController, 'approveOrDeny', { org, user, body: { action: 'approve', client_id: 'app' } });
  expect(notices.assistantConnected).toHaveBeenCalledWith('owner@example.co.uk', 'org-1', 'app');
});

it('a deleted account, at the address it had', async () => {
  for (const handler of ['deleteAccount', 'deleteAccountFromLink']) {
    vi.clearAllMocks();
    const account = { ...user };
    notices.accountDeleted.mockClear();
    await run(UsersController, handler, { user: account });
    expect(notices.accountDeleted).toHaveBeenCalledWith('owner@example.co.uk');
  }
});

it('says nothing when upstream refused, or about any other route', async () => {
  const refused = new Error('refused');
  for (const [controller, handler] of [[IntegrationsController, 'deleteChannel'], [UsersController, 'deleteAccount'], [OAuthAuthorizedController, 'approveOrDeny'], [AuthController, 'forgotReturn']] as [Controller, string][]) {
    await expect(run(controller, handler, { org, user, body: { action: 'approve', client_id: 'app' } }, refused)).rejects.toBe(refused);
  }
  await run(IntegrationsController, 'disableChannel', { org });
  await run(AuthController, 'forgot', { body: {} });
  expect(followedUp()).toEqual([]);
});
