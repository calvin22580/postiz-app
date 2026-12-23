// OURS (2026-12-14): scope and audience for new assistant grants only.
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import type { OAuthRepository } from '@gitroom/nestjs-libraries/database/prisma/oauth/oauth.repository';
import { makeSecureId } from '@gitroom/nestjs-libraries/services/make.secure.id';
import { bindMembership, currentMember } from './connector.membership';
import { connectorOn, connectorUrl, issuerIfSet } from './connector.config';

const READ = 'mcp:read';
const DRAFT = 'mcp:read mcp:write';
type ConnectorScope = typeof READ | typeof DRAFT;
type Request = { resource?: unknown; scope?: unknown };
type Client = { dynamic: boolean; redirectUrl: string };
type Binding = { code_challenge?: string; code_challenge_method?: string; redirect_uri?: string };

function validateBinding(body: Binding, app: Client) {
  if (!body.code_challenge || body.code_challenge_method !== 'S256' ||
      !body.redirect_uri || (!app.dynamic && app.redirectUrl !== body.redirect_uri)) {
    throw new BadRequestException({ error: 'invalid_request' });
  }
}

// All our tools need read access. A write-only request must never imply read.
function requestedScope(scope: unknown): ConnectorScope {
  if (scope === undefined) return READ;
  if (typeof scope === 'string') {
    const scopes = new Set(scope.split(' '));
    if (scopes.has(READ) && [...scopes].every(s => s === READ || s === 'mcp:write')) {
      return scopes.has('mcp:write') ? DRAFT : READ;
    }
  }
  throw new BadRequestException({ error: 'invalid_scope' });
}

function checkResource(resource: unknown) {
  if (!connectorOn() || !issuerIfSet() || resource !== connectorUrl()) {
    throw new BadRequestException({ error: 'invalid_target' });
  }
  return resource;
}

// Only the dedicated consent page asks for this response. Ordinary upstream
// authorisations (including self-hosted requests) have no such marker.
export function connectorConsent(marker: unknown, query: Request & Binding, app: Client) {
  if (marker === undefined) return {};
  if (marker !== '1') throw new BadRequestException({ error: 'invalid_request' });
  validateBinding(query, app);
  return { connector: { resource: checkResource(query.resource), scope: requestedScope(query.scope) } };
}

export function connectorApproval(
  choice: unknown,
  body: Binding & { organization_id?: string },
  app: Client
) {
  if (choice === undefined) return undefined;
  if (!choice || typeof choice !== 'object' || !('resource' in choice) || !('scope' in choice) ||
      !('allowWrite' in choice) || typeof choice.allowWrite !== 'boolean' || !body.organization_id) {
    throw new BadRequestException({ error: 'invalid_request' });
  }
  if (!('allowDelete' in choice) || typeof choice.allowDelete !== 'boolean' ||
      !('allowImport' in choice) || typeof choice.allowImport !== 'boolean') {
    throw new BadRequestException({ error: 'invalid_request' });
  }
  // OURS (2026-12-23): missing from a consent page opened before this choice.
  const allowSchedule = 'allowSchedule' in choice ? choice.allowSchedule : false;
  if (typeof allowSchedule !== 'boolean') throw new BadRequestException({ error: 'invalid_request' });
  validateBinding(body, app);
  checkResource(choice.resource);
  const requested = requestedScope(choice.scope);
  const draft = choice.allowWrite && requested === DRAFT;
  if (!draft && (choice.allowDelete || choice.allowImport || allowSchedule)) {
    throw new BadRequestException({ error: 'invalid_scope' });
  }
  const saving = choice.allowDelete ? (choice.allowImport ? 'both' : 'remove')
    : choice.allowImport ? 'import' : 'draft';
  const connectorAccess: ConnectorAccess = !draft ? 'read'
    : allowSchedule ? `${saving}-schedule` : saving;
  return {
    connectorAccess,
    codeChallenge: body.code_challenge,
    codeChallengeMethod: body.code_challenge_method,
    redirectUri: body.redirect_uri,
  };
}

// OURS (2026-12-15): these are internal catalogue keys, never OAuth scopes.
// Only mounted combinations can be granted. A code can narrow to read.
// OURS (2026-12-23): scheduling has levels of its own, so the tools it adds
// never change what an earlier connection was approved for.
const accessLevels = [
  'read', 'draft', 'remove', 'import', 'both',
  'draft-schedule', 'remove-schedule', 'import-schedule', 'both-schedule',
] as const;
export type ConnectorAccess = typeof accessLevels[number];
export const canSchedule = (access: ConnectorAccess) => access.endsWith('-schedule');
export type ConnectorCatalogue = Partial<Record<ConnectorAccess, readonly string[]>> & {
  read: readonly string[];
};

