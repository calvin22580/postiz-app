// OURS: OpenAiHelpersGuard against the real NestJS route metadata of
// upstream's CopilotController, MediaController and PostsController. Offline
// only: no database, OpenAI or network calls. The keys below are made up.
import 'reflect-metadata';
import { HttpException, type Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@copilotkit/runtime', () => ({
  CopilotRuntime: class {},
  OpenAIAdapter: class {},
  copilotRuntimeNodeHttpEndpoint: () => vi.fn(),
}));
vi.mock('@ag-ui/mastra', () => ({ MastraAgent: class {} }));
vi.mock('@mastra/core/di', () => ({ RequestContext: class {} }));
vi.mock('@gitroom/nestjs-libraries/chat/mastra.service', () => ({ MastraService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/subscriptions/subscription.service', () => ({
  SubscriptionService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/database/prisma/media/media.service', () => ({ MediaService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/posts/posts.service', () => ({ PostsService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/integrations/integration.service', () => ({
  IntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/agent/agent.graph.service', () => ({ AgentGraphService: class {} }));
vi.mock('@gitroom/nestjs-libraries/short-linking/short.link.service', () => ({ ShortLinkService: class {} }));

import { CopilotController } from '@gitroom/backend/api/routes/copilot.controller';
import { MediaController } from '@gitroom/backend/api/routes/media.controller';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import {
  OPENAI_HELPERS_OFF_MESSAGE,
  openAiHelpersOn,
} from '@gitroom/nestjs-libraries/ours/ai/openai.helpers';
import { OpenAiHelpersGuard } from './openai.helpers.guard';

const guard = new OpenAiHelpersGuard(new Reflector());

const ctx = (
  controller: Type<unknown>,
  handler: (...args: any[]) => unknown,
  method = 'POST'
) => new ExecutionContextHost([{ method }], controller, handler);

const refusal = (context: ExecutionContextHost) => {
  try {
    guard.canActivate(context);
  } catch (e) {
    return e;
  }
  return undefined;
};

const copilot = CopilotController.prototype;
const media = MediaController.prototype;
const posts = PostsController.prototype;

// Every route that reaches OpenAI from the signed-in app
const openAiRoutes: [string, Type<unknown>, (...args: any[]) => unknown][] = [
  ['POST /copilot/chat', CopilotController, copilot.chatAgent],
  ['POST /copilot/agent', CopilotController, copilot.agent],
  ['POST /media/generate-image', MediaController, media.generateImage],
  ['POST /media/generate-image-with-prompt', MediaController, media.generateImageFromText],
  ['POST /posts/generator', PostsController, posts.generatePosts],
  ['POST /posts/separate-posts', PostsController, posts.separatePosts],
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('openAiHelpersOn', () => {
  it('is on only with a non-blank OPENAI_API_KEY', () => {
    expect(openAiHelpersOn({})).toBe(false);
    expect(openAiHelpersOn({ OPENAI_API_KEY: '' })).toBe(false);
    expect(openAiHelpersOn({ OPENAI_API_KEY: '   ' })).toBe(false);
    expect(openAiHelpersOn({ OPENAI_API_KEY: 'sk-test-made-up' })).toBe(true);
  });
});

describe('OpenAiHelpersGuard', () => {
  it.each(openAiRoutes)('answers 503 for %s without a key', (_name, controller, handler) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const error = refusal(ctx(controller, handler));
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toBe(OPENAI_HELPERS_OFF_MESSAGE);
  });

  it.each(openAiRoutes)('leaves %s to upstream with a key', (_name, controller, handler) => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test-made-up');
    expect(guard.canActivate(ctx(controller, handler))).toBe(true);
  });

  it('leaves the other routes of the same controllers alone without a key', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    // reading credits and the saved chat threads never reaches OpenAI
    expect(guard.canActivate(ctx(CopilotController, copilot.calculateCredits, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(CopilotController, copilot.getList, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(CopilotController, copilot.getMessagesList, 'GET'))).toBe(true);
    // uploads, the media library and saving posts
    expect(guard.canActivate(ctx(MediaController, media.uploadServer))).toBe(true);
    expect(guard.canActivate(ctx(MediaController, media.getMedia, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(PostsController, posts.createPost))).toBe(true);
    expect(guard.canActivate(ctx(PostsController, posts.deletePost, 'DELETE'))).toBe(true);
  });

  it('ignores a matching path under another method or controller', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(guard.canActivate(ctx(MediaController, media.generateImage, 'GET'))).toBe(true);
    // the same handler names under a controller with another path
    expect(guard.canActivate(ctx(PostsController, copilot.chatAgent))).toBe(true);
  });

  it('lets non-HTTP contexts through', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const context = ctx(CopilotController, copilot.chatAgent);
    context.setType('rpc');
    expect(guard.canActivate(context)).toBe(true);
  });
});
