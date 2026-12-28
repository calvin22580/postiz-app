// OURS: DeveloperAppsGuard against the real NestJS route metadata of
// upstream's controllers. Offline only: no database, email or network calls.
import 'reflect-metadata';
import { ForbiddenException, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({
  OAuthService: class {},
}));
vi.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({
  PermissionsService: class {},
}));

import { OAuthAppController } from '@gitroom/backend/api/routes/oauth-app.controller';
import { DEVELOPER_APPS_OFF_MESSAGE, DeveloperAppsGuard } from './developer.apps.guard';

const guard = new DeveloperAppsGuard(new Reflector());
const apps = OAuthAppController.prototype;

const ctx = (
  handler: (...args: any[]) => unknown,
  method: string,
  controller: Type<unknown> = OAuthAppController
) => new ExecutionContextHost([{ method }], controller, handler);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('DeveloperAppsGuard', () => {
  it.each(['', 'false', '1'])('refuses a new app with NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS=%j', (setting) => {
    vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', setting);
    const create = () => guard.canActivate(ctx(apps.createApp, 'POST'));
    expect(create).toThrow(ForbiddenException);
    expect(create).toThrow(DEVELOPER_APPS_OFF_MESSAGE);
  });

  it('creates apps while the developer tools are shown', () => {
    vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', 'true');
    expect(guard.canActivate(ctx(apps.createApp, 'POST'))).toBe(true);
  });

  it('leaves an app that already exists, and every other route, alone', () => {
    vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', '');
    expect(guard.canActivate(ctx(apps.getApp, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(apps.updateApp, 'PUT'))).toBe(true);
    expect(guard.canActivate(ctx(apps.deleteApp, 'DELETE'))).toBe(true);
    expect(guard.canActivate(ctx(apps.rotateSecret, 'POST'))).toBe(true);
    expect(guard.canActivate(ctx(apps.createApp, 'POST', class Other {}))).toBe(true);
  });

  it('only looks at HTTP requests', () => {
    vi.stubEnv('NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS', '');
    const context = ctx(apps.createApp, 'POST');
    context.setType('rpc');
    expect(guard.canActivate(context)).toBe(true);
  });
});
