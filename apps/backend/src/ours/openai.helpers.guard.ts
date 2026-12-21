// OURS (2026-12-21): upstream's routes that call OpenAI answer 503
// when OPENAI_API_KEY is not set, before anything is sent anywhere. Without
// this, the chat routes never answered (a bare `return` with `@Res()`) and the
// image routes sent the owner's prompt to OpenAI with a dummy key, which
// failed. Registered as a global guard in ours.module.ts, so no upstream file
// changes. With a key set, every route keeps upstream's behaviour. The video
// routes, Auto Post and the HeyGen functions are refused only for the request
// that calls OpenAI.
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import {
  OPENAI_HELPERS_OFF_MESSAGE,
  openAiHelpersOn,
} from '@gitroom/nestjs-libraries/ours/ai/openai.helpers';

// Matched on Nest's route metadata, as CalendarPlanGuard does, so the URL's
// casing, prefix or trailing slash makes no difference. Every route is a POST.
const OPENAI_ROUTES: Record<string, string[]> = {
  // CopilotKit: the editor's chat assistant and upstream's agent screen
  '/copilot': ['/chat', '/agent'],
  // "Generate AI Image" (both) and the design tool's "AI Img" tab (the first)
  '/media': ['/generate-image', '/generate-image-with-prompt'],
  // the post generator and "separate posts"
  '/posts': ['/generator', '/separate-posts'],
  // clipping, whose clips are picked by OpenAI. Upstream's clippingEnabled()
  // counts a key of only spaces as set; this keeps it off like the rest.
  '/clipping': ['/'],
  '/public/v1': ['/clipping'],
};

// "Image Text Slides" writes its slides with OpenAI (images.slides.ts). Its
// `available` flag only hides it from the video list, so a direct request
// would still reach OpenAI once RunPod is set up. Other video types pass.
const OPENAI_VIDEO_TYPE = 'image-text-slides';
const VIDEO_ROUTES: Record<string, string[]> = {
  '/media': ['/generate-video'],
  '/public/v1': ['/generate-video'],
};

// Auto Post's "Autogenerate content" and "Generate Picture?" options: once
// saved, the autopost writes its posts and pictures with OpenAI in the
// background (autopost.service.ts), so saving one is refused. An autopost
// with both options off passes. Creating is a POST, editing a PUT.
const AUTOPOST_ROUTES: Record<string, string> = { POST: '/', PUT: '/:id' };

// HeyGen's "Generate Voice From My Post Text" reads the post's text out with
// OpenAI (heygen.provider.ts). HeyGen's other functions pass.
const THIRD_PARTY_FUNCTION = '/function/:id/:functionName';
const OPENAI_FUNCTIONS = ['generateVoice'];

@Injectable()
export class OpenAiHelpersGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    const controller = this._reflector.get(PATH_METADATA, context.getClass());
    const route = this._reflector.get(PATH_METADATA, context.getHandler());
    const post = request.method === 'POST';
    const callsOpenAi =
      (post && OPENAI_ROUTES[controller]?.includes(route)) ||
      (post &&
        request.body?.type === OPENAI_VIDEO_TYPE &&
        VIDEO_ROUTES[controller]?.includes(route)) ||
      (post &&
        controller === '/third-party' &&
        route === THIRD_PARTY_FUNCTION &&
        OPENAI_FUNCTIONS.includes(String(request.params?.functionName))) ||
      (controller === '/autopost' &&
        AUTOPOST_ROUTES[request.method] === route &&
        Boolean(request.body?.generateContent || request.body?.addPicture));
    if (callsOpenAi && !openAiHelpersOn()) {
      throw new ServiceUnavailableException(OPENAI_HELPERS_OFF_MESSAGE);
    }
    return true;
  }
}
