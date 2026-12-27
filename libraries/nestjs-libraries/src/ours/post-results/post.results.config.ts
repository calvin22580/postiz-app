// OURS: settings and rules of "How your posts did" (every post and channel).
import type { AnalyticsData } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { SIMULATED_PREFIX } from '@gitroom/nestjs-libraries/ours/sandbox/sandbox.config';

export const postResultsOn = (env: NodeJS.ProcessEnv = process.env) => env.OURS_POST_RESULTS === 'true';

// the last so many days, compared with the same number of days before
export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export const METRICS = ['views', 'likes', 'comments', 'shares', 'clicks'] as const;
export type Metric = (typeof METRICS)[number];
// null: we don't know. Never read or shown as 0.
export type Numbers = Record<Metric, number | null>;

// "best" is likes, comments and shares together
export const SORTS = ['best', ...METRICS, 'newest'] as const;
export type Sort = (typeof SORTS)[number];

export const POSTS_SHOWN = 20;
export const POSTS_MAX = 100;

export const NOTHING_KNOWN: Numbers = { views: null, likes: null, comments: null, shares: null, clicks: null };

// The labels upstream's providers give each number, the best match first. Only
// one is taken, so a platform that reports both views and people reached, or
// both shares and reposts, is never counted twice.
const LABELS: Record<Metric, string[]> = {
  views: ['views', 'plays', 'impressions', 'unique impressions', 'reach'],
  likes: ['likes', 'reactions', 'favorites'],
  comments: ['comments', 'replies'],
  shares: ['shares', 'reposts', 'reblogs', 'boosts', 'retweets', 'recasts'],
  clicks: ['clicks', 'outbound clicks'],
};

const valueOf = (metric: AnalyticsData): number | null => {
  const values = metric.total !== undefined ? [metric.total] : (metric.data || []).map((point) => point.total);
  const known = values.filter((value) => String(value ?? '').trim() !== '').map(Number).filter(Number.isFinite);
  return known.length ? Math.max(0, Math.round(known.reduce((sum, value) => sum + value, 0))) : null;
};

// What a platform reported about one post, or null when it reported none of
// the numbers we show.
export const readNumbers = (data: AnalyticsData[]): Numbers | null => {
  const reported = new Map<string, number>();
  for (const metric of data || []) {
    if (!metric?.label) continue;
    // the Sandbox's made-up numbers; the page labels them by their channel
    const label = metric.label.startsWith(SIMULATED_PREFIX) ? metric.label.slice(SIMULATED_PREFIX.length) : metric.label;
    const value = valueOf(metric);
    if (value !== null) reported.set(label.toLowerCase(), value);
  }
  const numbers = Object.fromEntries(
    METRICS.map((metric) => {
      const label = LABELS[metric].find((name) => reported.has(name));
      return [metric, label === undefined ? null : reported.get(label)!];
    })
  ) as Numbers;
  return METRICS.some((metric) => numbers[metric] !== null) ? numbers : null;
};

const sum = (values: (number | null)[]) => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((all, value) => all + value, 0) : null;
};

// What a post is ranked by. Null goes last, whatever it is sorted by.
export const rank = (numbers: Numbers, sort: Exclude<Sort, 'newest'>) =>
  sort === 'best' ? sum([numbers.likes, numbers.comments, numbers.shares]) : numbers[sort];

const known = (metric: Metric, posts: Numbers[]) => posts.filter((numbers) => numbers[metric] !== null).length;

export interface Total {
  value: number | null;
  // how many posts the value comes from
  from: number;
  // the same total for the period before, and how many posts it comes from;
  // null when we can't compare
  before: number | null;
  beforeFrom: number | null;
}

// comparable: in both periods we have this number for nearly every post on the
// channels that give it, so "up from 3" and "down from 90" never mean that the
// rest just didn't answer
export const COMPARABLE_FROM = 0.8;
export const totalOf = (metric: Metric, now: Numbers[], before: Numbers[], comparable: boolean): Total => ({
  value: sum(now.map((numbers) => numbers[metric])),
  from: known(metric, now),
  before: comparable ? sum(before.map((numbers) => numbers[metric])) : null,
  beforeFrom: comparable ? known(metric, before) : null,
});
