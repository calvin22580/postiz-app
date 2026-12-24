// OURS: settings and rules of "What this brought you" (one plain page a month).
import { LINK_MAX } from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

export const broughtOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_WHAT_IT_BROUGHT === 'true';

// Where counted links live, without a slash at the end. The API answers them
// itself; on the live site our Worker gives them a shorter address
// (ours/deploy/cloudflare/src/hidden.paths.ts).
export const linkBase = (env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_LINK_BASE_URL || `${env.NEXT_PUBLIC_BACKEND_URL || ''}/ours/go`).trim().replace(/\/+$/, '');

export const LINKS_MAX = 20;
export const LABEL_MAX = 60;
export const NOTE_MAX = 300;
export const URL_MAX = LINK_MAX;

export const ANSWERS = ['yes', 'no', 'unsure'] as const;
export type MonthAnswer = (typeof ANSWERS)[number];

// Every ordinary browser, also the ones inside apps, starts its name this way.
const BROWSER = /^(Mozilla|Opera)\//;
// Search engines, link previews, scanners and monitors that say who they are
// (a Cubot is a phone).
const ROBOT =
  /(?<!cu)bot(?![a-z])|crawl|spider|slurp|externalhit|externalagent|externalfetcher|facebookcatalog|preview|scanner|monitor|headless|lighthouse|pagespeed|inspectiontool|googleother|google-read-aloud|feedfetcher|embedly|whatsapp|telegram|iframely|validator/i;
const AHEAD = /prefetch|prerender|preview/i;

export interface Visit {
  method: string;
  userAgent?: string;
  // what a browser or an app says when it fetches a page before anyone taps
  // it: Purpose, X-Purpose, Sec-Purpose, X-Moz
  purposes?: (string | undefined)[];
}

// Whether a visit to a counted link is counted as a click: someone's browser
// opened it. One we can't tell from a person still counts, and the page says so.
export const isClick = ({ method, userAgent, purposes = [] }: Visit) =>
  method === 'GET' && BROWSER.test(userAgent || '') && !ROBOT.test(userAgent!) && !purposes.some((p) => p && AHEAD.test(p));
