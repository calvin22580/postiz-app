// OURS (2026-12-21): the List view's posts carry a failed post's curated
// reason, as the calendar's do, so the card can say why it failed (QA R07-002).
// Never the raw stored failure, and nothing for a post that is not failed.
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {}, PrismaTransaction: class {} }));

import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';

const integration = { id: 'c1', providerIdentifier: 'sandbox', name: 'Blue Loom', picture: '' };
const row = (id: string, state: string, error: string | null) => ({
  id, content: '<p>Loom test retry</p>', publishDate: new Date('2026-12-22T16:07:00Z'), releaseURL: null as string | null,
  releaseId: null as string | null, state, error, intervalInDays: null as number | null, group: id, creationMethod: 'UNKNOWN', tags: [] as unknown[], integration,
});

const list = async (rows: any[]) => {
  const findMany = vi.fn(async () => rows);
  const db = { model: { post: { findMany, count: async () => rows.length } } } as never;
  const repo = new PostsRepository(db, db, db, db, db, db, { decryptFields: (r: unknown) => r } as never);
  const result = await repo.getPostsList('org1', { page: 0, limit: 20 } as never);
  return { result, select: (findMany.mock.calls[0] as any)[0].select };
};

describe('List posts (R07-002)', () => {
  it("gives a failed post the calendar's curated reason", async () => {
    const { result, select } = await list([row('p1', 'ERROR', 'Channel disabled')]);
    expect(select.error).toBe(true);
    expect(result.posts[0].error).toBe("We couldn't post to Sandbox because your Blue Loom channel is disabled.");
  });

  it('never passes on a raw failure, and clears a stale one after a retry', async () => {
    const raw = JSON.stringify({ cause: { type: 'internal', failure: { message: 'No Post' } } });
    const { result } = await list([row('p1', 'ERROR', raw), row('p2', 'QUEUE', 'Channel disabled'), row('p3', 'PUBLISHED', raw)]);
    expect(result.posts.map((p: any) => p.error)).toEqual([null, null, null]);
  });

  it("keeps a provider's own bad_body message, as the calendar does", async () => {
    const bad = JSON.stringify({ cause: { type: 'bad_body', failure: { message: 'Text is too long' } } });
    const { result } = await list([row('p1', 'ERROR', bad)]);
    expect(result.posts[0].error).toBe('Text is too long');
  });
});
