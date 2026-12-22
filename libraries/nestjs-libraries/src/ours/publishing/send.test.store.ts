// OURS (2026-12-22): the two tables the record of sends reads, in memory.
type Row = Record<string, any>;

const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([key, wanted]) => {
  if (key === 'OR') return wanted.some((one: Row) => matches(row, one));
  if (key === 'workflowId_postId') return matches(row, wanted);
  if (wanted === undefined) return true;
  const value = row[key] ?? null;
  if (wanted === null || typeof wanted !== 'object') return value === wanted;
  if ('in' in wanted) return wanted.in.includes(value);
  if ('gt' in wanted) return +value > +wanted.gt;
  if ('lte' in wanted) return +value <= +wanted.lte;
  if ('not' in wanted) return value !== wanted.not;
  throw new Error('Not supported by the test store: ' + JSON.stringify(wanted));
});

export function sendStore(posts: Row[]) {
  const sends: Row[] = [];
  const store = {
    posts, sends,
    post: {
      findFirst: async ({ where }: Row) => posts.find(row => matches(row, where)) ?? null,
      findMany: async ({ where }: Row) => posts.filter(row => matches(row, where)).map(row => ({ ...row })),
    },
    oursPostSend: {
      findUnique: async ({ where }: Row) => sends.find(row => matches(row, where)) ?? null,
      findMany: async ({ where }: Row) => sends.filter(row => matches(row, where)).map(row => ({ ...row })),
      createMany: async ({ data }: Row) => {
        const fresh = data.filter((one: Row) => !sends.some(row => row.workflowId === one.workflowId && row.postId === one.postId));
        sends.push(...fresh.map((one: Row) => ({ state: 'PREPARING', releaseId: null, releaseURL: null, updatedAt: new Date(), ...one })));
        return { count: fresh.length };
      },
      updateMany: async ({ where, data }: Row) => {
        const found = sends.filter(row => matches(row, where));
        found.forEach(row => Object.assign(row, data, { updatedAt: new Date() }));
        return { count: found.length };
      },
      deleteMany: async ({ where }: Row) => {
        const found = sends.filter(row => matches(row, where));
        found.forEach(row => sends.splice(sends.indexOf(row), 1));
        return { count: found.length };
      },
    },
  };
  return store;
}
