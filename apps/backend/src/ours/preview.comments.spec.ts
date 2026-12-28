// OURS (2026-12-27): how many comments one visitor can send to a post's
// preview page: upstream's PublicController with its real guards, over HTTP,
// with the counts kept in memory.
import 'reflect-metadata';
import { expect, it, onTestFinished, vi } from 'vitest';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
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
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { TrackService } from '@gitroom/nestjs-libraries/track/track.service';
import { AgentGraphInsertService } from '@gitroom/nestjs-libraries/agent/agent.graph.insert.service';
import { SubscriptionService } from '@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service';
import { AutomationService } from '@gitroom/nestjs-libraries/database/prisma/automations/automation.service';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { AuthService } from '@gitroom/backend/services/auth/auth.service';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 3600000, limit: 90 }])],
  controllers: [PublicController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerBehindProxyGuard },
    { provide: PostsService, useValue: { createPublicComment: async () => ({}), getComments: async () => [] } },
    ...[TrackService, AgentGraphInsertService, SubscriptionService, AutomationService, UsersService, AuthService]
      .map((provide) => ({ provide, useValue: {} })),
  ],
})
class LocalModule {}

it('takes ten comments an hour from one visitor, and still lets others write and everyone read', async () => {
  const app = await NestFactory.create(LocalModule, { logger: false, abortOnError: false });
  onTestFinished(() => app.close());
  await app.listen(0, '127.0.0.1');
  const ask = async (address: string, method = 'POST', path = '/public/posts/post/comments') =>
    (await fetch((await app.getUrl()) + path, {
      method, headers: { 'x-forwarded-for': address, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: '{"content":"Hello"}' } : {}),
    })).status;

  expect(VISITOR_HOURLY_COMMENTS).toBe(10);
  for (let i = 0; i < VISITOR_HOURLY_COMMENTS; i++) expect(await ask('203.0.113.7')).toBe(201);
  expect(await ask('203.0.113.7')).toBe(429);
  expect(await ask('203.0.113.7', 'POST', '/public/posts/another/comments')).toBe(429);
  expect(await ask('203.0.113.7', 'POST', '/Public/posts/post/Comments')).toBe(429);
  expect(await ask('203.0.113.8')).toBe(201);
  expect(await ask('203.0.113.7', 'GET')).toBe(200);
});
