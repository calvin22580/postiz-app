// OURS (2026-12-21): emails the operator when the app is down, a part of it
// stops working, or posts are late or fail. The Worker's cron asks the app
// every minute (GET /api/ours/health, counts only), so an app that doesn't
// answer is noticed too. What only an outside monitor can see (Cloudflare or
// the domain being down) isn't covered here.

export type Health = { problems: string[]; overdue: number; failed: Record<string, number> };

export type AlertState = {
  // Each problem: first and last seen, and whether it was emailed.
  open: Record<string, { since: number; last: number; told: boolean }>;
  // A problem was emailed, so "working again" follows once nothing is wrong.
  owed: boolean;
  // Failed posts are counted from here on, and emailed at most once an hour.
  failedFrom: number;
  failedTold: number;
};

export type Alert = { subject: string; text: string };

const MINUTE = 60 * 1000;
// A deploy takes up to 4 minutes to finish posts and 5 to start.
const APP_WAIT = 15 * MINUTE;
const WAIT = 5 * MINUTE;
// Overdue posts have waited 35 minutes already.
const WAITS: Record<string, number> = { app: APP_WAIT, overdue: 0 };
// A problem counts as gone once it hasn't been seen for this long, so one that
// keeps coming back (an app that crashes on every start, say) is still reported.
const CLEAR = 5 * MINUTE;
const FAILED_WAIT = 60 * MINUTE;

const PROBLEMS: Record<string, string> = {
  app: 'The app has not answered, or keeps stopping, for 15 minutes. Visitors may see a holding page and posts may not be going out.',
  database: 'The app cannot reach the database (PlanetScale). Nothing works without it.',
  redis: 'Redis inside the container does not answer. Signing in and connecting channels fail.',
  worker: 'The background worker does not answer, or cannot reach Temporal. Scheduled posts are not going out.',
  overdue: 'Scheduled posts are more than 35 minutes late.',
};

export const firstState = (now: number): AlertState => ({ open: {}, owed: false, failedFrom: now, failedTold: 0 });

// What to email now, if anything. `state` is what to remember either way, and
// `sent` what to remember once the email has gone, so one that can't be sent is
// tried again. No health means the app didn't answer.
export function nextAlert(
  before: AlertState,
  health: Health | undefined,
  now: number
): { state: AlertState; alert?: Alert; sent?: AlertState } {
  const open = Object.fromEntries(
    Object.entries(before.open).filter(([, { last }]) => now - last < CLEAR)
  );
  for (const problem of health ? health.problems : ['app']) {
    open[problem] = { ...(open[problem] ?? { since: now, told: false }), last: now };
  }
  const state = { ...before, open };

  const due = Object.keys(open).filter((problem) => {
    const { since, last, told } = open[problem];
    return !told && last === now && now - since >= (WAITS[problem] ?? WAIT);
  });
  if (due.length) {
    const told = Object.fromEntries(due.map((problem) => [problem, { ...open[problem], told: true }]));
    const sent = { ...state, open: { ...open, ...told }, owed: true };
    const current = Object.keys(sent.open).filter((problem) => sent.open[problem].told);
    return {
      state,
      sent,
      alert: {
        subject: 'Kanosena alert: something is not working',
        text: current.sort().map((problem) => PROBLEMS[problem] || problem).join('\n\n') +
          (health?.overdue ? `\n\nPosts late: ${health.overdue}` : ''),
      },
    };
  }
  if (health && before.owed && !Object.keys(open).length) {
    return {
      state,
      sent: { ...state, owed: false },
      alert: { subject: 'Kanosena is working again', text: 'The app answers and reports no problems. Posts more than two days late are not counted.' },
    };
  }

  const failed = Object.entries(health?.failed || {});
  if (failed.length && now - before.failedTold >= FAILED_WAIT) {
    const total = failed.reduce((sum, [, count]) => sum + count, 0);
    return {
      state,
      sent: { ...state, failedFrom: now, failedTold: now },
      alert: {
        subject: `Kanosena alert: ${total} ${total === 1 ? 'post' : 'posts'} failed`,
        text: `Failed since ${new Date(before.failedFrom).toLocaleString('en-GB', { timeZone: 'Europe/London' })}, by channel:\n` +
          failed.map(([platform, count]) => `${platform}: ${count}`).join('\n') +
          '\n\nThe reasons, where the platform gave one, are in the Errors table.',
      },
    };
  }
  return { state };
}
