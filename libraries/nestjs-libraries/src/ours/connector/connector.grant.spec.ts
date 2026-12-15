// OURS (2026-12-14): policy cases for the local assistant. No external calls.
import { bindConsent, currentMember } from './connector.membership';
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
    expect(connectorAccess('pos_example')).toBe('read');
  });

  it('reports a replaced consent as an invalid grant', async () => {
    const repository = {
      connectorMembership: vi.fn().mockResolvedValue({ id: 'member', createdAt: new Date(0) }),
      exchangeCodeForToken: vi.fn().mockRejectedValue({ code: 'P2025' }),
    };
    const auth = { id: 'sample', organizationId: 'business', userId: 'user', createdAt: new Date() };
    const code = await bindConsent(repository, auth.userId, auth.organizationId, connectorCode(read));
    const grant = connectorExchange(code, { resource });
    await expect(consumeConnectorGrant(repository, auth, code, grant))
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

// OURS (2026-12-15): a new invitation is a different membership, even in
// the same millisecond, and even when the old grant was read-only.
describe('assistant membership', () => {
  const auth = { id: 'sample', organizationId: 'business', userId: 'user', createdAt: new Date(10) };
  const member = { id: 'member', createdAt: new Date(0) };
  const invalid = { response: { error: 'invalid_grant' } };

  it.each([read, draft] as const)('requires the original membership for %s codes and tokens', async scope => {
    const repository = { connectorMembership: vi.fn(), exchangeCodeForToken: vi.fn() };
    const issue = () => bindConsent(repository, auth.userId, auth.organizationId, connectorCode(scope));
    repository.connectorMembership.mockResolvedValue(null);
    await expect(issue()).rejects.toMatchObject(invalid);
    repository.connectorMembership.mockResolvedValue(member);
    const code = await issue();
    const exchange = () => consumeConnectorGrant(repository, auth, code, connectorExchange(code, { resource }));
    const replacement = { ...member, id: 'replacement' };
    for (const membership of [null, replacement]) {
      repository.connectorMembership.mockResolvedValue(membership);
      await expect(exchange()).rejects.toMatchObject(invalid);
    }
    expect(repository.exchangeCodeForToken).not.toHaveBeenCalled();
    repository.connectorMembership.mockResolvedValue(member);
    const result = await exchange();
    expect(repository.connectorMembership).toHaveBeenLastCalledWith(auth.userId, auth.organizationId);
    expect((await currentMember(repository, auth, result.access_token))?.id).toBe(member.id);
    repository.connectorMembership.mockResolvedValue(replacement);
    expect(await currentMember(repository, auth, result.access_token)).toBeNull();
  });

  it('requires older uninterrupted membership for historical connector and ordinary grants', async () => {
    const repository = { connectorMembership: vi.fn() };
    for (const value of ['pos_example', connectorExchange(connectorCode(read), { resource }).token]) {
      repository.connectorMembership.mockResolvedValue(member);
      expect((await currentMember(repository, auth, value))?.id).toBe(member.id);
      for (const createdAt of [auth.createdAt, new Date(11)]) {
        repository.connectorMembership.mockResolvedValue({ ...member, createdAt });
        expect(await currentMember(repository, auth, value)).toBeNull();
      }
    }
  });
});
