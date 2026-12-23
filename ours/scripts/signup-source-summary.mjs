// OURS: how many accounts each of our pages and adverts brought, how many of
// those went to the free trial's card page, and how many pay now. Read-only, and prints
// totals only: no names, no email addresses, no organisation ids.
//
// Run from the repo root, against the database you want to measure:
//   DATABASE_URL="postgresql://…" node ours/scripts/signup-source-summary.mjs
//   node ours/scripts/signup-source-summary.mjs --days 30
//
// --days  only accounts created in the last N days (default: all)
//
// What the columns mean: ours/docs/signup-source.md.
import { PrismaClient } from '@prisma/client';

const i = process.argv.findIndex((arg) => arg.startsWith('--days'));
const recent = i > -1;
const days = Number(process.argv[i + 1]);
if (recent && !(Number.isInteger(days) && days > 0 && days <= 3650)) {
  console.error('--days needs a whole number from 1 to 3650, for example --days 30');
  process.exit(1);
}
const since = recent ? { createdAt: { gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) } } : {};

const prisma = new PrismaClient();
try {
  const [sources, signups] = await Promise.all([
    prisma.oursUsageCounter.findMany({
      where: { ...since, period: 'signupSource' },
      select: { organizationId: true, metric: true },
    }),
    prisma.oursUsageCounter.findMany({
      where: { ...since, period: 'lifetime', metric: 'publicTrialSignups' },
      select: { organizationId: true },
    }),
  ]);
  const plans = await prisma.oursAutumnCustomer.findMany({
    where: { organizationId: { in: sources.map((row) => row.organizationId) } },
    select: { organizationId: true, status: true, trialFingerprint: true, trialEndsAt: true, periodEnd: true },
  });
  const planOf = new Map(plans.map((plan) => [plan.organizationId, plan]));

  // A plan set to end still counts as paying until its paid period is over,
  // but not when it was cancelled during the free trial.
  const now = new Date();
  const paying = (plan) =>
    plan?.status === 'active' ||
    (plan?.status === 'canceling' && plan.periodEnd > now && (!plan.trialEndsAt || (plan.trialEndsAt <= now && plan.trialEndsAt < plan.periodEnd)));

  const totals = new Map();
  for (const { organizationId, metric } of sources) {
    const plan = planOf.get(organizationId);
    const row = totals.get(metric) || { source: metric, accounts: 0, 'went to card page': 0, 'paying now': 0 };
    row.accounts += 1;
    if (plan?.trialFingerprint) row['went to card page'] += 1;
    if (paying(plan)) row['paying now'] += 1;
    totals.set(metric, row);
  }

  console.log(`Accounts by sign-up source${recent ? `, last ${days} days` : ''}\n`);
  if (totals.size) {
    console.table([...totals.values()].sort((a, b) => b.accounts - a.accounts || a.source.localeCompare(b.source)));
  } else {
    console.log('No sign-up sources saved for this selection.');
  }
  const known = new Set(sources.map((row) => row.organizationId));
  const missing = signups.filter((row) => !known.has(row.organizationId)).length;
  if (missing) console.log(`${missing} more with no source: created while it was off, or deleted since.`);
} finally {
  await prisma.$disconnect();
}
