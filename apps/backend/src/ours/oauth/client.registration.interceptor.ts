// OURS: limits on upstream's public OAuth Dynamic Client Registration
// (POST /oauth/register), see client.registration.limit.ts. A registration
// with a field that is too large is refused first, uncounted (400, RFC 7591's
// invalid_redirect_uri or invalid_client_metadata). A body with no list of
// redirect addresses is left to upstream's validation, uncounted. Over a
// limit the answer is 429; without Redis, 503; both with Retry-After and
// RFC 7591's { error, error_description } shape. Upstream's handler and
// validation still do the rest. Registered as a global interceptor in
// ours.module.ts, so no upstream file changes.
import {
  CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor, RequestMethod, ServiceUnavailableException,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { ClientRegistrationLimitService, REGISTER_WINDOW_MINUTES } from '@gitroom/nestjs-libraries/ours/oauth/client.registration.limit';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

@Injectable()
export class ClientRegistrationInterceptor implements NestInterceptor {
  constructor(private _reflector: Reflector, private _limits: ClientRegistrationLimitService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http' || !this.isRegister(context)) return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const oversized = this._limits.oversized(req.body);
    if (oversized) {
      const error = oversized.field === 'redirect_uris' ? 'invalid_redirect_uri' : 'invalid_client_metadata';
      throw new HttpException({ error, error_description: oversized.reason }, HttpStatus.BAD_REQUEST);
    }
    if (!this._limits.counts(req.body)) return next.handle();

    let allowed: boolean;
    try {
      allowed = await this._limits.allow(trialSourceOf(req, req.ip));
    } catch (e) {
      if (!(e instanceof ServiceUnavailableException)) throw e;
      res.setHeader('Retry-After', '60');
      throw new HttpException(
        { error: 'temporarily_unavailable', error_description: 'Client registration is not available right now. Please try again in a minute.' },
        HttpStatus.SERVICE_UNAVAILABLE
      );
    }
    if (!allowed) {
      res.setHeader('Retry-After', String(REGISTER_WINDOW_MINUTES * 60));
      throw new HttpException(
        { error: 'too_many_requests', error_description: 'Too many client registrations. Please try again later.' },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
    return next.handle();
  }

  // Nest's own route metadata, independent of URL casing, prefixes and
  // trailing slashes.
  private isRegister(context: ExecutionContext) {
    const handler = context.getHandler();
    return this._reflector.get(PATH_METADATA, context.getClass()) === '/oauth' &&
      this._reflector.get(METHOD_METADATA, handler) === RequestMethod.POST &&
      this._reflector.get(PATH_METADATA, handler) === '/register';
  }
}
