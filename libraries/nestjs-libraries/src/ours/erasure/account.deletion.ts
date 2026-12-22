// OURS: upstream cancels its own subscriptions before removing an account.
// It knows nothing about our plans, and counts any other owner as someone who
// keeps a business going, even one whose membership is disabled or whose
// account is deleted or never activated. Check every organisation the user
// owns: the preview; right before each of upstream's cancellations
// (PlanRepository.holdAccount), which also holds the ones that go for this
// closure attempt alone, so no payment page opens for them while upstream
// cancels, and refuses unless they are exactly the ones the preview let go;
// and when UsersService resolves the targets afresh. A business goes with the
// account unless another owner can still look after it. That last check
// (PlanRepository.closeAccount) also closes the ones that go and takes the
// user out of the ones that stay, in one step with reading their owners and
// billing, so a payment page opened before it is never missed, none opens
// after it, and two owners closing their accounts at once can't each leave
// the business to the other.
//
// Each closure attempt (one POST /user/delete-account) holds the businesses
// that go with its own token, so two tabs of the same account are two
// attempts: while one holds a business, the other is refused, and an attempt
// only ever lets go of, or closes with, its own hold. The hold lapses only
// before the first of upstream's cancellation calls starts. From then until
// the attempt lets go, it doesn't lapse: a call that is slow, or never
// answers, may still be running, and nothing can show it has stopped. If the
// attempt never lets go (the process stopped part-way), the business stays
// held until a person checks and lets go (ours/README.md, "A business stuck
// as being closed").
import { HttpException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import dayjs from 'dayjs';
import type { AccountClosure, ClosureBilling, PlanRepository } from '@gitroom/nestjs-libraries/ours/plans/plan.repository';
import { autumnMode, LOCAL_PAYMENT_PROVIDERS, TRIAL_PLAN_KEY, trialDays } from '@gitroom/nestjs-libraries/ours/plans/plans.config';
import { AutumnUnavailable } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { autumnClosureBlock } from '@gitroom/nestjs-libraries/ours/plans/autumn/closure';

// most important first: the one the owner is told about
const REASONS = ['subscription', 'pending', 'owner', 'unverified'] as const;
type Reason = (typeof REASONS)[number];

const MESSAGES: Record<Reason, string> = {
  subscription:
    'An organisation you own still has a subscription. Manage billing in Plan and usage or contact support for immediate account closure.',
  pending:
    'A payment for an organisation you own hasn’t finished yet. If you’ve just paid, try again in a few minutes, or contact support for immediate account closure.',
  owner:
    'Another owner of an organisation you own hasn’t activated their account yet, so we can’t tell whether it should close with yours. Ask them to finish signing up and try again, or contact support for immediate account closure.',
  unverified:
    'We couldn’t check billing for your account. Manage billing in Plan and usage or contact support for immediate account closure.',
};

const refusal = (reason: Reason) => {
  const statusCode = reason === 'unverified' ? 503 : 409;
  return new HttpException({ statusCode, deletionBlocked: reason, message: MESSAGES[reason] }, statusCode);
};

// our own refusals; any other failure (Autumn not answering included) means
// billing wasn't checked
const asRefusal = (e: unknown) => (e instanceof HttpException && !(e instanceof AutumnUnavailable) ? e : refusal('unverified'));

const blockFor = ({ plan, subscriptions, openCheckouts, autumn: billed }: ClosureBilling): Reason | null => {
  // OURS (2026-12-21): billed by Autumn (step 8). A paid plan, or an unpaid
  // renewal, is ended by the owner in Plan and usage first; a free trial is
  // ended by the closure itself (checkAutumn), and a plan set to end
  // charges nothing more. Checked in every mode: Autumn would keep charging
  // a paid plan even with OURS_BILLING_MODE switched off.
  if (billed && (billed.status === 'active' || billed.status === 'past_due')) return 'subscription';
  // OURS (2026-12-22): a free trial now charges when it ends. With the mode
  // off the closure can't end it in Autumn, so it doesn't go ahead.
  if (billed?.status === 'trialing' && !autumnMode()) return 'unverified';
  // the plan screen is starting or keeping a plan right now
  if (billed?.changingUntil && billed.changingUntil.getTime() > Date.now()) return 'pending';
  // live, unpaid or paused: it can still take a payment or come back. That
  // includes one a newer subscription replaced before its end was on record
  if (subscriptions.some((s) => !s.terminal)) return 'subscription';
  if (plan && !LOCAL_PAYMENT_PROVIDERS.includes(plan.paymentProvider) && plan.plan !== TRIAL_PLAN_KEY) return 'subscription';
  // a payment page opened, and its own outcome (completed with a
  // subscription on record, or expired) hasn't come back yet; one we can't
  // match to its outcome stays here until a person checks the provider
  if (openCheckouts > 0) return 'pending';
  if (!plan) return null;
  if (LOCAL_PAYMENT_PROVIDERS.includes(plan.paymentProvider)) {
    // an unexplained subscription id needs checking
    return plan.externalId === null ? null : 'unverified';
  }
  // An ended plan keeps its provider and subscription id. It closes once that
  // subscription is on record as over for good (cancelled or expired), never
  // only unpaid or paused. Rows from before we kept that record can't say.
  const ended = plan.trialEndsAt instanceof Date && plan.trialEndsAt.getTime() <= Date.now();
  const terminal = subscriptions.some(
    (s) => s.terminal && s.paymentProvider === plan.paymentProvider && s.externalId === plan.externalId
  );
  return ended && terminal ? null : 'unverified';
};

// One closure attempt's hold (holdDeletionOrgs): its own token (attempt,
// kept in closingBy on each plan row it holds; never the user's id) and the
// organisations upstream's cancellation runs for.
export type DeletionHold = { attempt: string; orgIds: string[] };

// The last check, from deleteAccount. checked: the organisations the check
// before upstream's cancellation let go, when the caller has them; upstream
// cancelled its own subscriptions for those only. hold: that closure
// attempt's hold, which must still hold every one that goes; without it, no
// attempt may hold one.
export type DeletionClose = { checked?: string[]; hold?: DeletionHold };

// The longest the check before upstream's cancellation holds the
// organisations that go before the first cancellation call starts. Then
// the hold no longer lapses until the attempt lets go (see the top of this
// file); this only frees a business whose closure stopped before any call.
export const CLOSURE_HOLD_MINUTES = 10;

const sameIds = (a: string[], b: string[]) => {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
};

// The closure attempt holding a plan row now: none took it, or its hold
// lapsed (null), or one whose cancellation call may be running (no
// closingUntil) or whose hold hasn't lapsed yet.
const holder = (plan: ClosureBilling['plan'], now: number) =>
  plan?.closingBy && (plan.closingUntil === null || plan.closingUntil.getTime() > now) ? plan.closingBy : null;

// What a check expects, besides billing that lets the businesses go.
type Expected = {
  // the organisations upstream's cancellation ran (or is about to run) for
  checked?: string[];
  // refuses a business another owner could still activate for (every check
  // but the last, which comes after upstream's cancellation)
  owners?: boolean;
  // this closure attempt: another attempt's hold stops it
  attempt?: string;
  // the attempt must still hold every one that goes
  held?: boolean;
};

const assertClosable = ({ sole, lost }: AccountClosure, expected: Expected) => {
  const found = new Set<Reason | null>(sole.map(blockFor));
  // Ownership changed since the organisations were read: the user lost one,
  // or the ones that go aren't the ones upstream's cancellation ran (or is
  // about to run) for: an owner left, came or stopped counting meanwhile.
  // Try again from the start.
  const { checked } = expected;
  if (lost.length || (checked && !sameIds(checked, sole.map(({ organizationId }) => organizationId)))) {
    found.add('unverified');
  }
  const now = Date.now();
  for (const { plan, inactiveOwners } of sole) {
    // Another owner whose account isn't activated yet could activate it
    // while upstream cancels, and the business would then stay, cancelled.
    // Disabled owner memberships and deleted accounts can't come back in the
    // app, so they don't stop it. One already closed goes, whoever activates.
    if (expected.owners && !plan?.closedAt && inactiveOwners > 0) found.add('owner');
    // Another closure attempt holds it (another tab of the same account
    // too), and one of its cancellation calls may be running; or this
    // attempt's own hold was let go of, lapsed or taken over meanwhile.
    const by = holder(plan, now);
    if (by ? by !== expected.attempt : expected.held) found.add('unverified');
  }
  const reason = REASONS.find((r) => found.has(r));
  if (reason) throw refusal(reason);
};

const NOTHING_OWNED: AccountClosure = { sole: [], shared: [], lost: [] };

// owned: every organisation the user is an owner (SUPERADMIN) of. Answers the
// ones that go with the account. Without close, the preview: it refuses what
// the check before upstream's cancellation would, so checking again is
// honest. close: the last check before removal, which also closes those and
// takes the user out of the rest.
export async function checkedDeletionOrgs<T extends { id: string }>(
  userId: string,
  plans: Pick<PlanRepository, 'accountClosure' | 'closeAccount' | 'releaseAccount'>,
  owned: () => Promise<T[]>,
  close?: DeletionClose
): Promise<T[]> {
  if (!userId) throw refusal('unverified');
  try {
    const orgs = await owned();
    const ids = orgs.map(({ id }) => id);
    const expected: Expected = close
      ? { checked: close.checked, attempt: close.hold?.attempt, held: !!close.hold }
      : { owners: true };
    let closure: AccountClosure;
    if (!ids.length) {
      closure = NOTHING_OWNED;
      assertClosable(closure, expected);
    } else if (close) {
      // OURS (2026-12-21): Autumn again, read afresh, before they close: a
      // plan started meanwhile refuses (only in autumn mode, so the Stripe
      // path is unchanged)
      if (autumnMode()) await checkAutumn(await plans.accountClosure(userId, ids), false);
      // only reads billing, closes the ones that go and takes the user out of
      // the rest: never starts a trial for one that has a plan row, and makes
      // the one a first visit would for one that doesn't (nobody can use a
      // closed one). The attempt lets go of its own hold in the same step.
      closure = await plans.closeAccount(
        userId,
        ids,
        dayjs().add(trialDays(), 'day').toDate(),
        (found) => assertClosable(found, expected),
        close.hold?.attempt
      );
    } else {
      closure = await plans.accountClosure(userId, ids);
      assertClosable(closure, expected);
    }
    const going = new Set(closure.sole.map(({ organizationId }) => organizationId));
    return orgs.filter(({ id }) => going.has(id));
  } catch (e) {
    // the last check refused, and none of upstream's cancellation calls is
    // running: the businesses this attempt held take payments again
    if (close?.hold) await releaseDeletionOrgs(plans, close.hold);
    throw asRefusal(e);
  }
}

// Takes or keeps the attempt's hold under the plan-row locks, after the check
// (PlanRepository.holdAccount). until: when it lapses, or null while a
// cancellation call is about to run.
async function holdFor<T extends { id: string }>(
  userId: string,
  plans: Pick<PlanRepository, 'holdAccount'>,
  owned: () => Promise<T[]>,
  hold: DeletionHold,
  until: Date | null,
  expected: Expected
) {
  const ids = (await owned()).map(({ id }) => id);
  if (!ids.length) {
    assertClosable(NOTHING_OWNED, expected);
    return NOTHING_OWNED;
  }
  return plans.holdAccount(userId, hold.attempt, ids, dayjs().add(trialDays(), 'day').toDate(), until, (found) =>
    assertClosable(found, expected)
  );
}

// OURS (2026-12-21): the businesses that go and that Autumn bills (step 8),
// read afresh from Autumn (ours/plans/autumn/closure.ts). endTrials: while
// this attempt holds them and before upstream's cancellations, a free trial
// is set to end; the last check only makes sure none is still running.
async function checkAutumn(closure: AccountClosure, endTrials: boolean) {
  const ids = closure.sole.filter(({ autumn: billed }) => billed?.state === 'ready').map(({ organizationId }) => organizationId);
  const reason = await autumnClosureBlock(ids, endTrials);
  if (reason) throw refusal(reason);
}

// The check right before upstream's cancellation (UsersController). owned:
// every organisation the user owns, read afresh. checked: the ones the
// preview let go, which upstream is about to cancel for. Refuses, before any
// cancellation, unless the ones that go are exactly those, nothing about
// their owners or billing stops them, and no other closure attempt holds one
// (another tab of the same account included). Otherwise holds them for a new
// attempt, for CLOSURE_HOLD_MINUTES at most, and answers that hold.
export async function holdDeletionOrgs<T extends { id: string }>(
  userId: string,
  plans: Pick<PlanRepository, 'holdAccount' | 'releaseAccount'>,
  owned: () => Promise<T[]>,
  checked: string[]
): Promise<DeletionHold> {
  if (!userId) throw refusal('unverified');
  const hold: DeletionHold = { attempt: randomUUID(), orgIds: [...new Set(checked)] };
  try {
    const until = dayjs().add(CLOSURE_HOLD_MINUTES, 'minute').toDate();
    const closure = await holdFor(userId, plans, owned, hold, until, { checked, owners: true, attempt: hold.attempt });
    await checkAutumn(closure, true);
    return hold;
  } catch (e) {
    // a new token: nothing it might have taken is anyone else's
    await releaseDeletionOrgs(plans, hold);
    throw asRefusal(e);
  }
}

// Right before each of upstream's cancellation calls (UsersController):
// refused unless this attempt still holds every organisation that goes (its
// hold wasn't let go of, didn't lapse and wasn't taken over) and the same
// check still lets them go. Then, in the same step, its hold stops lapsing,
// since the call may still be running after any time we could wait for it.
// A refusal lets go of the attempt's hold: none of its calls is running.
export async function recheckDeletionOrgs<T extends { id: string }>(
  userId: string,
  plans: Pick<PlanRepository, 'holdAccount' | 'releaseAccount'>,
  owned: () => Promise<T[]>,
  hold: DeletionHold
): Promise<void> {
  if (!userId) throw refusal('unverified');
  try {
    await holdFor(userId, plans, owned, hold, null, {
      checked: hold.orgIds,
      owners: true,
      attempt: hold.attempt,
      held: true,
    });
  } catch (e) {
    await releaseDeletionOrgs(plans, hold);
    throw asRefusal(e);
  }
}

// Upstream's cancellation call failed (so it is no longer running), or a
// check refused: lets go of this attempt's own hold, never another's. Never
// throws. A hold it couldn't let go of lapses by itself only if no
// cancellation call had started; otherwise it stays until a person checks.
export async function releaseDeletionOrgs(
  plans: Pick<PlanRepository, 'releaseAccount'>,
  hold?: DeletionHold
): Promise<void> {
  if (!hold?.attempt || !hold.orgIds.length) return;
  try {
    await plans.releaseAccount(hold.attempt, hold.orgIds);
  } catch {
    // see above
  }
}
