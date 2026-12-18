// OURS (2026-12-17): local operator command, no HTTP route, no Stripe calls.
import { PrismaClient } from '@prisma/client';
import { reconcile } from './scheduler';
import { sandboxKey } from './scheduler.api';

async function run() {
  const orgId = process.env.OURS_SCHEDULER_AUTUMN_ORG_ID;
  sandboxKey(orgId);
  const url = new URL(process.env.DATABASE_URL!);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      [...url.searchParams.keys()].some(k => k !== 'schema' && k !== 'host') ||
      url.searchParams.getAll('host').some(h => !/^\/(private\/)?tmp\/[A-Za-z0-9_.-]+$/.test(h))) {
    throw Error('Expected an isolated local database');
  }
  const db = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    const { plan, from, through, used, limits } = await reconcile(db, orgId);
    console.log(JSON.stringify({ plan, from, through, used, limits }));
  } finally {
    await db.$disconnect();
  }
}

run().catch(() => {
  console.error('Scheduler reconciliation refused or incomplete. No access verified.');
  process.exitCode = 1;
});
