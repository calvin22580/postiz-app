'use client';
// OURS (2026-12-20): "Plan and usage" when billing goes through Autumn
// (OURS_BILLING_MODE=autumn). The plan, the saved card and the invoices.
// Card details are only ever typed on Stripe's own pages.
import { FC, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { X_POSTS_A_MONTH } from '@gitroom/nestjs-libraries/ours/x/x.posts';
import { newDayjs } from '@gitroom/frontend/components/layout/set.timezone';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { BusinessSwitchedError, readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { COUNTRIES, EEA } from '@gitroom/nestjs-libraries/ours/plans/autumn/countries';
import { AutumnPlan, readAutumnPlan, useAutumnPlan } from './plans.hooks';
import { BookedMove, ChangePlan, OfferPicker } from './autumn.offers';
import { planPath } from '@gitroom/frontend/ours/sign-in/checkout.return';
import { useCurrentPage } from './plan.actions';
import { Button, Card, formatDate, money, Notice, Shell } from './plan.ui';

// "£29 a month", with VAT where VAT is charged
// OURS (2026-12-24): or "£278 a year", for a plan paid that way
const priced = (data: AutumnPlan, { minor, interval }: { minor: number; interval: 'month' | 'year' }) =>
  `${money(minor, data.price.currency, data.pricing.locale)}${data.pricing.vatRegistered ? ' + VAT' : ''} a ${interval}`;

const daysLeft = (date: string) =>
  Math.max(0, newDayjs(date).startOf('day').diff(newDayjs().startOf('day'), 'day'));

// OURS (2026-12-24): the server's dates are UK dates, wherever this is read
const ukToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());

const cardName = (card: NonNullable<AutumnPlan['card']>) =>
  `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)} ending ${card.last4}`;

// Stripe's own pages (or Autumn's), always https: the only places a button
// here sends anyone.
const isBillingPage = (url: unknown): url is string => {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === 'https:' && /(^|\.)(stripe\.com|useautumn\.com)$/.test(parsed.hostname);
  } catch {
    return false;
  }
};

// What Standard would be charged to, in words
const paymentName = (data: AutumnPlan) =>
  data.card ? `your ${cardName(data.card)}` : data.paysWith ? 'your saved payment method' : null;

const INVOICE_STATUS: Record<string, string> = {
  paid: 'Paid',
  open: 'Due',
  void: 'Cancelled',
  uncollectible: 'Unpaid',
};

// The invoices say whether Standard was ever paid for: only admins get them,
// and the saved copy (billing away) has none.
const whatEnded = ({ canManage, current, trialUsed, invoices, offers }: AutumnPlan) =>
  invoices.some((i) => i.status === 'paid' && i.minor > 0) ? `Your ${offers.length ? '' : 'Standard '}plan has ended. `
    : !trialUsed || !current ? ''
      : canManage ? 'Your free trial has ended. ' : 'Your free trial or plan has ended. ';

// A new business with no free trial to offer: it has had no trial or payment of
// its own (a declined one doesn't count), and wasn't carried over from before
// the move. The saved copy and team members can't tell.
const neverStarted = ({ canManage, current, trialUsed, trialCharges, invoices }: AutumnPlan) =>
  canManage && current && trialCharges && !trialUsed && !invoices.some((i) => i.status === 'paid');

