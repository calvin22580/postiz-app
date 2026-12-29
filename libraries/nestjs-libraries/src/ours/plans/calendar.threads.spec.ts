// OURS (2026-12-15): Calendar ownership is determined by stored ancestry.
import { Prisma } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import type { Post as Edit } from '@gitroom/nestjs-libraries/dtos/posts/create.post.dto';
import { checkCalendarEdits } from './calendar.editor';
import { CalendarRepository } from './calendar.repository';

const root = {
  id: 'assistant', group: 'original', integrationId: 'channel', parentPostId: null as string,
  creationMethod: 'MCP', state: 'DRAFT', updatedAt: new Date(1), deletedAt: null as Date,
  content: 'Original', publishDate: new Date(2),
} as const;
const first = { ...root, id: 'first', parentPostId: root.id, creationMethod: 'WEB' } as const;
const deep = { ...first, id: 'deep', parentPostId: first.id };
const other = { ...root, id: 'second', group: 'elsewhere' };
const session = { userId: 'owner', sessionsValidAfter: null as Date, check: () => 'a'.repeat(64) };
const member = {
  ...session, id: 'membership', updatedAt: new Date(1),
  user: { updatedAt: new Date(2) }, organization: { updatedAt: new Date(3) },
};
const edit = (group: string, ...ids: string[]) => ({
  group, integration: { id: root.integrationId }, settings: {} as Edit['settings'],
  value: ids.map(id => ({ id, content: 'Draft', image: [], delay: 0 })),
  ...([root.id, other.id].includes(ids[0]) && { calendarCheck: session.check() }),
} satisfies Edit);
type Rows = Parameters<typeof checkCalendarEdits>[1];
const rows = (): Rows => new Map([root, first, deep, other].map(row => [row.id, row]));
const check = (posts: Edit[], saved = rows()) => checkCalendarEdits(posts, saved, session, member);

it.each([
  edit('web', 'new', first.id),
  edit('web', 'new', deep.id),
  edit('web', deep.id),
  edit(other.group, other.id, deep.id),
  edit(root.group, root.id, first.id, first.id),
])('rejects a misplaced or repeated stored ID even in a later channel %#', post => {
  expect(() => check([edit('fresh', 'unsaved'), post])).toThrow(/reopen/);
});

it('allows checked reshaping, including dropping the immediate parent of a retained WEB reply', () => {
  check([edit(root.group, root.id, deep.id, 'new', first.id)]);
  check([edit(root.group, root.id, deep.id)]);
  check([edit('web', deep.id, first.id)], rows().set(root.id, { ...root, creationMethod: 'WEB' }));
});

it.each([
  { parentPostId: 'missing' }, { parentPostId: deep.id }, { deletedAt: new Date() },
  { group: other.group }, { parentPostId: other.id }, { integrationId: 'other' },
])('rejects a broken or ambiguous ancestor %#', change => {
  const saved = rows().set(first.id, { ...first, ...change });
  expect(() => check([edit(root.group, root.id, deep.id)], saved)).toThrow(/reopen/);
});

it('refuses two active roots in the stored group but ignores a deleted one', () => {
  const saved = rows().set(other.id, { ...other, group: root.group });
  const posts = [edit(root.group, root.id, deep.id)];
  expect(() => check(posts, saved)).toThrow(/reopen/);
  saved.get(other.id).deletedAt = new Date();
  check(posts, saved);
});

it.each([
  [new Prisma.PrismaClientKnownRequestError('rollback', { code: 'P2034', clientVersion: 'test' }), 2],
  [new Prisma.PrismaClientKnownRequestError('timeout', { code: 'P2028', clientVersion: 'test' }), 1],
  [Object.assign(new Error('unverified'), { code: 'P2034' }), 1],
  [new Error('lost response'), 1],
] as const)('bounds retries to one confirmed Prisma rollback %#', async (error, attempts) => {
  const transaction = vi.fn().mockRejectedValue(error);
  const repo = new CalendarRepository(null, { model: { $transaction: transaction } } as never);
  const context = { post: edit(root.group, root.id), existing: rows(), session };
  const save = repo.save('business', root, vi.fn(), member, context);
  await expect(save).rejects.toBeDefined();
  expect(transaction).toHaveBeenCalledTimes(attempts);
});

it('gives a save time when the database is busy, and never blames another change when it runs out', async () => {
  const transaction = vi.fn().mockRejectedValue(
    new Prisma.PrismaClientKnownRequestError('timeout', { code: 'P2028', clientVersion: 'test' })
  );
  const repo = new CalendarRepository(null, { model: { $transaction: transaction } } as never);
  const context = {
    post: edit('fresh', 'new'), existing: rows(), session,
    attempt: { integrationId: root.integrationId, saveId: 'save' },
  };
  const busy = { statusCode: 503, message: 'We couldn’t save that. Please try again.' };
  const answer = (...args: Parameters<typeof repo.save>) =>
    repo.save(...args).catch((error) => [error.getStatus(), error.getResponse()]);
  // another channel of this save may already be stored
  expect(await answer('business', undefined, vi.fn(), undefined, context)).toEqual([503, busy]);
  expect(transaction).toHaveBeenCalledExactlyOnceWith(
    expect.any(Function), { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 10_000 }
  );
  // nothing was stored, so the calendar can say so
  const refused = [503, { ...busy, calendarRefused: true }];
  expect(await answer('business', undefined, vi.fn(), undefined, { ...context, refused: true })).toEqual(refused);
  expect(await answer('business', undefined, vi.fn())).toEqual(refused);
});

it('doesn’t call a save refused when the time ran out during the commit, which may have gone through', async () => {
  const timeout = new Prisma.PrismaClientKnownRequestError('expired', { code: 'P2028', clientVersion: 'test' });
  const tx = {
    post: { findUnique: async () => ({ id: root.id }), findMany: async (): Promise<never[]> => [] },
    integration: { findMany: async () => [{ id: root.integrationId, providerIdentifier: 'sandbox' }] },
    oursCalendarSave: { create: async () => ({ id: 'key' }) },
  };
  const transaction = vi.fn(async (run: (db: typeof tx) => Promise<unknown>) => { await run(tx); throw timeout; });
  const saved = vi.fn(async (): Promise<{ integrationId: string }[]> => []);
  const repo = new CalendarRepository(
    { model: { oursCalendarSave: { findMany: saved } } } as never, { model: { $transaction: transaction } } as never
  );
  const answer = (...args: Parameters<typeof repo.save>) =>
    repo.save(...args).catch((error) => [error.getStatus(), error.getResponse()]);
  const unsure = [503, { statusCode: 503, message: 'We couldn’t save that. Please try again.' }];
  // a card that was moved
  expect(await answer('business', { ...root, creationMethod: 'WEB' } as never, vi.fn())).toEqual(unsure);
  // the editor's save has a key to look for
  const context = {
    post: edit('fresh', 'new'), existing: rows(), session: { ...session, sessionsValidAfter: null as Date }, refused: true,
    attempt: { integrationId: root.integrationId, saveId: 'save' },
  };
  const write = vi.fn(async () => ({ posts: [{ id: 'new' }] }));
  expect(await answer('business', undefined, write, undefined, context)).toEqual(unsure);
  saved.mockResolvedValue([{ integrationId: root.integrationId }]);
  expect(await answer('business', undefined, write, undefined, context)).toEqual([
    409, expect.objectContaining({ calendarAlreadySaved: true, savedIntegrationIds: [root.integrationId] }),
  ]);
  expect(write).toHaveBeenCalledTimes(2);
});
