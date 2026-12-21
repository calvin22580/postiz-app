// OURS (2026-12-21): the Calendar list view keeps drafts (QA finding R02-002)
// and, under All, failed posts (R03-004) whose date has passed, and still leaves
// out deleted and other teams' posts.
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { listDateWindow } from './list.window';
import { PostsRepository } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.repository';

vi.mock('@gitroom/nestjs-libraries/database/prisma/prisma.service', () => ({ PrismaRepository: class {}, PrismaTransaction: class {} }));
vi.mock('@gitroom/nestjs-libraries/services/encryption.service', () => ({ EncryptionService: class {}, integrationEncryptedFields: [] }));

const now = new Date('2026-12-21T09:00:00Z');

type Row = Record<string, any>;

// Just enough of Prisma's where semantics for the list query's filters.
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === 'AND') return (condition as Row[]).every((part) => matches(row, part));
    if (key === 'OR') return (condition as Row[]).some((part) => matches(row, part));
    const value = row[key];
    if (condition instanceof Date || condition === null || typeof condition !== 'object') return value === condition;
    if ('in' in condition) return condition.in.includes(value);
    if ('gte' in condition) return value >= condition.gte;
    return matches(value, condition);
  });
}

const org = 'org-a';
const channel = (organizationId = org) => ({ id: `channel-${organizationId}`, organizationId, deletedAt: null, customerId: null });
const post = (id: string, state: string, publishDate: string, extra: Row = {}) => ({
  id, state, publishDate: new Date(publishDate), organizationId: org,
  deletedAt: null, parentPostId: null, intervalInDays: null, integration: channel(), ...extra,
});

const rows = [
  post('past-draft', 'DRAFT', '2026-12-20T10:00:00Z'),
  post('old-draft', 'DRAFT', '2026-03-29T10:00:00Z'),
  post('future-draft', 'DRAFT', '2026-12-22T10:00:00Z'),
  post('past-queue', 'QUEUE', '2026-12-20T10:00:00Z'),
  post('future-queue', 'QUEUE', '2026-12-23T10:00:00Z'),
  post('past-error', 'ERROR', '2026-12-19T10:00:00Z'),
  post('old-error', 'ERROR', '2026-02-02T10:00:00Z'),
  post('future-error', 'ERROR', '2026-12-24T10:00:00Z'),
  post('published', 'PUBLISHED', '2026-12-01T10:00:00Z'),
  post('deleted-draft', 'DRAFT', '2026-12-20T10:00:00Z', { deletedAt: new Date('2026-12-20T11:00:00Z') }),
  post('other-team-draft', 'DRAFT', '2026-12-20T10:00:00Z', { organizationId: 'org-b', integration: channel('org-b') }),
  post('removed-channel-draft', 'DRAFT', '2026-12-20T10:00:00Z', { integration: { ...channel(), deletedAt: new Date() } }),
  post('comment-draft', 'DRAFT', '2026-12-20T10:00:00Z', { parentPostId: 'past-draft' }),
];

async function list(state: 'all' | 'scheduled' | 'draft' | 'published') {
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    let where: Row = {};
    let countWhere: Row | undefined;
    let select: Row = {};
    const db = { model: { post: {
      findMany: async (args: { where: Row; select: Row }) => { where = args.where; select = args.select; return rows.filter((row) => matches(row, args.where)); },
      count: async (args: { where: Row }) => { countWhere = args.where; return rows.filter((row) => matches(row, args.where)).length; },
    } } };
    const repository = new PostsRepository(db as never, db as never, db as never, db as never, db as never, db as never, {} as never);
    const { posts, total } = await repository.getPostsList(org, { state, page: 0, limit: 20 });
    return { ids: posts.map((p: Row) => p.id).sort(), where, countWhere, total, select };
  } finally {
    vi.useRealTimers();
  }
}

describe('Calendar list date window', () => {
  it('Draft shows saved drafts whatever their date', async () => {
    expect((await list('draft')).ids).toEqual(['future-draft', 'old-draft', 'past-draft']);
  });

  it('All adds past drafts and failed posts of any date to the upcoming posts', async () => {
    expect((await list('all')).ids).toEqual(['future-draft', 'future-error', 'future-queue', 'old-draft', 'old-error', 'past-draft', 'past-error']);
  });

  it('counts with the same filter as the page it returns', async () => {
    for (const state of ['all', 'scheduled', 'draft', 'published'] as const) {
      const { where, countWhere, ids, total } = await list(state);
      expect(countWhere).toBe(where);
      expect(total).toBe(ids.length);
    }
  });

  it('returns the failure reason so a failed post shows it as in Month', async () => {
    expect((await list('all')).select).toMatchObject({ state: true, error: true });
  });

  it('Scheduled stays upcoming and Published stays every published post', async () => {
    expect((await list('scheduled')).ids).toEqual(['future-queue']);
    expect((await list('published')).ids).toEqual(['published']);
  });

  it('keeps the organisation scope and the deleted filters', async () => {
    const { where } = await list('draft');
    expect(where.AND).toEqual([{ OR: [{ organizationId: org }] }]);
    expect(where.deletedAt).toBeNull();
    expect(where.integration).toMatchObject({ deletedAt: null, organizationId: org });
  });

  it('builds the window from the filter alone', () => {
    expect(listDateWindow('draft', now)).toEqual({});
    expect(listDateWindow('published', now)).toEqual({});
    expect(listDateWindow('scheduled', now)).toEqual({ publishDate: { gte: now } });
    expect(listDateWindow('all', now)).toEqual({ OR: [{ publishDate: { gte: now } }, { state: { in: ['DRAFT', 'ERROR'] } }] });
  });
});
