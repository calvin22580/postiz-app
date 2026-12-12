// OURS: the same reject reason given twice for one rejection (a retry or a
// double tap, even both at once) is accepted but kept as one signal, so a
// single post can't count as two pieces of evidence in brand memory.
import { describe, expect, it, vi } from 'vitest';
import { CaptionRepository } from '@gitroom/nestjs-libraries/ours/captions/caption.repository';
import { CaptionService } from '@gitroom/nestjs-libraries/ours/captions/caption.service';
import { BrandSignal } from '@gitroom/nestjs-libraries/ours/memory/brand.signal';

type Row = {
  id: string;
  organizationId: string;
  weekId: string;
  status: string;
  platform: string;
  theme: string;
  text: string;
  scheduledFor: Date;
  editedAt: Date | null;
  rejectedAt: Date | null;
  rejectReason: string | null;
};

// Matches a Prisma where the way Postgres would: `not` never matches an empty
// (NULL) column, and `OR` matches when any branch does.
const matches = (row: Record<string, unknown>, where: Record<string, any>): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') {
      return (cond as Record<string, any>[]).some((w) => matches(row, w));
    }
    const value = row[key];
    if (cond !== null && typeof cond === 'object' && 'not' in cond) {
      return value !== null && value !== cond.not;
    }
    return value === cond;
  });

// An in-memory oursCaptionDraft table. Each update waits its turn and then
// checks its condition and writes in one step, like an UPDATE taking the row
// lock, so two requests at once both read first and then race to write.
const fakeDrafts = (rows: Row[]) => {
  const updateMany = vi.fn(async ({ where, data }: { where: Record<string, any>; data: Record<string, any> }) => {
    await new Promise((r) => setTimeout(r, 0));
    const hit = rows.filter((r) => matches(r, where));
    hit.forEach((r) => Object.assign(r, data));
    return { count: hit.length };
  });
  const findFirst = vi.fn(async ({ where }: { where: Record<string, any> }) => {
    const row = rows.find((r) => matches(r, where));
    return row ? { ...row } : null;
  });
  const model = {
    oursCaptionDraft: { updateMany, findFirst },
    oursCaptionWeek: { findFirst: vi.fn(async () => null) },
  };
  const repo = new CaptionRepository({ model } as never, { model } as never, { model } as never);
  return { repo, rows, updateMany, findFirst };
};

const row = (over: Partial<Row> = {}): Row => ({
  id: 'd1',
  organizationId: 'org-1',
  weekId: 'w1',
  status: 'REJECTED',
  platform: 'facebook',
  theme: 'Porch repair',
  text: 'Ready to repair your porch?',
  scheduledFor: new Date('2030-01-09T12:30:00Z'),
  editedAt: null,
  rejectedAt: new Date('2030-01-01T10:00:00Z'),
  rejectReason: null,
  ...over,
});

describe('CaptionRepository.setRejectReason', () => {
  it('changes the reason only when it differs, including from no reason yet', async () => {
    const { repo, rows, updateMany } = fakeDrafts([row()]);
    expect(await repo.setRejectReason('org-1', 'd1', 'salesy')).toBe('changed');
    expect(updateMany).toHaveBeenLastCalledWith({
      where: {
        organizationId: 'org-1',
        id: 'd1',
        status: 'REJECTED',
        OR: [{ rejectReason: null }, { rejectReason: { not: 'salesy' } }],
      },
      data: { rejectReason: 'salesy' },
    });
    expect(await repo.setRejectReason('org-1', 'd1', 'salesy')).toBe('unchanged');
    expect(await repo.setRejectReason('org-1', 'd1', 'tone')).toBe('changed');
    expect(rows[0].rejectReason).toBe('tone');
  });

  it('lets only one of two identical answers at once change it', async () => {
    const { repo, rows } = fakeDrafts([row()]);
    const results = await Promise.all([
      repo.setRejectReason('org-1', 'd1', 'salesy'),
      repo.setRejectReason('org-1', 'd1', 'salesy'),
    ]);
    expect(results.sort()).toEqual(['changed', 'unchanged']);
    expect(rows[0].rejectReason).toBe('salesy');
  });

  it('refuses a post that is not rejected, or belongs to another business', async () => {
    const { repo, rows } = fakeDrafts([
      row({ status: 'PENDING_APPROVAL' }),
      row({ id: 'd2', rejectReason: 'salesy' }),
    ]);
    expect(await repo.setRejectReason('org-1', 'd1', 'salesy')).toBeNull();
    expect(await repo.setRejectReason('org-2', 'd2', 'salesy')).toBeNull();
    expect(await repo.setRejectReason('org-2', 'd2', 'tone')).toBeNull();
    expect(rows.map((r) => r.rejectReason)).toEqual([null, 'salesy']);
  });
});

