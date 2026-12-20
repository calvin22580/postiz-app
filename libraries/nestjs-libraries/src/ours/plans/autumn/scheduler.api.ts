// OURS (2026-12-17): the scheduler has no Autumn payment or plan-change path.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { autumnSandboxMode, hostedStandardMode, localStandardMode, stripeTestKey } from '../plans.config';

export const trial = 'ks_scheduler_trial_v1';
export const standard = 'ks_scheduler_standard_v1';
const features = { channels: 'ks_scheduler_channels', posts: 'ks_scheduler_posts' };
const metrics = ['channels', 'posts'] as const;
const balanceId = (w: Window, featureId: string) => createHash('sha256')
  .update([w.customer, w.plan, featureId].join('/')).digest('hex').slice(0, 32);
export type Totals = Record<typeof metrics[number], number>;
export type Intents = Partial<Record<keyof Totals, { from: number; to: number }>>;
export type Window = {
  customer: string; plan: typeof trial | typeof standard; period: string;
  from: number; through: number; limits: Totals; used: Totals;
};

// No settings means the original path. Partial configuration cannot silently
// grant the nominated organisation its local fallback.
export function selected(orgId: string) {
  const env = process.env;
  return [env.OURS_SCHEDULER_AUTUMN, env.OURS_SCHEDULER_AUTUMN_ORG_ID, env.OURS_SCHEDULER_AUTUMN_SECRET_KEY]
    .some(value => value !== undefined) &&
    (!env.OURS_SCHEDULER_AUTUMN_ORG_ID?.trim() || env.OURS_SCHEDULER_AUTUMN_ORG_ID.trim() === orgId);
}

export function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Scheduler entitlement mismatch');
}

export function sandboxKey(orgId: string) {
  const env = process.env;
  const key = env.OURS_SCHEDULER_AUTUMN_SECRET_KEY;
  check(orgId && orgId === env.OURS_SCHEDULER_AUTUMN_ORG_ID && orgId === orgId.trim() &&
    env.OURS_SCHEDULER_AUTUMN === 'sandbox' && key && /^am_sk_test_[A-Za-z0-9_-]+$/.test(key) &&
    !env.AUTUMN_SECRET_KEY && !env.OURS_AUTUMN_ORG_ID && !env.STRIPE_SECRET_KEY && !env.STRIPE_PUBLISHABLE_KEY &&
    // OURS (2026-12-19): this machine's Standard only. Hosted Standard is
    // recognised whenever its mode is set, and must never reach Autumn.
    localStandardMode() && stripeTestKey() && env.OURS_STRIPE_ALLOW_LIVE !== 'true' &&
    env.OURS_REAL_CHANNEL_POSTS !== 'true' && env.OURS_ALLOW_DIRECT_POSTING !== 'true' &&
    !env.ANTHROPIC_API_KEY && !env.OURS_DATAFORSEO_LOGIN && !env.OURS_DATAFORSEO_PASSWORD &&
    env.OURS_CAPTION_WEEK_BUDGET === undefined && new URL(env.FRONTEND_URL!).port !== '0' &&
    // OURS (2026-12-20): never beside the hosted mirror's settings below.
    !hostedMirror() && env.OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY === undefined);
  return key;
}

// OURS (2026-12-20): the hosted deployment's mirror. Every scheduler trial
// and Standard workspace is copied to Autumn after each committed change.
// Our own records stay the gate: nothing here refuses or waits for work
// (ours/docs/autumn-hosted.md). Sandbox only: a test Autumn key beside a
// test Stripe key, never beside a live one or the local sandboxes.
// A stored key with the switch removed is off.
export const hostedMirror = (env: NodeJS.ProcessEnv = process.env) => env.OURS_AUTUMN_ENTITLEMENTS !== undefined;

export function hostedKey() {
  const env = process.env;
  const key = env.OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY;
  check(env.OURS_AUTUMN_ENTITLEMENTS === 'sandbox' && key && /^am_sk_test_[A-Za-z0-9_-]+$/.test(key) &&
    hostedStandardMode() && stripeTestKey() && env.OURS_STRIPE_ALLOW_LIVE !== 'true' &&
    env.OURS_STANDARD_LIVE_SALES === undefined && !autumnSandboxMode() &&
    !env.AUTUMN_SECRET_KEY && !env.OURS_AUTUMN_ORG_ID &&
    [env.OURS_SCHEDULER_AUTUMN, env.OURS_SCHEDULER_AUTUMN_ORG_ID, env.OURS_SCHEDULER_AUTUMN_SECRET_KEY]
      .every(value => value === undefined));
  return key;
}

// The nominated local workspace, or else the hosted mirror.
export const schedulerKey = (orgId: string) => selected(orgId) ? sandboxKey(orgId) : hostedKey();

