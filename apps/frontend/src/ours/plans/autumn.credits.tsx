'use client';
// OURS (2026-12-27): credits on "Plan and usage" (autumn.plan.tsx): how many
// are left, what they buy, buying more, and the most that can cost in a month.
// Whether they can be bought, and for how much, is the server's to say.
import { FC, useEffect, useId, useState } from 'react';
import clsx from 'clsx';
import { AutumnPlan, Credits, useCredits, useCreditLimit } from './plans.hooks';
import { Button, Card, formatDate, money, Notice } from './plan.ui';

const SUPPORT = 'support@kanosena.com';

// Why this business can't buy any just now, in the owner's words, or null
const notYet = ({ status, ending, refundBy, trialEndsAt }: AutumnPlan) =>
  refundBy || status === 'none' || status === 'setting-up' || status === 'unavailable'
    ? 'You need a plan to buy credits.'
    : status === 'trialing'
      ? `You can buy more once your free trial ends${trialEndsAt ? ` on ${formatDate(trialEndsAt)}` : ''}.`
      : status === 'past_due'
        ? 'Your last payment didn’t go through. Update your card on your billing page to buy credits.'
        : ending || status === 'canceling' ? 'Your plan is set to end. Keep it to buy more credits.' : null;

const Balance: FC<{ credits: Credits; plan: AutumnPlan }> = ({ credits, plan }) => {
  const { locale } = plan.pricing;
  const { used, limit, left, bought, resetsOn, uses } = credits;
  const n = (value: number) => value.toLocaleString(locale);
  return (
    <>
      <div className="flex flex-col gap-[10px]">
        <h2 className="text-[17px] font-[600]">Credits</h2>
        <p className="text-[28px] font-[600] leading-[1.1] tabular-nums" data-testid="credits-left">{n(left)} left</p>
        {limit > 0 && (
          <div
            className="h-[8px] rounded-full bg-newBgLineColor overflow-hidden"
            role="progressbar"
            aria-label="Credits in your plan"
            aria-valuemin={0}
            aria-valuemax={limit}
            aria-valuenow={used}
          >
            <div className={clsx('h-full rounded-full', used >= limit ? 'bg-amber-500' : 'bg-btnPrimary')} style={{ width: `${Math.min(1, used / limit) * 100}%` }} />
          </div>
        )}
        <div className="flex flex-col gap-[2px] text-[14px] text-textItemBlur" data-testid="credits-about">
          {limit > 0 && <p>{n(used)} of {n(limit)} used {resetsOn ? 'this month' : 'in your free trial'}</p>}
          {limit > 0 && resetsOn && <p>{n(limit)} new credits arrive on {formatDate(resetsOn)}.</p>}
          {limit > 0 && bought > 0 && <p>That includes {n(bought)} you bought.</p>}
          {!left && <p>Credits pay for extras that aren’t part of your plan.</p>}
          {bought > 0 && (plan.status === 'none' || plan.refundBy) && <p>You can use them once you have a plan.</p>}
        </div>
      </div>
      {uses.length > 0 && (
        <div className="flex flex-col gap-[6px] text-[14px]">
          <h3 className="font-[600]">What credits pay for</h3>
          <ul className="flex flex-col divide-y divide-newBorder" data-testid="credits-uses">
            {uses.map(({ name, credits: each }) => (
              <li key={name} className="flex items-baseline justify-between gap-[12px] py-[8px]">
                <span className="min-w-0 break-words">{name}</span>
                <span className="whitespace-nowrap tabular-nums">{n(each)} {each === 1 ? 'credit' : 'credits'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
};

// The most credits can cost in a calendar month, in whole pounds (or euros,
// or dollars).
type Spending = NonNullable<Credits['spending']>;
const Limit: FC<{ orgId: string; spending: Spending; plan: AutumnPlan; onChanged: (next: Credits) => void }> = ({ orgId, spending, plan, onChanged }) => {
  const [value, setValue] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const { busy, message, save } = useCreditLimit(orgId, onChanged);
  const price = (minor: number) => money(minor, plan.price.currency, plan.pricing.locale);
  const input = useId();
  const amount = /^\d{1,6}$/.test(value?.trim() ?? '') ? Number(value) * 100 : null;
  const allowed = amount !== null && amount <= spending.highestCap;
  const close = () => {
    setValue(null);
    setClosed(true);
  };
  return (
    <div className="flex flex-col gap-[10px] text-[14px]" data-testid="credits-limit">
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <span>
          Your monthly limit for buying credits is {price(spending.cap)}.
          {spending.spent > 0 && ` You’ve spent ${price(spending.spent)} this month.`}
        </span>
        {value === null && (
          <Button onClick={() => setValue(String(Math.round(spending.cap / 100)))} focus={closed} testId="credits-limit-change">
            Change limit
          </Button>
        )}
      </div>
      {value !== null && (
        <form
          className="flex flex-col gap-[8px]"
          onSubmit={async (e) => {
            e.preventDefault();
            if (allowed && (await save(amount))) close();
          }}
        >
          <label htmlFor={input} className="font-[500]">New monthly limit, up to {price(spending.highestCap)}</label>
          <div className="flex flex-wrap items-center gap-[10px]">
            <input
              id={input}
              autoFocus
              inputMode="numeric"
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-invalid={!!value && !allowed}
              aria-describedby={value && !allowed ? `${input}-note` : undefined}
              data-testid="credits-limit-input"
              className="h-[40px] w-[120px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] tabular-nums"
            />
            <button
              type="submit"
              disabled={busy || !allowed}
              data-testid="credits-limit-save"
              className={clsx('min-h-[40px] rounded-[10px] bg-btnPrimary px-[16px] py-[8px] font-[500] text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2', (busy || !allowed) && 'opacity-60')}
            >
              {busy ? 'Saving…' : 'Save limit'}
            </button>
            <Button disabled={busy} onClick={close}>Not now</Button>
          </div>
          {!!value && !allowed && <p id={`${input}-note`}>Enter a whole number, up to {price(spending.highestCap)}.</p>}
        </form>
      )}
      {message && <div role="alert" data-testid="credits-limit-message">{message}</div>}
    </div>
  );
};

const Buy: FC<{
  credits: Credits;
  spending: Spending;
  plan: AutumnPlan;
  pays: string | null;
  busy: boolean;
  buying: boolean;
  onBuy: (pack: string) => Promise<boolean>;
}> = ({ credits, spending, plan, pays, busy, buying, onBuy }) => {
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const group = useId();
  const { locale, vatRegistered } = plan.pricing;
  const price = (minor: number) => `${money(minor, plan.price.currency, locale)}${vatRegistered ? ' + VAT' : ''}`;
  const over = (minor: number) => spending.spent + minor > spending.cap;
  const affordable = credits.packs.filter(({ minor }) => !over(minor));
  // the middle one to start with, when the limit allows it
  const pack = affordable.find(({ id }) => id === picked) ?? affordable[Math.min(1, affordable.length - 1)];
  if (!open) {
    return (
      <div>
        <Button primary disabled={busy} onClick={() => setOpen(true)} focus={closed} testId="credits-buy-open">Buy more credits</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-[12px] text-[14px] leading-[1.6]" data-testid="credits-buy">
      <fieldset className="flex min-w-0 flex-col gap-[8px]">
        <legend className="pb-[10px] text-[15px] font-[600]">How many would you like?</legend>
        {credits.packs.map(({ id, credits: amount, minor }) => (
          <label
            key={id}
            data-testid={`credits-pack-${amount}`}
            className={clsx(
              'flex items-center gap-[10px] rounded-[12px] border p-[14px] focus-within:ring-2 focus-within:ring-btnPrimary',
              pack?.id === id ? 'border-btnPrimary' : 'border-newBorder',
              over(minor) ? 'opacity-60' : 'cursor-pointer'
            )}
          >
            <input
              type="radio"
              name={group}
              value={id}
              autoFocus={pack?.id === id}
              checked={pack?.id === id}
              disabled={busy || over(minor)}
              onChange={() => setPicked(id)}
              className="accent-btnPrimary"
            />
            <span className="min-w-0 flex-1">
              {amount.toLocaleString(locale)} credits{over(minor) && <span className="block text-[13px]">Over your monthly limit</span>}
            </span>
            <span className="font-[600] tabular-nums">{price(minor)}</span>
          </label>
        ))}
      </fieldset>
      {pack ? (
        <ul className="flex list-disc flex-col gap-[4px] ps-[18px] text-textItemBlur" data-testid="credits-terms">
          <li>This is one payment. It doesn’t repeat.</li>
          {credits.limit > 0 && <li>The credits in your plan are used first where they can be.</li>}
          <li>
            If you change your mind within 14 days, we’ll refund the credits you haven’t used. Email{' '}
            <a href={`mailto:${SUPPORT}`} className="underline">{SUPPORT}</a>.
          </li>
          <li>They last for as long as you have a plan, and for 12 months after it ends. You need a plan to use them.</li>
          {!pays && <li>You’ll pay on Stripe’s secure page.</li>}
        </ul>
      ) : (
        <p data-testid="credits-over">You’ve reached your monthly limit. Change it below to buy more.</p>
      )}
      <div className="flex flex-wrap gap-[10px]">
        {pack && (
          <Button
            primary
            disabled={busy}
            onClick={async () => {
              if (await onBuy(pack.id)) setOpen(false);
            }}
            testId="credits-buy-confirm"
          >
            {buying ? 'Paying…' : `Pay ${price(pack.minor)} for ${pack.credits.toLocaleString(locale)} credits${pays ? ` with ${pays}` : ''}`}
          </Button>
        )}
        <Button disabled={busy} onClick={() => { setOpen(false); setClosed(true); }} testId="credits-buy-close">Not now</Button>
      </div>
    </div>
  );
};

export const CreditsCard: FC<{
  plan: AutumnPlan;
  // what would be charged, in words, or null
  pays: string | null;
  busy: boolean;
  buying: boolean;
  message: string | null;
  // back from paying for some on Stripe's page
  returned: boolean;
  // true once they've been paid for
  onBuy: (body: object) => Promise<boolean>;
}> = ({ plan, pays, busy, buying, message, returned, onBuy }) => {
  const [paid, setPaid] = useState(returned);
  const [waitedEnough, setWaitedEnough] = useState(false);
  // Read again until the payment is found, for two minutes.
  const { data: credits, error, mutate } = useCredits(plan.organizationId, (latest) =>
    paid && !waitedEnough && latest?.confirming ? 3000 : 0
  );
  useEffect(() => {
    if (!paid) return;
    setWaitedEnough(false);
    const timer = setTimeout(() => setWaitedEnough(true), 120000);
    return () => clearTimeout(timer);
  }, [paid]);

  if (error && !credits) {
    return (
      <Notice testId="credits-error">
        We couldn’t load your credits.{' '}
        <button type="button" className="underline" onClick={() => mutate()}>Try again</button>
      </Notice>
    );
  }
  if (!credits) return <div className="h-[180px] rounded-[18px] bg-newBgLineColor animate-pulse" aria-busy="true" data-testid="credits-loading" />;

  const why = notYet(plan);
  const { spending } = credits;
  const canBuy = credits.salesOpen && spending && !why && plan.current && !(paid && credits.confirming);
  const refused = message && <div role="alert" className="text-[14px]" data-testid="credits-message">{message}</div>;
  const buy = async (pack: string) => {
    setPaid(false);
    const done = await onBuy({ organizationId: plan.organizationId, pack, paysWith: plan.paysWith });
    await mutate();
    setPaid(done);
    return done;
  };
  return (
    <Card testId="plan-credits">
      {paid && (
        <div role="status" className="rounded-[10px] border border-newBorder px-[16px] py-[12px] text-[14px] leading-[1.6]" data-testid="credits-paid">
          {!credits.confirming
            ? 'Thank you. Your credits are ready to use.'
            : waitedEnough
              ? 'We haven’t confirmed your payment yet. Please refresh in a few minutes, or get in touch before you pay again.'
              : 'Thank you. We’re confirming your payment, which takes a moment.'}
        </div>
      )}
      <Balance credits={credits} plan={plan} />
      {credits.salesOpen && (!credits.canManage
        ? <p className="text-[13px] text-textItemBlur">Only an admin of your team can buy credits.</p>
        : why
          ? <p className="text-[14px]" data-testid="credits-not-yet">{why}</p>
          : canBuy && <>
              <Buy credits={credits} spending={spending} plan={plan} pays={pays} busy={busy} buying={buying} onBuy={buy} />
              {refused}
              <Limit orgId={credits.organizationId} spending={spending} plan={plan} onChanged={(next) => mutate(next, { revalidate: false })} />
            </>)}
      {!canBuy && refused}
    </Card>
  );
};
