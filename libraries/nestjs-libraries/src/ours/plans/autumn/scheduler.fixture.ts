// OURS (2026-12-17): fictional Autumn 2.8.0 responses, no network.
import { expect, onTestFinished, vi } from 'vitest';
import { trial, standard } from './scheduler.api';

const features = ['ks_scheduler_channels', 'ks_scheduler_posts'].map((id, i) => ({
  id, type: 'metered', consumable: i === 1, archived: false,
}));
export function schedulerPlans() {
  return [trial, standard].map(id => ({
    id, group: 'ks_scheduler', version: 1, auto_enable: false, add_on: false, archived: false,
    env: 'sandbox', price: null as number | null,
    items: features.map(({ id: feature_id, consumable }, i) => ({
      feature_id, included: (id === trial ? [3, 15] : [5, 1_000_000])[i],
      price: null as number | null, unlimited: false, reset: consumable ? { interval: 'one_off' } : null,
    })),
  }));
}

// OURS (2026-12-20): hosted: the hosted mirror's settings instead of the
// nominated local workspace's.
export function enableScheduler(orgId: string, offline = false, hosted = false) {
  if (hosted) {
    vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS', 'sandbox');
    vi.stubEnv('OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY', 'am_sk_test_fixture');
  } else if (!offline) {
    vi.stubEnv('OURS_SCHEDULER_AUTUMN', 'sandbox');
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_SECRET_KEY', 'am_sk_test_fixture');
    vi.stubEnv('OURS_SCHEDULER_AUTUMN_ORG_ID', orgId);
  }
  const plans = schedulerPlans();
  type Grant = {
    id: string; customer_id: string; feature_id: string; included_grant: number;
    expires_at: number; remaining: number; usage: number; status: string;
    source: string; plan_id: null; entity_id: null; origin_plan_id: null; rollovers: never[];
    price: null; unlimited: false; prepaid_grant: number; reset: { interval: string; resets_at: null } | null;
  };
  const customers = new Map<string, { metadata: object; grants: Grant[] }>();
  const calls: string[] = [];
  const control = {
    offline: false, lose: '', stale: false, slug: 'kanosena', refuseUpdate: false,
    afterUpdate: undefined as undefined | (() => Promise<void>),
  };
  let stale: Grant[] | undefined;
  const request = vi.fn<typeof fetch>(async (url, options) => {
    const method = String(url).slice('https://api.useautumn.com/v1/'.length);
    calls.push(method);
    expect(url).toBe('https://api.useautumn.com/v1/' + method);
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'x-api-version': '2.8.0' } });
    expect(String(options.body)).not.toContain(orgId);
    const data = JSON.parse(String(options.body));
    const { customer_id, feature_id, balance_id, included_grant, expires_at, usage } = data;
    if (control.offline) throw Error('private');
    let current = customers.get(customer_id);
    const ok = () => {
      if (control.lose === method) {
        control.lose = '';
        throw Error('lost response');
      }
      return Response.json({ success: true });
    };
    switch (method) {
      case 'organization.get': return Response.json({ slug: control.slug });
      case 'plans.list': return Response.json({ list: [...plans, { id: 'starter', items: [], env: 'sandbox', auto_enable: false }] });
      case 'features.list': return Response.json({ list: features });
      case 'customers.get_or_create':
      case 'customers.get':
        if (method === 'customers.get_or_create') {
          expect(data).toMatchObject({ create_in_stripe: false, send_email_receipts: false });
          expect(current).toBeUndefined();
          current = { metadata: data.metadata, grants: [] };
          customers.set(customer_id, current);
        }
        if (!current) return Response.json({ code: 'customer_not_found' }, { status: 404 });
        return Response.json({
          id: customer_id, env: 'sandbox', metadata: current.metadata,
          account: null, name: null, email: null, fingerprint: null, stripe_id: null, send_email_receipts: false,
          config: { disable_overage_billing: true }, subscriptions: [], licenses: [], purchases: [], flags: {},
          balances: Object.fromEntries(current.grants.filter(b => b.remaining).map(b => [b.feature_id, {
            feature_id: b.feature_id, feature: features.find(f => f.id === b.feature_id), granted: b.included_grant, usage: b.usage, remaining: b.remaining,
            unlimited: false, overage_allowed: false, next_reset_at: null, breakdown: [b],
          }])),
        });
      case 'balances.list': {
        expect(data.statuses).toEqual(['active', 'expired']);
        const list = stale ?? current.grants;
        stale = undefined;
        return Response.json({ list, has_more: false });
      }
      case 'balances.create':
        expect(current.grants.some(g => g.id === balance_id)).toBe(false);
        expect(Object.keys(data).sort()).toEqual(['balance_id', 'customer_id', 'expires_at', 'feature_id', 'included_grant']);
        current.grants.push({
          id: balance_id, customer_id, feature_id, expires_at, included_grant, remaining: included_grant,
          usage: 0, status: 'active', source: 'customer', plan_id: null, entity_id: null,
          origin_plan_id: null, rollovers: [], price: null, unlimited: false, prepaid_grant: 0,
          reset: feature_id.endsWith('posts') ? { interval: 'one_off', resets_at: null } : null,
        });
        return ok();
      case 'balances.update': {
        if (control.refuseUpdate) throw Error('update not applied');
        const row = current.grants.find(b => b.id === balance_id && b.feature_id === feature_id);
        if (control.stale) stale = structuredClone(current.grants);
        row.usage = usage;
        row.remaining = row.included_grant - usage;
        row.status = row.remaining ? 'active' : 'expired';
        await control.afterUpdate?.();
        return ok();
      }
      default: throw Error('Unexpected method');
    }
  });
  if (!offline) vi.stubGlobal('fetch', request);
  onTestFinished(() => { vi.unstubAllGlobals(); });
  const autumn = (method: string, body: object) => request('https://api.useautumn.com/v1/' + method, {
    method: 'POST', redirect: 'error', headers: { 'x-api-version': '2.8.0' }, body: JSON.stringify(body),
  });
  return { plans, calls, control, customers, autumn };
}
