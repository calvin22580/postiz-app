// OURS (2026-12-22): where new customers get to in their first week, and what
// they told us (ours/docs/guided-first-week.md). Read-only. Prints totals and
// the notes people typed, never a name, an address or a workspace id.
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
      organizationId: true, startedAt: true, channelAt: true, scheduledAt: true, publishedAt: true, weekAt: true,
      paidAt: true, leftAt: true, reminders: true, remindersSent: true,
    },
  });
  if (!weeks.length) {
    console.log('No new sign-ups for this selection.');
  } else {
    const trials = weeks.filter((week) => week.startedAt);
    const share = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '-');
    const step = (name, test) => {
      const n = trials.filter(test).length;
      return { step: name, workspaces: n, 'of trials': share(n, trials.length) };
    };
    // Too early to say for a trial younger than three days, unless it is out already.
    const early = (week) => week.publishedAt && +week.publishedAt - +week.startedAt <= 3 * DAY;
    const judged = trials.filter((week) => early(week) || Date.now() - +week.startedAt > 3 * DAY);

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
    const inTime = judged.filter(early).length;
    console.log(`First post out within 3 days of starting the trial: ${inTime} of ${judged.length} (${share(inTime, judged.length)})`);
    console.log(
      `Asked for reminders: ${weeks.filter((week) => week.reminders).length}. Reminded at least once: ${weeks.filter((week) => week.remindersSent).length}\n`
    );

    const answers = await prisma.oursFirstWeekAnswer.findMany({
      where: { organizationId: { in: weeks.map((week) => week.organizationId) } },
      select: { organizationId: true, question: true, choice: true, note: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    // which of the two end questions they were asked: had they left by then?
    const leftAt = new Map(weeks.map((week) => [week.organizationId, week.leftAt]));
    const left = (a) => !!leftAt.get(a.organizationId) && leftAt.get(a.organizationId) <= a.createdAt;
    for (const [title, picks] of [
      ['What nearly stopped you?', (a) => a.question === 'start'],
      ['Why did you stay?', (a) => a.question === 'end' && !left(a)],
      ['Why did you decide not to stay?', (a) => a.question === 'end' && left(a)],
    ]) {
      const given = answers.filter(picks);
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
