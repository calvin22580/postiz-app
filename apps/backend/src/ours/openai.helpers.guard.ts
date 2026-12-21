// OURS (2026-12-21): upstream's signed-in routes that call OpenAI answer 503
// when OPENAI_API_KEY is not set, before anything is sent anywhere. Without
// this, the chat routes never answered (a bare `return` with `@Res()`) and the
// image routes sent the owner's prompt to OpenAI with a dummy key, which
// failed. Registered as a global guard in ours.module.ts, so no upstream file
// changes. With a key set, every route keeps upstream's behaviour.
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
};

@Injectable()
export class OpenAiHelpersGuard implements CanActivate {
  constructor(private _reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }
    const request: Request = context.switchToHttp().getRequest();
    if (request.method !== 'POST') {
      return true;
    }
    const routes =
      OPENAI_ROUTES[this._reflector.get(PATH_METADATA, context.getClass())];
    if (
      routes?.includes(this._reflector.get(PATH_METADATA, context.getHandler())) &&
      !openAiHelpersOn()
    ) {
      throw new ServiceUnavailableException(OPENAI_HELPERS_OFF_MESSAGE);
    }
    return true;
  }
}
