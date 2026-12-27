// OURS: settings and rules of "What this brought you" (one plain page a month).

export const broughtOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_WHAT_IT_BROUGHT === 'true';

// Where counted links live, without a slash at the end. The API answers them
// itself; on the live site our Worker gives them a shorter address
// (ours/deploy/cloudflare/src/hidden.paths.ts).
export const linkBase = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_LINK_BASE_URL || `${env.NEXT_PUBLIC_BACKEND_URL || ''}/ours/go`).trim().replace(/\/+$/, '');

export const LINKS_MAX = 20;
export const LABEL_MAX = 60;
export const NOTE_MAX = 300;
// longer than a campaign's own link, which gets our labels added to it
export const URL_MAX = 1000;

// Clicks on one link we count from one network in an hour. More than that is
// a program, not people; it is still sent on.
export const CLICKS_PER_HOUR = 30;

export const ANSWERS = ['yes', 'no', 'unsure'] as const;
export type MonthAnswer = (typeof ANSWERS)[number];

// Every ordinary browser, also the ones inside apps, starts its name this way.
const BROWSER = /^(Mozilla|Opera)\//;
// Search engines, link previews, scanners, monitors and AI assistants that say
// who they are (a Cubot is a phone). "compatible;" is how most of them start;
// only Internet Explorer did too.
const ROBOT =
  /(?<!cu)bot(?![a-z])|compatible;(?! MSIE)|crawl|spider|slurp|externalhit|externalagent|externalfetcher|facebookcatalog|preview|scanner|monitor|headless|lighthouse|pagespeed|inspectiontool|googleother|google-read-aloud|google-safety|feedfetcher|embedly|whatsapp|iframely|validator/i;
const AHEAD = /prefetch|prerender|preview/i;

export interface Visit {
  method: string;
  userAgent?: string;
  // what a browser or an app says when it fetches a page before anyone taps
  // it: Purpose, X-Purpose, Sec-Purpose, X-Moz
  purposes?: (string | undefined)[];
  // the network it came from, only to stop one from being counted endlessly
  source?: string;
}

// Whether a visit to a counted link is counted as a click: someone's browser
// opened it. One we can't tell from a person still counts, and the page says so.
export const isClick = ({ method, userAgent, purposes = [] }: Visit) =>
  method === 'GET' && BROWSER.test(userAgent || '') && !ROBOT.test(userAgent!) && !purposes.some((p) => p && AHEAD.test(p));
