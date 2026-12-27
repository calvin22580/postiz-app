// OURS: TeamRolesGuard against the real NestJS route metadata of upstream's
// channel routes, so a renamed route fails here. Offline only.
import 'reflect-metadata';
import { ForbiddenException, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IntegrationsController } from '@gitroom/backend/api/routes/integrations.controller';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import { TeamRolesGuard } from './team.roles.guard';

const guard = new TeamRolesGuard(new Reflector());
const app = IntegrationsController.prototype;
const api = PublicIntegrationsController.prototype;
const ctx = (method: string, handler: (...args: any[]) => unknown, controller: Type<unknown>, member?: object) =>
  new ExecutionContextHost([{ method, ...(member && { org: { id: 'org', users: [member] } }) }], controller, handler);
const routes = (role: string) => [
  ctx('POST', app.disableChannel, IntegrationsController, { role }),
  ctx('POST', app.enableChannel, IntegrationsController, { role }),
  ctx('DELETE', app.deleteChannel, IntegrationsController, { role }),
  ctx('DELETE', api.deleteChannel, PublicIntegrationsController, { users: { role } }),
];

beforeEach(() => vi.stubEnv('OURS_TEAM_INVITES', 'true'));
afterEach(() => vi.unstubAllEnvs());

it('keeps turning off and deleting channels for the owner and admins', () => {
  for (const context of routes('USER')) expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  for (const role of ['ADMIN', 'SUPERADMIN']) {
    for (const context of routes(role)) expect(guard.canActivate(context)).toBe(true);
  }
});

it('leaves a user everything else, and changes nothing while the setting is off', () => {
  expect(guard.canActivate(ctx('GET', app.getIntegrationUrl, IntegrationsController, { role: 'USER' }))).toBe(true);
  expect(guard.canActivate(ctx('POST', app.setTime, IntegrationsController, { role: 'USER' }))).toBe(true);
  expect(guard.canActivate(ctx('POST', app.disableChannel, IntegrationsController))).toBe(true);
  vi.stubEnv('OURS_TEAM_INVITES', '');
  for (const context of routes('USER')) expect(guard.canActivate(context)).toBe(true);
});
