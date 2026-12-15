// OURS (2026-12-12): the signed-in assistant screen and connected apps.
// Only the calendar editor can schedule an assistant draft.
import { Body, ConflictException, Controller, Delete, Get, GoneException, Header, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { displayedLogin } from './connector.consent';
import { createHmac } from 'node:crypto';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Organization, User } from '@prisma/client';
import { GetOrgFromRequest } from '@gitroom/nestjs-libraries/user/org.from.request';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { ConnectorService } from '@gitroom/nestjs-libraries/ours/connector/connector.service';

// OURS (2026-12-14): another tab can change both session cookies. The
// request identity is authoritative. Never use body IDs as query scope.
type ReviewContext = { userId: string; orgId: string };
// OURS (2026-12-15): tie this preview to the same authenticated session
// even across a fresh login as the same person. AuthMiddleware runs first.
type DraftVersion = { handle: string; updatedAt: string };
function editorCheck(req: Request, org: Organization, user: User, draft: DraftVersion) {
  const auth = req.cookies?.auth || req.headers.auth;
  if (!auth || typeof auth !== 'string') return undefined;
  return createHmac('sha256', auth)
    .update(JSON.stringify(['assistant-editor', user.id, org.id, org.name, draft.handle, draft.updatedAt]))
    .digest('hex');
}

function checkContext(org: Organization, user: User, expected: ReviewContext) {
  if (!org?.id || !user?.id || !org.name?.trim() ||
      expected?.orgId !== org.id || expected?.userId !== user.id) {
    throw new ConflictException('Reload the page to check your account and business.');
  }
}

@ApiTags('Assistant connector')
@Controller('/ours/connector')
export class ConnectorController {
  constructor(private _connectorService: ConnectorService) {}

  // OURS (2026-12-15): the menu needs no account label or consent check.
  @Get('/status')
  @Header('Cache-Control', 'private, no-store')
  status(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Req() req: Request,
    @Query('consent') consent?: string
  ) {
    const status = this._connectorService.status();
    if (!status.on || !org?.id || !org.name?.trim()) return status;
    const login = consent === '1' && displayedLogin(req, user, org);
    return {
      ...status, workspace: { id: org.id, name: org.name },
      ...(login ? { consent: login } : {}),
    };
  }

  @Get('/')
  @Header('Cache-Control', 'private, no-store')
  async overview(@GetOrgFromRequest() org: Organization, @GetUserFromRequest() user: User, @Req() req: Request) {
    if (!org?.id || !user?.id) throw new ConflictException('Reload to check your account.');
    const overview = await this._connectorService.overview(org.id, user.id);
    if (!overview.on) return overview;
    return {
      ...overview, userId: user.id, workspace: { id: org.id, name: org.name },
      waiting: overview.waiting.map(post => ({ ...post, editorCheck: editorCheck(req, org, user, post) })),
    };
  }

  // Read only. Keep the version and session check out of URLs.
  @Post('/editor')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async editor(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Req() req: Request,
    @Body() expected: ReviewContext & DraftVersion & { editorCheck: string }
  ) {
    checkContext(org, user, expected);
    if (!expected.editorCheck || expected.editorCheck !== editorCheck(req, org, user, expected)) {
      throw new ConflictException('Refresh the draft to check your session.');
    }
    return this._connectorService.editor(org.id, expected.handle, expected.updatedAt);
  }

  // Old pages may still send this request. Never look up the draft or
  // check scheduling allowances, even when the connector is switched off.
  @Post('/posts/:group/approve')
  approve(): never {
    throw new GoneException(
      'Quick approval is no longer available. Open the draft in the calendar editor to review and schedule it.'
    );
  }

  @Delete('/posts/:group')
  deleteWaiting(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('group') group: string,
    @Body() expected: ReviewContext & { id: string; updatedAt: string }
  ) {
    checkContext(org, user, expected);
    return this._connectorService.deleteWaiting(org.id, group, { id: expected.id, updatedAt: expected.updatedAt });
  }

  @Delete('/connections/:id')
  disconnect(
    @GetOrgFromRequest() org: Organization,
    @GetUserFromRequest() user: User,
    @Param('id') id: string,
    @Body() expected: ReviewContext
  ) {
    checkContext(org, user, expected);
    return this._connectorService.disconnect(org.id, user.id, id);
  }
}
