// OURS (2026-12-12): the signed-in business the owner saw must match the
// one the OAuth controller grants access to. No external requests or secrets.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { ValidationPipe } from '@nestjs/common';
import type { Organization, User } from '@prisma/client';
import { ConnectorController } from '@gitroom/backend/ours/connector.controller';
import { OAuthAuthorizedController } from '@gitroom/backend/api/routes/oauth.controller';
import { ApproveOAuthDto } from '@gitroom/nestjs-libraries/dtos/oauth/authorize-oauth.dto';

vi.mock('@gitroom/nestjs-libraries/ours/connector/connector.service', () => ({ ConnectorService: class {} }));
vi.mock('@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service', () => ({ OAuthService: class {} }));
vi.mock('@gitroom/nestjs-libraries/chat/mcp.relay.service', () => ({ McpRelayService: class {} }));
vi.mock('@gitroom/nestjs-libraries/throttler/throttler.provider', () => ({ ThrottlerRealIpGuard: class {} }));

const org = { id: 'business-a', name: 'Example Roofing', users: [{ id: 'other' }] } as unknown as Organization;
const user = { id: 'owner' } as User;
const status = (on: boolean, workspace: Organization = org) => new ConnectorController({
  status: () => ({ on, profileShared: false }),
} as never).status(workspace, user, {} as Request);

describe('business named on the assistant consent page', () => {
  it('shares only the current name and id when enabled', async () => {
    expect(await status(true)).toEqual({
      on: true, profileShared: false, workspace: { id: 'business-a', name: 'Example Roofing' },
    });
    expect(await status(false)).toEqual({ on: false, profileShared: false });
    expect(await status(true, { ...org, name: '  ' })).not.toHaveProperty('workspace');
    expect(await status(true, { ...org, id: '' })).not.toHaveProperty('workspace');
  });

  it('keeps the selected id after validation and aborts authorisation when tabs change business', async () => {
    const info = await status(true);
    if (!('workspace' in info)) throw new Error('Missing workspace');
    const oauth = {
      validateAuthorizationRequest: vi.fn(async () => ({ id: 'app', redirectUrl: 'https://review.invalid/return' })),
      pkceBinding: vi.fn(),
      createAuthorizationCode: vi.fn(async () => 'example'),
    };
    const controller = new OAuthAuthorizedController(oauth as never);
    const choice: ApproveOAuthDto = await new ValidationPipe({ transform: true, whitelist: true }).transform(
      { client_id: 'app', action: 'approve', organization_id: info.workspace.id },
      { type: 'body', metatype: ApproveOAuthDto }
    );
    await expect(controller.approveOrDeny(choice, user, { ...org, id: 'business-b' }, undefined, {} as Request)).rejects.toMatchObject({ status: 409 });
    expect(oauth.createAuthorizationCode).not.toHaveBeenCalled();
    await controller.approveOrDeny(choice, user, org, undefined, {} as Request);
    expect(oauth.createAuthorizationCode).toHaveBeenCalledExactlyOnceWith('app', user.id, org.id, undefined);
  });
});