const count = z.number().int().nonnegative().safe();
const empty = z.array(z.never()).optional();
const noLinks = z.object({}).strict().nullish();
const feature = z.object({
  id: z.string(), type: z.literal('metered'), consumable: z.boolean(), archived: z.literal(false), event_names: empty,
});
const plan = z.object({
  id: z.string(), group: z.literal('ks_scheduler'), env: z.literal('sandbox'), version: count.positive(),
  active: z.literal(true).optional(), archived: z.literal(false), auto_enable: z.literal(false),
  add_on: z.literal(false), price: z.null(), free_trial: z.null().optional(), licenses: empty,
  items: z.array(z.object({
    feature_id: z.string(), included: count, unlimited: z.literal(false), price: z.null(),
    reset: z.object({ interval: z.literal('one_off'), interval_count: z.literal(1).optional() }).nullable(),
    rollover: z.null().optional(), expiry: z.null().optional(), threshold_billing: z.null().optional(), pooled: z.literal(false).optional(),
  })).length(2),
});

function validatePlan(raw: unknown, w: Pick<Window, 'plan' | 'limits'>) {
  const data = plan.parse(raw);
  check(data.id === w.plan && data.version === 1);
  for (const metric of metrics) {
    const item = data.items.find(i => i.feature_id === features[metric]);
    check(item && item.included === w.limits[metric] && !!item.reset === (metric === 'posts'));
  }
}

// The older sandbox shares this project. Only these two inert, namespaced
// entries can be excluded from its strict four-plan comparison.
export function schedulerEntry(raw: unknown) {
  const id = (raw as { id?: string })?.id;
  if (id !== trial && id !== standard) return false;
  validatePlan(raw, { plan: id, limits: id === trial ? { channels: 3, posts: 15 } : { channels: 5, posts: 1_000_000 } });
  return true;
}

const grant = z.object({
  id: z.string(), plan_id: z.null(), included_grant: count, prepaid_grant: z.literal(0),
  price: z.null(), unlimited: z.literal(false), usage: count, remaining: count, expires_at: count,
  reset: z.object({ interval: z.literal('one_off'), resets_at: z.null() }).nullable(),
  source: z.literal('customer').optional(),
});
const customer = z.object({
  id: z.string(), env: z.literal('sandbox'), name: z.null(), email: z.null(), fingerprint: z.null(),
  stripe_id: z.null(), processors: noLinks, legal_entity_id: z.null().optional(),
  send_email_receipts: z.literal(false), config: z.object({ disable_overage_billing: z.literal(true) }),
  metadata: z.object({ ks_scheduler: z.string(), from: z.string(), through: z.string() }),
  purchases: z.array(z.never()), licenses: z.array(z.never()), flags: z.object({}).strict(), account: z.null().optional(),
  payment_method: z.null().optional(), payment_methods: empty.nullable(),
  billing_controls: z.object({ auto_topups: empty }).optional(),
  subscriptions: z.array(z.never()),
  balances: z.record(z.object({
    feature_id: z.string(), feature, granted: count, usage: count, remaining: count,
    unlimited: z.literal(false), overage_allowed: z.literal(false), next_reset_at: z.null(),
    rollovers: empty, breakdown: z.array(grant).length(1),
  })),
});
const ledger = z.object({
  has_more: z.literal(false), next_cursor: z.null().optional(),
  list: z.array(grant.extend({
    customer_id: z.string(), entity_id: z.null(), origin_plan_id: z.null(), feature_id: z.string(),
    status: z.enum(['active', 'expired']), rollovers: z.array(z.never()),
  })).max(2),
});

function snapshot(raw: unknown, entries: unknown, w: Window) {
  const c = customer.parse(raw);
  check(c.id === w.customer && c.metadata.ks_scheduler === w.plan &&
    c.metadata.from === String(w.from) && c.metadata.through === String(w.through));
  const { list } = ledger.parse(entries);
  const usage: Partial<Totals> = {};
  check(Object.keys(c.balances).every(id => list.some(b => b.feature_id === id)));
  for (const b of list) {
    const m = metrics.find(m => features[m] === b.feature_id);
    check(m && usage[m] === undefined && b.customer_id === w.customer && b.id === balanceId(w, b.feature_id) &&
      b.included_grant === w.limits[m] && b.usage + b.remaining === b.included_grant &&
      b.expires_at === w.through && (b.status === (b.remaining ? 'active' : 'expired')) && !!b.reset === (m === 'posts'));
    const total = c.balances[b.feature_id];
    // A spent standalone grant can disappear from active balances.
    if (total) {
      check(b.remaining > 0 && total.feature.id === b.feature_id && total.feature.consumable === (m === 'posts'));
      check(total.feature_id === b.feature_id && total.granted === b.included_grant &&
        total.usage === b.usage && total.remaining === b.remaining);
      const [source] = total.breakdown;
      check(!!source.reset === !!b.reset && source.id === b.id && source.included_grant === b.included_grant &&
        source.usage === b.usage && source.remaining === b.remaining && source.expires_at === w.through);
    } else check(b.remaining === 0);
    usage[m] = b.usage;
  }
  return usage;
}

