// OURS: upstream's password reset (POST /auth/forgot-return) validates the
// new password with its own DTO, which allows 3 characters. Before upstream's
// handler runs, the new password must also meet our rule
// (OursForgotReturnPasswordDto). Anything else is refused the way Nest's
// ValidationPipe refuses a body (400 with the messages); the reset link is
// not used up. Registered as a global interceptor in ours.module.ts, so no
// upstream file changes.
import {
  BadRequestException, CallHandler, ExecutionContext, Injectable, NestInterceptor, RequestMethod,
} from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Observable } from 'rxjs';
import { OursForgotReturnPasswordDto, RESET_PASSWORD_RULE } from '@gitroom/nestjs-libraries/ours/sign-in/reset.password.dto';

@Injectable()
export class ResetPasswordRuleInterceptor implements NestInterceptor {
  constructor(private _reflector: Reflector) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http' || !this.isReset(context)) return next.handle();
    const body = context.switchToHttp().getRequest<Request>().body;
    // Only the new password: upstream's own validation still checks the
    // rest of the body, as before.
    // validator's byte count throws on text that isn't valid Unicode (a lone
    // surrogate such as \uD800): that is refused with the rule too, not a 500.
    let errors: Awaited<ReturnType<typeof validate>>;
    try {
      errors = await validate(plainToInstance(OursForgotReturnPasswordDto, body ?? {}));
    } catch {
      throw new BadRequestException([RESET_PASSWORD_RULE]);
    }
    const password = errors.find((error) => error.property === 'password');
    if (password) throw new BadRequestException(Object.values(password.constraints ?? {}));
    return next.handle();
  }

  // Nest's own route metadata, independent of URL casing, prefixes and
  // trailing slashes.
  private isReset(context: ExecutionContext) {
    const handler = context.getHandler();
    return this._reflector.get(PATH_METADATA, context.getClass()) === '/auth' &&
      this._reflector.get(METHOD_METADATA, handler) === RequestMethod.POST &&
      this._reflector.get(PATH_METADATA, handler) === '/forgot-return';
  }
}
