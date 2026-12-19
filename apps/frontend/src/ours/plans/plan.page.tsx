'use client';
// OURS (2026-12-16): Show only Calendar allowances for scheduler tests.
// OURS (2026-12-16): Distinguish new schedules from posts already in the queue.
// OURS: "Plan and usage" (Milestone 7). What the owner's plan includes, how
// much of it they've used this month, and the plans they can move to.
// Prices come from the backend's plan config, in GBP by default.
// OURS (2026-12-14): a separate, card-free Autumn sandbox for the current business.
import { FC, useEffect, useState } from 'react';
import clsx from 'clsx';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { OwnerCheckoutPanel } from './owner.checkout';
import { isTestPlan, useCurrentPage, usePlanChange } from './plan.actions';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import {
  MetricKey,
  PlanCard,
  PlanOverview,
  readOverview,
  usePlanOverview,
} from '@gitroom/frontend/ours/plans/plans.hooks';

// calendar dates (YYYY-MM-DD), not instants
const formatDate = (date: string) => newDayjs(date).format('DD/MM/YYYY');

// OURS (2026-12-19): the plain symbol (£29, €29, $29), as the currency is
// named in words where it matters (currencyName)
const money = (pence: number, pricing: PlanOverview['pricing']) =>
  new Intl.NumberFormat(pricing.locale, {
    style: 'currency',
    currency: pricing.currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: pence % 100 === 0 ? 0 : 2,
  }).format(pence / 100);

// OURS (2026-12-19): the currency the server prices in, for "renews monthly
// in pounds sterling"; any other one by its code
const CURRENCY_NAMES: Record<string, string> = { GBP: 'pounds sterling', EUR: 'euros', USD: 'US dollars' };
const currencyName = (pricing: PlanOverview['pricing']) => CURRENCY_NAMES[pricing.currency] ?? pricing.currency;

// "£79 a month", plus the VAT line when VAT is charged
const Price: FC<{ pence: number; pricing: PlanOverview['pricing'] }> = ({ pence, pricing }) => (
  <div className="flex flex-col">
    <span className="text-[15px]">
      <span className="text-[24px] font-[600] tabular-nums">{money(pence, pricing)}</span>
      {pricing.vatRegistered ? ' + VAT a month' : ' a month'}
    </span>
    {pricing.vatRegistered && (
      <span className="text-[13px] text-textItemBlur tabular-nums">
        {money(Math.round(pence * (1 + pricing.vatRate)), pricing)} including VAT
      </span>
    )}
  </div>
);

// what each limit means on a plan card
const included: Record<MetricKey | 'channels', (n: number) => string> = {
  postsScheduled: (n) => `Up to ${n} scheduled posts a month`,
  captionWeeks: (n) => (n >= 5 ? 'A new week of posts every week' : `${n} weeks of posts a month`),
  rewrites: (n) => `${n} new versions of a post a month`,
  profileBuilds: (n) => `${n} website ${n === 1 ? 'read' : 'reads'} a month to refresh your profile`,
  channels: (n) => `Up to ${n} connected channels`,
  blogPosts: (n) => `${n} blog ${n === 1 ? 'post' : 'posts'} for your website a month`,
};
const INCLUDED_ORDER: (MetricKey | 'channels')[] = [
  'postsScheduled',
  'captionWeeks',
  'channels',
  'blogPosts',
  'rewrites',
  'profileBuilds',
];

const Shell: FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex-1 bg-newBgColorInner overflow-auto p-[40px] mobile:p-[16px]">
    <div className="max-w-[820px] mx-auto flex flex-col gap-[28px]">{children}</div>
  </div>
);

const Card: FC<{ children: React.ReactNode; className?: string; testId?: string }> = ({
  children,
  className,
  testId,
}) => (
  <section
    data-testid={testId}
    className={clsx('flex flex-col gap-[16px] rounded-[18px] border border-newBorder bg-newBgColor p-[20px]', className)}
  >
    {children}
  </section>
);

