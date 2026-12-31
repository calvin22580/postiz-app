import { describe, expect, it, vi } from 'vitest';
import { ErasureRepository, storedFileName } from './erasure.repository';

// An in-memory stand-in for the eight tables, answering the where clauses
// filesUsedElsewhere sends: organisation is not X (or any), any column ends
// with one of the names or, for a post or a set, contains it.
type Row = Record<string, string | null> & { organizationId: string };
const table = (rows: Row[], orgOf: (row: Row) => string = (r) => r.organizationId) => ({
  findMany: vi.fn(async ({ where, select }: any) => {
    const notOrg = where.organizationId?.not ?? where.clipping?.organizationId?.not;
    return rows
      .filter((row) => orgOf(row) !== notOrg)
      .filter((row) =>
        (where.OR as Record<string, { endsWith?: string; contains?: string }>[]).some((cond) => {
          const [column, { endsWith, contains }] = Object.entries(cond)[0];
          return endsWith ? !!row[column]?.endsWith(endsWith) : !!row[column]?.includes(contains!);
        })
      )
      .map((row) => Object.fromEntries(Object.keys(select).map((k) => [k, row[k] ?? null])));
  }),
});

const repository = (data: {
  media?: Row[]; drafts?: Row[]; clippings?: Row[]; clips?: Row[]; channels?: Row[]; photos?: Row[]; posts?: Row[]; sets?: Row[];
}) => {
  const tables = {
    media: table(data.media || []),
    oursCaptionDraft: table(data.drafts || []),
    clipping: table(data.clippings || []),
    clippingClip: table(data.clips || []),
    integration: table(data.channels || []),
    oursPhoto: table(data.photos || []),
    post: table(data.posts || []),
    sets: table(data.sets || []),
  };
  const upstream = { model: { media: tables.media, clipping: tables.clipping, clippingClip: tables.clippingClip, integration: tables.integration, post: tables.post, sets: tables.sets } };
  const ours = { model: { oursCaptionDraft: tables.oursCaptionDraft, oursPhoto: tables.oursPhoto } };
  return { repo: new ErasureRepository({} as never, upstream as never, ours as never), tables };
};

const BUCKET = 'https://media.example.test/';
describe('files another organisation uses', () => {
  it('reads the file name the way storage deletes by it', () => {
    expect(storedFileName('https://media.example.test/abc.png')).toBe('abc.png');
    expect(storedFileName('https://old.example.test/x/abc.png')).toBe('abc.png');
    expect(storedFileName('https://media.example.test/')).toBe('');
  });

  it('finds a file another organisation points at in any column, under any address', async () => {
    const { repo, tables } = repository({
      media: [
        { organizationId: 'o2', path: 'https://old.example.test/a.png', thumbnail: null },
        { organizationId: 'o1', path: BUCKET + 'mine.png', thumbnail: null },
      ],
      drafts: [{ organizationId: 'o2', graphicPath: BUCKET + 'b.png' }],
      clippings: [{ organizationId: 'o3', thumbnail: BUCKET + 'c.png' }],
      clips: [{ organizationId: 'o3', path: null, thumbnail: BUCKET + 'd.png' }],
      channels: [{ organizationId: 'o4', picture: BUCKET + 'e.png' }],
      photos: [{ organizationId: 'o4', originalPath: BUCKET + 'x.png', editedPath: BUCKET + 'f.png' }],
      posts: [
        { organizationId: 'o4', image: JSON.stringify([{ path: BUCKET + 'g.png' }]), settings: null },
        { organizationId: 'o4', image: null, settings: JSON.stringify({ thumbnail: { path: BUCKET + 'h.png' } }) },
        { organizationId: 'o4', content: `<img src="${BUCKET}i.png">` },
      ],
      sets: [{ organizationId: 'o4', content: JSON.stringify({ posts: [{ image: [{ path: BUCKET + 'j.png' }] }] }) }],
    });
    const asked = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'mine', 'free'].map((n) => BUCKET + n + '.png');
    const used = await repo.filesUsedElsewhere('o1', asked);
    expect([...used].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((n) => BUCKET + n + '.png'));
    // never looks at the organisation being erased
    for (const t of Object.values(tables)) {
      const where = t.findMany.mock.calls[0][0].where;
      expect(where.organizationId?.not ?? where.clipping?.organizationId?.not).toBe('o1');
    }
  });

  it('finds a file anyone points at when no organisation is named', async () => {
    const { repo } = repository({ media: [{ organizationId: 'o1', path: BUCKET + 'mine.png', thumbnail: null }] });
    expect([...(await repo.filesUsedElsewhere(undefined, [BUCKET + 'mine.png', BUCKET + 'free.png']))]).toEqual([BUCKET + 'mine.png']);
  });

  it('counts an address without a file name as used, so it is never removed', async () => {
    const { repo } = repository({});
    expect([...(await repo.filesUsedElsewhere('o1', [BUCKET, BUCKET + 'x.png/']))]).toEqual([BUCKET, BUCKET + 'x.png/']);
  });

  it('does not count a different file whose name only ends the same way', async () => {
    const { repo } = repository({ media: [{ organizationId: 'o2', path: BUCKET + 'xa.png', thumbnail: null }] });
    expect((await repo.filesUsedElsewhere('o1', [BUCKET + 'a.png'])).size).toBe(0);
  });

  it('asks in batches when there are many files', async () => {
    const { repo, tables } = repository({ media: [{ organizationId: 'o2', path: BUCKET + 'f249.png', thumbnail: null }] });
    const asked = Array.from({ length: 250 }, (_, i) => BUCKET + `f${i}.png`);
    const used = await repo.filesUsedElsewhere('o1', asked);
    expect([...used]).toEqual([BUCKET + 'f249.png']);
    expect(tables.media.findMany).toHaveBeenCalledTimes(3);
  });
});

describe('a closed account', () => {
  it('forgets the country chosen for a plan, unless it paid', async () => {
    const calls: [string, string, unknown][] = [];
    const model = new Proxy({}, {
      get: (_, name: string) => new Proxy({}, {
        get: (__, method: string) => async (args: unknown) => {
          calls.push([name, method, args]);
          return [];
        },
      }),
    });
    await new ErasureRepository({} as never, { model } as never, { model } as never).eraseOrganisation('o1');
    expect(calls.filter(([name]) => name === 'oursAutumnCustomer')).toEqual([
      ['oursAutumnCustomer', 'updateMany', { where: { organizationId: 'o1', paidFrom: null }, data: { country: null } }],
    ]);
  });

  it('loses the numbers of its posts', async () => {
    const deleted = vi.fn(async (_args: unknown) => ({ count: 1 }));
    const model = new Proxy({}, {
      get: (_, name: string) => new Proxy({}, {
        get: (__, method: string) => (name === 'oursPostResult' && method === 'deleteMany' ? deleted : async () => []),
      }),
    });
    await new ErasureRepository({} as never, { model } as never, { model } as never).eraseOrganisation('o1');
    expect(deleted.mock.calls).toEqual([[{ where: { organizationId: 'o1' } }]]);
  });
});
