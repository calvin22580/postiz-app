// OURS (2026-12-27): SignOffGuard against the real NestJS route metadata of
// every route it lists, so a renamed route fails here. Offline only.
import 'reflect-metadata';
import type { Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AutomationsController } from '@gitroom/backend/api/routes/automations.controller';
import { IntegrationsController } from '@gitroom/backend/api/routes/integrations.controller';
import { CaptionsController } from '@gitroom/backend/ours/captions.controller';
import { TeamInvitesController } from '@gitroom/backend/ours/team.invite.controller';
import { OWNER_ONLY, SignOffGuard } from './sign.off.guard';

const member = vi.fn(async (_org: string, user: string) => ({ owner: user === 'owner', waits: user === 'waits' }));
const guard = new SignOffGuard(new Reflector(), { member } as never);
const ctx = (method: string, handler: (...args: any[]) => unknown, controller: Type<unknown>, user?: string) =>
  new ExecutionContextHost([{ method, org: { id: 'org' }, ...(user && { user: { id: user } }) }], controller, handler);
const routes = (user?: string) => [
  ctx('POST', CaptionsController.prototype.approve, CaptionsController, user),
  ctx('POST', IntegrationsController.prototype.postPlugsByIntegrationId, IntegrationsController, user),
  ctx('PUT', IntegrationsController.prototype.changePlugActivation, IntegrationsController, user),
  ctx('POST', AutomationsController.prototype.createAutomation, AutomationsController, user),
  ctx('PUT', AutomationsController.prototype.updateAutomation, AutomationsController, user),
  ctx('PUT', AutomationsController.prototype.changeActivation, AutomationsController, user),
  ctx('POST', TeamInvitesController.prototype.invite, TeamInvitesController, user),
];

beforeEach(() => vi.stubEnv('OURS_SIGN_OFF', 'true'));
afterEach(() => vi.unstubAllEnvs());

it('refuses every other way to publish to someone whose posts wait, and nobody else', async () => {
  expect(routes()).toHaveLength(OWNER_ONLY.length);
  for (const context of routes('waits')) {
    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403, response: { calendarRefused: true } });
  }
  for (const user of ['owner', 'teammate', undefined]) {
    for (const context of routes(user)) expect(await guard.canActivate(context)).toBe(true);
  }
});

it('leaves them everything else, and looks nobody up while it is off', async () => {
  member.mockClear();
  expect(await guard.canActivate(ctx('GET', IntegrationsController.prototype.getPlugsByIntegrationId, IntegrationsController, 'waits'))).toBe(true);
  vi.stubEnv('OURS_SIGN_OFF', '');
  for (const context of routes('waits')) expect(await guard.canActivate(context)).toBe(true);
  expect(member).not.toHaveBeenCalled();
});
