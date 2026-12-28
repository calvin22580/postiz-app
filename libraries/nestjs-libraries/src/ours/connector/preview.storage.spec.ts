// OURS (2026-12-15): opt in with the disposable connector_test PostgreSQL
// socket. Both Nest and Prisma stay on private Unix sockets.
import 'reflect-metadata';
import { statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { Controller, Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaClient, type Post } from '@prisma/client';
import { expect, it, onTestFinished, vi } from 'vitest';
import { PublicController } from '@gitroom/backend/api/routes/public.controller';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';
import { PreviewCommentsRepository } from '../preview/preview.comments.repository';
import { PreviewCommentsService } from '../preview/preview.comments.service';
import { POST_DAILY_COMMENTS, WEB_ADDRESS_MESSAGE } from '../preview/visitor.comment';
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
// the limit for each visitor: apps/backend/src/ours/preview.comments.spec.ts
vi.mock('@gitroom/nestjs-libraries/throttler/throttler.provider', () => ({ ThrottlerRealIpGuard: class { canActivate() { return true; } } }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));

const socket = process.env.OURS_CONNECTOR_TEST_SOCKET;

async function fixture() {
  if (!socket || !/^\/(?:private\/)?tmp\/kn-db\.\w{8}$/.test(socket) || !statSync(socket + '/.s.PGSQL.55737').isSocket()) {
    throw new Error('Expected the disposable PostgreSQL socket');
  }
  const datasourceUrl = 'postgresql://localqa@localhost:55737/postgres?schema=connector_test&host=' + socket;
  const model = new PrismaClient({ datasourceUrl });
  onTestFinished(() => model.$disconnect());
  const db = { model } as never;
  // The comment transaction uses a separate connection from a concurrent edit.
  const afterRead = vi.fn(async () => {});
  const comments = { model: model.$extends({ query: { post: {
    async findMany({ args, query }) {
      const result = await query(args);
      await afterRead();
      return result;
    },
  } } }) } as never;
  const repo = new PostsRepository(db, db, comments, db, db, db, { decryptFields: (row: unknown) => row } as never);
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
  const member = async () => (await model.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0, name: 'Owner' }, select: { id: true },
  })).id;
  const teamComments = new PreviewCommentsService(service, new PreviewCommentsRepository(db));
  const script = (...args: string[]) =>
    execFileSync(process.execPath, ['ours/scripts/preview-page.mjs', ...args], { env: { ...process.env, DATABASE_URL: datasourceUrl }, encoding: 'utf8' });
  return { script, member, teamComments, repo, afterRead, service, connector: new ConnectorRepository(db, db, db), call, model, scope, create, team, check };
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
  await expect(service.createPublicComment(root.id, note, 'unrelated-user', '', scope.organizationId)).rejects.toMatchObject({ status: 404 });
  expect(await model.comments.count({ where: own })).toBe(1);

  await expect(service.resolveComment(other.organizationId, parent.id, true)).rejects.toMatchObject({ status: 404 });
  expect((await service.resolveComment(scope.organizationId, parent.id, true)).resolvedAt).toBeInstanceOf(Date);
  expect((await call(tail.id + '/comments')).data).toEqual({ comments: [] });

  const waiting = await connector.waitingPosts(scope.organizationId);
  expect(waiting.map(row => reviewHandle(row.id))).toEqual([reviewHandle(root.id)]);
  expect(await connector.waitingPosts(other.organizationId)).toEqual([]);
  const review = await service.getPostsRecursively(root.id, true, scope.organizationId);
  expect(review.map(p => p.id)).toEqual([root.id, reply.id, tail.id]);
  expect(await service.getPostsRecursively(root.id, true, other.organizationId)).toEqual([]);
});

