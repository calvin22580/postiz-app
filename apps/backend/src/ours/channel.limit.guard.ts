// OURS: our plan's channel limit (Milestone 7). Registered as a global guard
// in ours.module.ts, so no upstream file changes: it runs on every upstream
// route that upstream itself marks as adding a channel
// (@CheckPolicies([Create, CHANNEL])), and on connection links. Upstream's own check in
// PermissionsService only runs when Stripe is configured.
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { Organization } from '@prisma/client';
import {
  AbilityPolicy,
  CHECK_POLICIES_KEY,
} from '@gitroom/backend/services/auth/permissions/permissions.ability';
import {
  AuthorizationActions,
  Sections,
} from '@gitroom/backend/services/auth/permissions/permission.exception.class';
import { PlanService } from '@gitroom/nestjs-libraries/ours/plans/plan.service';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';

// Upstream's own guard skips these too: they finish a connection that was
// already counted when it started (OAuth callback, page picker with one page).
const FINISHING_PATHS = ['/integrations/social-connect', '/integrations/provider'];
// A connection link has no signed-in organisation and no @CheckPolicies;
// upstream checks its plan in the handler, so we check ours here.
const CONNECT_LINK_PATH = /\/integrations\/public\/connect\/([^/?]+)\/?$/i;
// Both patterns ignore letter case and allow a trailing slash, as Express's
// routing does.
// The page picker's save, signed in or from a connection link. With several
// pages picked (upstream's multiAdd), every page after the first becomes a
// channel of its own, which the start of the connection didn't count.
const PAGE_SAVE_PATH = /\/integrations\/(public\/)?provider\/[^/]+\/connect\/?$/i;

@Injectable()
export class ChannelLimitGuard implements CanActivate {
  constructor(
    private _reflector: Reflector,
    private _planService: PlanService,
    private _integrationService: IntegrationService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const request: Request & { org?: Organization } = context.switchToHttp().getRequest();
    const link = request.method === 'POST' ? request.path.match(CONNECT_LINK_PATH) : null;
    if (link) {
      return this.checkConnectLink(decodeURIComponent(link[1]));
    }
    if (request.method === 'POST' && PAGE_SAVE_PATH.test(request.path)) {
      return this.checkPageSave(request);
    }
    if (FINISHING_PATHS.some((p) => request.path.toLowerCase().includes(p))) {
      return true;
    }
    const policies =
      this._reflector.get<AbilityPolicy[]>(CHECK_POLICIES_KEY, context.getHandler()) || [];
    const addsChannel = policies.some(
      ([action, section]) =>
        action === AuthorizationActions.Create && section === Sections.CHANNEL
    );
    if (!addsChannel) {
      return true;
    }
    // routes without a signed-in organisation (OAuth callbacks) are checked
    // when the connection starts, which is a signed-in request
    if (!request.org?.id) {
      return true;
    }
    const refresh = typeof request.query?.refresh === 'string' ? request.query.refresh : undefined;
    await this._planService.assertCanAddChannel(request.org.id, refresh);
    return true;
  }

  private async checkPageSave(request: Request & { org?: Organization }) {
    const pages: unknown[] | undefined = Array.isArray(request.body?.pages)
      ? request.body.pages
      : undefined;
    if (!pages) {
      return true;
    }
    // counted like upstream's saveProviderPages: duplicates once, and the
    // login's own row (already a channel) takes the first page. Pages that
    // are already channels are counted too: we can't tell them apart before
    // asking the platform, so a mixed pick may be refused a little early.
    const unique = new Set(pages.map((page) => JSON.stringify(page))).size;
    const newChannels = unique - 1;
    if (newChannels < 1) {
      return true;
    }
    const orgId = request.org?.id || (await this.connectLinkOrganization(request.body?.state));
    if (orgId) {
      await this._planService.assertCanAddChannel(orgId, undefined, newChannels);
    }
    return true;
  }

  // A connection link's save names its organisation by the OAuth state, as
  // upstream's handler reads it. Unknown state: upstream's handler answers.
  private async connectLinkOrganization(state: unknown) {
    if (typeof state !== 'string' || !state) {
      return undefined;
    }
    try {
      return (await ioRedis.get(`organization:${state}`)) || undefined;
    } catch {
      return undefined;
    }
  }

  private async checkConnectLink(token: string) {
    let orgId: string | null | undefined;
    try {
      orgId = await this._integrationService.getConnectLinkOrganization(token);
    } catch {
      // an unknown or expired link: upstream's handler answers that
      return true;
    }
    if (orgId) {
      await this._planService.assertCanAddChannel(orgId);
    }
    return true;
  }
}
