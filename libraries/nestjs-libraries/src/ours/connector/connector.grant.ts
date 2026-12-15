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
export type ConnectorScope = typeof READ | typeof DRAFT;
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
  validateBinding(body, app);
  checkResource(choice.resource);
  const requested = requestedScope(choice.scope);
  return {
    connectorScope: choice.allowWrite ? requested : READ,
    codeChallenge: body.code_challenge,
    codeChallengeMethod: body.code_challenge_method,
    redirectUri: body.redirect_uri,
  };
}

// OURS (2026-12-15): use the exact registries mounted by this server.
// Sorting makes the binding stable across restarts and replicas. The
// displayed check covers both choices. A bearer covers its own scope only.
export type ConnectorCatalogue = { read: readonly string[]; draft: readonly string[] };

export function connectorCatalogue(read: object, draft: object): ConnectorCatalogue {
  return { read: Object.keys(read).sort(), draft: Object.keys(draft).sort() };
}

// Like upstream's psc_/psh_ partition, these are opaque random codes and
// tokens. The existing repository stores and matches the *whole* encrypted
// value, including the namespace, scope and exact resource fingerprint.
// No independently trusted claims, alternate lookup or in-memory grant map.
const CODE = 'kcc1_';
const TOKEN = 'kct1_';
// Keep the namespaces reserved so older codes and bearers never fall
// through to ordinary OAuth. Their URL-only fingerprints cannot match.
function audience(scope: ConnectorScope, tools: ConnectorCatalogue) {
  // A draft code may narrow to read, so bind both sets in that case.
  const names = scope === DRAFT ? [tools.read, tools.draft] : [tools.read];
  return createHash('sha256').update(JSON.stringify([connectorUrl(), scope, names])).digest('base64url');
}

function issue(prefix: string, scope: ConnectorScope, tools: ConnectorCatalogue, size: number) {
  return prefix + (scope === DRAFT ? 'rw_' : 'r_') + audience(scope, tools) + '_' + makeSecureId(size);
}

export function connectorCode(scope: ConnectorScope, tools: ConnectorCatalogue | undefined) {
  if (!tools) throw new BadRequestException({ error: 'invalid_grant' });
  return issue(CODE, scope, tools, 32);
}

export const isConnectorToken = (token: string) => token.startsWith(TOKEN);

function boundScope(value: string, prefix: string, tools: ConnectorCatalogue | undefined) {
  if (!tools || !connectorOn() || !issuerIfSet()) return null;
  if (value.startsWith(prefix + 'r_' + audience(READ, tools) + '_')) return READ;
  if (value.startsWith(prefix + 'rw_' + audience(DRAFT, tools) + '_')) return DRAFT;
  return null;
}

// Called only after the full code has matched its client, PKCE and redirect.
export function connectorExchange(
  code: string, request: Request | undefined, current?: () => ConnectorCatalogue | undefined
) {
  if (!code.startsWith(CODE)) return undefined;
  checkResource(request?.resource);
  const tools = current?.();
  const granted = boundScope(code, CODE, tools);
  if (!granted || !tools) throw new BadRequestException({ error: 'invalid_grant' });
  const scope = request?.scope === undefined ? granted : requestedScope(request.scope);
  if (scope === DRAFT && granted !== DRAFT) throw new BadRequestException({ error: 'invalid_scope' });
  return { token: issue(TOKEN, scope, tools, 40), scope };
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
  try {
    await repository.exchangeCodeForToken(auth.id, AuthService.fixedEncryption(token), {
      organizationId: auth.organizationId, userId: auth.userId, membershipId: member.id,
      authorizationCode: AuthService.fixedEncryption(code),
    });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') {
      throw new BadRequestException({ error: 'invalid_grant' });
    }
    throw error;
  }
  return { access_token: token, token_type: 'bearer', scope: grant.scope };
}

// The namespace and current tool set are necessary but never sufficient.
// The complete bearer must also match an unrevoked row and its membership.
export function connectorAccess(token: string, tools: ConnectorCatalogue | undefined) {
  const scope = boundScope(token, TOKEN, tools);
  return scope === DRAFT ? 'draft' : scope === READ ? 'read' : null;
}
