// OURS (2026-12-14): policy cases for the local assistant. No external calls.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  connectorAccess, connectorApproval, connectorCode, connectorConsent, connectorExchange, consumeConnectorGrant,
} from './connector.grant';

const backend = 'https://example.invalid/api';
const resource = backend + '/connector';
const read = 'mcp:read';
const draft = 'mcp:read mcp:write';
const app = { dynamic: false, redirectUrl: 'https://assistant.invalid/return' };
const binding = {
  organization_id: 'sample', redirect_uri: app.redirectUrl,
  code_challenge: 'sample-challenge', code_challenge_method: 'S256',
};

beforeEach(() => {
  vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
  vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', backend);
});
afterEach(() => vi.unstubAllEnvs());

describe('assistant consent', () => {
  it('defaults to read and requires both a request and an owner choice for draft access', () => {
    expect(connectorConsent('1', { resource, ...binding }, app)).toEqual({ connector: { resource, scope: read } });
    for (const [scope, allowWrite, grant] of [
      [read, false, read], [read, true, read], [draft, false, read], ['mcp:write mcp:read', true, draft],
    ] as const) {
      expect(connectorApproval({ resource, scope, allowWrite }, binding, app)).toEqual({
        connectorScope: grant, redirectUri: app.redirectUrl,
        codeChallenge: binding.code_challenge, codeChallengeMethod: 'S256',
      });
    }
  });

  it('uses only the two supported permission sets and the configured URL', () => {
    for (const scope of ['', 'mcp:write', 'mcp:read email']) {
      expect(() => connectorConsent('1', { resource, scope, ...binding }, app)).toThrow();
    }
    for (const other of [undefined, backend, resource + '/']) {
      expect(() => connectorConsent('1', { resource: other, ...binding }, app)).toThrow();
      expect(() => connectorApproval({ resource: other, scope: read, allowWrite: false }, binding, app)).toThrow();
    }
  });

  it('keeps upstream approval, code exchange and existing owner connections separate', () => {
    expect(connectorConsent(undefined, {}, app)).toEqual({});
    expect(connectorApproval(undefined, {}, app)).toBeUndefined();
    expect(connectorExchange('ordinary', { resource: backend })).toBeUndefined();
    expect(connectorAccess('pos_example')).toBe('legacy');
  });

  it('reports a replaced consent as an invalid grant', async () => {
    const repository = { exchangeCodeForToken: vi.fn().mockRejectedValue({ code: 'P2025' }) };
    const grant = connectorExchange(connectorCode(read), { resource });
    await expect(consumeConnectorGrant(repository, { id: 'sample', organizationId: 'business' }, 'sample', grant))
      .rejects.toMatchObject({ response: { error: 'invalid_grant' } });
  });

  it('accepts only the original resource and allows exchange to narrow permissions', () => {
    const code = connectorCode(draft);
    const narrowed = connectorExchange(code, { resource, scope: read });
    expect(narrowed.scope).toBe(read);
    expect(connectorAccess(narrowed.token)).toBe('read');
    const readCode = connectorCode(read);
    expect(() => connectorExchange(readCode, { resource, scope: draft })).toThrow();
    expect(() => connectorExchange(readCode, {})).toThrow();
    expect(() => connectorExchange(readCode, { resource: backend })).toThrow();
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', backend + '/v2');
    expect(() => connectorExchange(readCode, { resource: backend + '/v2/connector' })).toThrow();
    expect(connectorAccess(narrowed.token)).toBeNull();
  });
});
