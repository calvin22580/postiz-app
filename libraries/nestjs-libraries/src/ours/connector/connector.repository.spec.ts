// OURS (2026-12-12): conditional draft deletion, using an in-memory Prisma stand-in.
import { AuthService } from '@gitroom/helpers/auth/auth.service';
import { connectorCode, connectorExchange } from './connector.grant';
import { bindMembership } from './connector.membership';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectorRepository } from './connector.repository';

const root = { id: 'p1', state: 'DRAFT', creationMethod: 'MCP', parentPostId: null as string | null, updatedAt: new Date(0) };
const reply = { ...root, id: 'p2', parentPostId: root.id };
const scope = { organizationId: 'business', group: 'draft-group', deletedAt: null as Date | null };
const setup = (rows: (typeof root)[]) => {
  const post = {
    findMany: vi.fn(async () => rows),
    updateMany: vi.fn(async () => ({ count: rows.length })),
  };
  const comments = { updateMany: vi.fn() };
  const errors = { deleteMany: vi.fn() };
  const transaction = { model: { $transaction: (run: (tx: object) => unknown) => run({ post, comments, errors }) } };
  const repo = new ConnectorRepository(null as never, null as never, transaction as never);
  return { post, comments, errors, repo, remove: () => repo.deleteDraft(scope.organizationId, scope.group) };
};

describe('assistant drafts', () => {
  it('lists and counts only main drafts on channels in the current organisation', async () => {
    const post = { findMany: vi.fn(), count: vi.fn() };
    const repo = new ConnectorRepository({ model: { post } } as never, null as never, null as never);
    await repo.waitingPosts('business');
    await repo.countWaiting('business');
    expect(post.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ publishDate: 'asc' }, { id: 'asc' }], take: 50,
    }));
    for (const read of [post.findMany, post.count]) {
      expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        where: {
          organizationId: 'business', creationMethod: 'MCP', state: 'DRAFT', parentPostId: null,
          deletedAt: null, integration: { organizationId: 'business', deletedAt: null },
        },
      }));
    }
  });

  // OURS (2026-12-20)
  it('looks for earlier copies and post parts only in the current organisation', async () => {
    const post = { findMany: vi.fn(async () => []) };
    const repo = new ConnectorRepository({ model: { post } } as never, null as never, null as never);
    const date = new Date('2027-06-08T10:00:00Z');
    await repo.sameSlot('business', 'channel', date);
    expect(post.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        organizationId: 'business', integrationId: 'channel', publishDate: date, deletedAt: null, parentPostId: null,
        OR: [{ state: 'DRAFT', creationMethod: 'MCP' }, { state: { in: ['QUEUE', 'PUBLISHED'] } }],
        integration: { organizationId: 'business', deletedAt: null },
      },
    }));
    await repo.groupParts('business', ['g1']);
    expect(post.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { organizationId: 'business', group: { in: ['g1'] }, deletedAt: null },
    }));
  });

  it('scopes the read and pins the assistant draft and its existing replies at the write', async () => {
    const { post, comments, errors, remove } = setup([reply, root]);
    expect(await remove()).toEqual({ id: root.id });
    expect(post.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: scope }));
    expect(post.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        ...scope, state: 'DRAFT',
        OR: [reply, root].map(({ id, parentPostId, updatedAt, creationMethod }) => ({
          id, parentPostId, updatedAt, creationMethod,
        })),
      },
      data: {
        deletedAt: expect.any(Date), content: '', title: null, description: null, settings: null, image: null, note: null, error: null,
      },
    });
    expect(comments.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { organizationId: scope.organizationId, postId: { in: [reply.id, root.id] } },
      data: { deletedAt: expect.any(Date), content: '', displayName: null, anchorQuote: null },
    });
    expect(errors.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { organizationId: scope.organizationId, postId: { in: [reply.id, root.id] } },
    });
  });

  it('refuses missing, ambiguous, non-assistant or already scheduled drafts', async () => {
    for (const rows of [
      [], [reply], [root, { ...root, id: 'different' }], [{ ...root, creationMethod: 'WEB' }],
      [{ ...root, state: 'QUEUE' }], [root, { ...reply, state: 'PUBLISHED' }],
    ]) {
      const { post, remove } = setup(rows);
      expect(await remove()).toBeNull();
      expect(post.updateMany).not.toHaveBeenCalled();
    }
  });

  it('refuses a replaced or edited root after the owner saw a preview', async () => {
    const { post, repo } = setup([root]);
    const remove = (id: string, date: number) =>
      repo.deleteDraft('business', scope.group, { id, updatedAt: new Date(date).toISOString() });
    expect(await remove('other', 0)).toBeNull();
    expect(await remove(root.id, 1)).toBeNull();
    expect(post.updateMany).not.toHaveBeenCalled();
    expect(await remove(root.id, 0)).toEqual({ id: root.id });
  });

  it('aborts the transaction if the main post or a reply changes while deleting', async () => {
    for (const rows of [[root], [root, reply]]) {
      const { post, comments, errors, remove } = setup(rows);
      post.updateMany.mockResolvedValue({ count: rows.length - 1 });
      await expect(remove()).rejects.toMatchObject({ status: 409 });
      expect(comments.updateMany).not.toHaveBeenCalled();
      expect(errors.deleteMany).not.toHaveBeenCalled();
    }
  });
});

