// OURS (2026-12-23): what someone must be told before a plan starts, and by
// email once it has (ours/docs/autumn-billing.md, "What people are told").
// The words cover the UK's subscription contract rules from 01/01/2027:
// Schedule 23 to the Digital Markets, Competition and Consumers Act 2024.
// The plan screen and the email use these same words, so they can't differ.
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { brandName } from '@gitroom/nestjs-libraries/ours/brand/brand';
import { captionTimezone } from '@gitroom/nestjs-libraries/ours/captions/caption.plan';
import { COMPANY, companyLine } from '@gitroom/nestjs-libraries/ours/email/email.layout';
import { teamInvitesOn } from '@gitroom/nestjs-libraries/ours/team/team.invites';
import { PlanDefinition, pricingDisplay } from '../plans.config';
import { STANDARD_TRIAL_DAYS } from './client';
import { biggerPlansOnSale, Offer, STANDARD_OFFER, startsYear, trialPostLimit } from './offers';

dayjs.extend(utc);
dayjs.extend(timezone);

// Cancel within this many days of the first payment for a full refund
// (Calvin, 23/12/2026). The law's own period is 14 days: never fewer.
export const REFUND_DAYS = 14;
// Support is emailed again when a refund still isn't recorded this many days
// after it was asked for. The law allows 14 days to pay it.
export const REFUND_CHASE_DAYS = 7;
// A reminder is sent this many days before a payment, in this window. sent: when
// in it, with time to spare to try again (autumn.repository.ts, reminderLead).
// OURS (2026-12-24): early: another one, sooner, before a payment for a year.
export const REMINDER_DAYS = { first: 8, last: 5, sent: 7.5 };
export const EARLY_REMINDER_DAYS = { first: 35, last: 28, sent: 32.5 };
// OURS (2026-12-25): nearer to the first payment after a free trial, which is
// now 7 days long. One that started when it was 14 days keeps the reminders its
// owner was told about: told apart half-way, as neither is always to the hour.
export const trialLength = (starts: Date, ends: Date) => Math.round((+ends - +starts) / 86400_000);
export const trialReminders = (days: number) => days > 10
  ? { early: { first: 12, last: 10, sent: 11 }, last: REMINDER_DAYS }
  : { early: { first: 6, last: 5, sent: 5.75 }, last: { first: 4, last: 2, sent: 3 } };

export type PlanSection = { heading: string; lines: string[] };
export type PlanAgreement = {
  // the dates its words count from, sent back when the plan is started
  dates: string;
  // the key information, always in view next to the button that starts the plan
  key: string[];
  // everything else, one click away, then sent by email
  full: PlanSection[];
};

