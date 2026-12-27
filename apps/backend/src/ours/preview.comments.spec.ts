// OURS (2026-12-27): how many comments one visitor can send to a post's
// preview page: the real route metadata of upstream's PublicController behind
// upstream's own guard, with the counts kept in memory.
import 'reflect-metadata';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { VISITOR_HOURLY_COMMENTS } from '@gitroom/nestjs-libraries/ours/preview/visitor.comment';
import { ThrottlerBehindProxyGuard } from '@gitroom/nestjs-libraries/throttler/throttler.provider';

const none = vi.hoisted(() => (name: string) => () => ({ [name]: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', none('PostsService'));
vi.mock('@gitroom/nestjs-libraries/track/track.service', none('TrackService'));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.insert.service', none('AgentGraphInsertService'));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', none('SubscriptionService'));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', none('AutomationService'));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', none('UsersService'));
vi.mock('@gitroom/backend/services/auth/auth.service', none('AuthService'));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));

import { PublicController } from '@gitroom/backend/api/routes/public.controller';

let storage: ThrottlerStorageService;
let guard: ThrottlerBehindProxyGuard;

const ask = (handler: 'createComment' | 'getComments', method: string, address: string) => {
  const req = { method, url: '/public/posts/post/comments', headers: { 'x-forwarded-for': address } };
  const context = new ExecutionContextHost([req, { header: vi.fn() }], PublicController as never, PublicController.prototype[handler] as never);
  return guard.canActivate(context).catch((error) => error.getStatus());
};
const send = (address: string) => ask('createComment', 'POST', address);

beforeEach(async () => {
  vi.useFakeTimers();
  storage = new ThrottlerStorageService();
  guard = new ThrottlerBehindProxyGuard({ throttlers: [{ ttl: 3600000, limit: 90 }] }, storage, new Reflector());
  await guard.onModuleInit();
});
afterEach(() => {
  storage.onApplicationShutdown();
  vi.useRealTimers();
});

it('takes ten comments an hour from one visitor, and still lets others write and everyone read', async () => {
  for (let i = 0; i < VISITOR_HOURLY_COMMENTS; i++) expect(await send('203.0.113.7')).toBe(true);
  expect(VISITOR_HOURLY_COMMENTS).toBe(10);
  expect(await send('203.0.113.7')).toBe(429);
  expect(await send('203.0.113.8')).toBe(true);
  expect(await ask('getComments', 'GET', '203.0.113.7')).toBe(true);
  await vi.advanceTimersByTimeAsync(3600001);
  expect(await send('203.0.113.7')).toBe(true);
});
