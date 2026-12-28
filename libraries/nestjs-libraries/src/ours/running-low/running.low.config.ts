// OURS (2026-12-28): the settings of "your last scheduled post" (ours/docs/running-low.md).
import { appPage } from '../plans/autumn/agreement';

const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export const runningLowOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_RUNNING_LOW === 'true';

// How far off the last post is when we say so: time enough to add more, and
// near enough to matter.
export const LAST_POST = { from: 12 * HOUR, until: 48 * HOUR };
// Someone who scheduled or changed a post this lately is looking after it themselves.
export const JUST_ADDED = DAY;
// The least time between two of these for one business.
export const AGAIN_AFTER = 6 * DAY;
// Sent from this hour until that one, on the caption clock.
export const HOURS = { from: 8, until: 19 };
// "12 posts have gone out in the last 30 days."
export const LOOK_BACK_DAYS = 30;

// Where "Add more posts" goes. Once an owner can turn photos into posts, send
// the ones who have it there instead: this is the only place to change.
export const addPostsPage = () => appPage('/launches');
