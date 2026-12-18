'use client';

import { useEffect, useRef, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { useCurrentPage } from './plan.actions';
import { type OwnerCheckout, readOverview } from './plans.hooks';

export const checkoutNavigation = { open: (url: string) => window.location.assign(url) };

const notices = {
  lapsed: 'This approval has expired.',
  pending: 'We’re waiting for payment confirmation. Don’t pay again. Check your plan again in a minute.',
  expired: 'This checkout expired. If you made a payment, contact support.',
  unavailable: 'We couldn’t verify checkout. If you’ve already paid, don’t pay again. Contact support for help.',
};

// Only a deliberate click can open an existing or newly approved test page.
// A return URL, network error or status refresh must never initiate a purchase.
export function OwnerCheckoutPanel({ checkout, orgId, refresh, onSwitched }: {
  checkout: OwnerCheckout;
  orgId: string;
  refresh: () => Promise<unknown>;
  onSwitched: () => void;
}) {
  const fetch = useFetch();
  const current = useCurrentPage();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<keyof typeof notices>();
  const deadline = checkout.state === 'approved' ? Date.parse(checkout.expiresAt) : undefined;
  useEffect(() => {
    if (deadline === undefined || !Number.isFinite(deadline)) return;
    const timer = setTimeout(() => setNotice('lapsed'), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline]);

  const approved = checkout.state === 'approved';
  const recover = checkout.state === 'recover';
  if (approved || recover) {
    if (!Number.isSafeInteger(checkout.approvalRevision) || checkout.approvalRevision < 1) return null;
  } else if (!['pending', 'expired', 'unavailable'].includes(checkout.state)) return null;
  if (approved && (checkout.monthlyCents !== 2900 || !Number.isFinite(deadline))) return null;

  const status = notice ?? (approved && deadline <= Date.now() ? 'lapsed'
    : approved || recover ? undefined : checkout.state);
  const checkOnly = status && !(recover && status === 'unavailable');
  const open = async () => {
    if (!current.current || inFlight.current || (!approved && !recover)) return;
    if (deadline !== undefined && !(deadline > Date.now())) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const res = await fetch(recover ? '/ours/plan/recover' : '/ours/plan', {
        method: 'PUT',
        body: JSON.stringify({ plan: 'scheduler_standard', approvalRevision: checkout.approvalRevision }),
      });
      if (!res.ok) throw Error();
      const result = recover ? await res.json() : await readOverview(res, orgId);
      if (!current.current) return;
      if (recover && (result.checkout === 'pending' || result.checkout === 'expired') && !result.redirect) {
        setNotice(result.checkout);
      } else {
        const link = result.redirect;
        if (result.checkout !== undefined || typeof link !== 'string' || link.length > 8190 ||
            !/^https:\/\/checkout\.stripe\.com\/[cg]\/pay\/cs_test_[A-Za-z0-9]+(?:#[!-~]+)?(?![\s\S])/.test(link)) {
          throw Error();
        }
        checkoutNavigation.open(link);
        return;
      }
    } catch (error) {
      if (!current.current) return;
      if (error instanceof BusinessSwitchedError) return onSwitched();
      setNotice('unavailable');
    }
    // Re-read the reservation even after a lost response. Never repeat a PUT.
    await refresh();
    if (current.current) {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-[12px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]">
      <h2 className="text-[17px] font-[600]">Test checkout</h2>
      {status ? (
        <p role="status">{notices[status]}</p>
      ) : approved ? (
        <p><strong>Standard · $29 a month</strong> in US dollars. Schedule your own posts on up to five channels.
          {' '}This is a test. No real money is taken.</p>
      ) : (
        <p>Check your existing test checkout. If you’ve already paid, don’t pay again.</p>
      )}
      <button type="button" disabled={busy} onClick={checkOnly ? () => refresh() : open}
        className="self-start h-[40px] px-[16px] rounded-full bg-btnPrimary text-white text-[14px] font-[500] disabled:opacity-60">
        {busy ? 'Checking…' : checkOnly ? 'Check plan status' : approved ? 'Choose Standard' : 'Resume checkout'}
      </button>
    </section>
  );
}