const Notice: FC<{ children: React.ReactNode; tone?: 'plain' | 'attention'; testId?: string }> = ({
  children,
  tone = 'plain',
  testId,
}) => (
  <div
    role={tone === 'attention' ? 'alert' : undefined}
    data-testid={testId}
    className={clsx(
      'rounded-[10px] border px-[16px] py-[12px] text-[14px] leading-[1.6]',
      tone === 'attention' ? 'border-amber-500/40 bg-amber-500/10' : 'border-newBorder bg-newBgColor'
    )}
  >
    {children}
  </div>
);

const Meter: FC<{ title: string; used: number; limit: number; locale?: string; note?: string; testId: string }> = ({
  title,
  used,
  limit,
  locale,
  note,
  testId,
}) => {
  const share = limit > 0 ? Math.min(1, used / limit) : 1;
  const full = used >= limit;
  return (
    <li className="flex flex-col gap-[8px]" data-testid={testId} data-used={used} data-limit={limit}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-[12px]">
        <span className="text-[15px]">{title}</span>
        <span className="text-[14px] tabular-nums text-textItemBlur">
          {used.toLocaleString(locale)} of {limit.toLocaleString(locale)}
          {full ? ', all used' : ''}
        </span>
      </div>
      <div
        className="h-[8px] rounded-full bg-newBgLineColor overflow-hidden"
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        <div
          className={clsx('h-full rounded-full', full ? 'bg-amber-500' : 'bg-btnPrimary')}
          style={{ width: `${share * 100}%` }}
        />
      </div>
      {note && <span className="text-[13px] text-textItemBlur">{note}</span>}
    </li>
  );
};

const daysLeft = (date: string) =>
  Math.max(0, newDayjs(date).startOf('day').diff(newDayjs().startOf('day'), 'day'));

// OURS (2026-12-17): scheduler identifiers also serve recurring Standard.
const schedulerTest = (data: PlanOverview) =>
  data.scheduler && (data.billing.mode === 'test' || data.billing.testPayments);

const ownerTrial = (data: PlanOverview) =>
  data.scheduler && data.billing.trialOnly && data.billing.mode === 'off' &&
  data.plan.key === 'trial' && ['trial', 'trial-ended'].includes(data.plan.status);

// A fresh approval alone isn't evidence of checkout. Once we've seen a
// reservation, a partial refresh mustn't put a purchase button back on screen.
const awaitingOwnerPayment = (data: PlanOverview, sawReservation: boolean) =>
  ownerTrial(data) && data.billing.ownerCheckout?.state !== 'expired' &&
  (sawReservation || ['recover', 'pending', 'unavailable'].includes(data.billing.ownerCheckout?.state ?? ''));

// The scheduler reports open reservations. Legacy checkout still uses
// the return link while an offer is available.
const awaitingPayment = (data: PlanOverview) =>
  !data.billing.trialOnly && data.plan.status !== 'active' &&
  (data.scheduler ? data.billing.checkoutPending === true : data.plans.length > 0);

