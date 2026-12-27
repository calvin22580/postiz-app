// OURS: upstream's email and password sign-in (POST /auth/login) has no
// limit of its own, so a password could be guessed without end. Every
// attempt counts against the account and against the network it comes from
// (login.limit.service.ts) before upstream's handler runs, in one atomic
// step, so simultaneous attempts cannot slip past together. A correct
// password clears the account's counts. Only password sign-ins (provider
// LOCAL) are counted: the other providers send a one-time token, not a
// password. Over a limit, or without Redis, the answer is upstream's
// own failure shape (400, plain text), which its sign-in form shows under
// the email field. Registered as a global interceptor in ours.module.ts, so
// no upstream file changes.
import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable, of, tap } from 'rxjs';
import { LoginLimitService, LOGIN_WINDOW_MINUTES } from '@gitroom/nestjs-libraries/ours/sign-in/login.limit.service';
import { LOGIN_UNAVAILABLE } from '@gitroom/nestjs-libraries/ours/sign-in/unavailable';
import { trialSourceOf } from '@gitroom/backend/ours/trial-signup/trial.signup.controller';

export const TOO_MANY_LOGINS = `Too many sign-in attempts. Please wait up to ${LOGIN_WINDOW_MINUTES} minutes and try again.`;

@Injectable()
export class LoginLimitInterceptor implements NestInterceptor {
  private _logger = new Logger(LoginLimitInterceptor.name);

  constructor(private _reflector: Reflector, private _limits: LoginLimitService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http' || !this.isLogin(context)) return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    if (req.body?.provider !== 'LOCAL') return next.handle();
    const res = http.getResponse<Response>();
    const email = req.body?.email;
    const source = trialSourceOf(req, req.ip);

    let allowed: boolean;
    try {
      allowed = await this._limits.allow(source, email);
    } catch {
      return this.refuse(res, LOGIN_UNAVAILABLE);
    }
    if (!allowed) return this.refuse(res, TOO_MANY_LOGINS);

    // Upstream answers through the response itself: 200 means signed in, 403
    // that the password was right and two-step login wants the code.
    return next.handle().pipe(tap(() => {
      if (res.statusCode === 200 || res.statusCode === 403) this.clear(source, email);
    }));
  }

  // A correct password clears the account's counts. Redis can drop out for a
  // moment, so this tries three times before giving up; the counts then
  // expire with the window. The log names neither the account nor the network.
  private async clear(source: string, email: string) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this._limits.signedIn(source, email);
        return;
      } catch {
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 200 * attempt));
      }
    }
    this._logger.warn('Could not clear sign-in attempt counts after a correct password');
  }

  // Upstream's handler writes its own response, so Nest sends nothing for
  // this route: the refusal is written here, the handler never runs.
  private refuse(res: Response, message: string) {
    res.status(400).type('text/plain').send(message);
    return of(undefined);
  }

  // Nest's own route metadata, independent of URL casing, prefixes and
  // trailing slashes.
  private isLogin(context: ExecutionContext) {
    const handler = context.getHandler();
    return this._reflector.get(PATH_METADATA, context.getClass()) === '/auth' &&
      this._reflector.get(METHOD_METADATA, handler) === RequestMethod.POST &&
      this._reflector.get(PATH_METADATA, handler) === '/login';
  }
}