describe('CaptionService.setRejectReason keeps one signal per answer', () => {
  const setup = (rows: Row[]) => {
    const drafts = fakeDrafts(rows);
    const signals = { record: vi.fn(async (_org: string, _signal: BrandSignal) => ({ id: 'sig' })) };
    const n = null as never;
    const service = new CaptionService(drafts.repo, n, n, n, n, n, n, n, n, signals as never, n);
    const reasons = () =>
      signals.record.mock.calls.filter(([, s]) => s.kind === 'reject-reason').map(([org, s]) => `${org}/${s.draftId}/${s.reason}`);
    return { ...drafts, signals, service, reasons };
  };

  it('two identical answers at once on one rejected post both succeed and are kept once', async () => {
    const { service, rows, reasons } = setup([row()]);
    await Promise.all([
      service.setRejectReason('org-1', 'd1', 'salesy'),
      service.setRejectReason('org-1', 'd1', 'salesy'),
    ]);
    expect(rows[0].rejectReason).toBe('salesy');
    expect(reasons()).toEqual(['org-1/d1/salesy']);

    // a later retry of the same answer is still fine, and still not kept again
    await expect(service.setRejectReason('org-1', 'd1', 'salesy')).resolves.toEqual(expect.objectContaining({ week: null }));
    expect(reasons()).toEqual(['org-1/d1/salesy']);
  });

  it('keeps a newer answer when another tab finishes before a retry reads back', async () => {
    const { service, rows, reasons, updateMany } = setup([row({ rejectReason: 'salesy' })]);
    const write = updateMany.getMockImplementation()!;
    updateMany.mockImplementationOnce(async (args) => {
      const result = await write(args);
      expect(result.count).toBe(0);
      await service.setRejectReason('org-1', 'd1', 'tone');
      return result;
    });

    await service.setRejectReason('org-1', 'd1', 'salesy');
    expect(rows[0].rejectReason).toBe('tone');
    expect(reasons()).toEqual(['org-1/d1/tone']);
    expect(updateMany).toHaveBeenCalledTimes(2);
  });

  it('still refuses a stale retry when the post was brought back in the meantime', async () => {
    const { service, rows, reasons, updateMany } = setup([row({ rejectReason: 'salesy' })]);
    const write = updateMany.getMockImplementation()!;
    updateMany.mockImplementationOnce(async (args) => {
      const result = await write(args);
      expect(result.count).toBe(0);
      await service.restore('org-1', 'd1');
      return result;
    });

    await expect(service.setRejectReason('org-1', 'd1', 'salesy')).rejects.toMatchObject({ status: 400 });
    expect(rows[0]).toMatchObject({ status: 'PENDING_APPROVAL', rejectReason: null });
    expect(reasons()).toEqual([]);
  });

  it('still keeps a changed reason, and a reason after bringing it back and rejecting again', async () => {
    const { service, rows, reasons, signals } = setup([row()]);
    await service.setRejectReason('org-1', 'd1', 'salesy');
    await service.setRejectReason('org-1', 'd1', 'tone');
    await service.setRejectReason('org-1', 'd1', 'salesy');
    expect(reasons()).toEqual(['org-1/d1/salesy', 'org-1/d1/tone', 'org-1/d1/salesy']);

    await service.restore('org-1', 'd1');
    expect(rows[0]).toMatchObject({ status: 'PENDING_APPROVAL', rejectReason: null });
    // a stale answer for a post no longer rejected is refused and not kept
    await expect(service.setRejectReason('org-1', 'd1', 'salesy')).rejects.toThrow('only say why for a post you rejected');
    expect(reasons()).toHaveLength(3);

    await service.reject('org-1', 'd1');
    await service.setRejectReason('org-1', 'd1', 'salesy');
    expect(reasons()).toEqual(['org-1/d1/salesy', 'org-1/d1/tone', 'org-1/d1/salesy', 'org-1/d1/salesy']);
    expect(signals.record.mock.calls.map(([, s]) => s.kind)).toEqual([
      'reject-reason', 'reject-reason', 'reject-reason', 'restored', 'rejected', 'reject-reason',
    ]);
  });

  it('keeps the same reason on a second post, and keeps businesses apart', async () => {
    const { service, rows, reasons } = setup([
      row(),
      row({ id: 'd2', text: 'Choose us for your porch roof.' }),
      row({ id: 'd3', organizationId: 'org-2' }),
    ]);
    await Promise.all([
      service.setRejectReason('org-1', 'd1', 'salesy'),
      service.setRejectReason('org-1', 'd2', 'salesy'),
      service.setRejectReason('org-2', 'd3', 'salesy'),
    ]);
    expect(reasons().sort()).toEqual(['org-1/d1/salesy', 'org-1/d2/salesy', 'org-2/d3/salesy']);

    // another business can't answer for this one's post
    await expect(service.setRejectReason('org-2', 'd1', 'tone')).rejects.toThrow('Caption not found');
    expect(rows[0].rejectReason).toBe('salesy');
    expect(reasons()).toHaveLength(3);
  });
});
