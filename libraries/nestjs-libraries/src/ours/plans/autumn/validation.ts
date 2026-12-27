// OURS (2026-12-14): only accept the fictional Kanosena catalogue and customer shape.
// OURS (2026-12-17): accept only the two isolated scheduler entries alongside GBP.
import { schedulerEntry } from './scheduler.api';
import { OFFERS } from './offers';
import { CREDIT_PACKS } from '../../credits/credit.config';
import { HttpException } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { z } from 'zod';
import { findPlan, METRICS, MeteredKey, PAID_PLANS, PlanDefinition, PlanLimits, TRIAL_PLAN } from '../plans.config';

dayjs.extend(utc);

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

// OURS (2026-12-18): metrics with an Autumn feature. One without (photo
// touch-ups, until the sandbox catalogue has a feature for them) gets no usage
// in a snapshot, so the sandbox never meters or allows it.
export const hasFeature = (key: MeteredKey): key is MeteredKey & keyof typeof features => key in features;
export const AUTUMN_METRICS = METRICS.map(({ key }) => key).filter(hasFeature);

const credits = new Map([['trial', 300], ['starter', 800], ['growth', 1500], ['pro', 3000]]);
const metered = new Set<string>([...AUTUMN_METRICS.map((key) => features[key]), 'ai_credits']);

export function check(ok: unknown): asserts ok {
  if (!ok) throw new HttpException('Sandbox billing is unavailable.', 503);
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.output<T> {
  const result = schema.safeParse(data);
  check(result.success);
  return result.data;
}

export function grants(plan: PlanDefinition) {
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

// OURS (2026-12-20): plans from the move to Autumn billing
// (ours/autumn/catalogue.ts). This sandbox mode never attaches them, so it skips
// them, as long as they cannot attach themselves to a new customer.
// OURS (2026-12-27): and the credits sold on top of them.
export const MOVED_PLANS = new Set([...OFFERS, ...CREDIT_PACKS].map(({ id }) => id));
const moved = (row: unknown) => MOVED_PLANS.has((row as { id?: string })?.id ?? '');

export function validateCatalogue(data: unknown) {
  const rows = parse(z.object({ list: z.array(z.unknown()) }), data).list;
  let list: z.output<typeof cataloguePlan>[];
  try {
    const legacy = rows.filter(row => !schedulerEntry(row) && !moved(row));
    check(rows.filter(moved).every(row => (row as { auto_enable?: unknown }).auto_enable === false));
    check(new Set(rows.map(row => (row as { id: string }).id)).size === rows.length);
    list = parse(z.array(cataloguePlan), legacy);
  } catch {
    check(false);
  }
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
const timestamp = count.positive().max(8640000000000000);
export const balance = z.object({
  feature_id: z.string(), granted: count, usage: count, remaining: count,
  unlimited: z.literal(false), overage_allowed: z.literal(false),
  next_reset_at: timestamp.nullish(),
}).refine((b) => b.remaining + b.usage === b.granted);

const customer = z.object({
  id: z.string(),
  env: z.literal('sandbox'),
  metadata: z.object({ fictional: z.literal(true), creation_id: z.string().optional() }),
  config: z.object({ disable_overage_billing: z.literal(true) }),
  send_email_receipts: z.literal(false),
  stripe_id: z.null().optional(),
  email: z.null().optional(),
  subscriptions: z.array(z.object({
    // A customer-level subscription need not include scope. An explicit
    // entity subscription must never be used as a workspace allowance.
    plan_id: z.string(), scope: z.literal('customer').optional(),
    entity_id: z.null().optional(), entity: z.null().optional(), quantity: z.literal(1),
    add_on: z.literal(false), status: z.literal('active'), past_due: z.literal(false),
    started_at: timestamp, current_period_start: timestamp.nullable(),
    current_period_end: timestamp.nullable(), trial_ends_at: timestamp.nullable(),
  })).max(1),
  balances: z.record(balance),
});

export function inactive(status: 'trial-ended' | 'unstarted', start = new Date(), end: Date | null = null): AutumnSnapshot {
  const limits = { ...TRIAL_PLAN.limits };
  for (const key of Object.keys(limits) as (keyof PlanLimits)[]) limits[key] = 0;
  return {
    planKey: TRIAL_PLAN.key, status, startedAt: start, periodStart: start,
    trialEndsAt: end, periodEnd: end,
    usage: {}, credits: { used: 0, limit: 0 }, limits,
  };
}

export function snapshot(data: unknown, id: string, creationId?: string): AutumnSnapshot {
  const row = parse(customer, data);
  check(!creationId || row.metadata.creation_id === creationId);
  return customerState(row, id);
}

export function snapshotForSwitch(data: unknown, id: string, target: PlanDefinition): AutumnSnapshot {
  const row = parse(customer, data);
  const current = customerState(row, id);
  if (current.status !== 'active') return current;
  for (const [feature, amount] of grants(target)) {
    if (row.balances[feature].usage > amount) {
      throw new HttpException('This plan would not cover current sandbox usage.', 403);
    }
  }
  return current;
}

function customerState(row: z.output<typeof customer>, id: string): AutumnSnapshot {
  check(row.id === id);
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
  let { current_period_start: start, current_period_end: until } = sub;
  check(sub.started_at <= now && (start === null) === (until === null));
  const inferred = !trial && start === null;
  if (trial) {
    check(end && end > sub.started_at);
    if (end <= now) return inactive('trial-ended', new Date(sub.started_at), new Date(end));
    start ??= sub.started_at;
    until ??= end;
    check(until === end);
  } else {
    check(end === null);
  }
  if (inferred) {
    // Both boundaries come from the original anchor so a short month never moves the billing day.
    until = balances.ai_credits?.next_reset_at ?? null;
    check(until && until > now);
    const anchor = dayjs.utc(sub.started_at);
    const reset = dayjs.utc(until);
    const months = (reset.year() - anchor.year()) * 12 + reset.month() - anchor.month();
    check(months > 0 && anchor.add(months, 'month').valueOf() === until);
    start = anchor.add(months - 1, 'month').valueOf();
  }
  check(start && start >= sub.started_at && start <= now && until && until > now);
  const amounts = grants(plan);
  check(Object.keys(balances).length === amounts.size);
  for (const [feature, amount] of amounts) {
    const b = balances[feature];
    check(b?.feature_id === feature && b.granted === amount);
    if (!metered.has(feature) || trial) check(b.next_reset_at == null);
    else if (inferred || b.next_reset_at != null) check(b.next_reset_at === until);
  }
  const usage: AutumnSnapshot['usage'] = {};
  for (const key of AUTUMN_METRICS) usage[key] = balances[features[key]].usage;
  return {
    planKey: plan.key, status: trial ? 'trial' : 'active',
    startedAt: new Date(sub.started_at), trialEndsAt: end ? new Date(end) : null,
    periodStart: new Date(start), periodEnd: new Date(until), usage,
    credits: { used: balances.ai_credits.usage, limit: balances.ai_credits.granted },
    limits: { ...plan.limits },
  };
}