const CurrentPlan: FC<{ data: PlanOverview }> = ({ data }) => {
  const { plan, period, pricing, billing } = data;
  // OURS (2026-12-17): no offers can simply mean sales are closed.
  const pending = billing.checkoutPending;
  const trialOnly = billing.trialOnly || (!pending && !data.plans.length);
  const guidance = 'If you left checkout without paying, refresh this page after the payment link expires. ' +
    'If you paid or still can’t choose a plan, contact support.';
  const remaining = plan.status === 'trial' && plan.trialEndsAt ? daysLeft(plan.trialEndsAt) : 0;
  const summary = !data.scheduler && trialOnly && plan.status === 'trial'
    ? 'Write your own posts in Calendar or use your business profile for weekly drafts.'
    // OURS (2026-12-17): lapsed paid access can still have a subscription.
    : trialOnly && plan.status === 'ended' && (!data.scheduler || plan.trialEndsAt) ? 'Your plan has ended.' : plan.summary;
  return (
    <Card testId="plan-current">
      <div className="flex flex-wrap items-start justify-between gap-[16px]">
        <div className="flex flex-col gap-[4px]">
          <span className="text-[13px] text-textItemBlur">{plan.status === 'active' && schedulerTest(data) ? 'Your test plan' : 'Your plan'}</span>
          <h2 className="text-[20px] font-[600]" data-testid="plan-current-name">
            {plan.name}
          </h2>
          <p className="text-[14px] text-textItemBlur">{summary}</p>
        </div>
        {plan.monthlyPence !== null && <Price pence={plan.monthlyPence} pricing={pricing} />}
      </div>
      {plan.status === 'trial' && plan.trialEndsAt && (
        <p className="text-[14px]" data-testid="plan-trial">
          Your free trial ends on {formatDate(plan.trialEndsAt)}
          {remaining > 0 && ` (${remaining} ${remaining === 1 ? 'day' : 'days'} left)`}.
          When it ends, new scheduling and channel connections pause. We’ll still try to publish
          scheduled posts, including repeats, unless you cancel them.{' '}
          {pending ? guidance : trialOnly
            ? 'You won’t be charged automatically.'
            : 'Choose a plan below to keep scheduling.'}
        </p>
      )}
      {plan.status === 'trial-ended' && plan.trialEndsAt && (
        <Notice tone="attention" testId="plan-trial-ended">
          Your free trial ended on {formatDate(plan.trialEndsAt)}. New scheduling and channel
          connections are paused. We’ll still try to publish scheduled posts, including repeats,
          unless you cancel them.{' '}
          {pending ? guidance : trialOnly
            ? 'You can still review your posts, but paid plans aren’t available in the app yet.'
            : 'Choose a plan below to resume scheduling.'}
        </Notice>
      )}
      {plan.status === 'ended' && plan.trialEndsAt && (
        <Notice tone="attention" testId="plan-ended">
          Your plan ended on {formatDate(plan.trialEndsAt)}. We’ll still try to publish scheduled posts unless you
          cancel them.{' '}
          {pending ? `New scheduling is paused. ${guidance}` : trialOnly
            ? 'New scheduling is paused and starting a new paid plan isn’t available in the app right now.'
            : 'Choose a plan below to resume scheduling.'}
        </Notice>
      )}
      {plan.status === 'active' && period.resetsOn && (
        <p className="text-[14px] text-textItemBlur" data-testid="plan-resets">
          Your monthly allowance started again on {formatDate(period.start)} and next resets on{' '}
          {formatDate(period.resetsOn)}.
        </p>
      )}
      {billing.resumePlan && <ResumeCheckout data={data} />}
      {billing.canManage && <ManageBilling />}
    </Card>
  );
};

// OURS (2026-12-18): back to the payment page that is already open. The
// server never opens a second one while the first is unpaid.
const ResumeCheckout: FC<{ data: PlanOverview }> = ({ data }) => {
  const current = useCurrentPage();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const failure = 'We couldn’t open your payment page. Please try again.';

  const open = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/ours/plan', { method: 'PUT', body: JSON.stringify({ plan: data.billing.resumePlan }) });
      if (!res.ok) {
        setMessage((await readError(res)) || failure);
        setBusy(false);
        return;
      }
      const next = await readOverview(res, data.organizationId);
      if (!current.current) return;
      if (next.redirect) {
        window.location.href = next.redirect;
        return;
      }
      setMessage('Your payment page has closed. Refresh this page to see your plan.');
      setBusy(false);
    } catch {
      setMessage(failure);
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-[8px]" data-testid="plan-resume-checkout">
      <p className="text-[14px] text-textItemBlur">
        Your payment page is still open. You won’t be charged twice.
      </p>
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={open}
          className={clsx(
            'h-[40px] px-[16px] rounded-[10px] border border-newBorder text-[14px] font-[500]',
            busy && 'opacity-60'
          )}
        >
          {busy ? 'Opening…' : 'Continue to payment'}
        </button>
      </div>
      {message && (
        <div role="alert" className="text-[14px]">
          {message}
        </div>
      )}
    </div>
  );
};