it.skipIf(!socket)('PostgreSQL allows ordinary sharing and replies before and after publication', async () => {
  const { model, scope, create, team, call, service } = await fixture();
  const root = await create('Shared draft');
  const reply = await create('Shared reply', { parentPostId: root.id });
  const hidden = await create('Private', { parentPostId: reply.id, creationMethod: 'MCP' });
  const other = await create('Different business', { ...await team(), parentPostId: root.id });
  expect(await call(other.id)).toEqual({ status: 200, data: [] });
  const link = root.id + '/comments';
  const shared = await call(root.id);
  expect(shared.data).toEqual([expect.objectContaining({ id: root.id }), expect.objectContaining({ id: reply.id })]);
  for (const field of [hidden.id, other.id, 'token']) {
    expect(JSON.stringify(shared.data)).not.toContain(field);
  }
  const fields = ['id', 'organizationId', 'creationMethod', 'content', 'image', 'publishDate'];
  expect((shared.data as object[]).map(post => Object.keys(post).sort())).toEqual([[...fields, 'integration'].sort(), [...fields].sort()]);
  const saved = await call(link, { ...note, postId: reply.id });
  expect(saved.status).toBe(201);
  expect((await call(link)).data).toEqual({ comments: [] });
  expect(await service.getComments(root.id, scope.organizationId)).toEqual([expect.objectContaining({ content: note.content, postId: reply.id, visitor: true })]);
  const parentId = (saved.data as { id: string }).id;
  expect((await call(link, { ...note, parentId })).status).toBe(201);
  expect((await call(link, { ...note, postId: hidden.id })).status).toBe(400);

  for (const post of [root, reply]) {
    const where = { id: post.id, organizationId: scope.organizationId };
    expect(await model.post.findUnique({ where })).toEqual(post);
  }
  const user = await model.user.create({
    data: { email: randomUUID() + '@example.invalid', providerName: 'LOCAL', timezone: 0, name: 'Reviewer' },
    select: { id: true },
  });
  for (const orgId of [undefined, other.organizationId]) {
    await expect(service.createPublicComment(root.id, note, user.id, '', orgId)).rejects.toMatchObject({ status: 404 });
  }
  await expect(service.createPublicComment(root.id, { ...note, postId: hidden.id }, user.id, '', scope.organizationId))
    .rejects.toMatchObject({ status: 400 });
  expect(await service.createPublicComment(root.id, note, user.id, '', scope.organizationId)).toMatchObject({ userId: user.id, postId: root.id });

  await model.post.updateMany({
    where: { id: { in: [root.id, reply.id] }, organizationId: scope.organizationId },
    data: { state: 'PUBLISHED', publishedAt: new Date(), releaseId: 'fictional' },
  });
  expect((await call(root.id)).data).toEqual([expect.objectContaining({ id: root.id }), expect.objectContaining({ id: reply.id })]);
  expect((await call(reply.id)).data).toEqual([expect.objectContaining({ id: reply.id })]);
  expect((await call(link, { ...note, parentId })).status).toBe(201);
  expect((await call(link, note)).status).toBe(201);
  expect((await call(link)).data).toEqual({ comments: [expect.objectContaining({ postId: root.id, name: 'Reviewer', visitor: false })] });
  expect(await service.getComments(root.id, scope.organizationId)).toHaveLength(5);
  expect(await service.getComments(root.id, other.organizationId)).toEqual([]);
  expect((await call(link, { ...note, parentId: 'missing' })).status).toBe(400);
});

it.skipIf(!socket)('PostgreSQL keeps published assistant and WEB reply edits off old links', async () => {
  const { repo, model, scope, create, call, service } = await fixture();
  const { organizationId, integrationId } = scope;
  const published = {
    state: 'PUBLISHED' as const, publishedAt: new Date(), releaseId: 'fictional',
    releaseURL: 'https://example.invalid/published',
  };
  const root = await create('Original', { ...published, creationMethod: 'MCP' });
  const reply = await create('Original reply', { ...published, parentPostId: root.id });
  const ids = [root.id, reply.id];
  for (const postId of ids) {
    await model.comments.create({ data: { organizationId, postId, content: 'Existing comment' } });
  }

  // Calendar’s update-only write preserves the release details and both origins.
  const { posts } = await model.$transaction(tx => repo.createOrUpdatePost(
    'update', organizationId, root.publishDate.toISOString(), {
      integration: { id: integrationId }, group: root.group, settings: {} as never,
      value: ids.map((id, index) => ({ id, content: 'Unsent edit ' + index, delay: 0, image: [] })),
    }, [], 'WEB', undefined, false, undefined, tx
  ));
  expect(posts).toMatchObject([
    { ...published, id: root.id, creationMethod: 'MCP', content: 'Unsent edit 0' },
    { ...published, id: reply.id, creationMethod: 'WEB', content: 'Unsent edit 1', parentPostId: root.id },
  ]);
  const review = await service.getPostsRecursively(root.id, true, organizationId);
  expect(review.map(p => p.content)).toEqual(['Unsent edit 0', 'Unsent edit 1']);
  for (const id of ids) {
    const link = id + '/comments';
    const preview = await call(id);
    const comments = await call(link);
    const write = await call(link, note);
    expect.soft(JSON.stringify(preview.data)).not.toContain('Unsent edit');
    expect.soft(preview.data).toEqual([]);
    expect.soft(comments.data).toEqual({ comments: [] });
    expect.soft(write.status).toBe(404);
  }
  expect(await model.comments.count({ where: { organizationId } })).toBe(2);
});

