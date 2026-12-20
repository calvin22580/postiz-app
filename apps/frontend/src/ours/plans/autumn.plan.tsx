'use client';
// OURS (2026-12-20): "Plan and usage" when billing goes through Autumn
// (OURS_BILLING_MODE=autumn). The plan, the saved card and the invoices.
// Card details are only ever typed on Stripe's own pages.
import { FC, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useRouter } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { AutumnPlan, readAutumnPlan, useAutumnPlan } from './plans.hooks';
import { useCurrentPage } from './plan.actions';
import { Card, formatDate, Notice, Shell } from './plan.ui';

const money = (minor: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);

// "£29 a month", with VAT where VAT is charged
const monthly = (data: AutumnPlan) => {
  const { minor, currency } = data.price;
  const { locale, vatRegistered } = data.pricing;
  return `${money(minor, currency, locale)}${vatRegistered ? ' + VAT' : ''} a month`;
};

const daysLeft = (date: string) =>
  Math.max(0, newDayjs(date).startOf('day').diff(newDayjs().startOf('day'), 'day'));

const cardName = (card: NonNullable<AutumnPlan['card']>) =>
  `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} ending ${card.last4}`;

const INVOICE_STATUS: Record<string, string> = {
  paid: 'Paid',
  open: 'Due',
  void: 'Cancelled',
  uncollectible: 'Unpaid',
};

const Button: FC<{
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  testId?: string;
}> = ({ children, onClick, disabled, primary, testId }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    data-testid={testId}
    className={clsx(
      'h-[40px] px-[16px] rounded-[10px] text-[14px] font-[500]',
      primary ? 'bg-btnPrimary text-white' : 'border border-newBorder',
      disabled && 'opacity-60'
    )}
  >
    {children}
  </button>
);

type Action = 'start' | 'cancel' | 'resume' | 'billing';

// Runs one action for the business the page was opened for. A redirect goes
// to Stripe's page; anything else shows the plan as the server now has it.
const useAction = (data: AutumnPlan, onChanged: (next: AutumnPlan) => void) => {
  const fetch = useFetch();
  const current = useCurrentPage();
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (action: Action) => {
    setBusy(action);
    setMessage(null);
    const failure = action === 'billing'
      ? 'We couldn’t open your billing page. Please try again.'
      : 'We couldn’t update your plan. Please try again.';
    try {
      const res = action === 'billing'
        ? await fetch('/ours/plan/billing')
        : await fetch(`/ours/plan/subscription/${action}`, { method: 'POST' });
      if (!current.current) return;
      if (!res.ok) {
        setMessage((await readError(res)) || failure);
        setBusy(null);
        return;
      }
      if (action === 'billing') {
        const { url } = await res.json();
        if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('No page');
        window.location.href = url;
        return;
      }
      const next = await readAutumnPlan(res, data.organizationId);
      if (!current.current || !next) return;
      if (next.redirect?.startsWith('https://')) {
        window.location.href = next.redirect;
        return;
      }
      onChanged(next);
      setBusy(null);
    } catch (e) {
      if (!current.current) return;
      setMessage(e instanceof BusinessSwitchedError ? 'Your business has changed. Reload the page.' : failure);
      setBusy(null);
    }
  };
  return { busy, message, run };
};