// Card details, invoices and cancelling, on Stripe's own billing page
const ManageBilling: FC = () => {
  const current = useCurrentPage();
  const fetch = useFetch();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const open = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/ours/plan/billing');
      if (!res.ok) {
        setMessage((await readError(res)) || 'We couldn’t open your billing page. Please try again.');
        setBusy(false);
        return;
      }
      const { url } = await res.json();
      if (current.current) window.location.href = url;
    } catch {
      setMessage('We couldn’t open your billing page. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-[8px]">
      <div>
        <button
          type="button"
          disabled={busy}
          onClick={open}
          data-testid="plan-manage-billing"
          className={clsx(
            'h-[40px] px-[16px] rounded-[10px] border border-newBorder text-[14px] font-[500]',
            busy && 'opacity-60'
          )}
        >
          {busy ? 'Opening…' : 'Card, invoices and cancelling'}
        </button>
      </div>
      {message && (
        <div role="alert" className="text-[14px]">
          {message}
        </div>
      )}
    </div>
  );
};

const SandboxPlan: FC<{ data: PlanOverview }> = ({ data }) => {
  const { plan, period, billing } = data;
  const end = plan.trialEndsAt ? ` on ${formatDate(plan.trialEndsAt)}` : '';
  const status = {
    trial: end ? `Your test trial ends${end}.` : 'Your test trial is active.',
    'trial-ended': end ? `Your test trial ended${end}.` : 'No active test trial. Choose a test plan to continue.',
    ended: `Your test plan ended${end}.`,
    active: period.resetsOn
      ? `Your monthly allowance resets on ${formatDate(period.resetsOn)}.`
      : 'Your test plan is active.',
  };
  return (
    <Card testId="plan-current">
      <div className="flex flex-wrap items-start justify-between gap-[16px]">
        <div className="flex flex-col gap-[4px]" role="status">
          <span className="text-[13px] text-textItemBlur">Your test plan</span>
          <h2 className="text-[20px] font-[600]" data-testid="plan-current-name">
            {plan.name}
          </h2>
          <p className="text-[14px]">{status[plan.status]}</p>
        </div>
        {plan.monthlyPence !== null && <Price pence={plan.monthlyPence} pricing={data.pricing} />}
      </div>
      {!billing.canChange && (
        <p className="text-[14px] text-textItemBlur">Only a team admin can change the test plan.</p>
      )}
    </Card>
  );
};

const CreditGuide: FC<{ data: PlanOverview }> = ({ data }) => (
  <p className="text-[14px] leading-[1.6] text-textItemBlur">
    A week of drafts uses 20 credits. A rewrite uses 1 credit and a website read uses 5 credits.
    {data.metrics.some((m) => m.key === 'blogPosts') && ' A blog post uses 10 credits.'}{' '}
    Each feature also has its own limit. You can’t buy extra credits or spend beyond your allowance.
  </p>
);

