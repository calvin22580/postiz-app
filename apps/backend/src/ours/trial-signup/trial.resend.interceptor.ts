// OURS: upstream's activation resend (POST /auth/resend-activation) emails
// any inactive account and says whether an address has one. While the public
// trial sign-up is on, it shares the sign-up's checks and attempt limits and
// gives one answer whatever the account's state. Upstream's handler still
// does the work. Registered as a global interceptor in ours.module.ts only
// with the sign-up, so no upstream file changes and other installations keep
// upstream's route as it is.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { map, Observable } from 'rxjs';
import { publicTrialsOn } from '@gitroom/nestjs-libraries/ours/owner-invite/owner.activation';
import { trialSourceOf } from './trial.signup.controller';
import { TrialSignupService } from './trial.signup.service';

@Injectable()
export class TrialResendInterceptor implements NestInterceptor {
  constructor(private _reflector: Reflector, private _trials: TrialSignupService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    // Match Nest's route, independent of URL casing, prefixes and trailing
    // slashes.
    if (
      context.getType() !== 'http' || !publicTrialsOn() ||
      this._reflector.get(PATH_METADATA, context.getClass()) !== '/auth' ||
      this._reflector.get(PATH_METADATA, context.getHandler()) !== '/resend-activation'
    ) {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<Request>();
    await this._trials.limitResend(request.body?.email, trialSourceOf(request, request.ip));
    // "User not found", "already activated" and a sent email look the same.
    // Upstream's validation errors (400) pass through unchanged.
    return next.handle().pipe(map(() => ({ success: true })));
  }
}
