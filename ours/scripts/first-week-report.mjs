// OURS (2026-12-22): where new customers get to in their first week, and what
// they told us (ours/docs/guided-first-week.md). Read-only. It adds up every
// workspace, like ai-cost-summary.mjs, so only we run it; the app never does.
// Prints totals and the notes people typed. It leaves out names, addresses and
// workspace ids, but a note can hold anything, so treat the output as private.
//
// Run from the repo root, against the database you want to measure:
//   DATABASE_URL="postgresql://…" node ours/scripts/first-week-report.mjs
//   node ours/scripts/first-week-report.mjs --days 30
//
// --days  only workspaces that signed up in the last N days (default: all)
import { PrismaClient } from '@prisma/client';

const at = process.argv.indexOf('--days');
const days = at > -1 ? Number.parseInt(process.argv[at + 1] || '', 10) : NaN;
const recent = Number.isFinite(days) && days > 0;
const DAY = 24 * 60 * 60 * 1000;

const prisma = new PrismaClient();
try {
  const weeks = await prisma.oursFirstWeek.findMany({
    where: recent ? { createdAt: { gte: new Date(Date.now() - days * DAY) } } : {},
    select: {
      organizationId: true, startedAt: true, trialEndsAt: true, channelAt: true, scheduledAt: true, publishedAt: true, weekAt: true,
      paidAt: true, leftAt: true, reminders: true, remindersSent: true,
    },
  });
  if (!weeks.length) {
    console.log('No new sign-ups for this selection.');
  } else {
    const started = weeks.filter((week) => week.startedAt);
    const trials = started.filter((week) => week.trialEndsAt);
    const share = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '-');
    const step = (name, test) => {
      const n = trials.filter(test).length;
      return { step: name, workspaces: n, 'of trials': share(n, trials.length) };
    };
    // Only trials that have had their three days: counting the quick ones
    // before that would make the number look better than it is.
    const early = (week) => week.publishedAt && +week.publishedAt - +week.startedAt <= 3 * DAY;
    const judged = trials.filter((week) => Date.now() - +week.startedAt >= 3 * DAY);

    console.log(`First weeks${recent ? `, signed up in the last ${days} days` : ''}\n`);
    console.table([
      { step: 'Signed up', workspaces: weeks.length, 'of trials': '' },
      step('Started the free trial', () => true),
      step('Connected a channel', (week) => week.channelAt),
      step('Scheduled a post', (week) => week.scheduledAt),
      step('First post out', (week) => week.publishedAt),
      step('Posts on three days', (week) => week.weekAt),
      step('Became a paying customer', (week) => week.paidAt),
      step('Cancelled or ended', (week) => week.leftAt),
    ]);
    const without = started.filter((week) => !week.trialEndsAt && week.paidAt).length;
    if (without) console.log(`Paid without a free trial (not in the table): ${without}`);
    const inTime = judged.filter(early).length;
    console.log(`First post out within 3 days of starting the trial: ${inTime} of ${judged.length} (${share(inTime, judged.length)})`);
    console.log(
      `Asked for reminders: ${weeks.filter((week) => week.reminders).length}. Reminded at least once: ${weeks.filter((week) => week.remindersSent).length}\n`
    );

    const answers = await prisma.oursFirstWeekAnswer.findMany({
      where: { organizationId: { in: weeks.map((week) => week.organizationId) } },
      select: { question: true, choice: true, note: true },
      orderBy: { createdAt: 'asc' },
    });
    for (const [title, key] of [
      ['How did you hear about us?', 'heard'],
      ['What nearly stopped you, or makes it hard to get started?', 'start'],
      ['Why did you stay?', 'stay'],
      ['Why did you decide not to stay?', 'leave'],
    ]) {
      const given = answers.filter((answer) => answer.question === key);
      const counts = {};
      for (const { choice } of given) counts[choice || 'skipped'] = (counts[choice || 'skipped'] || 0) + 1;
      console.log(`${title} ${given.length ? '' : 'No answers yet.'}`);
      if (given.length) console.table(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([answer, times]) => ({ answer, times })));
      for (const { note } of given) if (note) console.log(`  - ${note.replace(/\s+/g, ' ')}`);
      console.log('');
    }
  }
} finally {
  await prisma.$disconnect();
}