// OURS (2026-12-15): synthetic AuthMiddleware results, never real sessions.
describe('assistant approval belongs to the displayed login', () => {
  const member = { ...user, email: 'owner@example.invalid' };
  const session = (auth?: string, header?: string) =>
    ({ cookies: { auth }, headers: { auth: header } } as unknown as Request);
  const first = session('first', 'ignored');
  const fresh = session('second');
  const tools = { read: ['integrationList'], draft: ['integrationList', 'saveDraftsForReview'] };
  const connectorRevision = async () => ({ membershipId: 'member', previous: null as null });
  const display = async (req = first, who = member, business = org) => await new ConnectorController({
    status: () => ({ on: true }), consentCatalogue: () => tools, consentRevision: connectorRevision,
  } as never).status(business, who, { ...req, query: { ...body, scope: choice.scope } } as unknown as Request, '2') as
    { consent?: { account: string; check: string; revision: string } };
  const body: ApproveOAuthDto = {
    client_id: 'app', action: 'approve', state: 'original', organization_id: org.id,
    redirect_uri: 'https://assistant.invalid/return', code_challenge: 'challenge', code_challenge_method: 'S256',
  };
  const choice = { resource: 'https://example.invalid/api/connector', scope: 'mcp:read mcp:write', allowWrite: false, allowDelete: false, allowImport: false };
  function setup(catalogue = tools) {
    vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', 'https://example.invalid/api');
    const createAuthorizationCode = vi.fn(async () => 'example');
    const controller = new OAuthAuthorizedController({
      connectorCatalogue: () => catalogue, connectorRevision,
      validateAuthorizationRequest: async () => ({ id: 'app', dynamic: true }),
      createAuthorizationCode,
    } as never);
    return { controller, createAuthorizationCode };
  }
  afterEach(() => vi.unstubAllEnvs());

  it('returns a masked account and opaque check only with a confirmed login', async () => {
    expect(await display()).toEqual({
      on: true, draftSave: true, draftDelete: false, mediaImport: false, profileShared: false,
      lookups: { discord: false, pinterest: false }, workspace: { id: org.id, name: org.name },
      consent: { account: 'o…@example.invalid', check: expect.stringMatching(/^[a-f0-9]{64}$/), revision: expect.any(String) },
    });
    expect(await display(session())).not.toHaveProperty('consent');
    expect(await display(first, { ...member, id: '' })).not.toHaveProperty('consent');
    expect(await display(first, member, { ...org, name: ' ' })).not.toHaveProperty('consent');
  });

  it('refuses a different member even with the same label, a different window, and a fresh login', async () => {
    const { controller, createAuthorizationCode } = setup();
    const { check: proof, revision } = (await display()).consent;
    for (const [who, business, req, consentCheck] of [
      [{ ...member, id: 'colleague' }, org, first, proof],
      [{ ...member, id: 'colleague' }, org, fresh, proof],
      [member, { ...org, name: 'Renamed' }, first, proof],
      [member, { ...org, id: 'other' }, first, proof],
      [member, org, session('different', 'first'), proof],
      [member, org, session(), proof],
      [member, org, fresh, proof],
      [member, org, first, undefined],
      [member, org, first, '0'.repeat(64)],
      [member, org, first, [proof]],
    ] as const) {
      await expect(controller.approveOrDeny({ ...body, organization_id: business.id }, who, business,
        { ...choice, allowWrite: true, consentCheck, revision }, req)).rejects.toMatchObject({ status: 409 });
    }
    expect(createAuthorizationCode).not.toHaveBeenCalled();
  });

  it.each(['read', 'draft'] as const)('refuses a changed %s catalogue before issuing a code', async scope => {
    const { controller, createAuthorizationCode } = setup({ ...tools, [scope]: [...tools[scope], 'addedTool'] });
    const { check: consentCheck, revision } = (await display()).consent;
    await expect(controller.approveOrDeny(body, member, org, { ...choice, allowWrite: true, consentCheck, revision }, first))
      .rejects.toMatchObject({ status: 409 });
    expect(createAuthorizationCode).not.toHaveBeenCalled();
  });

  it.each([false, true])('allows a fresh review with draft access set to %s', async (allowWrite) => {
    const { controller, createAuthorizationCode } = setup();
    const { check: consentCheck, revision } = (await display(fresh)).consent;
    const result = await controller.approveOrDeny(body, member, org, { ...choice, allowWrite, consentCheck, revision }, session(undefined, 'second'));
    expect(createAuthorizationCode).toHaveBeenCalledExactlyOnceWith('app', user.id, org.id,
      expect.objectContaining({ connectorAccess: allowWrite ? 'draft' : 'read' }));
    expect(result.redirect).toBe(body.redirect_uri + '?code=example&state=original');
  });

  it('rejects an old tab, changed request, unavailable extra or stale approval', async () => {
    const { controller, createAuthorizationCode } = setup();
    const { check: consentCheck, revision } = (await display()).consent;
    const approval = { ...choice, allowWrite: true, consentCheck, revision };
    for (const change of [{ revision: undefined }, { revision: '0'.repeat(64) }, { scope: 'mcp:read' },
      { allowImport: true }, { allowDelete: true }]) {
      await expect(controller.approveOrDeny(body, member, org, { ...approval, ...change }, first))
        .rejects.toMatchObject({ status: 409 });
    }
    for (const change of [{ client_id: 'other' }, { code_challenge: 'other' }, { redirect_uri: 'other' }]) {
      await expect(controller.approveOrDeny({ ...body, ...change }, member, org, approval, first))
        .rejects.toMatchObject({ status: 409 });
    }
    expect(createAuthorizationCode).not.toHaveBeenCalled();
  });

  it('offers and accepts scheduling only for a business named for it', async () => {
    const all = { ...tools, 'draft-schedule': [...tools.draft, 'scheduleApprovedDraft'] };
    const approve = async (names: string) => {
      const { controller, createAuthorizationCode } = setup(all);
      vi.stubEnv('OURS_MCP_CONNECTOR_SCHEDULE', names);
      const shown = await new ConnectorController({
        status: () => ({ on: true }), consentCatalogue: () => all, consentRevision: connectorRevision,
      } as never).status(org, member, { ...first, query: { ...body, scope: choice.scope } } as unknown as Request, '2') as
        { scheduling?: unknown; consent: { check: string; revision: string } };
      const { check: consentCheck, revision } = shown.consent;
      const answer = controller.approveOrDeny(body, member, org,
        { ...choice, allowWrite: true, allowSchedule: true, consentCheck, revision }, first);
      return { scheduling: shown.scheduling, answer, createAuthorizationCode };
    };
    const named = await approve(`other, ${org.id}`);
    await named.answer;
    expect(named.scheduling).toEqual({ leastNoticeMinutes: 15, postsADay: 30 });
    expect(named.createAuthorizationCode).toHaveBeenCalledExactlyOnceWith('app', user.id, org.id,
      expect.objectContaining({ connectorAccess: 'draft-schedule' }));
    for (const names of ['', 'other', 'true', '*']) {
      const refused = await approve(names);
      await expect(refused.answer).rejects.toMatchObject({ status: 409 });
      expect(refused.scheduling).toBeUndefined();
      expect(refused.createAuthorizationCode).not.toHaveBeenCalled();
    }
  });

  it('returns an owner rejection without a check or a code, even after a switch', async () => {
    const { controller, createAuthorizationCode } = setup();
    const result = await controller.approveOrDeny({ ...body, action: 'deny', organization_id: undefined },
      { ...member, id: 'other' }, org, choice, fresh);
    expect(result.redirect).toBe(body.redirect_uri + '?error=access_denied&state=original');
    expect(createAuthorizationCode).not.toHaveBeenCalled();
  });
});
