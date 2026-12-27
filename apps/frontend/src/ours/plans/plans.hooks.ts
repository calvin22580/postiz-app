'use client';
// OURS: data for the plan and usage screen (Milestone 7).
// OURS (2026-12-14): keep each business’s plan and Autumn test credits separate.
import { useState } from 'react';
import useSWR from 'swr';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

// blogPosts: only sent while blog posts are switched on (B1); photoEdits:
// only while photo touch-ups are
export type MetricKey = 'captionWeeks' | 'postsScheduled' | 'rewrites' | 'profileBuilds' | 'blogPosts' | 'photoEdits';

export interface PlanCard {
  key: string;
  name: string;
  summary: string;
  // per month in minor currency units, before VAT; null for the free trial
  monthlyPence: number | null;
  limits: Partial<Record<MetricKey, number>> & Record<'channels', number>;
}

export interface PlanOverview {
  organizationId: string;
  // OURS (2026-12-16): scheduling-only test offers use USD minor units.
  // OURS (2026-12-19): Standard is priced in the organisation's currency,
  // which pricing.currency names (amounts are its minor units).
  scheduler?: boolean;
  autumn?: {
    unstarted: boolean;
    credits: { used: number; limit: number };
  };
  plan: Omit<PlanCard, 'limits'> & {
    status: 'trial' | 'trial-ended' | 'ended' | 'active';
    // calendar date, YYYY-MM-DD
    trialEndsAt: string | null;
  };
  // calendar dates; resetsOn is null during the trial (it doesn't reset)
  period: { start: string; resetsOn: string | null };
  usage: { key: MetricKey; title: string; used: number; limit: number }[];
  channels: { used: number; limit: number };
  fairUseReached: boolean;
  plans: PlanCard[];
  metrics: { key: MetricKey; title: string }[];
  pricing: { currency: string; locale: string; vatRegistered: boolean; vatRate: number };
  billing: {
    mode: 'test' | 'stripe' | 'off' | 'autumn-sandbox';
    // opt-in OURS_TRIAL_ONLY=true: no in-app upgrades or checkouts offered
    trialOnly: boolean;
    // OURS (2026-12-17): an open scheduler reservation, independent of offers.
    checkoutPending?: boolean;
    // OURS (2026-12-18): the plan whose unpaid payment page is still open.
    // Asking for it again goes back to that page, never to a second one.
    resumePlan?: string;
    canChange: boolean;
    // card details, invoices and cancelling on Stripe's billing page
    canManage: boolean;
    // Both Stripe test keys and the Autumn sandbox move no real money.
    testPayments: boolean;
  };
  // set when changing plan means paying first (Stripe Checkout or portal)
  redirect?: string;
}

// Check both reads and writes before showing, caching or acting on a response.
export const readOverview = async (res: Response, orgId: string): Promise<PlanOverview> => {
  const data: PlanOverview = await res.json();
  if (typeof data?.organizationId !== 'string' || !data.organizationId) throw new Error('Invalid plan');
  if (data.organizationId !== orgId) throw new BusinessSwitchedError();
  if (
    !data.billing || !data.plan || !data.period || !data.pricing || !data.channels ||
    !Array.isArray(data.usage) || !Array.isArray(data.plans) || !Array.isArray(data.metrics)
  ) throw new Error('Invalid plan');
  if (data.billing.mode === 'autumn-sandbox') {
    const { unstarted, credits } = data.autumn ?? {};
    if (
      typeof data.billing.canChange !== 'boolean' ||
      typeof unstarted !== 'boolean' ||
      !Number.isFinite(credits?.used) ||
      !Number.isFinite(credits?.limit)
    ) throw new Error('Invalid sandbox plan');
  }
  return data;
};

// refreshInterval: keep checking, e.g. just back from paying, while Stripe
// tells us the payment went through
export const usePlanOverview = (
  orgId: string | undefined,
  refreshInterval: number | ((latest?: PlanOverview) => number) = 0,
  viewerId?: string,
  retryOnError = true
) => {
  const fetch = useFetch();
  return useSWR<PlanOverview>(
    orgId ? ['ours-plan', orgId, viewerId] : null,
    async () => {
      const res = await fetch('/ours/plan');
      if (!orgId || !res.ok) throw new Error('load failed');
      return readOverview(res, orgId);
    },
    {
      revalidateOnFocus: false,
      // Independent SWR retries must not outlive the return page’s polling window.
      shouldRetryOnError: (error) => retryOnError && !(error instanceof BusinessSwitchedError),
      refreshInterval,
    }
  );
};

// OURS (2026-12-20): billing through Autumn (OURS_BILLING_MODE=autumn). The
// server answers mode 'other' in every other billing mode.
export type AutumnPlanStatus =
  | 'setting-up' | 'unavailable' | 'none' | 'trialing' | 'active' | 'past_due' | 'canceling';