// OURS (2026-12-15): canonicalise once when mounting each tool set.
export const catalogueNames = (tools: object) => Object.keys(tools).sort();

// Reserve both namespaces even for obsolete grants. Keep exact read grants
// compatible, but never map a former combined draft grant onto a new choice.
const CODE = 'kcc1_';
const TOKEN = 'kct1_';

function binding(prefix: string, access: ConnectorAccess, tools: ConnectorCatalogue) {
  const names = tools[access];
  if (!names) return null;
  const read = access === 'read';
  const audience = read ? [connectorUrl(), READ, [tools.read]]
    : [connectorUrl(), DRAFT, access, [tools.read, names]];
  const hash = createHash('sha256').update(JSON.stringify(audience)).digest('base64url');
  return prefix + (read ? 'r' : access) + '_' + hash + '_';
}

export function connectorCode(access: ConnectorAccess, tools: ConnectorCatalogue | undefined) {
  const bound = tools && binding(CODE, access, tools);
  if (!bound) throw new BadRequestException({ error: 'invalid_grant' });
  return bound + makeSecureId(32);
}

export const isConnectorToken = (token: string) => token.startsWith(TOKEN);

function boundAccess(value: string, prefix: string, tools: ConnectorCatalogue | undefined) {
  if (!tools || !connectorOn() || !issuerIfSet()) return null;
  return accessLevels.find(access => {
    const bound = binding(prefix, access, tools);
    return bound && value.startsWith(bound);
  }) ?? null;
}

// Called only after the full code has matched its client, PKCE and redirect.
export function connectorExchange(
  code: string, request: Request | undefined, current?: () => ConnectorCatalogue | undefined
) {
  if (!code.startsWith(CODE)) return undefined;
  checkResource(request?.resource);
  const tools = current?.();
  const granted = boundAccess(code, CODE, tools);
  if (!granted || !tools) throw new BadRequestException({ error: 'invalid_grant' });
  const scope = request?.scope === undefined
    ? (granted === 'read' ? READ : DRAFT) : requestedScope(request.scope);
  if (scope === DRAFT && granted === 'read') throw new BadRequestException({ error: 'invalid_scope' });
  const access = scope === READ ? 'read' : granted;
  return { token: binding(TOKEN, access, tools) + makeSecureId(40), scope };
}

// OURS (2026-12-15): either flow can replace the other between the code
// lookup and consumption. Only a lost conditional write is an invalid grant.
export async function consumeCloudCode(
  repository: Pick<OAuthRepository, 'exchangeCodeForToken'>,
  auth: { id: string; organizationId: string; userId: string },
  grant: { encryptedCode: string; encryptedToken: string; membershipId: string | null }
) {
  try {
    return await repository.exchangeCodeForToken(auth.id, grant.encryptedToken, {
      organizationId: auth.organizationId, userId: auth.userId, membershipId: grant.membershipId,
      authorizationCode: grant.encryptedCode,
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') {
      throw new BadRequestException({ error: 'invalid_grant' });
    }
    throw error;
  }
}

// A second consent can replace the code between the read and the update.
// Consume only this business's still-current grant and never return the
// upstream identity, billing or refresh fields for assistant consent.
export async function consumeConnectorGrant(
  repository: Pick<OAuthRepository, 'exchangeCodeForToken' | 'connectorMembership'>,
  auth: { id: string; organizationId: string; userId: string },
  code: string,
  grant: { token: string; scope: ConnectorScope }
) {
  // OURS (2026-12-15): removal and re-invitation require fresh consent.
  const member = await currentMember(repository, auth, code);
  if (!member) throw new BadRequestException({ error: 'invalid_grant' });
  const token = bindMembership(grant.token, member.id);
  await consumeCloudCode(repository, auth, {
    encryptedToken: AuthService.fixedEncryption(token), encryptedCode: AuthService.fixedEncryption(code),
    membershipId: member.id,
  });
  return { access_token: token, token_type: 'bearer', scope: grant.scope };
}

// The namespace and current tool set are necessary but never sufficient.
// The complete bearer must also match an unrevoked row and its membership.
export function connectorAccess(token: string, tools: ConnectorCatalogue | undefined) {
  return boundAccess(token, TOKEN, tools);
}
