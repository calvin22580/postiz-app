// OURS (2026-12-21): the Calendar list view keeps drafts (QA finding R02-002)
// and, under All, failed posts (R03-004) whose date has passed, and still leaves
// out deleted and other teams' posts.
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { listDateWindow } from './list.window';
import { LIST_ALL_NOTE } from '@gitroom/frontend/ours/calendar/list.filter.note';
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
const channel = (organizationId = org) => ({ id: `channel-${organizationId}`, organizationId, deletedAt: null, customerId: null, providerIdentifier: 'linkedin-page', name: 'Shop' });
// A workflow failure as Post.error stores it: the provider's own message is curated, the rest is internal.
const workflowFailure = (type: string, message: string) => JSON.stringify({ cause: { type, failure: { message } }, stack: 'at internal (worker.js:1)' });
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
  post('past-error', 'ERROR', '2026-12-19T10:00:00Z', { error: 'Channel disabled' }),
  post('old-error', 'ERROR', '2026-02-02T10:00:00Z', { error: workflowFailure('bad_body', 'Text is too long') }),
  post('future-error', 'ERROR', '2026-12-24T10:00:00Z', { error: workflowFailure('unknown', 'socket hang up') }),
  post('published', 'PUBLISHED', '2026-12-01T10:00:00Z', { error: workflowFailure('bad_body', 'Rate limited') }),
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
    return { ids: posts.map((p: Row) => p.id).sort(), errors: Object.fromEntries(posts.map((p: Row) => [p.id, p.error])), where, countWhere, total, select };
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

  it('returns only the curated failure reason of a failed post, as Month does', async () => {
    const { select, errors } = await list('all');
    expect(select).toMatchObject({ state: true, error: true });
    expect(errors['past-error']).toBe("We couldn't post to LinkedIn because your Shop channel is disabled.");
    expect(errors['old-error']).toBe('Text is too long');
    // Internal failures stay hidden, and the card falls back to its generic text.
    expect(errors['future-error']).toBeNull();
    expect(errors['past-draft']).toBeNull();
    expect(JSON.stringify(errors)).not.toContain('worker.js');
  });

  it('never returns the error left on a post that later published', async () => {
    expect((await list('published')).errors).toEqual({ published: null });
  });

  it('moves a failed post that was retried and delivered from All to Published, as the List note says', async () => {
    const retried = post('retried', 'PUBLISHED', '2026-12-21T08:52:00Z', { error: 'Channel disabled' });
    rows.push(retried);
    try {
      expect((await list('all')).ids).not.toContain('retried');
      expect((await list('published')).ids).toContain('retried');
      expect(LIST_ALL_NOTE).toMatch(/To see posts that have already gone out, choose Published/);
    } finally {
      rows.splice(rows.indexOf(retried), 1);
    }
  });

  // "Just update" on a published post dropped on a later day moves its date
  // and leaves it published, so the note says All has every post dated from
  // now on rather than that it leaves published posts out.
  it('lists a published post moved to a later date under All too, as the List note says', async () => {
    const moved = post('moved', 'PUBLISHED', '2026-12-28T10:00:00Z');
    rows.push(moved);
    try {
      expect((await list('all')).ids).toContain('moved');
      expect((await list('published')).ids).toContain('moved');
      expect(LIST_ALL_NOTE).toMatch(/^All shows every post dated from now on, plus drafts and failed posts from any date\./);
    } finally {
      rows.splice(rows.indexOf(moved), 1);
    }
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
