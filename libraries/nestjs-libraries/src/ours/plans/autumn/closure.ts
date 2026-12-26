// OURS (2026-12-21): account closure and Autumn (step 8). What Autumn says
// about the businesses that would go with an owner's account, read afresh
// (the local copy can lag), for ours/erasure/account.deletion.ts. Only while
// Autumn bills (OURS_BILLING_MODE=autumn): its client refuses otherwise.
import { autumnMode } from '../plans.config';
import { autumn, AutumnCustomer } from './client';
import { isOurPlan } from './offers';
import { planState } from './customers';

export type AutumnClosureBlock = 'subscription' | 'unverified';

// Anything planState doesn't read as one of our plans or a move between them
// (another plan, an add-on), or a move from no plan at all: a person checks it.
const unexplained = (customer: AutumnCustomer) =>
  (customer.subscriptions.some((s) => s.status === 'scheduled') && !customer.subscriptions.some((s) => s.status === 'active')) ||
  customer.subscriptions.some((s) =>
    !isOurPlan(s.plan_id) || s.add_on || !['active', 'scheduled'].includes(s.status) || (s.scope ?? 'customer') !== 'customer');

// orgIds: the businesses that go and have an Autumn customer. Reads them all
// first: a paid plan or an unpaid renewal is 'subscription' (the owner ends
// it in Plan and usage), anything unexplained 'unverified'. endTrials (the
// check that holds them, before upstream's cancellations): each free trial
// is then set to end with its trial (never "cancel now", so nothing is
// refunded or charged) and read again to be sure. Without it (the last
// check, before they close): a trial still running is 'unverified'. Throws
// AutumnUnavailable when Autumn doesn't answer.
export async function autumnClosureBlock(orgIds: string[], endTrials: boolean): Promise<AutumnClosureBlock | null> {
  if (!autumnMode() || !orgIds.length) return null;
  const read = await Promise.all(orgIds.map(async (id) => ({ id, customer: await autumn.getCustomer(id) })));
  if (read.some(({ customer }) => unexplained(customer))) return 'unverified';
  const plans = read.map(({ id, customer }) => ({ id, plan: planState(customer) }));
  if (plans.some(({ plan: { status } }) => status === 'active' || status === 'past_due')) return 'subscription';
  for (const { id, plan } of plans) {
    if (plan.status !== 'trialing') continue;
    if (!endTrials) return 'unverified';
    await autumn.stop(id, plan);
    const after = await autumn.getCustomer(id);
    if (unexplained(after)) return 'unverified';
    const now = planState(after).status;
    if (now !== 'none' && now !== 'canceling') return now === 'active' || now === 'past_due' ? 'subscription' : 'unverified';
  }
  return null;
}