// OURS (2026-12-15): construct only synthetic grants and assert the public projection.
describe('connection receipts', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps unverified entries, scopes membership and returns only safe receipt fields', async () => {
    const backend = 'https://example.invalid/api';
    vi.stubEnv('OURS_MCP_CONNECTOR', 'true');
    vi.stubEnv('NEXT_PUBLIC_BACKEND_URL', backend);
    const catalogue = { read: ['integrationList'] };
    const grant = connectorExchange(connectorCode('read', catalogue), { resource: backend + '/connector' }, () => catalogue);
    const value = bindMembership(grant.token, 'member');
    const encrypted = AuthService.fixedEncryption(value);
    const createdAt = new Date(0);
    const row = (id: string, accessToken: string, member = 'member') => ({
      id, createdAt, accessToken, oauthApp: { name: 'Same app' },
      organization: { users: member ? [{ id: member }] : [] },
    });
    const findMany = vi.fn(async () => [
      row('verified', encrypted), row('ordinary', AuthService.fixedEncryption('ordinary')),
      row('unreadable', 'invalid'), row('missing', encrypted, ''), row('rejoined', encrypted, 'other'),
      row('legacy', AuthService.fixedEncryption(grant.token)),
    ]);
    const repo = new ConnectorRepository(null as never, { model: { oAuthAuthorization: { findMany } } } as never, null as never);
    const rows = await repo.connections('business', 'owner', catalogue);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      where: { organizationId: 'business', userId: 'owner', revokedAt: null, accessToken: { not: null } },
      select: {
        id: true, createdAt: true, accessToken: true, oauthApp: { select: { name: true } },
        organization: { select: { users: {
          where: { organizationId: 'business', userId: 'owner', disabled: false,
            organization: { deletedAt: null }, user: { activated: true, deletedAt: null } },
          select: { id: true },
        } } },
      },
    }));
    for (const result of rows) {
      expect(Object.keys(result).sort()).toEqual(['choice', 'createdAt', 'destinationLookups', 'id', 'name']);
    }
    expect(rows.map(r => r.choice)).toEqual(['read', null, null, null, null, null]);
    // OURS (2026-12-22): the receipt shows what this connection has, not what is on offer now.
    const offer = (...lookups: string[]) => ({ ...catalogue, draft: ['integrationList', ...lookups, 'saveDraftsForReview'] });
    for (const [approved, now, shown] of [
      [offer(), offer('listPinterestBoards'), false], [offer('listDiscordChannels'), offer('listDiscordChannels', 'listPinterestBoards'), true],
      [offer('listDiscordChannels'), offer(), false],
    ] as const) {
      const saver = connectorExchange(connectorCode('draft', approved), { resource: backend + '/connector' }, () => approved);
      findMany.mockResolvedValueOnce([row('saver', AuthService.fixedEncryption(bindMembership(saver.token, 'member')))]);
      expect(await repo.connections('business', 'owner', now)).toMatchObject([{ choice: 'draft', destinationLookups: shown }]);
    }
    for (const tools of [undefined, { read: ['integrationList', 'businessProfileTool'] }]) {
      expect((await repo.connections('business', 'owner', tools)).every(r => r.choice === null)).toBe(true);
    }
  });
});