const Usage: FC<{ data: PlanOverview }> = ({ data }) => (
  <Card testId="plan-usage">
    <div className="flex flex-col gap-[4px]">
      <h2 className="text-[17px] font-[600]">
        {data.billing.mode === 'autumn-sandbox' || data.plan.status === 'ended'
          ? 'Feature usage'
          : data.plan.key === 'trial' ? 'Used in your free trial' : 'Used this month'}
      </h2>
      <p className="text-[14px] leading-[1.6] text-textItemBlur">
        {data.scheduler
          ? 'Scheduling a post on three channels uses three places. Cancelling a post doesn’t restore those places.'
          : 'A week, website read or post that fails isn’t counted. A new version of a post counts once it’s written, even if we decide not to keep it.'}
      </p>
    </div>
    <ul className="flex flex-col gap-[18px]">
      {data.usage.map((u) => (
        <Meter key={u.key} title={u.title} used={u.used} limit={u.limit} locale={data.pricing.locale} testId={`plan-meter-${u.key}`} />
      ))}
      <Meter
        title="Connected channels"
        used={data.channels.used}
        limit={data.channels.limit}
        note="Channels you have connected now. Removing one frees a place."
        testId="plan-meter-channels"
      />
    </ul>
    {data.fairUseReached && (
      <Notice tone="attention" testId="plan-fair-use">
        {data.billing.mode === 'autumn-sandbox' || data.plan.status === 'ended'
          ? 'You’ve reached the fair-use limit for AI writing. New posts and rewrites are paused.'
          : data.billing.trialOnly
            ? data.plan.key === 'trial'
              ? 'You’ve reached the fair-use limit for AI writing in your free trial, so new posts and rewrites are paused.'
              : 'You’ve reached this period’s fair-use limit for AI writing, so new posts and rewrites are paused until your allowance resets.'
            : 'You’ve reached this period’s fair-use limit for AI writing, so new posts and rewrites are paused until your allowance resets. If you need more before then, please get in touch.'}
      </Notice>
    )}
  </Card>
);

