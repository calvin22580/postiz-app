'use client';
// OURS (2026-12-24): choosing between the plans on "Plan and usage", by the
// month or by the year, and moving from one to another (autumn.plan.tsx).
// What a move costs and when is the server's to say (useMoveQuote).
import { FC, useEffect, useId, useState } from 'react';
import clsx from 'clsx';
import { AutumnMove, AutumnOffer, AutumnPlan, useMoveQuote } from './plans.hooks';
import { Button, Card, formatDate, money, Notice } from './plan.ui';

const PAID = { month: 'monthly', year: 'yearly' } as const;
const INTERVALS = [['month', 'Pay monthly'], ['year', 'Pay yearly']] as const;

export const OfferPicker: FC<{
  data: AutumnPlan;
  offers: AutumnOffer[];
  // the one chosen, or null for none yet
  value: string | null;
  onChange: (id: string | null) => void;
  label: string;
  // opened by a button that has gone, so the focus moves here
  focus?: boolean;
}> = ({ data, offers, value, onChange, label, focus }) => {
  const chosen = offers.find(({ id }) => id === value);
  const [interval, setInterval] = useState<'month' | 'year'>(chosen?.interval ?? data.interval);
  const group = useId();
  const price = (minor: number) => money(minor, data.price.currency, data.pricing.locale);
  // the same plan, paid the other way
  const other = (offer: AutumnOffer, paid: 'month' | 'year') => offers.find(({ name, interval: i }) => name === offer.name && i === paid);
  const shown = offers.filter((offer) => offer.interval === interval);
  // a plan paid by the month can only move to another one paid that way
  const intervals = INTERVALS.filter(([paid]) => offers.some((offer) => offer.interval === paid));
  return (
    <fieldset className="flex min-w-0 flex-col gap-[12px]" data-testid="plan-offers">
      <legend className="pb-[10px] text-[15px] font-[600]">{label}</legend>
      {intervals.length > 1 && <div className="flex flex-wrap gap-[8px]" role="group" aria-label="How to pay">
        {intervals.map(([paid, words]) => (
          <button
            key={paid}
            type="button"
            aria-pressed={interval === paid}
            autoFocus={focus && interval === paid}
            data-testid={`plan-pay-${paid}`}
            onClick={() => {
              setInterval(paid);
              if (chosen && chosen.interval !== paid) onChange(other(chosen, paid)?.id ?? null);
            }}
            className={clsx(
              'h-[36px] rounded-[10px] border px-[14px] text-[14px] focus-visible:ring-2 focus-visible:ring-btnPrimary',
              interval === paid ? 'border-btnPrimary font-[600]' : 'border-newBorder text-textItemBlur'
            )}
          >
            {words}
          </button>
        ))}
      </div>}
      <div className="grid grid-cols-2 gap-[10px] mobile:grid-cols-1">
        {shown.map((offer, i) => {
          const monthly = interval === 'year' ? other(offer, 'month') : undefined;
          const saved = monthly ? monthly.minor * 12 - offer.minor : 0;
          return (
            <label
              key={offer.id}
              data-testid={`plan-offer-${offer.id}`}
              className={clsx(
                'flex cursor-pointer items-start gap-[10px] rounded-[12px] border p-[14px] text-[14px] focus-within:ring-2 focus-within:ring-btnPrimary',
                value === offer.id ? 'border-btnPrimary' : 'border-newBorder'
              )}
            >
              <input
                type="radio"
                name={group}
                value={offer.id}
                checked={value === offer.id}
                autoFocus={focus && intervals.length < 2 && i === 0}
                onChange={() => onChange(offer.id)}
                className="mt-[4px] accent-btnPrimary"
              />
              <span className="flex min-w-0 flex-col gap-[2px]">
                <span className="font-[600]">{offer.name}</span>
                <span className="tabular-nums">
                  {price(offer.minor)}{data.pricing.vatRegistered ? ' + VAT' : ''} a {offer.interval}
                </span>
                <span className="text-[13px] text-textItemBlur">
                  Up to {offer.channels} connected channels
                  {saved > 0 && `. ${price(saved)} less than 12 monthly payments`}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};

export const BookedMove: FC<{
  data: AutumnPlan;
  next: NonNullable<AutumnPlan['next']>;
  busy: boolean;
  staying: boolean;
  onStay?: () => void;
}> = ({ data, next, busy, staying, onStay }) => (
  <Notice testId="plan-next">
    <div className="flex flex-wrap items-center justify-between gap-[12px]">
      <span>
        {next.name === data.planName ? `You’re changing to paying for ${next.name} by the ${next.interval}` : `You’re moving to ${next.name}`}{next.on ? ` on ${formatDate(next.on)}` : ' when this period ends'}.{' '}
        {money(next.minor, data.price.currency, data.pricing.locale)}{data.pricing.vatRegistered ? ' + VAT' : ''} is charged then, and every {next.interval} after that until you cancel.
        {data.channels !== null && next.channels < data.channels && ` Until then you can’t connect more than ${next.channels} channels.`}
      </span>
      {onStay && (
        <Button disabled={busy} onClick={onStay} testId="plan-stay">
          {staying ? 'Saving…' : next.name === data.planName ? `Keep paying ${PAID[data.interval]}` : `Stay on ${data.planName}`}
        </Button>
      )}
    </div>
  </Notice>
);

export const ChangePlan: FC<{
  data: AutumnPlan;
  // what would be charged, in words, or null
  pays: string | null;
  busy: boolean;
  moving: boolean;
  message: string | null;
  // true once the plan has changed
  onMove: (body: object) => Promise<boolean>;
}> = ({ data, pays, busy, moving, message, onMove }) => {
  const [open, setOpen] = useState(false);
  const [closed, setClosed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const offers = data.offers.filter(({ id }) => id !== data.planId);
  const to = offers.find(({ id }) => id === picked);
  // only how it is paid for changes
  const same = to?.name === data.planName;
  const { data: move, error, isValidating, mutate } = useMoveQuote(data.organizationId, to?.id ?? null);
  // refused, perhaps because the price had changed: ask what it is now
  useEffect(() => {
    if (message) mutate();
  }, [message, mutate]);

  const confirm = async (quote: AutumnMove) => {
    if (await onMove({ plan: quote.plan, paysWith: data.paysWith, today: quote.today, on: quote.on })) {
      setOpen(false);
      setPicked(null);
    }
  };
  const taken = move && move.today !== null ? money(move.today, move.currency, data.pricing.locale) : null;

  return (
    <Card testId="plan-change" className="gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <div className="flex flex-col gap-[2px]">
          <h2 className="text-[17px] font-[600]">Change plan</h2>
          <p className="text-[14px] text-textItemBlur">
            {data.interval === 'year'
              ? 'Connect more channels or fewer, or pay by the month. We show you the cost first.'
              : 'Connect more channels or fewer. We show you the cost first. To pay by the year instead, cancel your plan, then choose a yearly plan when it ends.'}
          </p>
        </div>
        {!open && (
          <Button disabled={busy} onClick={() => setOpen(true)} focus={closed} testId="plan-change-open">
            See the plans
          </Button>
        )}
      </div>
      {open && (
        <>
          <OfferPicker data={data} offers={offers} value={to?.id ?? null} onChange={setPicked} label="Move to" focus />
          {to && (
            <section className="flex flex-col gap-[10px] rounded-[12px] border border-newBorder p-[16px] text-[14px] leading-[1.6]" aria-live="polite" data-testid="plan-move">
              <h3 className="text-[15px] font-[600]">{same ? `Before you change to paying ${PAID[to.interval]}` : `Before you move to ${to.name}`}</h3>
              {error ? (
                <p data-testid="plan-move-refused">{error.message}</p>
              ) : !move ? (
                <div className="h-[80px] rounded-[10px] bg-newBgLineColor animate-pulse" aria-busy="true" />
              ) : (
                <ul className="flex list-disc flex-col gap-[6px] ps-[18px]">
                  {move.lines.map((line) => <li key={line} className="break-words">{line}</li>)}
                </ul>
              )}
            </section>
          )}
          <div className="flex flex-wrap gap-[10px]">
            {to && move && !error && (
              <Button primary disabled={busy || isValidating} onClick={() => confirm(move)} testId="plan-move-confirm">
                {moving
                  ? 'Saving…'
                  : taken
                    ? `Move to ${to.name} and pay ${taken} today${pays ? ` with ${pays}` : ''}`
                    : `${same ? `Pay for ${to.name} ${PAID[to.interval]}` : `Move to ${to.name}`}${move.on ? ` ${same ? 'from' : 'on'} ${formatDate(move.on)}` : ''}`}
              </Button>
            )}
            <Button disabled={busy} onClick={() => { setOpen(false); setPicked(null); setClosed(true); }} testId="plan-change-close">
              Not now
            </Button>
          </div>
        </>
      )}
      {message && (
        <div role="alert" className="text-[14px]" data-testid="plan-move-message">
          {message}
        </div>
      )}
    </Card>
  );
};
