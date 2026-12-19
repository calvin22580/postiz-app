'use client';
// OURS: data for the plan and usage screen (Milestone 7).
// OURS (2026-12-14): keep each business’s plan and Autumn test credits separate.
import useSWR from 'swr';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';

// blogPosts: only sent while blog posts are switched on (B1)
export type MetricKey = 'captionWeeks' | 'postsScheduled' | 'rewrites' | 'profileBuilds' | 'blogPosts';

export interface PlanCard {
  key: string;
  name: string;
  summary: string;
  // per month in minor currency units, before VAT; null for the free trial
  monthlyPence: number | null;
  limits: Partial<Record<MetricKey, number>> & Record<'channels', number>;
}

export type OwnerCheckout =
  | { state: 'approved'; approvalRevision: number; expiresAt: string; monthlyCents: number }
  | { state: 'recover'; approvalRevision: number }
  | { state: 'pending' | 'expired' | 'unavailable' };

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
    // Private test state, independent of the ordinary checkout catalogue.
    ownerCheckout?: OwnerCheckout;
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
