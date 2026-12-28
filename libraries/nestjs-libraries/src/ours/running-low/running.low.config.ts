// OURS (2026-12-28): the settings of "your last scheduled post" and of the
// reminders after it (ours/docs/running-low.md).
import { appPage } from '../plans/autumn/agreement';

const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export const runningLowOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_RUNNING_LOW === 'true';

// How far off the last post is when we say so: time enough to add more, and
// near enough to matter.
export const LAST_POST = { from: 12 * HOUR, until: 48 * HOUR };
// Someone who scheduled or changed a post this lately is looking after it themselves.
export const JUST_ADDED = DAY;
// While the calendar stays empty: this long after the last post went out. Never
// later than `latest` after that, so switching this on doesn't reach everybody
// whose calendar emptied long ago.
export const STILL_EMPTY = { after: [7 * DAY, 21 * DAY], latest: 2 * DAY };
// The least time between two messages for one business, of either kind. Longer
// than STILL_EMPTY.latest, which is what keeps each of those to one.
export const AGAIN_AFTER = 6 * DAY;
// And at most this many about a last post in that time: someone who schedules
// one post a week would otherwise hear it every week.
export const LAST_POST_LIMIT = { times: 2, within: 28 * DAY };
// Sent from this hour until that one, on the caption clock.
export const HOURS = { from: 8, until: 19 };
// "12 posts have gone out in the last 30 days."
export const LOOK_BACK_DAYS = 30;

// Where "Add more posts" goes. Once an owner can turn photos into posts, send
// the ones who have it there instead: this is the only place to change.
export const addPostsPage = () => appPage('/launches');
