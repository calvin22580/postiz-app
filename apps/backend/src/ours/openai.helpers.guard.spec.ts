// OURS: OpenAiHelpersGuard against the real NestJS route metadata of
// upstream's CopilotController, MediaController, PostsController,
// PublicIntegrationsController, AutopostController, ThirdPartyController and
// ClippingController. Offline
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
vi.mock('@gitroom/nestjs-libraries/redis/redis.service', () => ({ ioRedis: {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/integration.manager', () => ({ IntegrationManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/integrations/refresh.integration.service', () => ({
  RefreshIntegrationService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/upload/upload.factory', () => ({ UploadFactory: { createStorage: () => ({}) } }));
vi.mock('@gitroom/nestjs-libraries/upload/multer.stream.engine', () => ({ streamUploadOptions: () => ({}) }));
vi.mock('@gitroom/nestjs-libraries/chat/validation.schemas.helper', () => ({ getValidationSchemas: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/users/users.service', () => ({ UsersService: class {} }));
vi.mock('@sentry/nestjs', () => ({ metrics: { count: vi.fn() } }));
vi.mock('nestjs-temporal-core', () => ({ TemporalService: class {} }));
vi.mock('sharp', () => ({ default: vi.fn() }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/autopost/autopost.service', () => ({
  AutopostService: class {},
}));
vi.mock('@gitroom/backend/services/auth/permissions/permissions.service', () => ({
  PermissionsService: class {},
}));
vi.mock('@gitroom/nestjs-libraries/3rdparties/thirdparty.manager', () => ({ ThirdPartyManager: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/clipping/clipping.service', () => ({
  ClippingService: class {},
}));

import { CopilotController } from '@gitroom/backend/api/routes/copilot.controller';
import { MediaController } from '@gitroom/backend/api/routes/media.controller';
import { PostsController } from '@gitroom/backend/api/routes/posts.controller';
import { PublicIntegrationsController } from '@gitroom/backend/public-api/routes/v1/public.integrations.controller';
import { AutopostController } from '@gitroom/backend/api/routes/autopost.controller';
import { ThirdPartyController } from '@gitroom/backend/api/routes/third-party.controller';
import { ClippingController } from '@gitroom/backend/api/routes/clipping.controller';
import {
  OPENAI_HELPERS_OFF_MESSAGE,
  openAiHelpersOn,
} from '@gitroom/nestjs-libraries/ours/ai/openai.helpers';
import { OpenAiHelpersGuard } from './openai.helpers.guard';

const guard = new OpenAiHelpersGuard(new Reflector());

const ctx = (
  controller: Type<unknown>,
  handler: (...args: any[]) => unknown,
  method = 'POST',
  body?: Record<string, unknown>,
  params?: Record<string, string>
) => new ExecutionContextHost([{ method, body, params }], controller, handler);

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
const publicApi = PublicIntegrationsController.prototype;
const autopost = AutopostController.prototype;
const thirdParty = ThirdPartyController.prototype;
const clipping = ClippingController.prototype;

// Both routes that start a video, in the app and in the public API
const videoRoutes: [string, Type<unknown>, (...args: any[]) => unknown][] = [
  ['POST /media/generate-video', MediaController, media.generateVideo],
  ['POST /public/v1/generate-video', PublicIntegrationsController, publicApi.generateVideo],
];
const slides = { type: 'image-text-slides', output: 'vertical', customParams: {} };

// Every route that reaches OpenAI from the signed-in app
const openAiRoutes: [string, Type<unknown>, (...args: any[]) => unknown][] = [
  ['POST /copilot/chat', CopilotController, copilot.chatAgent],
  ['POST /copilot/agent', CopilotController, copilot.agent],
  ['POST /media/generate-image', MediaController, media.generateImage],
  ['POST /media/generate-image-with-prompt', MediaController, media.generateImageFromText],
  ['POST /posts/generator', PostsController, posts.generatePosts],
  ['POST /posts/separate-posts', PostsController, posts.separatePosts],
  ['POST /clipping', ClippingController, clipping.startClipping],
  ['POST /public/v1/clipping', PublicIntegrationsController, publicApi.startClipping],
];

// Saving an autopost: creating (POST) and editing (PUT)
const autopostRoutes: [string, (...args: any[]) => unknown, string][] = [
  ['POST /autopost', autopost.createAutopost, 'POST'],
  ['PUT /autopost/:id', autopost.updateAutopost, 'PUT'],
];
const autopostBody = (generateContent: boolean, addPicture: boolean) => ({
  title: 'Blog',
  url: 'https://example.com/feed.xml',
  content: 'New on the blog',
  onSlot: true,
  syncLast: false,
  active: true,
  generateContent,
  addPicture,
  integrations: [],
});
const voice = { id: 'made-up-id', functionName: 'generateVoice' };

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
    // listing clips
    expect(guard.canActivate(ctx(ClippingController, clipping.getClippings, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(PublicIntegrationsController, publicApi.getClippings, 'GET'))).toBe(true);
  });

  it.each(autopostRoutes)('answers 503 for %s with an AI option without a key', (_name, handler, method) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    for (const body of [autopostBody(true, false), autopostBody(false, true), autopostBody(true, true)]) {
      const error = refusal(ctx(AutopostController, handler, method, body));
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(503);
      expect((error as HttpException).message).toBe(OPENAI_HELPERS_OFF_MESSAGE);
    }
  });

  it.each(autopostRoutes)('leaves %s with both AI options off alone without a key', (_name, handler, method) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(guard.canActivate(ctx(AutopostController, handler, method, autopostBody(false, false)))).toBe(true);
  });

  it.each(autopostRoutes)('leaves %s with an AI option to upstream with a key', (_name, handler, method) => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test-made-up');
    expect(guard.canActivate(ctx(AutopostController, handler, method, autopostBody(true, true)))).toBe(true);
  });

  it('leaves the other Auto Post routes alone without a key', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const body = autopostBody(true, true);
    expect(guard.canActivate(ctx(AutopostController, autopost.getAutoposts, 'GET'))).toBe(true);
    expect(guard.canActivate(ctx(AutopostController, autopost.deleteAutopost, 'DELETE'))).toBe(true);
    expect(guard.canActivate(ctx(AutopostController, autopost.changeActive, 'POST', { active: true }))).toBe(true);
    expect(guard.canActivate(ctx(AutopostController, autopost.sendWebhook))).toBe(true);
    // the AI fields on a route that is not saving an autopost
    expect(guard.canActivate(ctx(PostsController, posts.createPost, 'POST', body))).toBe(true);
    expect(guard.canActivate(ctx(AutopostController, autopost.createAutopost, 'PUT', body))).toBe(true);
  });

  it('answers 503 for HeyGen\'s Generate Voice without a key', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const error = refusal(ctx(ThirdPartyController, thirdParty.callFunction, 'POST', { text: 'Hello' }, voice));
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toBe(OPENAI_HELPERS_OFF_MESSAGE);
  });

  it('leaves HeyGen\'s Generate Voice to upstream with a key', () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test-made-up');
    expect(guard.canActivate(ctx(ThirdPartyController, thirdParty.callFunction, 'POST', { text: 'Hello' }, voice))).toBe(true);
  });

  it('leaves the other third-party functions and routes alone without a key', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    for (const functionName of ['voices', 'avatars', 'listMedia']) {
      expect(
        guard.canActivate(ctx(ThirdPartyController, thirdParty.callFunction, 'POST', {}, { id: 'made-up-id', functionName }))
      ).toBe(true);
    }
    expect(guard.canActivate(ctx(ThirdPartyController, thirdParty.generate, 'POST', {}, { id: 'made-up-id' }))).toBe(true);
    expect(guard.canActivate(ctx(ThirdPartyController, thirdParty.getThirdPartyList, 'GET'))).toBe(true);
  });

  it('ignores a matching path under another method or controller', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(guard.canActivate(ctx(MediaController, media.generateImage, 'GET'))).toBe(true);
    // the same handler names under a controller with another path
    expect(guard.canActivate(ctx(PostsController, copilot.chatAgent))).toBe(true);
  });

  it.each(videoRoutes)('answers 503 for %s with image-text-slides without a key', (_name, controller, handler) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const error = refusal(ctx(controller, handler, 'POST', slides));
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).message).toBe(OPENAI_HELPERS_OFF_MESSAGE);
  });

  it.each(videoRoutes)('leaves %s with image-text-slides to upstream with a key', (_name, controller, handler) => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test-made-up');
    expect(guard.canActivate(ctx(controller, handler, 'POST', slides))).toBe(true);
  });

  it.each(videoRoutes)('leaves %s with other video types or no body alone without a key', (_name, controller, handler) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(guard.canActivate(ctx(controller, handler, 'POST', { ...slides, type: 'seedance' }))).toBe(true);
    expect(guard.canActivate(ctx(controller, handler, 'POST', {}))).toBe(true);
    expect(guard.canActivate(ctx(controller, handler))).toBe(true);
  });

  it('refuses image-text-slides only on the video routes', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    // the same body on other routes of the same controllers, and other public API routes
    expect(guard.canActivate(ctx(MediaController, media.uploadServer, 'POST', slides))).toBe(true);
    expect(guard.canActivate(ctx(PublicIntegrationsController, publicApi.createPost, 'POST', slides))).toBe(true);
    expect(guard.canActivate(ctx(MediaController, media.generateVideo, 'GET', slides))).toBe(true);
  });

  it('lets non-HTTP contexts through', () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const context = ctx(CopilotController, copilot.chatAgent);
    context.setType('rpc');
    expect(guard.canActivate(context)).toBe(true);
  });
});
