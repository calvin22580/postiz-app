// OURS (2026-12-15): only AuthMiddleware's session, user and organisation.
// Bind the displayed review to this request and the exact mounted choices.
import { canSchedule, connectorApproval, type ConnectorCatalogue } from '@gitroom/nestjs-libraries/ours/connector/connector.grant';
import type { ConnectorRevision } from '@gitroom/nestjs-libraries/ours/connector/connector.revision';
import type { OAuthService } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.service';
import type { ApproveOAuthDto } from '@gitroom/nestjs-libraries/dtos/oauth/authorize-oauth.dto';
import { connectorUrl, schedulingAllowed } from '@gitroom/nestjs-libraries/ours/connector/connector.config';
import { ConflictException } from '@nestjs/common';
import type { Organization, User } from '@prisma/client';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

type Review = { client_id?: unknown; redirect_uri?: unknown; code_challenge?: unknown; scope?: unknown };

export function displayedLogin(
  req: Request, user: User, org: Organization, tools: ConnectorCatalogue | undefined,
  request: Review, revision: ConnectorRevision | undefined
) {
  const auth = req?.cookies?.auth || req?.headers?.auth;
  const email = user?.email;
  const { client_id, redirect_uri, code_challenge, scope } = request;
  if (!revision || !tools || typeof auth !== 'string' || !auth || !user?.id || !org?.id || !org.name?.trim() ||
      !email || !/^[^@\s]+@[^@\s]+$/.test(email) ||
      ![client_id, redirect_uri, code_challenge, scope].every(value => typeof value === 'string' && value)) return undefined;

  const account = Array.from(email)[0] + '…' + email.slice(email.indexOf('@'));
  const sign = (data: unknown[]) => createHmac('sha256', auth).update(JSON.stringify(data)).digest('hex');
  // The login check must still match after approval. The separate revision
  // changes as soon as another decision, exchange or disconnect succeeds.
  const check = sign(['assistant-consent-v2', user.id, user.email, org.id, org.name, revision.membershipId,
    connectorUrl(), client_id, redirect_uri, code_challenge, scope, tools]);
  const previous = revision.previous;
  return { account, check, revision: sign([check, previous?.id, previous?.revokedAt,
    previous?.authorizationCode, previous?.accessToken]) };
}

function matches(expected: string, value: unknown) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(value));
}

export async function reviewedApproval(
  choice: unknown, body: ApproveOAuthDto, app: Parameters<typeof connectorApproval>[2],
  req: Request, user: User, org: Organization, oauth: OAuthService
) {
  if (choice === undefined) return undefined;
  const review = choice as { scope?: unknown; consentCheck?: unknown; revision?: unknown };
  const revision = await oauth.connectorRevision(body.client_id, user.id, org.id);
  const tools = oauth.connectorCatalogue?.();
  const expected = displayedLogin(req, user, org, tools, { ...body, scope: review?.scope }, revision);
  if (!expected || !matches(expected.check, review?.consentCheck) || !matches(expected.revision, review?.revision)) {
    throw new ConflictException('Reload to check your sign-in, business and permissions before allowing access.');
  }
  const approval = connectorApproval(choice, body, app);
  // OURS (2026-12-23): only the businesses named for it can allow scheduling.
  if (canSchedule(approval.connectorAccess) && !schedulingAllowed(org.id)) {
    throw new ConflictException('Reload to review the available permissions.');
  }
  if (!tools[approval.connectorAccess]) throw new ConflictException('Reload to review the available permissions.');
  return { ...approval, revision };
}