// A fresh customer per local interval. No independent provider reset, no
// payment method, no customer details, no plan replacement on mismatch.
export async function mirror(
  orgId: string, w: Window, previous: Totals | null, intents: Intents,
  stillCurrent: () => Promise<void>, record: (metric: keyof Totals, from: number) => Promise<void>
) {
  const key = schedulerKey(orgId);
  const customer_id = w.customer;
  async function post(method: string, body: object, missing = false) {
    if (method === 'customers.get_or_create' || method === 'balances.create' || method === 'balances.update') {
      await stillCurrent();
    }
    check(Date.now() < w.through);
    check(key === schedulerKey(orgId));
    const response = await fetch('https://api.useautumn.com/v1/' + method, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: {
        Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'x-api-version': '2.8.0',
      },
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json();
    if (missing && response.status === 404 && z.object({ code: z.literal('customer_not_found') }).safeParse(data).success) {
      return null;
    }
    check(response.ok && data);
    return data;
  }
  z.object({ slug: z.literal('kanosena') }).parse(await post('organization.get', {}));
  const catalogue = z.object({ list: z.array(z.object({
    id: z.string(), group: z.string().nullish(), auto_enable: z.literal(false), env: z.literal('sandbox'),
    items: z.array(z.object({ feature_id: z.string() }).passthrough()),
  }).passthrough()) }).parse(await post('plans.list', { include_archived: true, all_versions: true }));
  const scoped = catalogue.list.filter(p => p.group === 'ks_scheduler' || p.id.startsWith('ks_scheduler') ||
    p.items.some(i => i.feature_id.startsWith('ks_scheduler')));
  check(scoped.length === 2 && new Set(scoped.map(p => p.id)).size === 2 && scoped.every(schedulerEntry));
  validatePlan(scoped.find(p => p.id === w.plan), w);
  const definitions = z.object({ list: z.array(z.object({
    id: z.string(), credit_schema: z.array(z.object({ metered_feature_id: z.string() })).nullish(),
  }).passthrough()) }).parse(await post('features.list', {}));
  check(!definitions.list.some(f => f.credit_schema?.some(c => c.metered_feature_id.startsWith('ks_scheduler'))));
  const scopedFeatures = definitions.list.filter(f => f.id.startsWith('ks_scheduler'));
  check(scopedFeatures.length === 2);
  for (const m of metrics) {
    const row = scopedFeatures.find(f => f.id === features[m]);
    check(row && feature.parse(row).consumable === (m === 'posts'));
  }
  const expand = ['balances.feature', 'account'];
  const first = !previous && !intents.posts && !intents.channels;
  const read = () => post('customers.get', { customer_id, expand }, first);
  const entries = () => post('balances.list', { customer_id, statuses: ['active', 'expired'] });
  let raw = await read();
  if (!raw) {
    const fresh = await post('customers.get_or_create', {
      customer_id, expand, create_in_stripe: false, send_email_receipts: false,
      config: { disable_overage_billing: true },
      metadata: {
        // OURS (2026-12-20): a hosted test-mode business is not fictional.
        ...(selected(orgId) && { fictional: true }), ks_scheduler: w.plan, from: String(w.from), through: String(w.through),
      },
    });
    snapshot(fresh, { list: [], has_more: false }, w);
    raw = await read();
  }
  const actual = snapshot(raw, await entries(), w);
  // A lost reply may already have applied either write. Never repair an
  // unexplained grant or usage delta by silently replacing it.
  for (const m of metrics) {
    const intent = intents[m];
    if (actual[m] === undefined) check(!previous && !intent);
    else if (intent) check(actual[m] === intent.from || actual[m] === intent.to);
    else check(actual[m] === (previous?.[m] ?? 0) || actual[m] === w.used[m]);
  }
  let changed = false;
  for (const m of metrics) {
    const target = { customer_id, feature_id: features[m], balance_id: balanceId(w, features[m]) };
    if (actual[m] === undefined) {
      z.object({ success: z.literal(true) }).parse(await post('balances.create', {
        ...target, included_grant: w.limits[m], expires_at: w.through,
      }));
      changed = true;
    }
    if ((actual[m] ?? 0) !== w.used[m]) {
      // Record just this update, after validating both balances. Recheck
      // local authority again inside post() before sending the request.
      await stillCurrent();
      await record(m, actual[m] ?? 0);
      z.object({ success: z.literal(true) }).parse(await post('balances.update', { ...target, usage: w.used[m] }));
      changed = true;
    }
  }
  if (!changed) return;
  // Depleted standalone balances disappear from customers.get before
  // balances.list reports the expired row. Retry reads only, never a grant.
  for (const delay of [0, 400, 1200, 2200, 3000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const updated = await read();
    const list = await entries();
    try {
      const verified = snapshot(updated, list, w);
      if (metrics.every(m => verified[m] === w.used[m])) return;
    } catch {
      // Inconsistent projections cannot authorise a write.
    }
  }
  check(false);
}