const PlanOption: FC<{
  card: PlanCard;
  data: PlanOverview;
  busy: string | null;
  onChoose: (key: string) => void;
}> = ({ card, data, busy, onChoose }) => {
  const sandbox = data.billing.mode === 'autumn-sandbox';
  const current = data.plan.key === card.key;
  const stripe = data.billing.mode === 'stripe';
  const label = sandbox
    ? `Test ${card.name}`
    : stripe && data.plan.status !== 'active'
      ? `Choose ${card.name}`
      : `Switch to ${card.name}`;
  return (
    <li
      className={clsx(
        'flex flex-col gap-[14px] rounded-[18px] border bg-newBgColor p-[20px]',
        current ? 'border-btnPrimary' : 'border-newBorder'
      )}
      data-testid="plan-option"
      data-plan={card.key}
    >
      <div className="flex flex-col gap-[4px]">
        <h3 className="text-[17px] font-[600]">{card.name}</h3>
        <p className="text-[14px] leading-[1.5] text-textItemBlur">{card.summary}</p>
      </div>
      {card.monthlyPence !== null && <Price pence={card.monthlyPence} pricing={data.pricing} />}
      <ul className="flex flex-col gap-[6px] text-[14px] leading-[1.5]">
        {INCLUDED_ORDER.filter((k) => card.limits[k] !== undefined).map((k) => (
          <li key={k} className="flex gap-[8px]">
            <span aria-hidden="true" className="text-textItemBlur">
              ·
            </span>
            <span>{data.scheduler && k === 'postsScheduled'
              ? `${card.limits[k]!.toLocaleString(data.pricing.locale)} new channel schedules a month`
              : included[k](card.limits[k]!)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto">
        {current ? (
          <span className="inline-flex h-[40px] items-center text-[14px] font-[500]" data-testid="plan-option-current">
            {sandbox ? 'Current test plan' : 'Your plan'}
          </span>
        ) : (
          data.billing.canChange && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => onChoose(card.key)}
              data-testid="plan-option-choose"
              className={clsx(
                'h-[40px] px-[16px] rounded-full bg-btnPrimary text-white text-[14px] font-[500] whitespace-nowrap',
                busy && 'opacity-60'
              )}
            >
              {busy === card.key ? (stripe ? 'Opening payment…' : 'Switching…') : label}
            </button>
          )
        )}
      </div>
    </li>
  );
};

const Plans: FC<{
  data: PlanOverview;
  locked: boolean;
  onChanged: (next: PlanOverview) => void;
  onSwitched: () => void;
  onStale?: () => void;
}> = ({ data, locked, onChanged, onSwitched, onStale }) => {
  const { choose, busy, message } = usePlanChange(data, onChanged, onSwitched, onStale);
  const sandbox = data.billing.mode === 'autumn-sandbox';
  const contact = legalFacts().contactEmail;
  const cards = sandbox ? data.plans.filter((card) => isTestPlan(card.key)) : data.plans;

  if (sandbox && data.autumn?.unstarted) {
    return (
      <Card testId="plan-autumn-unstarted">
        <h2 className="text-[20px] font-[600]">Your test trial hasn’t started yet</h2>
        <p className="text-[15px]">
          {data.billing.canChange
            ? 'Start a trial to see how credits work, then try different plans for this business.'
            : 'Ask a team admin to start the test trial for this business.'}
        </p>
        <CreditGuide data={data} />
        {data.billing.canChange && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => choose()}
            className="self-start h-[40px] px-[16px] rounded-full bg-btnPrimary text-white text-[14px] font-[500] disabled:opacity-60"
          >
            {busy ? 'Starting…' : 'Start test trial'}
          </button>
        )}
        {message && <div role="alert" className="text-[14px]">{message}</div>}
      </Card>
    );
  }

  return (
    <section className="flex flex-col gap-[16px]" data-testid="plan-options">
      <div className="flex flex-col gap-[4px]">
        <h2 className="text-[17px] font-[600]">{sandbox ? 'Test plans' : 'Plans'}</h2>
        <p className="text-[14px] leading-[1.6] text-textItemBlur">
          {sandbox
            ? 'These monthly prices are for comparison only. Changing your test plan won’t cost you anything.'
            : schedulerTest(data)
              ? `Monthly test prices in ${currencyName(data.pricing)}. Scheduling limits are provisional. These plans don’t include AI writing.`
              : data.scheduler
                ? `Standard renews monthly in ${currencyName(data.pricing)}. It covers scheduling your own posts without AI writing.`
                : 'Every plan includes your business profile, branded graphics, UK dates and the review screen. Nothing is ever posted without your approval.'}
        </p>
      </div>
      <ul className={clsx('grid gap-[16px] tablet:grid-cols-1 mobile:grid-cols-1',
        cards.length === 1 ? 'grid-cols-1' : data.scheduler ? 'grid-cols-2' : 'grid-cols-3')}>
        {cards.map((card) => (
          <PlanOption key={card.key} card={card} data={data} busy={locked ? 'locked' : busy} onChoose={choose} />
        ))}
      </ul>
      <p className="text-[13px] text-textItemBlur" data-testid="plan-vat">
        {data.pricing.vatRegistered
          ? `Prices are per month. VAT is added at ${Math.round(data.pricing.vatRate * 100)}%.`
          : 'Prices are per month. No VAT is added.'}
      </p>
      {message && (
        <div role="alert" className="text-[14px]">
          {message}
        </div>
      )}
      {data.billing.mode === 'off' && (
        <Notice testId="plan-contact">
          To change your plan, email{' '}
          <a href={`mailto:${contact}`} className="underline">
            {contact}
          </a>{' '}
          and we’ll sort it out for you.
        </Notice>
      )}
      {data.billing.mode === 'test' && !data.billing.canChange && (
        <Notice testId="plan-admin-only">Ask an admin of your team to change the plan.</Notice>
      )}
    </section>
  );
};

// A business switch also resets pending actions, errors and payment timers.
export const PlanPage: FC = () => {
  const user = useUser();
  const orgId = typeof user?.orgId === 'string' && user.orgId ? user.orgId : undefined;
  const scope = JSON.stringify([orgId, user?.id]);
  const params = useSearchParams();
  // Capture a Stripe return once. Wait for the server to confirm the billing
  // mode before clearing the URL, showing a payment notice or polling.
  // Bind the return to this viewer even if they switch before the first read finishes.
  const [arrival] = useState(() => ({
    scope,
    returned: params?.get('checkout') || (params?.get('billing') === 'updated' ? 'updated' : null),
  }));
  return (
    <BusinessPlan
      key={scope}
      orgId={orgId}
      viewerId={user?.id}
      returned={arrival.scope === scope ? arrival.returned : null}
    />
  );
};

