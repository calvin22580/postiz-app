// OURS (2026-12-14): policy cases for the local assistant. No external calls.
import { createHash } from 'node:crypto';
import { bindConsent, currentMember } from './connector.membership';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  catalogueNames, connectorAccess, connectorApproval, connectorCode, connectorConsent, connectorExchange, connectorGrant, consumeConnectorGrant,
} from './connector.grant';

const tools = { read: ['integrationList'], draft: ['integrationList', 'saveDraftsForReview'] };
const neither = { allowDelete: false, allowImport: false };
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
      expect(connectorApproval({ resource, scope, allowWrite, ...neither }, binding, app)).toEqual({
        connectorAccess: grant === read ? 'read' : 'draft', redirectUri: app.redirectUrl,
        codeChallenge: binding.code_challenge, codeChallengeMethod: 'S256',
      });
    }
  });

  it('refuses malformed extras, legacy bodies and extras without draft consent', () => {
    const base = { scope: draft, resource, allowWrite: true };
    for (const choice of [base, { ...base, allowImport: false }, { ...base, ...neither, allowImport: 'true' },
      { ...base, ...neither, allowDelete: [false] }, { ...base, ...neither, scope: read, allowDelete: true },
      { ...base, ...neither, allowWrite: false, allowImport: true }]) {
      expect(() => connectorApproval(choice, binding, app)).toThrow();
    }
  });

  it('grants scheduling only as its own extra on top of saving drafts', () => {
    const base = { scope: draft, resource, allowWrite: true, ...neither };
    const level = (choice: object) => connectorApproval({ ...base, ...choice }, binding, app).connectorAccess;
    expect(level({})).toBe('draft');
    expect(level({ allowSchedule: false })).toBe('draft');
    expect(level({ allowSchedule: true })).toBe('draft-schedule');
    expect(level({ allowSchedule: true, allowDelete: true })).toBe('remove-schedule');
    expect(level({ allowSchedule: true, allowImport: true })).toBe('import-schedule');
    expect(level({ allowSchedule: true, allowDelete: true, allowImport: true })).toBe('both-schedule');
    for (const choice of [{ allowSchedule: 'true' }, { allowSchedule: null }, { allowSchedule: true, allowWrite: false },
      { allowSchedule: true, scope: read }]) {
      expect(() => level(choice)).toThrow();
    }
  });

  it('uses only the two supported permission sets and the configured URL', () => {
    for (const scope of ['', 'mcp:write', 'mcp:read email']) {
      expect(() => connectorConsent('1', { resource, scope, ...binding }, app)).toThrow();
    }
    for (const other of [undefined, backend, resource + '/']) {
      expect(() => connectorConsent('1', { resource: other, ...binding }, app)).toThrow();
      expect(() => connectorApproval({ resource: other, scope: read, allowWrite: false, ...neither }, binding, app))
        .toThrow(expect.objectContaining({ response: { error: 'invalid_target' } }));
    }
  });

  it('keeps upstream approval, code exchange and existing owner connections separate', () => {
    expect(connectorConsent(undefined, {}, app)).toEqual({});
    expect(connectorApproval(undefined, {}, app)).toBeUndefined();
    const current = vi.fn();
    expect(connectorExchange('ordinary', { resource: backend }, current)).toBeUndefined();
    expect(current).not.toHaveBeenCalled();
    expect(connectorAccess('pos_example', tools)).toBeNull();
  });

  it('binds actual tool names independently of their registration order', () => {
    const first = { integrationList: {}, saveDraftsForReview: {} };
    const second = { saveDraftsForReview: {}, integrationList: {} };
    expect(Object.keys(second)).not.toEqual(Object.keys(first));
    const reordered = { ...tools, draft: catalogueNames(second) };
    const code = connectorCode('draft', { ...tools, draft: catalogueNames(first) });
    const full = connectorExchange(code, { resource }, () => reordered);
    const narrowed = connectorExchange(code, { resource, scope: read }, () => reordered);
    expect(connectorAccess(full.token, tools)).toBe('draft');
    expect(connectorAccess(full.token, undefined)).toBeNull();
    expect(() => connectorCode('read', undefined)).toThrow();
    for (const name of ['listDiscordChannels', 'listPinterestBoards', 'uploadFromUrlTool']) {
      const added = { ...tools, draft: [...tools.draft, name] };
      expect(() => connectorExchange(code, { resource }, () => added)).toThrow();
      // OURS (2026-12-22): a new look-up leaves the connection as it was approved.
      expect(connectorGrant(full.token, added)).toEqual(
        name === 'uploadFromUrlTool' ? null : { access: 'draft', tools: tools.draft });
      expect(connectorAccess(narrowed.token, added)).toBe('read');
    }
    const profile = { read: [...tools.read, 'businessProfileTool'], draft: [...tools.draft, 'businessProfileTool'] };
    expect(() => connectorExchange(code, { resource, scope: read }, () => profile)).toThrow();
    expect(connectorAccess(narrowed.token, profile)).toBeNull();
    expect(connectorAccess(full.token, profile)).toBeNull();
  });

  // OURS (2026-12-22): every change of look-ups, for every approval.
  it('gives each connection only the look-ups it was approved for, whatever is on offer now', () => {
    const lookups = [[], ['listDiscordChannels'], ['listPinterestBoards'], ['listDiscordChannels', 'listPinterestBoards']];
    const own = {
      draft: ['saveDraftsForReview'], remove: ['saveDraftsForReview', 'deleteWaitingAssistantDraft'],
      import: ['saveDraftsForReview', 'uploadFromUrlTool'],
      both: ['saveDraftsForReview', 'deleteWaitingAssistantDraft', 'uploadFromUrlTool'],
      // OURS (2026-12-28): scheduling is one of the choices, never a look-up.
      'draft-schedule': ['saveDraftsForReview', 'showDraftForApproval', 'scheduleApprovedDraft'],
      'both-schedule': ['saveDraftsForReview', 'deleteWaitingAssistantDraft', 'uploadFromUrlTool', 'showDraftForApproval', 'scheduleApprovedDraft'],
    };
    const offer = (names: string[], read = tools.read) => ({
      read, ...Object.fromEntries(Object.entries(own).map(([access, extra]) => [access, [...read, ...extra, ...names].sort()])),
    });
    for (const access of ['draft', 'remove', 'import', 'both', 'draft-schedule', 'both-schedule'] as const) {
      for (const approved of lookups) {
        const before = offer(approved);
        const { token } = connectorExchange(connectorCode(access, before), { resource }, () => before);
        for (const now of lookups) {
          const kept = approved.filter(name => now.includes(name));
          expect(connectorGrant(token, offer(now))).toEqual({ access, tools: [...tools.read, ...own[access], ...kept].sort() });
          // Business facts, a renamed save and a missing choice still need a new approval.
          expect(connectorGrant(token, offer(now, ['businessProfileTool', ...tools.read]))).toBeNull();
          expect(connectorGrant(token, { ...offer(now), [access]: [...tools.read, 'savePosts', ...now].sort() })).toBeNull();
          expect(connectorGrant(token, { ...offer(now), [access]: undefined })).toBeNull();
        }
      }
    }
    const reader = connectorExchange(connectorCode('read', offer([])), { resource }, () => offer([]));
    for (const now of lookups) {
      expect(connectorGrant(reader.token, offer(now))).toEqual({ access: 'read', tools: tools.read });
    }
    expect(connectorGrant(reader.token, { read: [...tools.read, 'listPinterestBoards'] })).toBeNull();
  });

  it('retains exactly bound reads but refuses old combined write codes and bearers', () => {
    const combined = { ...tools, both: [...tools.draft, 'deleteWaitingAssistantDraft', 'uploadFromUrlTool'].sort() };
    const old = (scope: string) => {
      const names = scope === read ? [tools.read] : [tools.read, combined.both];
      const hash = createHash('sha256').update(JSON.stringify([resource, scope, names])).digest('base64url');
      return (scope === read ? 'r_' : 'rw_') + hash + '_sample';
    };
    expect(connectorAccess('kct1_' + old(read), combined)).toBe('read');
    expect(connectorAccess('kct1_' + old(draft), combined)).toBeNull();
    expect(() => connectorExchange('kcc1_' + old(draft), { resource }, () => combined)).toThrow();
  });

  it.each(['read', 'draft', 'remove', 'import', 'both'] as const)(
    'accepts only unchanged read grants from the previous %s catalogue', access => {
      const catalogue = (save: string, remove: string) => {
        const draft = [...tools.read, 'listDiscordChannels', save].sort();
        return {
          read: tools.read, draft, remove: [...draft, remove].sort(), import: [...draft, 'uploadFromUrlTool'].sort(),
          both: [...draft, remove, 'uploadFromUrlTool'].sort(),
        };
      };
      const previous = catalogue('integrationSchedulePostTool', 'deletePostTool');
      const current = catalogue('saveDraftsForReview', 'deleteWaitingAssistantDraft');
      const code = connectorCode(access, previous);
      const grant = connectorExchange(code, { resource }, () => previous);
      expect(connectorAccess(grant.token, previous)).toBe(access);
      if (access === 'read') {
        expect(connectorAccess(grant.token, current)).toBe('read');
        const exchanged = connectorExchange(code, { resource }, () => current);
        expect(connectorAccess(exchanged.token, current)).toBe('read');
        return;
      }
      expect(connectorAccess(grant.token, current)).toBeNull();
      for (const scope of [undefined, read, draft]) {
        expect(() => connectorExchange(code, { resource, scope }, () => current))
          .toThrow(expect.objectContaining({ response: { error: 'invalid_grant' } }));
      }
    }
  );

  it.each(['draft', 'remove', 'import', 'both'] as const)('never adds extras at %s exchange', access => {
    const sets = {
      ...tools, remove: [...tools.draft, 'deleteWaitingAssistantDraft'].sort(), import: [...tools.draft, 'uploadFromUrlTool'].sort(),
      both: [...tools.draft, 'deleteWaitingAssistantDraft', 'uploadFromUrlTool'].sort(),
    };
    const code = connectorCode(access, sets);
    const current = () => sets;
    for (const scope of [draft, undefined, read]) {
      const grant = connectorExchange(code, { resource, scope, allowDelete: true, allowImport: true } as never, current);
      expect(connectorAccess(grant.token, sets)).toBe(scope === read ? 'read' : access);
    }
    const changed = { ...sets, [access]: [...sets[access], 'other'] };
    expect(() => connectorExchange(code, { resource, scope: read }, () => changed)).toThrow();
    expect(() => connectorExchange(code, { resource, scope: draft + ' mcp:delete' }, current)).toThrow();
  });

  it('reports a replaced consent as an invalid grant', async () => {
    const repository = {
      connectorMembership: vi.fn().mockResolvedValue({ id: 'member', createdAt: new Date(0) }),
      exchangeCodeForToken: vi.fn().mockRejectedValue({ code: 'P2025' }),
    };
    const auth = { id: 'sample', organizationId: 'business', userId: 'user', createdAt: new Date() };
    const code = await bindConsent(repository, auth.userId, auth.organizationId, connectorCode('read', tools), 'member');
    const grant = connectorExchange(code, { resource }, () => tools);
    await expect(consumeConnectorGrant(repository, auth, code, grant))
      .rejects.toMatchObject({ response: { error: 'invalid_grant' } });
  });

  it('accepts only the original resource and allows exchange to narrow permissions', () => {
    const code = connectorCode('draft', tools);
    const narrowed = connectorExchange(code, { resource, scope: read }, () => tools);
    expect(narrowed.scope).toBe(read);
    expect(connectorAccess(narrowed.token, tools)).toBe('read');
    const readCode = connectorCode('read', tools);
    expect(() => connectorExchange(readCode, { resource, scope: draft }, () => tools)).toThrow();
    expect(() => connectorExchange(readCode, {}, () => tools)).toThrow();
    expect(() => connectorExchange(readCode, { resource: backend }, () => tools)).toThrow();
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', backend + '/v2');
    expect(() => connectorExchange(readCode, { resource: backend + '/v2/connector' }, () => tools)).toThrow();
    expect(connectorAccess(narrowed.token, tools)).toBeNull();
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
    const issue = () => bindConsent(repository, auth.userId, auth.organizationId, connectorCode(scope === read ? 'read' : 'draft', tools), member.id);
    repository.connectorMembership.mockResolvedValue(null);
    await expect(issue()).rejects.toMatchObject(invalid);
    repository.connectorMembership.mockResolvedValue(member);
    const code = await issue();
    const exchange = () => consumeConnectorGrant(repository, auth, code, connectorExchange(code, { resource }, () => tools));
    const replacement = { ...member, id: 'replacement' };
    repository.connectorMembership.mockResolvedValue(replacement);
    await expect(issue()).rejects.toMatchObject(invalid);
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

  it('rejects missing membership fingerprints even on older uninterrupted memberships', async () => {
    const repository = { connectorMembership: vi.fn().mockResolvedValue(member) };
    const unbound = connectorExchange(connectorCode('read', tools), { resource }, () => tools);
    for (const value of ['pos_example', unbound.token]) {
      expect(await currentMember(repository, auth, value)).toBeNull();
    }
  });
});
