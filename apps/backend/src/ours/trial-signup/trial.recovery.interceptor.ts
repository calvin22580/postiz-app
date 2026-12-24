// OURS: upstream's password reset (POST /auth/forgot) and activation resend
// (POST /auth/resend-activation) email any matching account without a limit,
// and the resend says whether an address has one. Both count against attempt
// limits of their own (apart from the verification codes and from each
// other) and give one answer whatever the account's state, whether or not
// the public trial sign-up is on. While it is on, they also take same-origin
// JSON from our app only and refuse without a ready email setup. Upstream's
// handlers still do the work: the reset link, its token and the activation
// link are upstream's. Registered as a global interceptor in ours.module.ts,
// so no upstream file changes.
import {
  CallHandler, ExecutionContext, Injectable, NestInterceptor, Optional, RequestMethod, ServiceUnavailableException,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { map, Observable } from 'rxjs';
import { publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { checkRequest } from '@gitroom/backend/ours/owner-invite/owner.invite.controller';
import { trialSourceOf } from './trial.signup.controller';
import { RecoveryLimitService } from '@gitroom/nestjs-libraries/ours/trial-signup/recovery.limit.service';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { EMAIL_UNAVAILABLE, mailReady } from '@gitroom/nestjs-libraries/ours/email/mail.ready';
import { TrialSignupService } from './trial.signup.service';

// Upstream's routes on its '/auth' controller: their counters, the fields
// its app sends, and the one answer.
const ROUTES = new Map<string, { kind: 'forgot' | 'resend'; fields: string[]; answer: object }>([
  ['/forgot', { kind: 'forgot', fields: ['email', 'provider'], answer: { forgot: true } }],
  ['/resend-activation', { kind: 'resend', fields: ['email'], answer: { success: true } }],
]);

@Injectable()
export class TrialRecoveryInterceptor implements NestInterceptor {
  constructor(
    private _reflector: Reflector,
    private _limits: RecoveryLimitService,
    private _mail: EmailService,
    // Provided only while the public trial sign-up is on.
    @Optional() private _trials?: TrialSignupService
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const route = context.getType() === 'http' ? this.route(context) : undefined;
    if (!route) return next.handle();
    const request = context.switchToHttp().getRequest<Request>();
    const source = trialSourceOf(request, request.ip);
    if (publicTrialsOn() && this._trials) {
      // Our app's own forms only, refused before anything counts.
      checkRequest(request, route.fields);
      this._trials.assertRecoveryReady(request.body.email);
    }
    // OURS (2026-12-24): the one answer says that an email is on its way. While
    // none can be sent, everyone is told so instead, and nothing counts.
    if (!(await mailReady(this._mail.emailService))) throw new ServiceUnavailableException(EMAIL_UNAVAILABLE);
    await this._limits.count(route.kind, request.body?.email, source);
    // "User not found", "already activated", a sent email and a failed one
    // look the same. Upstream's validation errors (400) pass through
    // unchanged.
    return next.handle().pipe(map(() => route.answer));
  }

  // Nest's own route metadata, independent of URL casing, prefixes and
  // trailing slashes.
  private route(context: ExecutionContext) {
    const handler = context.getHandler();
    if (
      this._reflector.get(PATH_METADATA, context.getClass()) !== '/auth' ||
      this._reflector.get(METHOD_METADATA, handler) !== RequestMethod.POST
    ) return undefined;
    return ROUTES.get(this._reflector.get(PATH_METADATA, handler));
  }
}