const BusinessPlan: FC<{
  orgId?: string;
  viewerId?: string;
  returned: string | null;
}> = ({ orgId, viewerId, returned }) => {
  const router = useRouter();
  const [sawReservation, setSawReservation] = useState(false);
  const [switched, setSwitched] = useState(false);
  const [waitedEnough, setWaitedEnough] = useState(false);
  // Just paid: keep checking until Stripe's confirmation reaches us, for up
  // to a minute. After a change on Stripe's billing page, check for half a
  // minute (we can't tell which plan was picked there).
  const waiting = (returned === 'success' || returned === 'updated') && !waitedEnough;
  const { data, error, mutate, isValidating } = usePlanOverview(
    switched ? undefined : orgId,
    waiting
      ? (latest?: PlanOverview) => {
          if (!latest || latest.billing.mode === 'autumn-sandbox') return 0;
          if (returned === 'success') {
            return awaitingOwnerPayment(latest, sawReservation) || awaitingPayment(latest) ? 3000 : 0;
          }
          return latest.billing.trialOnly && !latest.billing.canManage ? 0 : 3000;
        }
      : 0,
    viewerId,
    returned !== 'success'
  );
  const sandbox = data?.billing.mode === 'autumn-sandbox';
  const handleReturn = !!data && !sandbox && !!returned;
  const ownerWaiting = returned === 'success' && data && awaitingOwnerPayment(data, sawReservation);
  useEffect(() => {
    if (ownerWaiting) setSawReservation(true);
  }, [ownerWaiting]);
  useEffect(() => {
    if (handleReturn && !error) router.replace('/plan');
  }, [handleReturn, error, router]);
  useEffect(() => {
    if (!handleReturn) return;
    if (returned !== 'success' && returned !== 'updated') {
      return;
    }
    const timer = setTimeout(() => setWaitedEnough(true), returned === 'success' ? 60000 : 30000);
    return () => clearTimeout(timer);
  }, [handleReturn, returned]);
  const trialOnly = Boolean(data?.billing.trialOnly);
  const owner = data && ownerTrial(data) ? data.billing.ownerCheckout : undefined;
  const showCheckout = data && !trialOnly &&
    (data.plans.length > 0 || data.billing.checkoutPending || data.plan.status === 'active');
  // no second checkout while the first one is still being confirmed
  const confirming = handleReturn && returned === 'success' && !waitedEnough && awaitingPayment(data);
  const options = data && !trialOnly && (sandbox || data.plans.length > 0) && (
    <Plans
      key={data.billing.mode}
      data={data}
      locked={confirming}
      onChanged={(next) => mutate(next, { revalidate: false })}
      onSwitched={() => setSwitched(true)}
      onStale={() => mutate()}
    />
  );

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15]" data-testid="plan-heading">
          Plan and usage
        </h1>
        <p className="text-[15px] leading-[1.6] text-textItemBlur">
          What your plan includes and how much of it you’ve used.
        </p>
      </div>
      {switched || error instanceof BusinessSwitchedError ? (
        <Notice tone="attention" testId="plan-switched">
          Your business has changed.{' '}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Reload to see the current business
          </button>
        </Notice>
      ) : error ? (
        <Notice testId="plan-error">
          {ownerWaiting ? 'We couldn’t check your payment. Don’t pay again.' : 'We couldn’t load your plan.'}{' '}
          <button type="button" className="underline" onClick={() => mutate()}>
            Try again
          </button>
        </Notice>
      ) : !data ? (
        <div className="flex flex-col gap-[16px]" aria-busy="true">
          <div className="h-[140px] rounded-[18px] bg-newBgLineColor animate-pulse" />
          <div className="h-[260px] rounded-[18px] bg-newBgLineColor animate-pulse" />
        </div>
      ) : sandbox && data.autumn ? (
        <>
          <Notice testId="plan-autumn-sandbox">
            <strong>Autumn sandbox.</strong> You’re testing plans for this business. No card is needed and
            you won’t be charged.
          </Notice>
          {!data.autumn.unstarted && (
            <>
              <SandboxPlan data={data} />
              {data.autumn.credits.limit > 0 && (
                <>
                  <Card testId="plan-credits">
                    <ul>
                      <Meter title="Test credits used" {...data.autumn.credits} testId="plan-meter-credits" />
                    </ul>
                    <CreditGuide data={data} />
                  </Card>
                  <Usage data={data} />
                </>
              )}
            </>
          )}
          {options}
        </>
      ) : (
        <>
          {showCheckout && data.billing.mode === 'test' && (
            <Notice tone="attention" testId="plan-test-mode">
              Test mode: switching plan here is free and no payment is taken.
            </Notice>
          )}
          {showCheckout && data.billing.testPayments && (
            <Notice tone="attention" testId="plan-test-payments">
              Stripe is in test mode. {data.billing.canChange && 'Use a test card. '}No real money is taken.
            </Notice>
          )}
          {!trialOnly && returned === 'success' && (data.plan.status === 'active' || awaitingPayment(data)) &&
            (data.plan.status === 'active' ? (
              <Notice testId="plan-checkout-done">
                {data.scheduler
                  ? 'Payment confirmed. If scheduling is temporarily unavailable, try again later. Don’t pay again.'
                  : 'Thank you. Your payment is confirmed.'}
              </Notice>
            ) : waitedEnough ? (
              <Notice tone="attention" testId="plan-checkout-slow">
                We haven’t confirmed your payment yet. Please refresh in a minute or get in touch before trying again.
              </Notice>
            ) : (
              <Notice testId="plan-checkout-waiting">Thank you. We’re setting up your plan, which takes a moment.</Notice>
            ))}
          {ownerWaiting && (
            <Notice testId={waitedEnough ? 'plan-checkout-slow' : 'plan-checkout-waiting'}>
              <p role="status">
                {waitedEnough
                  ? 'We haven’t received payment confirmation yet. Check again in a minute or contact support. Don’t pay again.'
                  : 'We’re waiting for payment confirmation. We’ll check automatically for up to a minute. Don’t pay again.'}
              </p>
              <button type="button" disabled={isValidating} onClick={() => mutate()}
                className="mt-[12px] h-[40px] px-[16px] rounded-full bg-btnPrimary text-white font-[500] disabled:opacity-60">
                {isValidating ? 'Checking…' : 'Check plan status'}
              </button>
            </Notice>
          )}
          {(showCheckout || owner?.state === 'recover') && returned === 'cancelled' && (
            <Notice testId="plan-checkout-cancelled">
              {data.scheduler ? 'You left checkout.' : 'Payment cancelled. Nothing was charged.'}
            </Notice>
          )}
          {returned === 'updated' && (showCheckout || data.billing.canManage) && (
            <Notice testId="plan-billing-updated">
              {trialOnly
                ? 'Your billing is up to date. Any change from your billing page shows here as soon as Stripe confirms it.'
                : 'Your billing is up to date. A change of plan shows here as soon as Stripe confirms it.'}
            </Notice>
          )}
          <CurrentPlan data={data} />
          {!ownerWaiting && owner && typeof owner === 'object' && (
            <OwnerCheckoutPanel
              key={owner.state + ('approvalRevision' in owner ? owner.approvalRevision : '')}
              checkout={owner}
              orgId={data.organizationId}
              refresh={() => mutate()}
              onSwitched={() => setSwitched(true)}
            />
          )}
          <Usage data={data} />
          {options}
        </>
      )}
    </Shell>
  );
};
