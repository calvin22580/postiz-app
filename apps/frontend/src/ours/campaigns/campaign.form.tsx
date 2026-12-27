'use client';
// OURS: what the owner tells us about the one thing they want to promote. The
// answers are checked by the server (briefProblem in campaign.plan.ts), which
// says what to change in the owner's words; nothing typed is lost.
import { FC, ReactNode, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import clsx from 'clsx';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { isBusinessSwitchedRefusal } from '@gitroom/frontend/ours/captions/captions.hooks';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { PlanMessage } from '@gitroom/frontend/ours/plans/plan.message';
import {
  CampaignBrief,
  CampaignKind,
  CONDITIONS_MAX,
  DETAILS_MAX,
  HEADLINE_MAX,
  LINK_MAX,
  PRICE_MAX,
} from '@gitroom/nestjs-libraries/ours/campaigns/campaign.plan';

export const KINDS: Record<
  CampaignKind,
  { label: string; what: string; example: string; details: string; starts: string; ends: string; endsOptional: boolean }
> = {
  offer: {
    label: 'An offer',
    what: 'What’s the offer?',
    example: 'A full boiler service for £75',
    details: 'What people get, and how they get it.',
    starts: 'First day',
    ends: 'Last day',
    endsOptional: false,
  },
  event: {
    label: 'An event',
    what: 'What’s happening?',
    example: 'Wreath-making evening in the shop',
    details: 'Times, what happens, who it’s for and how to come along.',
    starts: 'The day it happens',
    ends: 'Last day, if it’s longer than one',
    endsOptional: true,
  },
  new: {
    label: 'Something new',
    what: 'What’s new?',
    example: 'Sourdough pizza every Friday night',
    details: 'What it’s like, who it’s for and how people get it.',
    starts: 'When it starts',
    ends: 'Last day, if there is one',
    endsOptional: true,
  },
  quiet: {
    label: 'Quiet days to fill',
    what: 'What would you like people to book or come in for?',
    example: 'Haircuts on weekday mornings',
    details: 'Which days or times are free, and how people book.',
    starts: 'First quiet day',
    ends: 'Last quiet day',
    endsOptional: false,
  },
};

export const FIELD =
  'w-full rounded-[10px] border border-newBorder bg-newBgColorInner px-[12px] text-[15px] outline-none focus:border-btnPrimary';

export const Field: FC<{ label: string; optional?: boolean; hint?: string; children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode }> = ({
  label, optional, hint, children,
}) => {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-[6px]">
      <label htmlFor={id} className="text-[15px] font-[600]">
        {label} {optional && <span className="font-[400] text-textItemBlur">(optional)</span>}
      </label>
      {children({ id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && <span id={`${id}-hint`} className="text-[13px] leading-[1.5] text-textItemBlur">{hint}</span>}
    </div>
  );
};

type Answers = Omit<CampaignBrief, 'kind'> & { kind: CampaignKind | null };

export const CampaignForm: FC<{
  organizationId: string;
  currency: string;
  // the answers of a campaign that couldn't be written, to change and try again
  before?: CampaignBrief;
  onSwitched: () => void;
}> = ({ organizationId, currency, before, onSwitched }) => {
  const fetch = useFetch();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const group = useId();
  const [answers, setAnswers] = useState<Answers>(before || { kind: null, headline: '', startsOn: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // one start at a time, even from a quick double click
  const sending = useRef(false);
  const set = (change: Partial<Answers>) => {
    setAnswers((all) => ({ ...all, ...change }));
    setError(null);
  };
  const { kind } = answers;
  const words = kind && KINDS[kind];
  const symbol = new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 })
    .formatToParts(0)
    .find((p) => p.type === 'currency')!.value;
  const usual = kind !== 'event' && answers.usualPrice?.trim();
  // an offer has to say when it ends, and so does a lower price than usual
  const endsOptional = !!words?.endsOptional && !usual;

  const write = async () => {
    if (sending.current || !kind) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    let started = false;
    try {
      const res = await fetch('/ours/campaigns', {
        method: 'POST',
        body: JSON.stringify({ organizationId, ...answers, usualPriceReal: usual ? !!answers.usualPriceReal : undefined }),
      });
      if (!res.ok) {
        if (await isBusinessSwitchedRefusal(res)) return onSwitched();
        return setError((await readError(res)) || 'We couldn’t start writing your campaign. Please try again.');
      }
      const { id } = await res.json();
      started = true;
      void mutate(`ours-campaigns:${organizationId}`);
      router.push(`/promote/${id}`);
    } catch {
      // it may have started: the list says so. Never sent twice
      void mutate(`ours-campaigns:${organizationId}`);
      setError('We couldn’t confirm that your campaign started. If it isn’t in your list on the Promote screen, try again.');
    } finally {
      // once started, busy until its own page opens
      if (!started) {
        sending.current = false;
        setBusy(false);
      }
    }
  };

  const price = (key: 'price' | 'usualPrice') => (props: object) => (
    <span className="relative">
      <span className="absolute start-[12px] top-1/2 -translate-y-1/2 text-[15px] text-textItemBlur" aria-hidden="true">{symbol}</span>
      <input
        {...props}
        inputMode="decimal"
        maxLength={PRICE_MAX}
        value={answers[key] || ''}
        onChange={(e) => set({ [key]: e.target.value })}
        className={clsx(FIELD, 'h-[44px] !ps-[30px]')}
        data-testid={`campaign-${key}`}
      />
    </span>
  );
  const date = (key: 'startsOn' | 'endsOn') => (props: object) => (
    <input
      {...props}
      type="date"
      min={key === 'endsOn' && answers.startsOn ? answers.startsOn : newDayjs().format('YYYY-MM-DD')}
      value={answers[key] || ''}
      onChange={(e) => set({ [key]: e.target.value })}
      className={clsx(FIELD, 'h-[44px]')}
      data-testid={`campaign-${key}`}
    />
  );

  return (
    <form
      className="flex flex-col gap-[20px] rounded-[18px] border border-newBorder bg-newBgColor p-[24px] mobile:p-[16px]"
      onSubmit={(e) => {
        e.preventDefault();
        void write();
      }}
      noValidate
      data-testid="campaign-form"
    >
      <fieldset className="min-w-0">
        <legend className="mb-[10px] text-[18px] font-[600]">What would you like to promote?</legend>
        <div className="grid grid-cols-4 gap-[8px] mobile:grid-cols-2">
          {(Object.keys(KINDS) as CampaignKind[]).map((key) => (
            <label key={key} className="cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name={group}
                checked={kind === key}
                onChange={() => set({ kind: key })}
                data-testid={`campaign-kind-${key}`}
              />
              <span className="flex h-full min-h-[48px] items-center justify-center rounded-[12px] border border-newBorder px-[8px] py-[8px] text-center text-[14px] leading-tight peer-checked:border-btnPrimary peer-checked:bg-btnPrimary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-current peer-focus-visible:ring-offset-2">
                {KINDS[key].label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {words && (
        <>
          <Field label={words.what} hint={`For example: ${words.example}`}>
            {(props) => (
              <input
                {...props}
                value={answers.headline}
                maxLength={HEADLINE_MAX}
                onChange={(e) => set({ headline: e.target.value })}
                className={clsx(FIELD, 'h-[44px]')}
                data-testid="campaign-headline"
              />
            )}
          </Field>
          <Field label="Tell us more" optional hint={`${words.details} The more you say, the better it reads.`}>
            {(props) => (
              <textarea
                {...props}
                value={answers.details || ''}
                maxLength={DETAILS_MAX}
                rows={4}
                onChange={(e) => set({ details: e.target.value })}
                className={clsx(FIELD, 'py-[10px] leading-[1.6]')}
                data-testid="campaign-details"
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-[16px] mobile:grid-cols-1">
            <Field label={words.starts}>{date('startsOn')}</Field>
            <Field label={words.ends} optional={endsOptional && kind === 'new'}>{date('endsOn')}</Field>
            <Field label={kind === 'event' ? 'Price to come along' : 'Price'} optional hint="All your customer pays, with any VAT in it">{price('price')}</Field>
            {kind !== 'event' && (
              <Field label="Usual price" optional hint="Only if this is less than you normally charge">{price('usualPrice')}</Field>
            )}
          </div>
          {usual && (
            <label className="flex items-start gap-[10px] text-[14px] leading-[1.5]">
              <input
                type="checkbox"
                checked={!!answers.usualPriceReal}
                onChange={(e) => set({ usualPriceReal: e.target.checked })}
                className="mt-[3px] h-[16px] w-[16px] shrink-0 accent-btnPrimary"
                data-testid="campaign-usual-real"
              />
              This is what we really charged until now. Advertising rules don’t allow a “usual” price that nobody paid.
            </label>
          )}
          <Field label="Conditions" optional hint="Who can have it, how many there are, what doesn’t count. We add this to every piece, word for word.">
            {(props) => (
              <input
                {...props}
                value={answers.conditions || ''}
                maxLength={CONDITIONS_MAX}
                onChange={(e) => set({ conditions: e.target.value })}
                className={clsx(FIELD, 'h-[44px]')}
                data-testid="campaign-conditions"
              />
            )}
          </Field>
          <Field label="Web page for it" optional hint="Where people can read more, book or buy">
            {(props) => (
              <input
                {...props}
                type="url"
                inputMode="url"
                value={answers.link || ''}
                maxLength={LINK_MAX}
                placeholder="www.yourbusiness.co.uk/offer"
                onChange={(e) => set({ link: e.target.value })}
                className={clsx(FIELD, 'h-[44px]')}
                data-testid="campaign-link"
              />
            )}
          </Field>
          {error && (
            <div role="alert" className="text-[14px] leading-[1.6] text-red-500" data-testid="campaign-error">
              <PlanMessage text={error} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-full bg-btnPrimary px-[20px] text-[15px] font-[500] text-white disabled:opacity-60"
              data-testid="campaign-write"
            >
              {busy ? 'Starting…' : 'Write my campaign'}
            </button>
            <span className="text-[13px] text-textItemBlur">Nothing is posted, sent or paid for until you say so.</span>
          </div>
        </>
      )}
    </form>
  );
};
