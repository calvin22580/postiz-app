// OURS (2026-12-24): what is sold through Autumn: the four scheduler plans,
// each paid by the month or once a year. The ids are the plans in
// ours/autumn/catalogue.ts (catalogue.spec.ts checks they match). Standard by
// the month is the one on sale since launch; the rest go on sale together with
// OURS_BIGGER_PLANS=true (ours/docs/autumn-billing.md, "The bigger plans").
// A plan someone already has is recognised whatever that switch says.
import type { PlanDefinition } from '../plans.config';
import { SCHEDULER_PLANS, SCHEDULER_STANDARD } from '../scheduler.plans';

export type Offer = {
  // the plan's id in Autumn
  id: string;
  // its name and limits, the same by the month and by the year
  plan: PlanDefinition;
  interval: 'month' | 'year';
  // what one payment is, in minor units: the same amount in each currency
  minor: number;
};

// a year of each, paid once, as upstream prices it (pricing.ts year_price)
const YEARLY: Record<string, number> = { Standard: 27800, Team: 37400, Pro: 47000, Ultimate: 95000 };

export const OFFERS: Offer[] = SCHEDULER_PLANS.flatMap((plan): Offer[] => {
  const name = plan.name.toLowerCase();
  return [
    { id: plan === SCHEDULER_STANDARD ? name : `${name}_month`, plan, interval: 'month', minor: plan.monthlyPence! },
    { id: `${name}_year`, plan, interval: 'year', minor: YEARLY[plan.name] },
  ];
});
export const STANDARD_OFFER = OFFERS[0];

export const findOffer = (id: string | null | undefined) => OFFERS.find((offer) => offer.id === id);
export const isOurPlan = (id: string | null | undefined) => !!findOffer(id);
// for words about a plan that is there: one not saved yet reads as Standard
export const offerOf = (id: string | null | undefined) => findOffer(id) ?? STANDARD_OFFER;

// OURS (2026-12-27): how many posts a free trial can schedule, for each channel
// its plan includes (Calvin, 27/12/2026): a post a day for a month. Kept with the
// trial when it starts, so a change here never reaches one already running, and
// one from before the limit has none.
export const TRIAL_POSTS_PER_CHANNEL = 30;
export const trialPostLimit = ({ limits }: PlanDefinition, perChannel: number) => limits.channels * perChannel;

export const biggerPlansOnSale = (env: NodeJS.ProcessEnv = process.env) => env.OURS_BIGGER_PLANS === 'true';
export const offersOnSale = (env: NodeJS.ProcessEnv = process.env) => (biggerPlansOnSale(env) ? OFFERS : [STANDARD_OFFER]);

// Moving up, to a bigger plan paid at the same interval, happens today, and so
// does starting to pay by the year. Every other move waits for the end of what
// is paid for: to a smaller plan, or from paying by the year to paying by the month.
export const isMoveUp = (from: Offer, to: Offer) => from.interval === to.interval && to.minor > from.minor;

// From paying by the month to paying by the year, for any plan. Never booked for
// later: Stripe then keeps the day the monthly plan started, so the first year
// is cut short and costs less than we say (found on Autumn's test side, 24/12/2026).
export const startsYear = (from: Offer, to: Offer) => from.interval === 'month' && to.interval === 'year';