// What starting means, always in view above the button, and the full details
// one click away: the law asks for both (server: autumn/agreement.ts).
const Agreement: FC<{ agreement: NonNullable<AutumnPlan['agreement']> }> = ({ agreement }) => (
  <section className="flex flex-col gap-[10px] rounded-[12px] border border-newBorder p-[16px] text-[14px] leading-[1.6]" aria-labelledby="plan-agreement-heading" data-testid="plan-agreement">
    <h3 id="plan-agreement-heading" className="text-[15px] font-[600]">Before you start</h3>
    <ul className="flex list-disc flex-col gap-[6px] ps-[18px]">
      {agreement.key.map((line) => <li key={line} className="break-words">{line}</li>)}
    </ul>
    <details data-testid="plan-agreement-full">
      <summary className="cursor-pointer font-[500] underline">Read the full details of the plan and your rights</summary>
      <div className="flex flex-col gap-[14px] pt-[12px]">
        {agreement.full.map(({ heading, lines }) => (
          <div key={heading} className="flex flex-col gap-[4px]">
            <h4 className="font-[600]">{heading}</h4>
            {lines.map((line) => <p key={line} className="break-words">{line}</p>)}
          </div>
        ))}
        <p>We’ll email you a copy once your plan starts.</p>
      </div>
    </details>
  </section>
);