const CurrentPlan: FC<{ data: AutumnPlan; onChanged: (next: AutumnPlan) => void }> = ({ data, onChanged }) => {
  const { busy, message, run } = useAction(data, onChanged);
  const { status, card, trialEndsAt, periodEnd } = data;
  const can = data.canManage && data.current;
  const price = monthly(data);
  const remaining = trialEndsAt ? daysLeft(trialEndsAt) : 0;

  const cancel = async () => {
    // the end of the trial, during the trial
    const ok = await deleteDialog(
      `Standard stays on until ${periodEnd ? formatDate(periodEnd) : 'the end of this period'} and you won’t be charged again. ` +
        'After that, new scheduling and channel connections pause. You can keep your plan any time before then.',
      'Cancel my plan',
      'Cancel Standard?',
      'Keep my plan',
      true
    );
    if (ok) await run('cancel');
  };

  return (
    <Card testId="plan-current" className="gap-[14px]">
      <div className="flex flex-wrap items-start justify-between gap-[16px]">
        <div className="flex flex-col gap-[4px]">
          <span className="text-[13px] text-textItemBlur">Your plan</span>
          <h2 className="text-[20px] font-[600]" data-testid="plan-current-name" data-status={status}>
            {status === 'none' || status === 'unavailable' || status === 'setting-up'
              ? 'No plan'
              : status === 'trialing' ? 'Standard, free trial' : 'Standard'}
          </h2>
          <p className="text-[14px] text-textItemBlur">
            Schedule your own posts in Calendar
            {data.channels ? `, with up to ${data.channels} connected channels` : ''}.
          </p>
        </div>
        <span className="text-[15px]">
          <span className="text-[24px] font-[600] tabular-nums">{money(data.price.minor, data.price.currency, data.pricing.locale)}</span>
          {data.pricing.vatRegistered ? ' + VAT a month' : ' a month'}
        </span>
      </div>

      {status === 'setting-up' && (
        <p className="text-[14px]" data-testid="plan-setting-up">
          We’re setting up your free trial. This usually takes a minute.
        </p>
      )}
      {status === 'unavailable' && (
        <p className="text-[14px]" data-testid="plan-unavailable">
          Billing isn’t set up for this business yet. Please get in touch and we’ll sort it out.
        </p>
      )}
      {status === 'trialing' && trialEndsAt && (
        <p className="text-[14px]" data-testid="plan-trial">
          Your free trial ends on {formatDate(trialEndsAt)}
          {remaining > 0 && ` (${remaining} ${remaining === 1 ? 'day' : 'days'} left)`}.{' '}
          {card
            ? `Then Standard continues at ${price}, paid with your ${cardName(card)}.`
            : 'Add a card to keep Standard afterwards. You won’t be charged before your trial ends. ' +
              'Without a card, new scheduling and channel connections pause when it ends.'}
        </p>
      )}
      {status === 'active' && periodEnd && (
        <p className="text-[14px] text-textItemBlur" data-testid="plan-renews">
          Renews on {formatDate(periodEnd)} at {price}
          {card ? `, paid with your ${cardName(card)}` : ''}.
        </p>
      )}
      {status === 'canceling' && (
        <Notice testId="plan-canceling">
          Standard ends {periodEnd ? `on ${formatDate(periodEnd)}` : 'at the end of this period'} and you won’t be
          charged again. Changed your mind? Keep your plan.
        </Notice>
      )}
      {status === 'past_due' && (
        <Notice tone="attention" testId="plan-past-due">
          Your last payment didn’t go through. Update your card on your billing page to keep scheduling.
        </Notice>
      )}
      {status === 'none' && (
        <p className="text-[14px]" data-testid="plan-none">
          {data.trialUsed ? 'Your free trial has ended. ' : ''}
          New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already
          scheduled unless you cancel them. Choose Standard to carry on.
        </p>
      )}
      {!data.current && (
        <Notice tone="attention" testId="plan-stale">
          We couldn’t reach billing just now, so this may be out of date. Refresh in a minute.
        </Notice>
      )}
      {!data.canManage && status !== 'setting-up' && status !== 'unavailable' && (
        <p className="text-[13px] text-textItemBlur">Only an admin of your team can change the plan or see invoices.</p>
      )}

      {can && (
        <div className="flex flex-wrap gap-[10px]">
          {status === 'none' && (
            <Button primary disabled={!!busy} onClick={() => run('start')} testId="plan-start">
              {busy === 'start' ? 'Opening…' : card ? `Pay ${price} with your ${cardName(card)}` : `Choose Standard, ${price}`}
            </Button>
          )}
          {status === 'trialing' && !card && (
            <Button primary disabled={!!busy} onClick={() => run('start')} testId="plan-add-card">
              {busy === 'start' ? 'Opening…' : 'Add a card'}
            </Button>
          )}
          {status === 'canceling' && (
            <Button primary disabled={!!busy} onClick={() => run('resume')} testId="plan-resume">
              {busy === 'resume' ? 'Saving…' : 'Keep my plan'}
            </Button>
          )}
          {(status === 'active' || status === 'past_due' || status === 'canceling' || card) && (
            <Button disabled={!!busy} onClick={() => run('billing')} testId="plan-manage-billing">
              {busy === 'billing' ? 'Opening…' : 'Card and billing details'}
            </Button>
          )}
          {(status === 'active' || (status === 'trialing' && card)) && (
            <Button disabled={!!busy} onClick={cancel} testId="plan-cancel">
              {busy === 'cancel' ? 'Saving…' : 'Cancel plan'}
            </Button>
          )}
        </div>
      )}
      {status === 'none' && can && !card && (
        <p className="text-[13px] text-textItemBlur">You’ll pay on Stripe’s secure page. Cancel any time.</p>
      )}
      {message && (
        <div role="alert" className="text-[14px]" data-testid="plan-action-message">
          {message}
        </div>
      )}
    </Card>
  );
};

