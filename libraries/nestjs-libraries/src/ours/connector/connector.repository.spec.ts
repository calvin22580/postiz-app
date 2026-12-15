// OURS (2026-12-12): conditional draft deletion, using an in-memory Prisma stand-in.
import { describe, expect, it, vi } from 'vitest';
import { ConnectorRepository } from './connector.repository';

const root = { id: 'p1', state: 'DRAFT', creationMethod: 'MCP', parentPostId: null as string | null, updatedAt: new Date(0) };
const reply = { ...root, id: 'p2', parentPostId: root.id };
const scope = { organizationId: 'business', group: 'draft-group', deletedAt: null as Date | null };
const setup = (rows: (typeof root)[]) => {
  const post = {
    findMany: vi.fn(async () => rows),
    updateMany: vi.fn(async () => ({ count: rows.length })),
  };
  const transaction = { model: { $transaction: (run: (tx: { post: typeof post }) => unknown) => run({ post }) } };
  const repo = new ConnectorRepository(null as never, null as never, transaction as never);
  return { post, repo, remove: () => repo.deleteDraft(scope.organizationId, scope.group) };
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

  it('scopes the read and pins the assistant draft and its existing replies at the write', async () => {
    const { post, remove } = setup([reply, root]);
    expect(await remove()).toEqual({ id: root.id });
    expect(post.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: scope }));
    expect(post.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        ...scope, state: 'DRAFT',
        OR: [reply, root].map(({ id, parentPostId, updatedAt, creationMethod }) => ({
          id, parentPostId, updatedAt, creationMethod,
        })),
      },
      data: { deletedAt: expect.any(Date) },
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
      const { post, remove } = setup(rows);
      post.updateMany.mockResolvedValue({ count: rows.length - 1 });
      await expect(remove()).rejects.toMatchObject({ status: 409 });
    }
  });
});
