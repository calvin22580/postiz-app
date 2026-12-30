// OURS (2026-12-27): once one of upstream's routes has changed something about
// an account, the people it belongs to are told by email
// (ours/account-notices/account.notices.service.ts). Upstream's handlers do
// the work as before; only a success is followed up, and nothing here changes
// their answer. Registered as a global interceptor in ours.module.ts, so no
// upstream file changes.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Organization, User } from '@prisma/client';
import { Request } from 'express';
import { mergeMap, Observable, tap } from 'rxjs';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AccountNoticesService } from '@gitroom/nestjs-libraries/ours/account-notices/account.notices.service';

type Change = 'password' | 'channels' | 'channels-by-state' | 'assistant' | 'deleted';

// Controller, method and path exactly as upstream declares them. The two
// "by state" routes have no signed-in business: the state of the connection
// says which one it is for.
const ROUTES: [string, RequestMethod, string, Change][] = [
  ['/auth', RequestMethod.POST, '/forgot-return', 'password'],
  ['/integrations', RequestMethod.POST, '/social-connect/:integration', 'channels-by-state'],
  ['/integrations', RequestMethod.POST, '/public/provider/:id/connect', 'channels-by-state'],
  ['/integrations', RequestMethod.POST, '/provider/:id/connect', 'channels'],
  ['/integrations', RequestMethod.DELETE, '/', 'channels'],
  ['/public/v1', RequestMethod.DELETE, '/integrations/:id', 'channels'],
  ['/oauth', RequestMethod.POST, '/authorize', 'assistant'],
  ['/user', RequestMethod.POST, '/delete-account', 'deleted'],
  ['/user', RequestMethod.POST, '/delete-account-link', 'deleted'],
];

@Injectable()
export class AccountNoticesInterceptor implements NestInterceptor {
  constructor(private _reflector: Reflector, private _notices: AccountNoticesService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const change = context.getType() === 'http' ? this.change(context) : undefined;
    if (!change) return next.handle();
    const request = context.switchToHttp().getRequest<Request & { org?: Organization; user?: User }>();

    if (change === 'password') {
      return next.handle().pipe(
        mergeMap(async (answer: { reset?: boolean }) => {
          const id = answer?.reset && this.resetBy(request.body?.token);
          if (id) await this._notices.passwordChanged(id);
          return answer;
        })
      );
    }

    if (change === 'assistant') {
      const { org, user, body } = request;
      return next.handle().pipe(
        tap(() => {
          if (org && user && body?.action === 'approve') void this._notices.assistantConnected(user.email, org.id, body.client_id);
        })
      );
    }

    if (change === 'deleted') {
      // read now: deleting the account clears it
      const email = request.user?.email;
      return next.handle().pipe(tap(() => { if (email) void this._notices.accountDeleted(email); }));
    }

    const orgId = change === 'channels' ? request.org?.id : await this.businessOf(request.body?.state);
    if (!orgId) return next.handle();
    const before = await this._notices.channels(orgId);
    return next.handle().pipe(tap(() => void this._notices.channelsChanged(orgId, before)));
  }

  // Nest's own route metadata, independent of URL casing, prefixes and
  // trailing slashes.
  private change(context: ExecutionContext) {
    const handler = context.getHandler();
    const controller = this._reflector.get(PATH_METADATA, context.getClass());
    const method = this._reflector.get(METHOD_METADATA, handler);
    const path = this._reflector.get(PATH_METADATA, handler);
    return ROUTES.find(([on, by, at]) => on === controller && by === method && at === path)?.[3];
  }

  // Upstream has just accepted this link, which may have run out while the
  // password was being saved.
  private resetBy(token: string) {
    try {
      return (AuthChecker.verifyJWT(token, { ignoreExpiration: true }) as { id?: string }).id;
    } catch {
      return undefined;
    }
  }

  private async businessOf(state: unknown) {
    if (typeof state !== 'string' || !state) return undefined;
    return ioRedis.get(`organization:${state}`).catch(() => undefined);
  }
}