// Asked before a card is, because tax and what we can offer depend on it.
const Country: FC<{ data: AutumnPlan; plan: string; value: string; onChange: (code: string) => void }> = ({ data, plan, value, onChange }) => {
  const { locale } = data.pricing;
  const names = useMemo(() => {
    const name = new Intl.DisplayNames(locale, { type: 'region' });
    return COUNTRIES.map((code) => ({ code, name: name.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [locale]);
  const closed = data.closedCountries.includes(value);
  const note = useId();
  return (
    <div className="flex flex-col gap-[8px] text-[14px]">
      <label className="flex flex-col gap-[6px]">
        <span className="font-[500]">Which country are you in?</span>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
          autoComplete="country"
          aria-describedby={closed || !value ? note : undefined}
          data-testid="plan-country"
          className="h-[40px] w-full max-w-[320px] rounded-[8px] border border-newBorder bg-newBgColorInner px-[10px] text-[14px]"
        >
          <option value="">Choose your country</option>
          {names.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <div id={note}>
        {!value && <p className="text-[13px] text-textItemBlur">Choose it to carry on.</p>}
        {closed && (
          <Notice tone="attention" testId="plan-country-closed">
            We can’t offer {plan} in {names.find(({ code }) => code === value)?.name} at the moment.
            {EEA.includes(value) && <>
              {' '}Would you like us to open there? Email{' '}
              <a href="mailto:support@kanosena.com" className="underline">support@kanosena.com</a> and tell us your country.
            </>}
          </Notice>
        )}
      </div>
    </div>
  );
};

type Action = 'start' | 'cancel' | 'refund' | 'resume' | 'billing' | 'move' | 'stay';
// the plan they had then, and the one asked for (move, and start when there is a choice)
type Asked = { from: string | null; to?: string };
// OURS (2026-12-28): whether the plan shows that an action went through, when its
// answer was lost. Only what was asked for counts: the plan may have changed otherwise.
const wentThrough = (action: Action, plan: AutumnPlan, { from, to }: Asked) => {
  const over = plan.over || !['trialing', 'active', 'past_due', 'canceling'].includes(plan.status);
  switch (action) {
    case 'start': return ['trialing', 'active', 'past_due'].includes(plan.status) && (!to || plan.planId === to);
    case 'cancel': return plan.ending || over;
    // only once the request is recorded: a plan can end without one
    case 'refund': return plan.over;
    case 'resume': return !plan.ending && !over;
    case 'move': return !!to && (plan.planId === to || plan.next?.id === to);
    case 'stay': return plan.planId === from && !plan.next && !plan.ending && !over;
    default: return false;
  }
};

// Runs one action at a time for the business the page was opened for. A
// redirect goes to Stripe's page; anything else shows the plan as the server
// now has it. A refusal reads the plan again, since it has likely changed, and
// so does an answer that never came, since it may have gone through.
const useAction = (data: AutumnPlan, onChanged: (next: AutumnPlan) => void, onRefused: () => void) => {
  const fetch = useFetch();
  const current = useCurrentPage();
  const running = useRef(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // which action the message is about
  const [about, setAbout] = useState<Action | null>(null);
  // its answer was lost
  const [lost, setLost] = useState<Asked | null>(null);

  const done = (text: string | null, unanswered: Asked | null = null) => {
    running.current = false;
    setMessage(text);
    setLost(unanswered);
    setBusy(null);
  };

  // claim: false when the caller already holds it (the cancel dialog)
  // body: what goes with it. True once the plan has changed.
  const run = async (action: Action, claim = true, body?: object): Promise<boolean> => {
    // the page has moved on (another business, or left)
    if (!current.current) {
      running.current = false;
      return false;
    }
    if (claim) {
      if (running.current) return false;
      running.current = true;
    }
    setBusy(action);
    setMessage(null);
    setAbout(action);
    const failure = action === 'billing'
      ? 'We couldn’t open your billing page. Please try again.'
      : 'We couldn’t update your plan. Please try again.';
    // no answer: shows the plan as it now is, or leaves the page as it was when
    // that can't be read either
    const unanswered = async (text: string) => {
      const asked = { from: data.planId, to: (body as { plan?: string } | undefined)?.plan };
      let through = false;
      if (action !== 'billing') {
        try {
          const res = await fetch('/ours/plan/subscription');
          const now = res.ok && current.current ? await readAutumnPlan(res, data.organizationId) : null;
          if (now && current.current) {
            onChanged(now);
            through = wentThrough(action, now, asked);
          }
        } catch (e) {
          if (current.current && e instanceof BusinessSwitchedError) onRefused();
        }
      }
      if (!current.current) return false;
      done(through ? null : text, asked);
      return through;
    };
    let answered = false;
    try {
      const res = action === 'billing'
        ? await fetch('/ours/plan/billing')
        : await fetch(`/ours/plan/subscription/${action}`, { method: 'POST', ...(body && { body: JSON.stringify(body) }) });
      if (!current.current) return false;
      if (!res.ok) {
        const text = (await readError(res)) || failure;
        if (!current.current) return false;
        if (res.status >= 500) return unanswered(text);
        if (res.status === 409) onRefused();
        done(text);
        return false;
      }
      if (action === 'billing') {
        const { url } = await res.json();
        if (!isBillingPage(url)) throw new Error('No page');
        window.location.href = url;
        return false;
      }
      const next = await readAutumnPlan(res, data.organizationId);
      answered = true;
      if (!current.current) return false;
      if (!next) throw new Error('No plan');
      if (next.redirect !== undefined) {
        if (!isBillingPage(next.redirect)) throw new Error('No page');
        window.location.href = next.redirect;
        return false;
      }
      onChanged(next);
      done(null);
      return true;
    } catch (e) {
      if (!current.current) return false;
      if (!answered && !(e instanceof BusinessSwitchedError)) return unanswered(failure);
      // a switched business: reading again shows the reload notice instead
      if (e instanceof BusinessSwitchedError) onRefused();
      done(e instanceof BusinessSwitchedError ? 'Your business has changed. Reload the page.' : failure);
      return false;
    }
  };
  // Back from Stripe with the browser's back button: the page is restored
  // as it was left, mid-action, so free it again.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) done(null);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);

  // read later (back online, say): it went through after all
  const stale = lost && about && wentThrough(about, data, lost);
  return { busy, message: stale ? null : message, about, run, running };
};

const CurrentPlan: FC<{
  data: AutumnPlan;
  onChanged: (next: AutumnPlan) => void;
  onRefused: () => void;
  // back from paying, still waiting for the plan to show it
  confirming: boolean;
  unconfirmed: boolean;
  // the plan they pressed on our website, picked for them until they pick another
  picked: string | null;
  setPicked: (id: string | null) => void;
}> = ({ data, onChanged, onRefused, confirming, unconfirmed, picked, setPicked }) => {
  const { busy, message, about, run, running } = useAction(data, onChanged, onRefused);
  const { status, ending, card, trialEndsAt, periodEnd, refundUntil, refundBy, over, endsNow } = data;
  const can = data.canManage && data.current;
  const canStart = can && data.salesOpen;
  // kept in the address, so a reload or Back from Stripe opens on the same one
  const pick = (id: string | null) => {
    setPicked(id);
    if (id) window.history.replaceState(window.history.state, '', planPath(id));
  };
  // OURS (2026-12-27): someone who chose on our website sees that plan, and the
  // others only when they ask, so the start button isn't a long way down a phone
  const [choosing, setChoosing] = useState(!data.offers.some(({ id }) => id === picked));
  const others = () => {
    setChoosing(true);
    // the button has gone: on to the plan that is picked, for the keyboard too
    setTimeout(() => document.querySelector<HTMLInputElement>('[data-testid="plan-current"] input:checked')?.focus());
  };
  const offer = status === 'none' || status === 'setting-up' ? data.offers.find(({ id }) => id === picked) ?? data.offers[0] : undefined;
  const name = offer?.name ?? data.planName ?? 'Standard';
  const agreement = offer ? offer.agreement : data.agreement;
  const { interval } = offer ?? data;
  const price = priced(data, offer ?? { minor: data.price.minor, interval });
  // the plan they've asked to move to
  const { next } = data;
  const pays = paymentName(data);
  const remaining = trialEndsAt ? daysLeft(trialEndsAt) : 0;
  // what they chose here, else what the server suggests once it can
  const [chosen, setCountry] = useState<string | null>(null);
  const country = chosen ?? data.country ?? '';
  const closed = data.closedCountries.includes(country);
  // when the plan (or the trial) ends if cancelled
  const ends = periodEnd ?? trialEndsAt;
  // OURS (2026-12-24): what "Keep my plan" turns back on, said before it is pressed
  const kept = `If you keep your plan, ${price} is charged automatically${pays ? ` to ${pays}` : ''}${ends ? ` from ${formatDate(ends)}` : ''} until you cancel.`;

  // OURS (2026-12-23): the EU asks for a function in these words (Directive
  // (EU) 2023/2673) while someone can withdraw: the trial, and the 14 days
  // after the first payment
  const withdraws = EEA.includes(data.country ?? '');

  const refund = async () => {
    if (running.current) return;
    running.current = true;
    let ok = false;
    try {
      ok = await deleteDialog(
        `Your plan ends now and we refund ${data.refundMinor === null ? 'what you’ve paid' : data.refundMinor !== data.price.minor || data.interval === 'year'
          ? `the ${money(data.refundMinor, data.price.currency, data.pricing.locale)} you’ve paid`
          : `your ${money(data.price.minor, data.price.currency, data.pricing.locale)}${data.pricing.vatRegistered ? ' + VAT' : ''} payment`} in full within 14 days. ` +
          'New scheduling and channel connections pause straight away. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
        withdraws ? 'Confirm withdrawal' : 'Cancel and refund me',
        'Cancel for a full refund?',
        ending ? 'Go back' : 'Keep my plan',
        true
      );
    } finally {
      if (!ok) running.current = false;
    }
    if (ok) await run('refund', false);
  };

  const cancel = async () => {
    if (running.current) return;
    running.current = true;
    let ok = false;
    try {
      ok = await deleteDialog(
        (endsNow
          ? 'Your plan ends now and you won’t be charged. New scheduling and channel connections pause straight away.'
          : status === 'past_due'
          ? `${name} ends ${ends ? `on ${formatDate(ends)}` : 'at the end of this period'} and won’t renew. ` +
            `Your last payment didn’t go through. It’s for the current ${interval}, so we may still try to take it.`
          : `${name} stays on until ${ends ? formatDate(ends) : 'the end of this period'} and you won’t be charged${status === 'trialing' ? '' : ' again'}. ` +
            'After that, new scheduling and channel connections pause. You can keep your plan any time before then.') +
          // nothing asks for a plan when a queued post goes out, after a failed payment too
          ' We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
        withdraws && status === 'trialing' ? 'Confirm withdrawal' : 'Cancel my plan',
        `Cancel ${name}?`,
        'Keep my plan',
        true
      );
    } finally {
      if (!ok) running.current = false;
    }
    if (ok) await run('cancel', false, endsNow ? { endsNow } : undefined);
  };

  const starting = status === 'none' && canStart && data.trialOffer !== null && !closed && !unconfirmed;
  const canMove = can && data.salesOpen && data.offers.length > 0 && !over && !ending && !next && status === 'active';
  const noPlan = over || status === 'none' || status === 'unavailable' || status === 'setting-up';
  const covers = data.photoPosts ? 'turn photos of your work into posts, or write your own' : 'schedule your own posts in Calendar';

  return (
    <>
    <Card testId="plan-current" className="gap-[14px]">
      <div className="flex flex-wrap items-start justify-between gap-[16px]">
        <div className="flex flex-col gap-[4px]">
          {!starting && <span className="text-[13px] text-textItemBlur">Your plan</span>}
          <h2 className="text-[20px] font-[600]" data-testid="plan-current-name" data-status={status}>
            {/* a new owner is about to start one, not missing one */}
            {starting
              ? `Start your ${data.trialOffer}-day free trial`
              : status === 'setting-up' || confirming
              ? 'Almost ready'
              : noPlan
              ? 'No plan'
              : status === 'trialing' ? `${name}, free trial` : name}
          </h2>
          <p className="text-[14px] text-textItemBlur">
            {noPlan ? `${name} lets you ${covers}` : `${covers[0].toUpperCase()}${covers.slice(1)}`}
            {offer?.channels ?? data.channels ? `, with up to ${offer?.channels ?? data.channels} connected channels` : ''}.
          </p>
          <p className="text-[14px] text-textItemBlur" data-testid="plan-x-posts">
            Up to {X_POSTS_A_MONTH} X posts a month, without links for now.
          </p>
        </div>
        <span className="text-[15px]">
          <span className="text-[24px] font-[600] tabular-nums">{money(offer?.minor ?? data.price.minor, data.price.currency, data.pricing.locale)}</span>
          {`${data.pricing.vatRegistered ? ' + VAT' : ''} a ${interval}`}
        </span>
      </div>

      {status === 'setting-up' && (
        <p className="text-[14px]" data-testid="plan-setting-up">
          We’re setting up your account. This usually takes a minute.
        </p>
      )}
      {status === 'unavailable' && (
        <p className="text-[14px]" data-testid="plan-unavailable">
          Billing isn’t set up for this business yet. Please get in touch and we’ll sort it out.
        </p>
      )}
      {/* OURS (2026-12-28): what changes is read out, after cancelling or keeping the plan. Empty, it takes no room but stays there for screen readers */}
      <div role="status" aria-atomic="false" className="flex flex-col gap-[14px] empty:sr-only" data-testid="plan-state">
      {status === 'trialing' && trialEndsAt && (
        <p className="text-[14px]" data-testid="plan-trial">
          Your free trial ends on {formatDate(trialEndsAt)}
          {remaining > 0 && ` (${remaining} ${remaining === 1 ? 'day' : 'days'} left)`}.{' '}
          {data.trialCharges
            ? `Then ${name} continues at ${price}, charged automatically${pays ? ` to ${pays}` : ''}. ` +
              (trialEndsAt > ukToday()
                ? `Cancel by the end of ${formatDate(newDayjs(trialEndsAt).subtract(1, 'day').format('YYYY-MM-DD'))} (UK time) to be sure you won’t be charged.`
                : 'Cancel before it ends and you won’t be charged.')
            : `You won’t be charged. When it ends, new scheduling and channel connections pause until you choose ${data.offers.length ? 'a plan' : 'Standard'}.`}
        </p>
      )}
      {data.trialPosts && (
        <p className="text-[14px]" data-testid="plan-trial-posts">
          You’ve scheduled {data.trialPosts.used.toLocaleString(data.pricing.locale)} of the{' '}
          {data.trialPosts.limit.toLocaleString(data.pricing.locale)} posts in your free trial.
        </p>
      )}
      {can && data.salesOpen && data.offers.length > 0 && status === 'trialing' && data.trialCharges && !ending && (
        <p className="text-[14px] text-textItemBlur" data-testid="plan-change-later">
          You can change plan once your free trial ends. If you don’t want to pay for {name} first, cancel it before then and choose another plan when the trial ends.
        </p>
      )}
      {next && !over && (
        <BookedMove data={data} next={next} busy={busy !== null} staying={busy === 'stay'} onStay={can ? () => run('stay') : undefined} />
      )}
      {over && (
        <Notice testId="plan-refund">
          You’ve cancelled, and your plan has ended.
          {refundBy && <> We’ll refund your payment in full by {formatDate(refundBy)}.</>}
          {refundBy && data.salesOpen && ' You can choose a plan again once it’s done.'}
          {!refundBy && <> Please <a href="mailto:support@kanosena.com" className="underline">get in touch</a> if you’d like to start again.</>}
        </Notice>
      )}
      {refundUntil && (
        <p className="text-[14px]" data-testid="plan-refund-until">
          Changed your mind? Cancel by the end of {formatDate(refundUntil)} for a full refund.
        </p>
      )}
      {status === 'active' && !over && !next && periodEnd && (
        <p className="text-[14px] text-textItemBlur" data-testid="plan-renews">
          Renews on {formatDate(periodEnd)} at {price}
          {pays ? `, paid with ${pays}` : ''}.
        </p>
      )}
      {status === 'canceling' && !over && (
        <Notice testId="plan-canceling">
          {name} ends {ends ? `on ${formatDate(ends)}` : 'at the end of this period'} and you won’t be
          charged{trialEndsAt ? '' : ' again'}.{' '}
          {(data.trialCharges || !trialEndsAt) && kept}
        </Notice>
      )}
      {status === 'past_due' && !over && (
        <Notice tone="attention" testId="plan-past-due">
          {ending
            ? `${name} ends ${ends ? `on ${formatDate(ends)}` : 'at the end of this period'} and won’t renew. Your last payment ` +
              `didn’t go through. It’s for the current ${interval}, so we may still try to take it. ${kept}`
            : 'Your last payment didn’t go through. Update your card on your billing page to keep scheduling.'}
        </Notice>
      )}
      {/* while it is confirmed, nothing that reads like it still has to be started */}
      {status === 'none' && !confirming && !(canStart && closed) && data.trialOffer !== null && (
        <div className="flex flex-col gap-[6px] text-[14px]" data-testid="plan-trial-offer">
          <p>
            Try {name} free for {data.trialOffer} days.{' '}
            {canStart && (pays
              ? `Your trial starts straight away with ${pays}, and you pay nothing today.`
              : 'You’ll add a card on Stripe’s secure page and pay nothing today.')}
          </p>
        </div>
      )}
      {status === 'none' && !confirming && data.trialOffer === null && (
        <p className="text-[14px]" data-testid="plan-none">
          {neverStarted(data)
            ? (data.trialElsewhere
                ? 'There’s one free trial per owner, and the owner of this business has already used theirs on another account. '
                : 'There’s no free trial for this business. ') +
              `${name} costs ${price}.${canStart && !closed ? ` Choose ${offer ? 'a plan' : 'Standard'} to connect your channels and schedule posts.` : ''}`
            : `${whatEnded(data)}New scheduling and channel connections are paused. We’ll still try to publish posts ` +
              `you’ve already scheduled unless you cancel them.${canStart && !closed ? ` Choose ${offer ? 'a plan' : 'Standard'} to carry on.` : ''}`}
        </p>
      )}
      </div>
      {!data.current && (
        <Notice tone="attention" testId="plan-stale">
          We couldn’t reach billing just now, so this may be out of date. Refresh in a minute.
        </Notice>
      )}
      {!data.canManage && status !== 'setting-up' && status !== 'unavailable' && (
        <p className="text-[13px] text-textItemBlur">Only an admin of your team can change the plan or see invoices.</p>
      )}

      {can && !data.salesOpen && status === 'none' && (
        <p className="text-[14px]" data-testid="plan-sales-closed">
          New plans aren’t available right now. We’ll let you know when they are.
        </p>
      )}

      {status === 'none' && !confirming && canStart && agreement && <>
        {offer && (choosing
          ? <OfferPicker data={data} offers={data.offers} value={offer.id} onChange={pick} label="Choose a plan" />
          : <div><Button onClick={others} testId="plan-choose-other">Choose a different plan</Button></div>)}
        <Country data={data} plan={name} value={country} onChange={setCountry} />
        {!closed && <Agreement agreement={agreement} />}
      </>}

      {/* a full refund can be asked for even when billing can't be reached */}
      {(can || (data.canManage && refundUntil)) && !over && (
        <div className="flex flex-wrap gap-[10px]">
          {status === 'none' && canStart && !confirming && agreement && !closed && (
            <Button primary disabled={!!busy || !country} onClick={() => run('start', true, {
              paysWith: data.paysWith, trial: data.trialOffer !== null, country, dates: agreement.dates, ...(offer && { plan: offer.id }),
            })} testId="plan-start">
              {busy === 'start'
                ? 'Opening…'
                : data.trialOffer !== null
                  ? `Start free trial, then pay ${price}${pays ? ` with ${pays}` : ''}`
                  : pays ? `Pay ${price} with ${pays}` : `Choose ${name} and pay ${price}`}
            </Button>
          )}
          {can && ending && (data.trialCharges || !trialEndsAt) && (
            <Button primary disabled={!!busy} onClick={() => run('resume')} testId="plan-resume">
              {busy === 'resume' ? 'Saving…' : 'Keep my plan'}
            </Button>
          )}
          {can && (status === 'active' || status === 'past_due' || status === 'canceling' || (status === 'trialing' && data.trialCharges) || pays) && (
            <Button disabled={!!busy} onClick={() => run('billing')} testId="plan-manage-billing">
              {busy === 'billing' ? 'Opening…' : 'Card and billing details'}
            </Button>
          )}
          {refundUntil && (
            <Button disabled={!!busy} onClick={refund} testId="plan-refund-cancel">
              {busy === 'refund' ? 'Saving…' : `Cancel for a full refund${withdraws ? ' (withdraw from contract here)' : ''}`}
            </Button>
          )}
          {!ending && !refundUntil && (status === 'active' || status === 'past_due' || (status === 'trialing' && data.trialCharges)) && (
            <Button disabled={!!busy} onClick={cancel} testId="plan-cancel">
              {busy === 'cancel' ? 'Saving…' : `Cancel plan${withdraws && status === 'trialing' ? ' (withdraw from contract here)' : ''}`}
            </Button>
          )}
        </div>
      )}
      {message && (about !== 'move' || !canMove) && (
        <div role="alert" className="text-[14px]" data-testid="plan-action-message">
          {message}
        </div>
      )}
    </Card>
    {canMove && (
      <ChangePlan
        data={data}
        pays={pays}
        busy={busy !== null}
        moving={busy === 'move'}
        message={about === 'move' ? message : null}
        onMove={(body) => run('move', true, body)}
      />
    )}
    </>
  );
};

// A refunded invoice is still a paid one to Stripe, so the refund is said here.
const invoiceStatus = ({ status, refund, currency }: AutumnPlan['invoices'][number], locale: string) =>
  !refund ? INVOICE_STATUS[status] ?? status
    : refund.full ? 'Refunded' : `Partly refunded (${money(refund.minor, currency, locale)})`;

const Invoices: FC<{ data: AutumnPlan }> = ({ data }) => (
  <Card testId="plan-invoices">
    <h2 className="text-[17px] font-[600]">Invoices</h2>
    <ul className="flex flex-col divide-y divide-newBorder">
      {data.invoices.map((invoice) => (
        <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-[12px] py-[10px] text-[14px]">
          <span className="tabular-nums">{formatDate(invoice.date)}</span>
          <span className="tabular-nums">{money(invoice.minor, invoice.currency, data.pricing.locale)}</span>
          <span className="text-textItemBlur">{invoiceStatus(invoice, data.pricing.locale)}</span>
          {isBillingPage(invoice.url) ? (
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
  choose?: string | null;
}> = ({ orgId, viewerId, returned, choose = null }) => {
  const router = useRouter();
  const [waitedEnough, setWaitedEnough] = useState(false);
  const [checkedUpdate, setCheckedUpdate] = useState(false);
  // OURS (2026-12-24): the plan being chosen, when there is more than one.
  // Kept here, so "Try again" after a failed read doesn't bring back an earlier one.
  const [picked, setPicked] = useState(choose);
  // Back from Stripe, or just signed up: read again until the plan shows it.
  const { data, error, mutate } = useAutumnPlan(orgId, viewerId, (latest) => {
    if (latest?.status === 'setting-up') return waitedEnough ? 0 : 5000;
    if (returned === 'success' && !waitedEnough && latest?.status === 'none') return 3000;
    if (returned === 'updated' && !checkedUpdate) return 3000;
    return 0;
  });
  useEffect(() => {
    const timer = setTimeout(() => setWaitedEnough(true), 120000);
    const update = setTimeout(() => setCheckedUpdate(true), 30000);
    return () => {
      clearTimeout(timer);
      clearTimeout(update);
    };
  }, []);
  // Clears the return link once the plan has loaded, so a reload doesn't
  // repeat it (and a failed load keeps it for "Try again").
  const loaded = !!data && !error;
  useEffect(() => {
    if (returned && loaded) router.replace('/plan');
  }, [returned, loaded, router]);
  const confirming = returned === 'success' && !waitedEnough && data?.status === 'none';

  return (
    <Shell>
      <div className="flex flex-col gap-[6px]">
        <h1 className="k-display text-[28px] leading-[1.15] mobile:sr-only" data-testid="plan-heading">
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
          {returned === 'success' && ['none', 'active', 'trialing'].includes(data.status) && (
            <Notice testId="plan-checkout-returned">
              {data.status === 'trialing'
                ? 'Thank you. Your free trial has started. Nothing has been charged.'
                : data.status === 'active'
                ? 'Thank you. Your payment is confirmed.'
                : waitedEnough
                  ? 'We haven’t confirmed your payment yet. Please refresh in a minute or get in touch before paying again.'
                  : 'Thank you. We’re setting up your plan, which takes a moment.'}
              {data.status === 'trialing' && (
                <a
                  href="/launches?onboarding=true" data-testid="plan-connect-channel"
                  className="mt-[12px] flex min-h-[44px] w-fit items-center rounded-[10px] bg-btnPrimary px-[22px] text-[15px] font-[600] text-white focus-visible:ring-2 focus-visible:ring-btnPrimary focus-visible:ring-offset-2 mobile:w-full mobile:justify-center"
                >
                  Connect your first channel
                </a>
              )}
            </Notice>
          )}
          {returned === 'updated' && (
            <Notice testId="plan-billing-updated">
              Welcome back. Any changes you made on Stripe’s page show here once they’re confirmed.
            </Notice>
          )}
          {data.status === 'setting-up' && waitedEnough && (
            <Notice tone="attention" testId="plan-setting-up-slow">
              This is taking longer than usual. Please refresh the page in a few minutes, or get in touch.
            </Notice>
          )}
          <CurrentPlan
            data={data}
            confirming={confirming}
            unconfirmed={returned === 'success'}
            picked={picked}
            setPicked={setPicked}
            onChanged={(next) => mutate(next, { revalidate: false })}
            onRefused={() => mutate()}
          />
          {data.canManage && data.invoices.length > 0 && <Invoices data={data} />}
        </>
      )}
    </Shell>
  );
};
