'use client';
// OURS (2026-12-14): apply a plan change only to the business that started it.
import { useLayoutEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { type PlanOverview, readOverview } from './plans.hooks';

export const isTestPlan = (key: string) => ['starter', 'growth', 'pro'].includes(key);

// OURS (2026-12-19): the Standard price the owner is looking at. The server
// opens a payment page only if it still charges exactly that.
const shown = (data: PlanOverview, key?: string) => {
  const card = data.scheduler ? data.plans.find((p) => p.key === key) : undefined;
  return card && card.monthlyPence !== null
    ? { currency: data.pricing.currency.toLowerCase(), monthlyPence: card.monthlyPence } : {};
};

// The page is keyed by business. Even switching away and back must invalidate
// an old request, including a redirect that arrives after the switch.
export const useCurrentPage = () => {
  const current = useRef(false);
  useLayoutEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  return current;
};

export const usePlanChange = (
  data: PlanOverview,
  onChanged: (next: PlanOverview) => void,
  onSwitched: () => void,
  // OURS (2026-12-19): read the plan again after a refusal that can mean the
  // price shown has changed (409), so the owner sees the current one
  onStale?: () => void
) => {
  const fetch = useFetch();
  const current = useCurrentPage();
  const pending = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const sandbox = data.billing.mode === 'autumn-sandbox';
  const starting = sandbox && data.autumn?.unstarted === true;

  const choose = async (key?: string) => {
    if (!current.current || pending.current || !data.billing.canChange) return;
    if (starting ? key !== undefined : !key || key === data.plan.key) return;
    if (sandbox && key && !isTestPlan(key)) return;

    pending.current = true;
    setBusy(key ?? 'trial');
    setMessage(null);
    const failure = starting
      ? 'We couldn’t start your test trial. Please try again.'
      : sandbox
        ? 'We couldn’t change your test plan. Please try again.'
        : 'We couldn’t change your plan. Please try again.';
    try {
      const res = starting
        ? await fetch('/ours/plan/autumn/trial', { method: 'POST' })
        : await fetch(sandbox ? '/ours/plan/autumn' : '/ours/plan', {
            method: 'PUT', body: JSON.stringify(sandbox ? { plan: key } : { plan: key, ...shown(data, key) }),
          });
      if (!res.ok) {
        const reason = await readError(res);
        if (current.current) setMessage(reason || failure);
        if (current.current && res.status === 409) onStale?.();
        return;
      }
      const next = await readOverview(res, data.organizationId);
      if (!current.current) return;
      if (next.billing.mode !== data.billing.mode) {
        setMessage('Billing has changed. Refresh the page to see your current plan.');
        return;
      }
      if (next.redirect && data.billing.mode === 'stripe') {
        window.location.href = next.redirect;
        return;
      }
      onChanged(next);
    } catch (error) {
      if (!current.current) return;
      if (error instanceof BusinessSwitchedError) onSwitched();
      else setMessage(failure);
    } finally {
      pending.current = false;
      if (current.current) setBusy(null);
    }
  };

  return { busy, message, choose };
};