it.skipIf(!socket)('PostgreSQL keeps old links closed through publication and a later failure', async () => {
  const { model, scope, create, call } = await fixture();
  const root = await create('Published', { creationMethod: 'MCP', state: 'PUBLISHED' });
  const reply = await create('Published reply', { state: 'PUBLISHED', parentPostId: root.id });
  for (const state of ['PUBLISHED', 'ERROR', 'QUEUE'] as const) {
    await model.post.update({ where: { id: root.id, organizationId: scope.organizationId }, data: { state } });
    for (const id of [root.id, reply.id]) {
      expect((await call(id)).data).toEqual([]);
      expect((await call(id + '/comments')).data).toEqual({ comments: [] });
      expect((await call(id + '/comments', note)).status).toBe(404);
    }
  }
});

it.skipIf(!socket)('PostgreSQL keeps simultaneous ordinary comments without changing the post', async () => {
  const { model, create, call, afterRead } = await fixture();
  const root = await create('Shared');
  const link = root.id + '/comments';
  afterRead.mockImplementationOnce(async () => {
    expect((await call(link, note)).status).toBe(201);
  });
  expect((await call(link, note)).status).toBe(201);
  const where = { organizationId: root.organizationId, postId: root.id };
  expect(await model.comments.count({ where })).toBe(2);
  expect(await model.post.findUnique({ where: { organizationId: root.organizationId, id: root.id } })).toEqual(root);
});

it.skipIf(!socket)('PostgreSQL denies a reply when the parent comment disappears after validation', async () => {
  const { model, create, call, afterRead } = await fixture();
  const { id: postId, organizationId } = await create('Shared');
  const parent = await model.comments.create({ data: { organizationId, postId, content: 'Parent' } });
  afterRead.mockImplementationOnce(async () => {
    await model.comments.update({ where: { organizationId, id: parent.id }, data: { deletedAt: new Date() } });
  });
  expect((await call(postId + '/comments', { ...note, parentId: parent.id })).status).toBe(404);
  expect(await model.comments.count({ where: { organizationId, postId, deletedAt: null } })).toBe(0);
});

it.skipIf(!socket)('PostgreSQL denies a direct reply with a deleted parent on all three routes', async () => {
  const { create, call } = await fixture();
  const root = await create('Missing', { deletedAt: new Date() });
  const reply = await create('Orphan', { parentPostId: root.id, state: 'PUBLISHED' });
  expect((await call(reply.id)).data).toEqual([]);
  expect((await call(reply.id + '/comments')).data).toEqual({ comments: [] });
  expect((await call(reply.id + '/comments', note)).status).toBe(404);
});