// OURS (2026-12-24): a plan that can be chosen. agreement: as in AutumnPlan
export interface AutumnOffer {
  id: string;
  name: string;
  interval: 'month' | 'year';
  // what one payment is, in minor units
  minor: number;
  channels: number;
  // the plan has team members and they can be invited
  teamMembers?: boolean;
  agreement: AutumnPlan['agreement'];
}

export interface AutumnPlan {
  organizationId: string;
  mode: 'autumn';
  canManage: boolean;
  testPayments: boolean;
  status: AutumnPlanStatus;
  // cancelled, so it ends with its period (also when a payment has failed)
  ending: boolean;
  // false: new plans are switched off for now
  salesOpen: boolean;
  // false: billing couldn't be reached, so this is the last saved copy
  current: boolean;
  // calendar dates, YYYY-MM-DD
  trialEndsAt: string | null;
  periodEnd: string | null;
  trialUsed: boolean;
  // the owner's one free trial went to another account
  trialElsewhere: boolean;
  // days of free trial that can start now (with a card), or null
  trialOffer: number | null;
  // false: a trial from before the move, which ends without charging
  trialCharges: boolean;
  // what must be read before starting, in the server's words (the email that
  // follows says the same), or null when this person can't start now
  agreement: { dates: string; key: string[]; full: { heading: string; lines: string[] }[] } | null;
  // the country chosen before, or where the visitor seems to be (a suggestion)
  country: string | null;
  // where Standard can't be started
  closedCountries: string[];
  // the last day to cancel for a full refund, while there is one
  refundUntil: string | null;
  // OURS (2026-12-24): what would be refunded, in minor units, when it's known
  refundMinor: number | null;
  // cancelled for one: it's paid back by this day
  refundBy: string | null;
  // minor units of currency (an ISO code)
  price: { minor: number; currency: string };
  // OURS (2026-12-24): the plan they have, or null, and how it is paid for
  planId: string | null;
  planName: string | null;
  interval: 'month' | 'year';
  // the plan they've asked to move to, and the day they do
  next: (Omit<AutumnOffer, 'agreement'> & { on: string | null }) | null;
  // what they can choose from; empty while Standard is the only one on sale
  offers: AutumnOffer[];
  pricing: { locale: string; vatRegistered: boolean; vatRate: number };
  channels: number | null;
  // the payment method Standard would be charged to, sent back with "start"
  paysWith: string | null;
  card: { brand: string; last4: string } | null;
  invoices: {
    id: string; date: string; minor: number; currency: string; status: string; url: string | null;
    // given back on a paid one: all of it, or part
    refund?: { minor: number; full: boolean } | null;
    // how many credits it paid for, or null for the plan itself
    credits?: number | null;
  }[];
  // OURS (2026-12-27): credits are in use here (useCredits)
  credits?: boolean;
  // Stripe's page to go to next
  redirect?: string;
}

const AUTUMN_STATUSES: AutumnPlanStatus[] = [
  'setting-up', 'unavailable', 'none', 'trialing', 'active', 'past_due', 'canceling',
];

// null: this workspace bills some other way (the usual plan screen)
export const readAutumnPlan = async (res: Response, orgId: string): Promise<AutumnPlan | null> => {
  const data = await res.json();
  if (data?.mode === 'other') return null;
  // OURS (2026-12-24): from a server that isn't on this version yet
  if (data) {
    data.offers ??= [];
    data.interval ??= 'month';
    data.next ??= null;
    data.planName ??= null;
    if (data.refundMinor === undefined) data.refundMinor = data.price?.minor;
  }
  if (data?.mode !== 'autumn' || typeof data.organizationId !== 'string') throw new Error('Invalid plan');
  if (data.organizationId !== orgId) throw new BusinessSwitchedError();
  if (
    !AUTUMN_STATUSES.includes(data.status) || typeof data.canManage !== 'boolean' || typeof data.ending !== 'boolean' ||
    typeof data.current !== 'boolean' || typeof data.salesOpen !== 'boolean' ||
    !(data.trialOffer === null || Number.isInteger(data.trialOffer)) || typeof data.trialCharges !== 'boolean' ||
    !(data.paysWith === null || typeof data.paysWith === 'string') || !Number.isFinite(data.price?.minor) ||
    typeof data.price?.currency !== 'string' || !Array.isArray(data.closedCountries) ||
    !(data.agreement === null || (data.agreement?.dates && data.agreement.key?.length && data.agreement?.full?.length)) || !data.pricing || !Array.isArray(data.invoices) ||
    !Array.isArray(data.offers) || !['month', 'year'].includes(data.interval)
  ) throw new Error('Invalid plan');
  return data as AutumnPlan;
};

