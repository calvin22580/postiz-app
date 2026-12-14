// OURS: only accept the fictional Kanosena catalogue and customer shape.
import { HttpException } from '@nestjs/common';
import { z } from 'zod';
import { findPlan, METRICS, MeteredKey, PAID_PLANS, PlanDefinition, PlanLimits, TRIAL_PLAN } from '../plans.config';

export type AutumnSnapshot = {
  planKey: string;
  status: 'trial' | 'trial-ended' | 'active' | 'unstarted';
  startedAt: Date;
  trialEndsAt: Date | null;
  periodStart: Date;
  periodEnd: Date | null;
  usage: Partial<Record<MeteredKey, number>>;
  credits: { used: number; limit: number };
  limits: PlanLimits;
};

export const features = {
  captionWeeks: 'caption_weeks',
  postsScheduled: 'posts_scheduled',
  rewrites: 'rewrites',
  profileBuilds: 'profile_builds',
  blogPosts: 'blog_posts',
  channels: 'channels',
  platforms: 'platforms',
  trackedSearches: 'tracked_searches',
} as const;

const credits = new Map([['trial', 300], ['starter', 800], ['growth', 1500], ['pro', 3000]]);
const metered = new Set<string>([...METRICS.map(({ key }) => features[key]), 'ai_credits']);

export function check(ok: unknown): asserts ok {
  if (!ok) throw new HttpException('Sandbox billing is unavailable.', 503);
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  check(result.success);
  return result.data;
}

function grants(plan: PlanDefinition) {
  const units = credits.get(plan.key);
  check(units);
  const amounts = new Map<string, number>([['ai_credits', units]]);
  for (const key of Object.keys(features) as (keyof typeof features)[]) {
    amounts.set(features[key], plan.limits[key]);
  }
  return amounts;
}

const interval = z.object({ interval: z.string(), interval_count: z.literal(1).optional() });
const cataloguePlan = z.object({
  id: z.string(),
  group: z.literal('kanosena'),
  env: z.literal('sandbox'),
  auto_enable: z.literal(false).optional(),
  add_on: z.literal(false).optional(),
  archived: z.literal(false).optional(),
  active: z.literal(true).optional(),
  price: interval.extend({
    amount: z.number(),
    display: z.object({ primary_text: z.string() }),
  }).nullable(),
  free_trial: z.object({
    duration_length: z.literal(14), duration_type: z.literal('day'),
    card_required: z.literal(false), on_end: z.null(),
  }).nullish(),
  items: z.array(z.object({
    feature_id: z.string(), included: z.number(), unlimited: z.literal(false),
    price: z.null(), reset: interval.nullable(),
  })),
});

export function validateCatalogue(data: unknown) {
  const { list } = parse(z.object({ list: z.array(cataloguePlan) }), data);
  const expected = [TRIAL_PLAN, ...PAID_PLANS];
  check(list.length === expected.length);
  for (const plan of expected) {
    const row = list.find((item) => item.id === plan.key);
    check(row);
    const trial = plan === TRIAL_PLAN;
    if (trial) {
      check(row.price === null && row.free_trial);
    } else {
      check(plan.monthlyPence !== null);
      const amount = plan.monthlyPence / 100;
      check(!row.free_trial && row.price?.amount === amount &&
        row.price.interval === 'month' && row.price.display.primary_text === '£' + amount);
    }
    const amounts = grants(plan);
    for (const item of row.items) {
      check(amounts.get(item.feature_id) === item.included && amounts.delete(item.feature_id));
      check(metered.has(item.feature_id)
        ? item.reset?.interval === (trial ? 'one_off' : 'month')
        : item.reset === null);
    }
    check(!amounts.size);
  }
}

const count = z.number().int().nonnegative().safe();
export const balance = z.object({
  feature_id: z.string(), granted: count, usage: count, remaining: count,
  unlimited: z.literal(false), overage_allowed: z.literal(false),
}).refine((b) => b.remaining + b.usage === b.granted);

const timestamp = count.positive().max(8640000000000000);
const customer = z.object({
  id: z.string(),
  env: z.literal('sandbox'),
  metadata: z.object({ fictional: z.literal(true), creation_id: z.string().optional() }),
  config: z.object({ disable_overage_billing: z.literal(true) }),
  stripe_id: z.null().optional(),
  email: z.null().optional(),
  subscriptions: z.array(z.object({
    plan_id: z.string(), scope: z.literal('customer'), quantity: z.literal(1),
    add_on: z.literal(false), status: z.literal('active'), past_due: z.literal(false),
    started_at: timestamp, current_period_start: timestamp.nullable(),
    current_period_end: timestamp.nullable(), trial_ends_at: timestamp.nullable(),
  })).max(1),
  balances: z.record(balance),
});

export function inactive(status: 'trial-ended' | 'unstarted'): AutumnSnapshot {
  const ended = status === 'trial-ended';
  const now = new Date();
  const start = ended ? new Date(now.getTime() - 14 * 86400000) : now;
  const limits = { ...TRIAL_PLAN.limits };
  for (const key of Object.keys(limits) as (keyof PlanLimits)[]) limits[key] = 0;
  return {
    planKey: TRIAL_PLAN.key, status, startedAt: start, periodStart: start,
    trialEndsAt: ended ? now : null, periodEnd: ended ? now : null,
    usage: {}, credits: { used: 0, limit: 0 }, limits,
  };
}

export function snapshot(data: unknown, id: string, creationId?: string): AutumnSnapshot {
  const row = parse(customer, data);
  check(row.id === id && (!creationId || row.metadata.creation_id === creationId));
  const { subscriptions: [sub], balances } = row;
  if (!sub) {
    check(!Object.keys(balances).length);
    return inactive('trial-ended');
  }
  const plan = findPlan(sub.plan_id);
  check(plan);
  const trial = plan === TRIAL_PLAN;
  const now = Date.now();
  const end = sub.trial_ends_at;
  if (trial) {
    check(end && end > sub.started_at);
    if (end <= now) return inactive('trial-ended');
  } else {
    check(end === null);
  }
  const start = sub.current_period_start ?? (trial ? sub.started_at : null);
  const until = sub.current_period_end ?? end;
  check(start && start <= now && sub.started_at <= now && until && until > now);
  const amounts = grants(plan);
  check(Object.keys(balances).length === amounts.size);
  for (const [feature, amount] of amounts) {
    const b = balances[feature];
    check(b?.feature_id === feature && b.granted === amount);
  }
  const usage: AutumnSnapshot['usage'] = {};
  for (const { key } of METRICS) usage[key] = balances[features[key]].usage;
  return {
    planKey: plan.key, status: trial ? 'trial' : 'active',
    startedAt: new Date(sub.started_at), trialEndsAt: end ? new Date(end) : null,
    periodStart: new Date(start), periodEnd: new Date(until), usage,
    credits: { used: balances.ai_credits.usage, limit: balances.ai_credits.granted },
    limits: { ...plan.limits },
  };
}
