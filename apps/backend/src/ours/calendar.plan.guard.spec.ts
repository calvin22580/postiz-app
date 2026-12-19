// OURS: exercise the signed-in controller's real route metadata and our
// real plan decisions. No database, providers or workflows.
import 'reflect-metadata';
import { Controller, Post } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { describe, expect, it, vi } from 'vitest';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { SchedulerUnavailable } from '@gitroom/nestjs-libraries/ours/plans/autumn/scheduler';
import { CalendarPlanGuard } from './calendar.plan.guard';

vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({ IntegrationService: class {} }));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({ AgentGraphService: class {} }));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({ ShortLinkService: class {} }));

const org = { id: 'signed-in' };
const routes = PostsController.prototype;
const post = (...ids: string[]) => ({
  integration: { id: 'channel' },
  value: ids.length ? ids.map((id) => ({ id })) : [{}],
});
const context = (handler: PostsController[keyof PostsController], method: string, body: unknown, id?: string) =>
  new ExecutionContextHost([{ method, body, org, params: { id } }], PostsController, handler);
const save = (type: string, ...posts: ReturnType<typeof post>[]) =>
  context(routes.createPost, 'POST', { type, posts, organizationId: 'ignored' });
const move = (id: string, action?: string) =>
  context(routes.changeDate, 'PUT', { action, state: 'QUEUE' }, id);

const ended = { plan: 'trial', paymentProvider: 'none', trialEndsAt: new Date(0) };
function setup(plan = ended) {
  const getPlan = vi.fn().mockResolvedValue(plan);
  const plans = new PlanService({ getPlan, getUsage: async () => ({}) } as never, null as never);
  const getPostsRecursively = vi.fn(async (id: string, _include: boolean, orgId: string) => {
    if (orgId !== org.id || !['DRAFT', 'ERROR', 'PUBLISHED', 'QUEUE', 'reply'].includes(id)) {
      return [];
    }
    const root = { id, state: id, integrationId: 'channel', intervalInDays: 7 };
    const reply = { ...root, id: 'reply', state: 'QUEUE', parentPostId: 'QUEUE' };
    return id === 'QUEUE' ? [root, reply] : id === 'reply' ? [reply] : [root];
  });
  const guard = new CalendarPlanGuard(new Reflector(), plans, { getPostsRecursively } as never, null);
  return { guard, getPlan, getPostsRecursively, plans };
}