// A date in the configured locale and time zone (DD/MM/YYYY for en-GB), as
// formatDay in plan.service.ts, which can't be imported from here.
export const planDate = (date: Date) =>
  new Intl.DateTimeFormat(pricingDisplay().locale, {
    timeZone: captionTimezone(), day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(date);
// By the calendar in the configured time zone. Worked out without a time zone
// and then read in it, because dayjs keeps the old clock when the clocks change.
export const onCalendar = (date: Date, move: (day: dayjs.Dayjs) => dayjs.Dayjs) => {
  const clock = 'YYYY-MM-DDTHH:mm:ss.SSS';
  return dayjs.tz(move(dayjs.utc(dayjs(date).tz(captionTimezone()).format(clock))).format(clock), captionTimezone()).toDate();
};
export const daysAfter = (date: Date, days: number) => onCalendar(date, (day) => day.add(days, 'day'));
// The last moment to cancel for a full refund: the end of the 14th day after
// the day of the first payment (or of starting).
export const refundEnds = (from: Date) => onCalendar(from, (day) => day.add(REFUND_DAYS, 'day').endOf('day'));

// Compared when the plan starts. The first payment as well as the day it
// starts: near a clock change the two don't move on at the same midnight.
// OURS (2026-12-27): and the trial's limit on posts, so a page opened before it
// was shown there can't start a trial that has it.
export const agreedDates = (starts: Date, firstPayment: Date | null, trialPosts: number | null = null) =>
  [...[starts, ...(firstPayment ? [firstPayment] : [])].map(planDate), ...(firstPayment && trialPosts ? [trialPosts] : [])].join(' ');

// OURS (2026-12-28): what was really charged or given back, with any VAT in it
export const moneyOf = (minor: number, currency: string) => new Intl.NumberFormat(pricingDisplay().locale, {
  style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: minor % 100 === 0 ? 0 : 2,
}).format(minor / 100);
export const priceOf = (minor: number, currency: string) => moneyOf(minor, currency) + (pricingDisplay().vatRegistered ? ' + VAT' : '');

export const appPage = (path: string) => `${(process.env.FRONTEND_URL || '').replace(/\/$/, '')}${path}`;
export const planPage = () => appPage('/plan');

// OURS (2026-12-23): the notice of the 14 days that start with the first
// payment after a free trial (section 266). By email the same day, with
// nothing else in it.
// OURS (2026-12-24): and those that start with each payment for a year.
// after: what has just ended, a free trial, a year, or another plan. began: when
// the year did, if its payment came later.
export function refundNotice(
  { paidFrom, currency, offer = STANDARD_OFFER, after = 'trial', began = paidFrom }:
    { paidFrom: Date; currency: string; offer?: Offer; after?: 'trial' | 'year' | 'move'; began?: Date }
) {
  const until = planDate(refundEnds(paidFrom));
  const { name } = offer.plan;
  return {
    subject: `You can cancel ${brandName()} ${name} for a full refund until ${until}`,
    lines: [
      after === 'year' ? `Your ${name} plan has renewed for another year, which started on ${planDate(began)}.`
        : after === 'move' ? `You now pay for ${name} by the year, and your first year started on ${planDate(began)}.`
        : `Your free trial has ended and the first ${offer.interval} of your ${name} plan has started.`,
      `You have ${REFUND_DAYS} days to change your mind, from ${planDate(paidFrom)} to the end of ${until}. You can cancel for any reason, and it costs you nothing.`,
      `To cancel, choose “Cancel for a full refund” on Plan and usage, or email ${COMPANY.contactEmail} and tell us you’re cancelling.`,
      `If you do, your plan ends straight away and we refund ${
        after === 'move' ? 'everything you’ve paid for the year, with anything taken off it for your last plan' : `your ${priceOf(offer.minor, currency)} payment in full`}, to the card you paid with, within 14 days. We take nothing off for the days you used.`,
    ],
    action: 'Plan and usage:',
  };
}

// The answer to someone who cancelled for that refund: when they did, that the
// plan has ended (section 261) and when the money comes back.
// OURS (2026-12-24): paid: everything paid in those days, in minor units: with a
// move up, or a change to paying by the year, it is more than one payment. null: not known just now.
export function refundAnswer(
  { askedAt, currency, offer = STANDARD_OFFER, paid = offer.minor }: { askedAt: Date; currency: string; offer?: Offer; paid?: number | null }
) {
  const time = new Intl.DateTimeFormat(pricingDisplay().locale, { timeZone: captionTimezone(), hour: '2-digit', minute: '2-digit' }).format(askedAt);
  const { name } = offer.plan;
  return {
    subject: `Your ${brandName()} ${name} plan has ended, and we’re refunding you`,
    lines: [
      `You cancelled your ${name} plan on ${planDate(askedAt)} at ${time}, within ${REFUND_DAYS} days of ${
        offer.interval === 'year' ? 'paying for the year' : 'your first payment'}. It ended then.`,
      `We’ll refund ${paid === null ? 'what you’ve paid' : paid === offer.minor && offer.interval === 'month' ? `your ${priceOf(paid, currency)} payment` : `the ${priceOf(paid, currency)} you’ve paid`} in full to the card you paid with, by ${planDate(daysAfter(askedAt, REFUND_DAYS))}. If your bank hadn’t finished taking it yet, we’ll refund it once it has.`,
      'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
    ],
    action: 'See your plan on Plan and usage:',
  };
}

// OURS (2026-12-28): the same answer when the payment those 14 days are for never
// went through, so there is nothing to give back.
export function endedAnswer({ askedAt, offer }: { askedAt: Date; offer: Offer }) {
  const time = new Intl.DateTimeFormat(pricingDisplay().locale, { timeZone: captionTimezone(), hour: '2-digit', minute: '2-digit' }).format(askedAt);
  const { name } = offer.plan;
  return {
    subject: `Your ${name} plan has ended`,
    lines: [
      `You cancelled your ${name} plan on ${planDate(askedAt)} at ${time}. It ended then.`,
      'Your last payment didn’t go through, and you won’t be charged.',
      'New scheduling and channel connections are paused. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
    ],
    action: 'See your plan on Plan and usage:',
  };
}

// OURS (2026-12-28): a payment that didn't go through, in minor units (null: not
// known just now). endsNow: cancelling ends the plan with nothing to pay
// (customers.ts, unpaidStart).
export function failedNotice(
  { minor, currency, offer, endsNow }: { minor: number | null; currency: string; offer: Offer; endsNow: boolean | null }
) {
  const { name } = offer.plan;
  const price = minor && moneyOf(minor, currency);
  return {
    subject: `Your ${price ? `${price} ` : ''}payment for ${name} didn’t go through`,
    lines: [
      `We tried to take ${price || 'your payment'} for your ${name} plan, but it didn’t go through.`,
      'New scheduling and channel connections are paused until it’s paid. We’ll still try to publish posts you’ve already scheduled unless you cancel them.',
      'To carry on, update your card from the billing page on Plan and usage. We may also try your card again over the next few days.',
      ...(endsNow === null ? [] : [endsNow
        ? 'If you’d rather stop, you can cancel on Plan and usage. Your plan then ends straight away and you won’t be charged.'
        : `If you’d rather stop, you can cancel on Plan and usage. This payment is for the current ${offer.interval}, so we may still try to take it.`]),
    ],
    action: 'Plan and usage:',
  };
}

// OURS (2026-12-28): money that has gone back, in minor units: minor of what the
// payment was (of).
export function refundedNotice({ minor, of, currency }: { minor: number; of: number; currency: string }) {
  const back = moneyOf(minor, currency);
  return {
    subject: `We’ve refunded ${back}`,
    lines: [
      minor >= of ? `We’ve refunded your ${back} payment in full, to the card you paid with.`
        : `We’ve refunded ${back} of your ${moneyOf(of, currency)} payment, to the card you paid with.`,
      'It usually takes 5 to 10 working days to show on your statement, depending on your bank.',
    ],
    action: 'Your payments are on Plan and usage:',
  };
}

// The monthly payment after this one, in UTC, as Stripe counts it: one first
// taken on the 31st goes back to the 31st after a shorter month. first is no
// guide once they have paid by the year, because that moves the day.
export const monthAfter = (payment: Date, first: Date) => {
  const [paid, day] = [dayjs.utc(payment), dayjs.utc(first).date()];
  const next = paid.add(1, 'month');
  return paid.date() === Math.min(day, paid.daysInMonth()) ? next.date(Math.min(day, next.daysInMonth())).toDate() : next.toDate();
};

// OURS (2026-12-23): the reminder before a payment (Schedule 23, Part 3).
// first: it is the first one, at the end of the free trial. When the price has
// changed, a reminder must say what the last payment was and how much more this
// one is.
// OURS (2026-12-24): offer: what the payment is for. was: the plan they have
// until then, when they move to another one that day. paid: the plan the last
// full payment was for, which was a smaller one if they have moved up since.
// monthlyFrom: the first payment (monthAfter).
export function paymentReminder(
  { payment, first, currency, monthlyFrom, now = new Date(), offer = STANDARD_OFFER, was, paid = was ?? offer }:
    { payment: Date; first: boolean; currency: string; monthlyFrom: Date; now?: Date; offer?: Offer; was?: Offer; paid?: Offer }
) {
  const price = priceOf(offer.minor, currency);
  const { name } = offer.plan;
  const on = planDate(payment);
  const next = planDate(offer.interval === 'year' ? dayjs.utc(payment).add(1, 'year').toDate()
    // OURS (2026-12-27): after a year, Stripe counts the months from the day it ends
    : monthAfter(payment, was?.interval === 'year' ? payment : monthlyFrom));
  return {
    subject: `Reminder: ${price} will be taken on ${on} for ${brandName()} ${name}`,
    lines: [
      ...(was ? [`You’ve asked to move from ${was.plan.name}, paid by the ${was.interval}, to ${name}, paid by the ${offer.interval}, on ${on}.`] : []),
      first
        ? `Your free trial ends on ${on}. Unless you cancel before then, your plan carries on and your first payment of ${price} is taken that day.`
        : `Your plan renews on ${on}. Unless you cancel before then, ${price} is taken that day.`,
      first ? 'You haven’t paid anything for this plan so far.'
        : paid.minor < offer.minor
          ? `Your last full payment was ${priceOf(paid.minor, currency)}, for ${paid.plan.name}. This one is ${priceOf(offer.minor - paid.minor, currency)} more${!was ? `, because you’ve moved to ${name} since` : offer.minor > was.minor ? ', because of that move' : ''}.`
        : was ? `You now pay ${priceOf(was.minor, currency)} a ${was.interval}.`
        // they may have paid less that day, with a credit from paying by the month
        : offer.interval === 'year' ? `A year was ${price} last time too, so the price hasn’t gone up.`
        : `Your last payment was ${price} too, so the price hasn’t gone up.`,
      `After that, ${price} is taken every ${offer.interval} until you cancel. The next payment after this one is on ${next}.`,
      first
        ? `If you don’t cancel in time, the least you’ll pay in total is ${price}.`
        : `If you don’t cancel in time, the least you’ll pay on top of what you’ve paid already is ${price}.`,
      // one sent very late still says something they can do
      `To stop this payment, cancel ${
        planDate(now) === on ? 'now, because it’s taken later today' : `by the end of ${planDate(daysAfter(payment, -1))} (UK time)`}. Choose “Cancel plan” on Plan and usage, or email ${COMPANY.contactEmail}.`,
    ],
    action: 'See or cancel your plan on Plan and usage:',
  };
}

// What a plan comes with, wherever it is told. Team members are named only while
// they can be invited (ours/README.md, "Team invitations").
export const planIncludes = ({ limits, teamMembers }: PlanDefinition) =>
  `includes up to ${limits.channels} connected channels${teamMembers && teamInvitesOn() ? ', and you can invite your team' : ''}.`;
// Said before and after a move to a plan that pauses the people who were invited.
export const losesTeam = (from: PlanDefinition, to: PlanDefinition) =>
  from.teamMembers && !to.teamMembers && teamInvitesOn()
    ? [`${to.name} doesn’t include team members. When you move, anyone who joined by invitation is paused and can’t open the business.`]
    : [];

// OURS (2026-12-24): a move up is paid for the day it's made, so it can be
// taken back like a first payment; a person does it, because the plan carries on.
export const MOVED_UP_REFUND = `If you change your mind within ${REFUND_DAYS} days of moving to a bigger plan, email ${COMPANY.contactEmail}: we’ll put you back on the plan you had and refund what you paid to move.`;

// What must be read before moving to another plan, and what the email that
// confirms it repeats. today: what is taken now, in minor units, for a move up,
// or the most that is, for one that starts a year; null for one that waits until
// "on", the end of the period.
export function moveAgreement(
  { from, to, today, on, currency }: { from: Offer; to: Offer; today: number | null; on: Date | null; currency: string }
) {
  const price = priceOf(to.minor, currency);
  const { name, limits } = to.plan;
  const when = on ? `on ${planDate(on)}` : `when the ${from.interval} you’ve paid for ends`;
  const early = EARLY_REMINDER_DAYS;
  // only how it is paid for changes
  const same = from.plan === to.plan;
  const year = startsYear(from, to);
  const credit = to.minor - (today ?? 0);
  return [
    ...(today !== null
      ? [
        !year
          ? `You move to ${name} straight away. We take ${priceOf(today, currency)} today: the difference in price for the rest of the ${from.interval} you’ve already paid for.`
          : `${same ? `You start paying for ${name} by the year straight away.` : `You move to ${name}, paid by the year, straight away.`} ${credit > 0
            ? `We take up to ${priceOf(today, currency)} today: ${price} for the year, less at least ${priceOf(credit, currency)} for the rest of the month you’ve already paid for. ` +
              'We work it out to the minute when you confirm, so it can be a few pence less.'
            : `We take ${price} today, for the year.`}`,
        `From ${on ? planDate(on) : `the end of that ${from.interval}`}, ${price} is taken every ${to.interval}. The plan carries on, and so do the payments, until you cancel.`,
      ]
      : [
        same
          ? `Nothing is taken today. You keep paying by the ${from.interval} until the ${from.interval} you’ve paid for ends, and you start paying for ${name} by the ${to.interval} ${when}.`
          : `Nothing is taken today. You keep ${from.plan.name} until the ${from.interval} you’ve paid for ends, and move to ${name} ${when}.`,
        `${price} is taken ${when}, and then every ${to.interval}. The plan carries on, and so do the payments, until you cancel.`,
      ]),
    `${name} ${planIncludes(to.plan)}${
      today === null && limits.channels < from.plan.limits.channels ? ` Until you move, you can’t connect more than ${limits.channels}.` : ''}`,
    ...losesTeam(from.plan, to.plan),
    ...(today === null ? ['You can take this back on the Plan and usage page any time before then.'] : []),
    year && today !== null
      ? `Changed your mind? Choose “Cancel for a full refund” within ${REFUND_DAYS} days. Your plan ends straight away, and we’ll refund everything you’ve paid for the year${credit > 0 ? ': what we take today, and what we take off for the rest of the month' : ''}.`
      : today !== null ? MOVED_UP_REFUND
      : to.interval === 'year'
        ? `Changed your mind once you’ve paid? Choose “Cancel for a full refund” within ${REFUND_DAYS} days of paying for a year and we’ll refund that payment in full.`
        : `The ${REFUND_DAYS} days for a full refund don’t start again when you move to a plan paid by the month.`,
    ...(to.interval === 'year' ? [
      `After those ${REFUND_DAYS} days we don’t refund the rest of the year. You can still cancel, and your plan then ends with the year you’ve paid for.`,
      `We’ll email you two reminders before each later payment for a year: one ${early.first} to ${early.last} days before it, and one ${REMINDER_DAYS.first} to ${REMINDER_DAYS.last} days before it.`,
    ] : []),
    `To cancel, choose “Cancel plan” on the Plan and usage page (${planPage()}) or email ${COMPANY.contactEmail}. You don’t need to give any notice.`,
  ];
}

// starts: the day it starts. firstPayment: the end of the free trial, or null
// when there is no trial and the first payment is taken the day it starts.
// emailed: for the email, which may be read on another day than "today".
// trialPosts: how many posts the trial can schedule for each channel (offers.ts),
// or null for one with no limit.
export function planAgreement(
  { starts, firstPayment, currency, emailed = false, offer = STANDARD_OFFER, trialPosts = null }:
    { starts: Date; firstPayment: Date | null; currency: string; emailed?: boolean; offer?: Offer; trialPosts?: number | null }
): PlanAgreement {
  const price = priceOf(offer.minor, currency);
  const { interval } = offer;
  const yearly = interval === 'year';
  const early = EARLY_REMINDER_DAYS;
  const trial = firstPayment && trialLength(starts, firstPayment);
  const first = trialReminders(trial ?? STANDARD_TRIAL_DAYS);
  const name = brandName();
  const email = COMPANY.contactEmail;
  const paid = firstPayment ?? starts;
  const refundUntil = planDate(refundEnds(paid));
  const today = emailed ? `on ${planDate(starts)}` : `today (${planDate(starts)})`;

  const key = [
    ...(firstPayment
      ? [
        `Your free trial lasts ${trial} days. You pay nothing ${today}.`,
        ...(trialPosts
          ? [`Your free trial includes up to ${trialPostLimit(offer.plan, trialPosts).toLocaleString(pricingDisplay().locale)} scheduled posts. ` +
            'A post to three channels counts as three. This limit ends when your paid plan starts.']
          : []),
        // the trial ends at the time of day it started, so the last day is a part one
        `Unless you cancel before the trial ends, your first payment of ${price} is taken on ${planDate(firstPayment)}. ` +
          `Cancel by the end of ${planDate(daysAfter(firstPayment, -1))} (UK time) to be sure you won’t be charged.`,
        `After that, ${price} is taken every ${interval}. The plan carries on, and so do the payments, until you cancel.`,
        `If you don’t cancel during the trial, the least you’ll pay in total is ${price}.`,
      ]
      : [
        `Your first payment of ${price} is taken ${today}.`,
        `After that, ${price} is taken every ${interval}. The plan carries on, and so do the payments, until you cancel.`,
        `The least you’ll pay in total is ${price}.`,
      ]),
    `To cancel, choose “Cancel plan” on the Plan and usage page (${planPage()}) or email ${email}. You don’t need to give any notice.`,
    `Changed your mind? ${firstPayment ? `Cancel within ${REFUND_DAYS} days of starting, or choose` : 'Choose'} “Cancel for a full refund” within ${REFUND_DAYS} days of ${
      firstPayment ? 'your first payment' : 'starting'}${yearly ? ', or of the day your plan renews for another year' : ''}, and we’ll refund ${
      yearly ? 'that payment' : 'anything you’ve paid'} in full. ${yearly ? 'After that we don’t refund the rest of the year. ' : ''}The full details say more.`,
    yearly
      ? `We’ll email you two reminders before each ${firstPayment ? '' : 'later '}payment: ${
        firstPayment ? `for your first payment, one ${first.early.first} to ${first.early.last} days before it and one ${first.last.first} to ${first.last.last} days before it, and for later payments, ` : ''
        }one ${early.first} to ${early.last} days before it${firstPayment ? '' : ','} and one ${REMINDER_DAYS.first} to ${REMINDER_DAYS.last} days before it.`
      : `We’ll email you a reminder ${firstPayment ? `${first.last.first} to ${first.last.last} days before your first payment, and then ` : ''}before a payment about every six months${
        firstPayment ? ',' : '. Each one comes'} ${REMINDER_DAYS.first} to ${REMINDER_DAYS.last} days before the payment.`,
    'We can change the price. We’d email you at least 30 days before a new price applies to you, so you can cancel first.',
    'Stripe takes the payments for us, securely.',
  ];

  const full: PlanSection[] = [
    {
      heading: 'What you get',
      lines: [
        `${name} ${offer.plan.name}: schedule your own posts and publish them to the channels you connect. It ${planIncludes(offer.plan)}`,
        'It’s an online service you use in a web browser, with an internet connection and your own accounts on the channels you connect. ' +
          'Each channel sets its own rules, and what it allows can change.',
        'It starts as soon as your payment method is accepted, and carries on until your plan ends.',
      ],
    },
    {
      heading: 'Paying',
      lines: [
        `Payments are taken automatically with the payment method you save, in ${currency.toUpperCase()}. We don’t add any other charges. ` +
          'If yours is in another currency, your bank may charge you for converting it.',
        'Stripe handles your card details. We never see the full number.',
      ],
    },
    {
      heading: `Cancelling in the first ${REFUND_DAYS} days`,
      lines: [
        `You can cancel for any reason from the day you start until the end of ${planDate(refundEnds(starts))}.`,
        firstPayment
          ? `You pay nothing during the free trial, so cancelling in it costs nothing. If your first payment has already been taken when you cancel, we’ll refund it in full.`
          : `We’ll refund your ${price} in full.`,
      ],
    },
    ...(firstPayment ? [{
      heading: `Cancelling in the ${REFUND_DAYS} days after your first payment`,
      lines: [
        `If your first payment is taken on ${planDate(firstPayment)}, you can cancel for any reason until the end of ${refundUntil} and we’ll refund your ${price} in full.`,
        yearly ? 'It applies again each time your plan renews for another year, as set out below.' : 'This applies after your first payment only, not after later ones.',
      ],
    }] : []),
    ...(yearly ? [{
      heading: `Cancelling in the ${REFUND_DAYS} days after each renewal`,
      lines: [
        `Each time your plan renews for another year, you can cancel for any reason until the end of the ${REFUND_DAYS}th day after it renews, and we’ll refund that year’s payment in full. We’ll email you the dates on the day it renews.`,
      ],
    }] : []),
    {
      heading: `How the ${REFUND_DAYS}-day refund works`,
      lines: [
        `Choose “Cancel for a full refund” on the Plan and usage page, or email ${email} and tell us you’re cancelling. You don’t need to give a reason or use a form.`,
        'Your plan ends straight away and the money goes back to the card you paid with, within 14 days. We take nothing off for the days you used, and there’s nothing you can do that loses you this right.',
      ],
    },
    {
      heading: 'Cancelling at any other time',
      lines: [
        `Your plan carries on until the end of the ${interval} you’ve paid for, then ends. You won’t be charged for another ${interval}. ` +
          `If your last payment failed, we may still try to take it, because it’s for the ${interval} you’re in.`,
        // the terms, section 8
        yearly ? `We don’t refund the rest of a year once its ${REFUND_DAYS} days are over.` : `If you ask within 120 days of your last payment, we’ll refund at most one month’s fee, once per account, unless we’ve already given you the ${REFUND_DAYS}-day refund. ` +
          `Email ${email} from the email address on your account. A refund ends your plan.`,
      ],
    },
    // only once there is another plan to move to (offers.ts)
    ...(biggerPlansOnSale() ? [{
      heading: 'Changing your plan',
      lines: [
        `You can move to another plan on the Plan and usage page. A bigger plan paid by the ${interval} starts straight away, and you pay the difference for the rest of the ${interval} that day. ` +
          (yearly ? '' : `Paying by the year starts straight away too: you pay for the year that day, less the rest of the month you’ve already paid for, and you have ${REFUND_DAYS} days for a full refund. `) +
          `Any other move happens when the ${interval} you’ve paid for ends, and that’s when the new price is first taken. You can’t change plan during a free trial, only once it has ended.`,
        'We show you what you’ll pay, and when, before you confirm.',
        MOVED_UP_REFUND,
      ],
    }] : []),
    {
      heading: 'Help and complaints',
      lines: [
        `Email ${email} for help, or if something has gone wrong. We’ll reply to a complaint within 5 working days.`,
        'If you’re a private customer, the Consumer Rights Act 2015 says a service must be carried out with reasonable care and skill, ' +
          'and digital content must be as described, fit for purpose and of satisfactory quality. If it isn’t, you may be entitled to have it put right, or to some or all of your money back. ' +
          'Citizens Advice can tell you more: www.citizensadvice.org.uk.',
      ],
    },
    {
      heading: 'Who we are',
      lines: [`${name} is a service of ${companyLine()}`, `Email: ${email}`],
    },
  ];
  return { dates: agreedDates(starts, firstPayment, trialPosts), key, full };
}
