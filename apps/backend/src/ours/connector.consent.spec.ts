// OURS (2026-12-12): the signed-in business the owner saw must match the
// one the OAuth controller grants access to. No external requests or secrets.
import { describe, expect, it, vi } from 'vitest';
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
} as never).status(workspace);

describe('business named on the assistant consent page', () => {
  it('shares only the current name and id when enabled', () => {
    expect(status(true)).toEqual({
      on: true, profileShared: false, workspace: { id: 'business-a', name: 'Example Roofing' },
    });
    expect(status(false)).toEqual({ on: false, profileShared: false });
    expect(status(true, { ...org, name: '  ' })).not.toHaveProperty('workspace');
    expect(status(true, { ...org, id: '' })).not.toHaveProperty('workspace');
  });

  it('keeps the selected id after validation and aborts authorisation when tabs change business', async () => {
    const info = status(true);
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
    await expect(controller.approveOrDeny(choice, user, { ...org, id: 'business-b' })).rejects.toMatchObject({ status: 409 });
    expect(oauth.createAuthorizationCode).not.toHaveBeenCalled();
    await controller.approveOrDeny(choice, user, org);
    expect(oauth.createAuthorizationCode).toHaveBeenCalledExactlyOnceWith('app', user.id, org.id, undefined);
  });
});
