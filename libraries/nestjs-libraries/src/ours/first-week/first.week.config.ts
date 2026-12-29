// OURS (2026-12-22): the settings of the guided first week (ours/docs/guided-first-week.md).
// Everything is off until OURS_FIRST_WEEK_FROM names a day. Publish the privacy
// wording before setting any of it (firstWeek in legal.defaults.json).
import { autumnMode } from '../plans/plans.config';

export const DAY = 24 * 60 * 60 * 1000;

// The first sign-up day that gets the guided week (YYYY-MM-DD). Workspaces
// from before it never see any of this. It is built around the free trial
// that starts with a card, so it also needs OURS_BILLING_MODE=autumn.
// Anything that isn't a real date counts as off.
export const firstWeekFrom = (env: NodeJS.ProcessEnv = process.env): Date | null => {
  const raw = (env.OURS_FIRST_WEEK_FROM || '').trim();
  if (!autumnMode(env) || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const from = new Date(raw + 'T00:00:00.000Z');
  return !Number.isNaN(+from) && from.toISOString().startsWith(raw) ? from : null;
};

// The one welcome email, sent when the free trial starts.
export const welcomeEmailOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_FIRST_WEEK_WELCOME === 'true';

// The two short questions.
export const questionsOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_FIRST_WEEK_QUESTIONS === 'true';

// "How did you hear about us?", asked before the other two. It needs its own
// privacy line first (heardQuestion in legal.defaults.json).
export const heardOn = (env: NodeJS.ProcessEnv = process.env) => questionsOn(env) && env.OURS_FIRST_WEEK_HEARD === 'true';

// The email provider that sends the reminders ("ses" or "resend"), or null
// for no reminders. Named apart from EMAIL_PROVIDER on purpose: reminders
// count as marketing, and the live app's own sender (Cloudflare Email
// Service, over SMTP) accepts transactional email only.
export const reminderProvider = (env: NodeJS.ProcessEnv = process.env): 'ses' | 'resend' | null => {
  const name = env.OURS_FIRST_WEEK_REMINDERS;
  return name === 'ses' || name === 'resend' ? name : null;
};

// The words beside the "Yes, remind me" button. Saved with the answer as the
// record of what the owner agreed to, so change them here and nowhere else.
export const REMINDER_WORDING =
  'Shall we email you a reminder if your first post hasn’t gone out yet? Three at most, in the first week of your trial. You can stop them at any time.';

// How many reminders, and after how many days of the trial. The last one goes
// before the week that REMINDER_WORDING promises is over.
export const REMINDER_DAYS = [1, 3, 5];
export const REMINDERS_END = 7;
// OURS (2026-12-25): and none in the last days of the trial, when a monthly
// plan's 7-day one has its email about the first payment (trialReminders in
// agreement.ts). So on a 7-day trial the last is the one on day 3.
export const QUIET_BEFORE_TRIAL_END = 3 * DAY;
// Reminders go out from this hour until that one, on the caption clock.
export const REMINDER_HOURS = { from: 9, until: 18 };
// How often a workspace is looked at during its trial (first.week.emails.ts).
export const VISIT_EVERY = 30 * 60 * 1000;

// What counts as a full first week.
export const WEEK_DAYS = 3;

const ANYTHING_TO_ADD = 'Anything to add? (optional)';

// The questions, by the key each answer is saved under. The last is "stay" or
// "leave", never both.
export const QUESTIONS = {
  heard: {
    title: 'How did you hear about us?',
    noteLabel: 'Which business, website or place? (optional)',
    choices: [
      { key: 'friend', label: 'A friend or another business' },
      { key: 'search', label: 'Google or another search' },
      { key: 'social', label: 'Facebook, Instagram or other social media' },
      { key: 'ai', label: 'ChatGPT or another AI assistant' },
      { key: 'article', label: 'An article, video or review' },
      { key: 'other', label: 'Somewhere else' },
    ],
  },
  start: {
    title: 'What nearly stopped you?',
    noteLabel: ANYTHING_TO_ADD,
    choices: [
      { key: 'nothing', label: 'Nothing, it’s been easy' },
      { key: 'connecting', label: 'Connecting my channel' },
      { key: 'ideas', label: 'Knowing what to post' },
      { key: 'finding', label: 'Finding my way around' },
      { key: 'card', label: 'Giving my card details' },
      { key: 'price', label: 'The price' },
      { key: 'other', label: 'Something else' },
    ],
  },
  stay: {
    title: 'Why did you stay?',
    noteLabel: ANYTHING_TO_ADD,
    choices: [
      { key: 'time', label: 'It saves me time' },
      { key: 'easy', label: 'It’s easy to use' },
      { key: 'regular', label: 'It keeps me posting' },
      { key: 'value', label: 'It’s good value' },
      { key: 'other', label: 'Something else' },
    ],
  },
  leave: {
    title: 'Why did you decide not to stay?',
    noteLabel: ANYTHING_TO_ADD,
    choices: [
      { key: 'unused', label: 'I didn’t use it enough' },
      { key: 'connecting', label: 'I couldn’t connect my channel' },
      { key: 'missing', label: 'It didn’t do what I needed' },
      { key: 'price', label: 'The price' },
      { key: 'elsewhere', label: 'I’m using something else' },
      { key: 'other', label: 'Something else' },
    ],
  },
};
// The first one, for an owner whose first post isn't out yet.
export const STILL_STARTING = 'What’s making it hard to get started?';

export const NOTE_LENGTH = 500;
