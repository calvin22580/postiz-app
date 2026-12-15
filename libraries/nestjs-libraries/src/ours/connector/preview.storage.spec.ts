// OURS (2026-12-15): opt in with the disposable connector_test PostgreSQL
// socket. Both Nest and Prisma stay on private Unix sockets.
import 'reflect-metadata';
import { statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { Controller, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaClient, type Post } from '@prisma/client';
import { expect, it, onTestFinished, vi } from 'vitest';
import { PublicController } from '@gitroom/backend/api/routes/public.controller';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { ConnectorRepository } from './connector.repository';
import { reviewHandle } from './connector.review';

vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({ AgentGraphService: class {} }));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({ ShortLinkService: class {} }));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
vi.mock('@gitroom/nestjs-libraries/openai/openai.service', () => ({ OpenaiService: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({ RefreshIntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/automations/automation.service', () => ({ AutomationService: class {} }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('sharp', () => ({ default: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {}, PrismaTransaction: class {} }));
vi.mock('@gitroom/nestjs-libraries/track/track.service', () => ({ TrackService: class {} }));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.insert.service', () => ({ AgentGraphInsertService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({ SubscriptionService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));

const socket = process.env.OURS_CONNECTOR_TEST_SOCKET;

async function fixture() {
  if (!socket || !/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const model = new PrismaClient({
    datasourceUrl: 'postgresql://localqa@localhost:55737/postgres?schema=connector_test&host=' + socket,
  });
  onTestFinished(() => model.$disconnect());
  const db = { model } as never;
  const repo = new PostsRepository(db, db, db, db, db, db, { decryptFields: (row: unknown) => row } as never);
  const service = new PostsService(repo, null, null, null, null, null, null, null, null);
  const check = vi.spyOn(service as unknown as { verifyRecaptcha(): Promise<void> }, 'verifyRecaptcha').mockResolvedValue();
  @Controller('/public')
  class LocalPublic extends PublicController {
    constructor() { super(null, null, service, null, null, null); }
  }
  @Module({ controllers: [LocalPublic] })
  class LocalModule {}
  const app = await NestFactory.create(LocalModule, { logger: false, abortOnError: false });
  onTestFinished(() => app.close());
  app.useGlobalPipes(new ValidationPipe({ transform: true }));
  const socketPath = socket + '/preview-' + randomUUID();
  await app.listen(socketPath);
  const call = (path: string, body?: object) => new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const req = request({
      socketPath, path: '/public/posts/' + path, method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Connection: 'close' },
    }, res => {
      let text = '';
      res.on('data', chunk => text += chunk);
      res.on('end', () => resolve({ status: res.statusCode!, data: JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

  const team = async () => {
    const { id: organizationId } = await model.organization.create({ data: { name: 'Fictional shop' }, select: { id: true } });
    const { id: integrationId } = await model.integration.create({
      data: { organizationId, name: 'Example', providerIdentifier: 'example', type: 'social', internalId: randomUUID(), token: '' },
      select: { id: true },
    });
    return { organizationId, integrationId };
  };
  const scope = await team();
  const group = randomUUID();
  const create = (content: string, changes: Partial<Post> = {}) => model.post.create({
    data: { ...scope, group, content, publishDate: new Date(), creationMethod: 'WEB', state: 'DRAFT', ...changes },
  });
  return { service, connector: new ConnectorRepository(db, db, db), call, model, scope, create, team, check };
}

const note = { displayName: 'Reviewer', content: 'Example note' };
it.skipIf(!socket)('PostgreSQL keeps assistant threads private on all three routes and retains exact team review', async () => {
  const { model, create, connector, scope, team, call, service, check } = await fixture();
  const other = await team();
  const root = await create('Waiting', { creationMethod: 'MCP' });
  const reply = await create('Added in Calendar', { parentPostId: root.id });
  const tail = await create('Another reply', { parentPostId: reply.id });
  const sibling = await create('Ordinary share');
  const own = { organizationId: scope.organizationId };
  const parent = await model.comments.create({ data: { ...own, postId: tail.id, content: 'Private note' } });

  for (const id of ['absent', root.id, reply.id, tail.id]) {
    expect(await call(id)).toEqual({ status: 200, data: [] });
    expect(await call(id + '/comments')).toEqual({ status: 200, data: { comments: [] } });
    expect(await call(id + '/comments', note)).toEqual({ status: 404, data: expect.objectContaining({ message: 'Post not found' }) });
  }
  expect(check).not.toHaveBeenCalled();
  expect((await call(sibling.id + '/comments', { ...note, postId: reply.id })).status).toBe(400);
  expect((await call(sibling.id + '/comments', { ...note, parentId: parent.id })).status).toBe(400);
  await expect(service.createPublicComment(root.id, note, 'unrelated-user', '')).rejects.toMatchObject({ status: 404 });
  expect(await model.comments.count({ where: own })).toBe(1);

  const waiting = await connector.waitingPosts(scope.organizationId);
  expect(waiting.map(row => reviewHandle(row.id))).toEqual([reviewHandle(root.id)]);
  expect(await connector.waitingPosts(other.organizationId)).toEqual([]);
  const review = await service.getPostsRecursively(root.id, true, scope.organizationId);
  expect(review.map(p => p.id)).toEqual([root.id, reply.id, tail.id]);
  expect(await service.getPostsRecursively(root.id, true, other.organizationId)).toEqual([]);
});

it.skipIf(!socket)('PostgreSQL allows ordinary sharing and only the published part of an assistant thread', async () => {
  const { model, scope, create, team, call } = await fixture();
  const root = await create('Shared draft');
  const reply = await create('Shared reply', { parentPostId: root.id });
  const hidden = await create('Private', { parentPostId: reply.id, creationMethod: 'MCP' });
  const other = await create('Different business', { ...await team(), parentPostId: root.id });
  expect(await call(other.id)).toEqual({ status: 200, data: [] });
  const link = root.id + '/comments';
  const shared = await call(root.id);
  expect(shared.data).toEqual([expect.objectContaining({ id: root.id }), expect.objectContaining({ id: reply.id })]);
  for (const field of [hidden.id, other.id, 'childrenPost', 'batchId', 'automationId', 'token']) {
    expect(JSON.stringify(shared.data)).not.toContain(field);
  }
  const saved = await call(link, { ...note, postId: reply.id });
  expect(saved.status).toBe(201);
  expect((await call(link)).data).toEqual({ comments: [expect.objectContaining({ content: note.content, postId: reply.id })] });
  const parentId = (saved.data as { id: string }).id;
  expect((await call(link, { ...note, parentId })).status).toBe(201);
  expect((await call(link, { ...note, postId: hidden.id })).status).toBe(400);

  const where = { id: root.id, organizationId: scope.organizationId };
  await model.post.update({ where, data: { creationMethod: 'MCP', state: 'PUBLISHED', publishedAt: new Date(), releaseId: 'fictional' } });
  expect((await call(root.id)).data).toEqual([expect.objectContaining({ id: root.id })]);
  expect((await call(reply.id)).data).toEqual([]);
  expect((await call(link)).data).toEqual({ comments: [] });
  expect((await call(link, { ...note, parentId })).status).toBe(400);
  expect((await call(link, note)).status).toBe(201);
  expect((await call(link)).data).toEqual({ comments: [expect.objectContaining({ postId: root.id })] });
  await model.post.update({ where, data: { state: 'QUEUE' } });
  expect((await call(link)).data).toEqual({ comments: [] });
  expect((await call(link, note)).status).toBe(404);
});

it.skipIf(!socket)('PostgreSQL rechecks visibility if the thread changes during comment validation', async () => {
  const { model, scope, create, check, call } = await fixture();
  const hidden = await create('Waiting', { creationMethod: 'MCP' });
  const reply = await create('Originally shareable');
  const organizationId = scope.organizationId;
  check.mockImplementationOnce(async () => {
    await model.post.update({ where: { id: reply.id, organizationId }, data: { parentPostId: hidden.id } });
  });
  expect((await call(reply.id + '/comments', note)).status).toBe(404);
  expect(await model.comments.count({ where: { organizationId } })).toBe(0);
});