const Invoices: FC<{ data: AutumnPlan }> = ({ data }) => (
  <Card testId="plan-invoices">
    <h2 className="text-[17px] font-[600]">Invoices</h2>
    <ul className="flex flex-col divide-y divide-newBorder">
      {data.invoices.map((invoice) => (
        <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-[12px] py-[10px] text-[14px]">
          <span className="tabular-nums">{formatDate(invoice.date)}</span>
          <span className="tabular-nums">{money(invoice.minor, invoice.currency, data.pricing.locale)}</span>
          <span className="text-textItemBlur">{INVOICE_STATUS[invoice.status] ?? invoice.status}</span>
          {invoice.url ? (
            <a href={invoice.url} target="_blank" rel="noopener noreferrer" className="underline">
              View
            </a>
          ) : (
            <span />
          )}
        </li>
      ))}
    </ul>
  </Card>
);

// returned: 'success' back from paying, 'updated' back from saving a card
// or the billing page, as the plan screen read them from the address.
export const AutumnPlanScreen: FC<{
  orgId: string;
  viewerId?: string;
  returned: string | null;
}> = ({ orgId, viewerId, returned }) => {
  const router = useRouter();
  const [waitedEnough, setWaitedEnough] = useState(false);
  // Back from Stripe, or just signed up: read again until the plan shows it.
  const { data, error, mutate } = useAutumnPlan(orgId, viewerId, (latest) => {
    if (latest?.status === 'setting-up') return waitedEnough ? 0 : 5000;
    if (returned === 'success' && !waitedEnough && latest?.status === 'none') return 3000;
    return 0;
  });
  useEffect(() => {
    if (returned) router.replace('/plan');
    const timer = setTimeout(() => setWaitedEnough(true), 120000);
    return () => clearTimeout(timer);
  }, [returned, router]);

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15]" data-testid="plan-heading">
          Plan and usage
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">What your plan includes and how you pay for it.</p>
      </div>
      {error instanceof BusinessSwitchedError ? (
        <Notice tone="attention" testId="plan-switched">
          Your business has changed.{' '}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Reload to see the current business
          </button>
        </Notice>
      ) : error ? (
        <Notice testId="plan-error">
          We couldn’t load your plan.{' '}
          <button type="button" className="underline" onClick={() => mutate()}>
            Try again
          </button>
        </Notice>
      ) : !data ? (
        <div className="h-[160px] rounded-[18px] bg-newBgLineColor animate-pulse" aria-busy="true" />
      ) : (
        <>
          {data.testPayments && (
            <Notice tone="attention" testId="plan-test-payments">
              Stripe is in test mode. Use a test card. No real money is taken.
            </Notice>
          )}
          {returned === 'success' && (
            <Notice testId="plan-checkout-returned">
              {data.status === 'active'
                ? 'Thank you. Your payment is confirmed.'
                : waitedEnough
                  ? 'We haven’t confirmed your payment yet. Please refresh in a minute or get in touch before paying again.'
                  : 'Thank you. We’re setting up your plan, which takes a moment.'}
            </Notice>
          )}
          {returned === 'updated' && (
            <Notice testId="plan-billing-updated">Your billing details are saved.</Notice>
          )}
          <CurrentPlan data={data} onChanged={(next) => mutate(next, { revalidate: false })} />
          {data.canManage && data.invoices.length > 0 && <Invoices data={data} />}
        </>
      )}
    </Shell>
  );
};