it.skipIf(!socket)('PostgreSQL denies a comment when an ancestor moves under an assistant after the final read', async () => {
  const { model, scope, create, call, afterRead } = await fixture();
  const root = await create('Private', { creationMethod: 'MCP', state: 'PUBLISHED' });
  const ancestor = await create('Shared');
  const reply = await create('Direct link', { parentPostId: ancestor.id });
  const { organizationId } = scope;
  afterRead.mockImplementationOnce(async () => {
    await model.$transaction(tx => tx.post.update({
      where: { id: ancestor.id, organizationId }, data: { parentPostId: root.id },
    }));
  });
  const response = await call(reply.id + '/comments', note);
  expect(afterRead).toHaveBeenCalledOnce();
  expect(response.status).toBe(404);
  expect(await model.comments.count({ where: { organizationId } })).toBe(0);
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

it.skipIf(!socket)('PostgreSQL shows a visitor’s comment, and any reply to it, only to the post’s own team', async () => {
  const { scope, create, team, call, service, member, teamComments } = await fixture();
  const { organizationId } = scope;
  const other = await team();
  const root = await create('Shared');
  const link = root.id + '/comments';
  const userId = await member();
  const say = (content: string, parentId?: string) => service.createPublicComment(root.id, { content, parentId }, userId, '', organizationId);
  const visit = async (content: string, parentId?: string) => ((await call(link, { ...note, content, parentId })).data as { id: string }).id;

  const visitor = await visit('From a visitor');
  await say('Team reply to the visitor', visitor);
  const ours = await say('From the team');
  await visit('Visitor reply to the team', ours.id);
  await say('Team reply to the team', ours.id);

  const shown = ((await call(link)).data as { comments: { content: string }[] }).comments;
  expect(shown.map(c => c.content)).toEqual(['From the team', 'Team reply to the team']);
  const { comments } = await teamComments.list(organizationId, root.id);
  expect(comments.map(c => [c.content, c.visitor])).toEqual([
    ['From a visitor', true], ['Team reply to the visitor', false], ['From the team', false],
    ['Visitor reply to the team', true], ['Team reply to the team', false],
  ]);
  expect(await teamComments.list(other.organizationId, root.id)).toEqual({ comments: [] });
});

it.skipIf(!socket)('PostgreSQL deletes a comment with its replies, for the post’s own team only', async () => {
  const { model, scope, create, team, call, teamComments } = await fixture();
  const { organizationId } = scope;
  const other = await team();
  const root = await create('Shared');
  const link = root.id + '/comments';
  const save = async (parentId?: string) => ((await call(link, { ...note, parentId })).data as { id: string }).id;
  const [first, second] = [await save(), await save()];
  const reply = await save(first);
  await save(first);
  const left = async () => (await teamComments.list(organizationId, root.id)).comments.map(c => c.id);

  await expect(teamComments.delete(other.organizationId, first)).rejects.toMatchObject({ status: 404 });
  expect(await left()).toHaveLength(4);
  await teamComments.delete(organizationId, reply);
  expect(await left()).toHaveLength(3);
  await teamComments.delete(organizationId, first);
  expect(await left()).toEqual([second]);
  await expect(teamComments.delete(organizationId, first)).rejects.toMatchObject({ status: 404 });
  expect((await call(link, { ...note, parentId: first })).status).toBe(400);
  expect(await model.post.findUnique({ where: { id: root.id } })).toEqual(root);
});

it.skipIf(!socket)('PostgreSQL refuses a visitor’s web address, and too many comments on one post in a day', async () => {
  const { model, scope, create, call, service, member } = await fixture();
  const { organizationId } = scope;
  const root = await create('Shared');
  const link = root.id + '/comments';
  for (const body of [{ ...note, content: 'example.com' }, { ...note, displayName: 'example dot com' }]) {
    expect(await call(link, body)).toEqual({ status: 400, data: expect.objectContaining({ message: WEB_ADDRESS_MESSAGE }) });
  }
  const userId = await member();
  expect(await service.createPublicComment(root.id, { content: 'https://example.com' }, userId, '', organizationId)).toMatchObject({ userId });

  const comment = { organizationId, postId: root.id, content: 'Earlier' };
  await model.comments.createMany({ data: Array.from({ length: POST_DAILY_COMMENTS - 1 }, () => comment) });
  await model.comments.create({ data: { ...comment, createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
  // one place left: opening a reply's own page counts the whole thread, and two at once can't share it
  const reply = await create('Shared reply', { parentPostId: root.id });
  const both = await Promise.all([link, reply.id + '/comments'].map(path => call(path, note)));
  expect(both.map(({ status }) => status).filter(status => status === 201)).toHaveLength(1);
  expect(await model.comments.count({ where: { organizationId, userId: null } })).toBe(POST_DAILY_COMMENTS + 1);
  expect((await call(link, note)).status).toBe(429);
  expect((await call((await create('Another', { group: randomUUID() })).id + '/comments', note)).status).toBe(201);
  expect(await service.createPublicComment(root.id, note, userId, '', organizationId)).toMatchObject({ userId });
});

it.skipIf(!socket)('PostgreSQL takes a whole preview down and puts it back, without touching the post', async () => {
  const { model, scope, create, call, teamComments, script } = await fixture();
  const { organizationId } = scope;
  const root = await create('Shared');
  const reply = await create('Shared reply', { parentPostId: root.id });
  const neighbour = await create('Another', { group: randomUUID() });
  expect((await call(root.id + '/comments', note)).status).toBe(201);
  expect(script(root.id)).toContain('Not taken down.');
  expect(script(`https://example.com/p/${reply.id}?share=true`, '--off')).toContain('Taken down by us');
  for (const id of [root.id, reply.id]) {
    expect((await call(id)).data).toEqual([]);
    expect((await call(id + '/comments')).data).toEqual({ comments: [] });
    expect((await call(id + '/comments', note)).status).toBe(404);
    expect(await teamComments.list(organizationId, id)).toEqual({ comments: [] });
  }
  expect((await call(neighbour.id)).data).toHaveLength(1);
  // the owner removes the first post: the rest is still down
  await model.post.update({ where: { id: root.id }, data: { deletedAt: new Date() } });
  await model.post.update({ where: { id: reply.id }, data: { parentPostId: null } });
  expect((await call(reply.id)).data).toEqual([]);
  await model.post.update({ where: { id: reply.id }, data: { parentPostId: root.id } });
  await model.post.update({ where: { id: root.id }, data: { deletedAt: null, updatedAt: root.updatedAt } });
  script(root.id, '--on');
  expect((await call(root.id)).data).toHaveLength(2);
  expect((await teamComments.list(organizationId, root.id)).comments).toHaveLength(1);
  expect(await model.post.findUnique({ where: { id: root.id } })).toEqual(root);
});