describe('CalendarPlanGuard', () => {
  it.each(['none', 'stripe'])('keeps the expiry refusal before scheduling (%s)', async (paymentProvider) => {
    const { guard, getPlan } = setup({ ...ended, paymentProvider });
    const message = paymentProvider === 'none' ? 'Your free trial ended' : 'Your plan ended';
    for (const request of [
      save('schedule', post('new')),
      save('schedule', post('DRAFT')),
      save('now', post('new')),
      save('now', post('QUEUE')),
      save('schedule', post('ERROR')),
      save('schedule', post('PUBLISHED')),
      move('ERROR', 'schedule'),
      move('PUBLISHED', 'schedule'),
      move('unknown-or-other-org', 'schedule'),
    ]) {
      await expect(guard.canActivate(request)).rejects.toMatchObject({
        status: 403, message: expect.stringContaining(message),
      });
    }
    expect(getPlan).toHaveBeenCalledWith(org.id);
  });

  it('identifies a refused date change for the calendar without changing ordinary editor errors', async () => {
    const { guard } = setup();
    await expect(guard.canActivate(move('ERROR', 'schedule'))).rejects.toMatchObject({
      status: 403,
      response: { statusCode: 403, planLimit: 'calendar-retry', message: expect.stringContaining('Your free trial ended') },
    });
    await expect(guard.canActivate(save('schedule', post('new')))).rejects.toMatchObject({
      status: 403, response: expect.stringContaining('Your free trial ended'),
    });
  });

  it('explains how to keep a queued edit separate from other channels', async () => {
    const { guard } = setup();
    await expect(guard.canActivate(save('schedule', post('QUEUE'), post('DRAFT')))).rejects.toMatchObject({
      status: 403, message: expect.stringContaining('untick drafts and failed posts'),
    });
  });

  it('checks every channel and reply before an upsert, even on update', async () => {
    const { guard, getPostsRecursively } = setup();
    for (const type of ['update', 'schedule']) {
      for (const request of [
        save(type, post()),
        save(type, post('')),
        save(type, post('QUEUE'), post('unknown-or-other-org')),
        save(type, post('QUEUE', 'new-reply')),
        save(type, post('QUEUE', 'QUEUE')),
        save(type, post('reply')),
        save(type, { ...post('QUEUE'), integration: { id: 'new-channel' } }),
        context(routes.createPost, 'POST', { type, posts: [post('QUEUE')], inter: 1 }),
      ]) {
        await expect(guard.canActivate(request)).rejects.toMatchObject({ status: 403 });
      }
    }
    expect(getPostsRecursively).toHaveBeenCalledWith('unknown-or-other-org', false, org.id, true);
  });

  it.each(['none', 'stripe'])('keeps a published repeat from speeding up after expiry (%s)', async (paymentProvider) => {
    const { guard } = setup({ ...ended, paymentProvider });
    const change = (inter?: number) =>
      context(routes.createPost, 'POST', { type: 'update', posts: [post('PUBLISHED')], inter });
    await expect(guard.canActivate(change(1))).rejects.toMatchObject({ status: 403 });
    await expect(guard.canActivate(change(7))).resolves.toBe(true);
    await expect(guard.canActivate(change())).resolves.toBe(true);
  });

  it('preserves verified moves and edits during a scheduler outage and refuses new work', async () => {
    const { guard, plans } = setup();
    const outage = new SchedulerUnavailable();
    vi.spyOn(plans, 'assertActive').mockRejectedValue(outage);
    for (const request of [move('DRAFT', 'schedule'), move('QUEUE', 'schedule'), save('schedule', post('QUEUE', 'reply'))]) {
      await expect(guard.canActivate(request)).resolves.toBe(true);
    }
    for (const request of [
      move('ERROR', 'schedule'), move('PUBLISHED', 'schedule'), move('reply', 'schedule'),
      save('schedule', post('DRAFT')), save('schedule', post('QUEUE'), post('new')),
      save('schedule', post('QUEUE', 'new')), save('now', post('QUEUE')),
    ]) await expect(guard.canActivate(request)).rejects.toBe(outage);
  });

  it('keeps existing edits, including dragging drafts and queued posts', async () => {
    const { guard } = setup();
    for (const request of [
      save('schedule', post('QUEUE', 'reply')),
      context(routes.createPost, 'POST', { type: 'schedule', posts: [post('QUEUE')], inter: 7 }),
      save('update', post('DRAFT'), post('ERROR'), post('PUBLISHED'), post('QUEUE')),
      move('DRAFT', 'schedule'),
      move('QUEUE', 'schedule'),
    ]) {
      await expect(guard.canActivate(request)).resolves.toBe(true);
    }
  });

  it('leaves drafts, cancellation, reads, validation and date-only edits alone', async () => {
    const { guard, getPlan } = setup();
    for (const request of [
      save('draft', post('new')),
      save('draft', post('QUEUE')),
      context(routes.deletePost, 'DELETE', {}),
      context(routes.getPosts, 'GET', {}),
      context(routes.validatePosts, 'POST', { type: 'schedule' }),
      move('ERROR', 'update'),
      move('PUBLISHED'),
    ]) {
      await expect(guard.canActivate(request)).resolves.toBe(true);
    }
    expect(getPlan).not.toHaveBeenCalled();
  });

  it('ignores other controllers and non-HTTP contexts', async () => {
    @Controller('/public/v1/posts')
    class PublicApi {
      @Post('/')
      createPost() {}
    }
    const { guard, getPlan } = setup();
    const request = { method: 'POST', body: { type: 'schedule' }, org };
    const api = new ExecutionContextHost([request], PublicApi, PublicApi.prototype.createPost);
    const rpc = save('now', post('new'));
    rpc.setType('rpc');
    await expect(guard.canActivate(api)).resolves.toBe(true);
    await expect(guard.canActivate(rpc)).resolves.toBe(true);
    expect(getPlan).not.toHaveBeenCalled();
  });

  it('never reads posts or a plan outside the signed-in organisation', async () => {
    const { guard, getPlan, getPostsRecursively } = setup();
    const request = move('ERROR', 'schedule');
    delete request.switchToHttp().getRequest().org;
    await expect(guard.canActivate(request)).resolves.toBe(false);
    expect(getPlan).not.toHaveBeenCalled();
    expect(getPostsRecursively).not.toHaveBeenCalled();
  });

  it('does not treat a failed plan lookup as an expired plan', async () => {
    const { guard, getPlan, getPostsRecursively } = setup();
    const error = new Error('plan unavailable');
    getPlan.mockRejectedValueOnce(error);
    await expect(guard.canActivate(save('update', post('QUEUE')))).rejects.toBe(error);
    expect(getPostsRecursively).not.toHaveBeenCalled();
  });

  it.each(['trial', 'starter'])('leaves a running %s untouched', async (plan) => {
    const { guard, getPostsRecursively } = setup({ ...ended, plan, trialEndsAt: new Date('2100-01-01') });
    for (const request of [
      save('schedule', post('new')), save('now', post('new')), save('update', post('new')),
      move('ERROR', 'schedule'), move('PUBLISHED', 'schedule'),
    ]) {
      await expect(guard.canActivate(request)).resolves.toBe(true);
    }
    expect(getPostsRecursively).not.toHaveBeenCalled();
  });
});