export const useAutumnPlan = (
  orgId: string | undefined,
  viewerId?: string,
  refreshInterval: number | ((latest?: AutumnPlan | null) => number) = 0
) => {
  const fetch = useFetch();
  return useSWR<AutumnPlan | null>(
    orgId ? ['ours-plan-autumn', orgId, viewerId] : null,
    async () => {
      const res = await fetch('/ours/plan/subscription');
      if (!orgId || !res.ok) throw new Error('load failed');
      return readAutumnPlan(res, orgId);
    },
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
      refreshInterval,
    }
  );
};

// OURS (2026-12-24): what moving to another plan means, in the server's words.
export interface AutumnMove {
  plan: string;
  // taken today, in minor units, or null when the move waits for "on"
  today: number | null;
  currency: string;
  on: string | null;
  lines: string[];
}

export const useMoveQuote = (orgId: string, plan: string | null) => {
  const fetch = useFetch();
  return useSWR<AutumnMove>(
    plan ? ['ours-plan-move', orgId, plan] : null,
    async () => {
      const res = await fetch('/ours/plan/subscription/move/quote', { method: 'POST', body: JSON.stringify({ plan }) });
      if (!res.ok) throw new Error((await readError(res)) || 'We couldn’t work out what this change costs. Please try again.');
      const data: AutumnMove = await res.json();
      if (data?.plan !== plan || !Array.isArray(data.lines) || !(data.today === null || Number.isInteger(data.today))) {
        throw new Error('We couldn’t work out what this change costs. Please try again.');
      }
      return data;
    },
    // the price falls as the period goes by, so each look asks again
    { revalidateOnFocus: false, shouldRetryOnError: false, dedupingInterval: 0, keepPreviousData: false }
  );
};

// OURS (2026-12-23): what the plan covers besides scheduling, so nobody is
// offered something their plan refuses. Undefined until known: still loading,
// or the session moved to another business. The menu asks on every page, so an
// answer is kept for a minute.
export interface PlanFeatures {
  organizationId: string;
  // the posts we write for a week
  weeklyPosts: boolean;
  // filling in the business profile from the owner's website
  websiteReads: boolean;
}

export const usePlanFeatures = (orgId: string | undefined) => {
  const fetch = useFetch();
  return useSWR<PlanFeatures>(
    orgId ? ['ours-plan-features', orgId] : null,
    async () => {
      const res = await fetch('/ours/plan/features');
      if (!res.ok) throw new Error('load failed');
      const data: PlanFeatures = await res.json();
      if (data?.organizationId !== orgId) throw new BusinessSwitchedError();
      return data;
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
    }
  );
};

// OURS (2026-12-27): the credits a business has, what they buy and what can be
// bought (ours/credits). Amounts of money are in minor units.
export interface Credits {
  organizationId: string;
  // of the plan's own, this month or in the trial; limit 0: it includes none
  used: number;
  limit: number;
  resetsOn: string | null;
  // still there of the ones they bought, and altogether
  bought: number;
  left: number;
  canManage: boolean;
  salesOpen: boolean;
  packs: { id: string; credits: number; minor: number }[];
  uses: { name: string; credits: number }[];
  // admins only: the most they can cost in a month, and what they have cost
  spending: { cap: number; spent: number; highestCap: number } | null;
  // an admin went to pay, and the payment hasn't been found yet
  confirming: boolean;
}

const readCredits = async (res: Response, orgId: string): Promise<Credits> => {
  const data = await res.json();
  if (typeof data?.organizationId !== 'string') throw new Error('Invalid credits');
  if (data.organizationId !== orgId) throw new BusinessSwitchedError();
  const { cap, spent, highestCap } = data.spending ?? {};
  if (
    ![data.used, data.limit, data.bought, data.left, ...(data.canManage ? [cap, spent, highestCap] : [])].every(Number.isInteger) ||
    !Array.isArray(data.packs) || !Array.isArray(data.uses)
  ) throw new Error('Invalid credits');
  return data;
};

export const useCredits = (orgId: string, refreshInterval: (latest?: Credits) => number) => {
  const fetch = useFetch();
  return useSWR<Credits>(
    ['ours-plan-credits', orgId],
    async () => {
      const res = await fetch('/ours/plan/credits');
      if (!res.ok) throw new Error('load failed');
      return readCredits(res, orgId);
    },
    {
      revalidateOnFocus: false,
      shouldRetryOnError: (error) => !(error instanceof BusinessSwitchedError),
      refreshInterval,
    }
  );
};

export const useCreditLimit = (orgId: string, onChanged: (next: Credits) => void) => {
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // true once it is saved
  const save = async (cap: number) => {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    const failure = 'We couldn’t save your limit. Please try again.';
    try {
      const res = await fetch('/ours/plan/credits/limit', { method: 'PUT', body: JSON.stringify({ organizationId: orgId, cap }) });
      if (!res.ok) {
        setMessage((await readError(res)) || failure);
        return false;
      }
      onChanged(await readCredits(res, orgId));
      return true;
    } catch (e) {
      setMessage(e instanceof BusinessSwitchedError ? 'Your business has changed. Reload the page.' : failure);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, save };
};
