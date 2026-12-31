// OURS (2026-12-22): the tables the record of sends reads, in memory, and the
// owner's time zone for the dates of a repeating post.
type Row = Record<string, any>;

const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([key, wanted]) => {
  if (key === 'OR') return wanted.some((one: Row) => matches(row, one));
  if (key === 'workflowId_postId' || key === 'organizationId_period_metric') return matches(row, wanted);
  if (wanted === undefined) return true;
  const value = row[key] ?? null;
  if (wanted === null || typeof wanted !== 'object') return value === wanted;
  if (wanted instanceof Date) return +value === +wanted;
  if ('in' in wanted) return wanted.in.includes(value);
  if ('lt' in wanted) return +value < +wanted.lt;
  if ('gt' in wanted) return +value > +wanted.gt;
  if ('lte' in wanted) return +value <= +wanted.lte;
  if ('not' in wanted) return value !== wanted.not;
  throw new Error('Not supported by the test store: ' + JSON.stringify(wanted));
});

export function sendStore(posts: Row[]) {
  const store = {
    posts, owner: { timezoneName: null as string | null }, sends: [] as Row[], counters: [] as Row[], failures: [] as Row[],
    $transaction: async (run: (tx: Row) => Promise<unknown>): Promise<any> => run(store),
    post: {
      findUnique: async ({ where }: Row) => posts.find(row => matches(row, where)) ?? null,
      updateMany: async ({ where, data }: Row) => {
        const found = posts.filter(row => matches(row, where));
        found.forEach(row => Object.assign(row, data));
        return { count: found.length };
      },
      findFirst: async ({ where }: Row) => posts.find(row => matches(row, where)) ?? null,
      findMany: async ({ where }: Row) => posts.filter(row => matches(row, where)).map(row => ({ ...row })),
    },
    userOrganization: { findFirst: async () => ({ user: store.owner }) },
    errors: { create: async ({ data }: Row) => { store.failures.push(data); return data; } },
    oursUsageCounter: {
      findUnique: async ({ where }: Row) => store.counters.find(row => matches(row, where)) ?? null,
      createMany: async ({ data: [one] }: Row) => {
        if (store.counters.some(row => matches(row, one))) return { count: 0 };
        store.counters.push({ ...one, used: 0 });
        return { count: 1 };
      },
      updateMany: async ({ where, data: { used } }: Row) => {
        const found = store.counters.filter(row => matches(row, where));
        found.forEach(row => { row.used += (used.increment ?? 0) - (used.decrement ?? 0); });
        return { count: found.length };
      },
    },
    oursPostSend: {
      findFirst: async ({ where }: Row) => store.sends.find(row => matches(row, where)) ?? null,
      findUnique: async ({ where }: Row) => store.sends.find(row => matches(row, where)) ?? null,
      findMany: async ({ where }: Row) => store.sends.filter(row => matches(row, where)).map(row => ({ ...row })),
      createMany: async ({ data }: Row) => {
        const fresh = data.filter((one: Row) => !store.sends.some(row => row.workflowId === one.workflowId && row.postId === one.postId));
        store.sends.push(...fresh.map((one: Row) => ({ state: 'PREPARING', releaseId: null as string | null, releaseURL: null as string | null, updatedAt: new Date(), ...one })));
        return { count: fresh.length };
      },
      updateMany: async ({ where, data }: Row) => {
        const found = store.sends.filter(row => matches(row, where));
        found.forEach(row => Object.assign(row, { updatedAt: new Date() }, data));
        return { count: found.length };
      },
      deleteMany: async ({ where }: Row) => {
        const found = store.sends.filter(row => matches(row, where));
        found.forEach(row => store.sends.splice(store.sends.indexOf(row), 1));
        return { count: found.length };
      },
    },
  };
  return store;
}
