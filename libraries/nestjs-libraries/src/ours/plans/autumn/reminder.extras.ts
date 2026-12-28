// OURS (2026-12-28): what the reminder before a payment says after everything it
// must (notices.ts, remind): the refund a first payment comes with, and what
// they've had so far. Smaller and last, because the law wants its own words
// together and more prominent than any others (section 259 of the Act).
// Never in the notice of the 14 days for a refund (refundNotice), which has to
// be given apart from any other information (section 266).
import { AutumnRepository, inTrialPeriod, PlanMoment } from './autumn.repository';
import { countMore, countPosts, RunningLowRepository } from '../../running-low/running.low.repository';
import { planDate, priceOf, refundEnds } from './agreement';
import { Offer } from './offers';

// The reminder waits this long for each of these, then goes without it.
const EXTRA_TIMEOUT = 2000;

// The same words as in what they agreed to (planAgreement).
export const refundPromise = (payment: Date, offer: Offer, currency: string) =>
  `If your first payment is taken on ${planDate(payment)}, you can cancel for any reason until the end of ${planDate(refundEnds(payment))} and we’ll refund your ${priceOf(offer.minor, currency)} in full.`;

export const soFarLine = (sent: number, scheduled: number) => {
  const waiting = scheduled === 1 ? 'is scheduled' : 'are scheduled';
  if (!sent) return scheduled ? `${scheduled} of your posts ${waiting}.` : null;
  return `So far, ${sent} of your posts ${sent === 1 ? 'has' : 'have'} gone out${scheduled ? ` and ${scheduled} more ${waiting}` : ''}.`;
};

// Nothing for a business with a repeating post: those are in neither count, so
// the numbers would be too low without a word about it (ours/docs/running-low.md).
async function postsSoFar(posts: RunningLowRepository, organizationId: string) {
  const [sent, scheduled, repeating] = await Promise.all([
    posts.goneOut(organizationId), posts.scheduled(organizationId, new Date()), posts.repeats(organizationId),
  ]);
  return repeating.length ? null : soFarLine(countPosts(sent), countMore(sent, scheduled));
}

// Never throws and never takes long.
async function orNothing(line: () => Promise<string | null>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([line(), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), EXTRA_TIMEOUT); })]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function reminderExtras(
  { plans, posts, organizationId, plan, payment, offer, currency }: {
    plans: AutumnRepository; posts: RunningLowRepository; organizationId: string;
    plan: Pick<PlanMoment, 'trialEndsAt' | 'periodEnd'> & { planStartedAt: Date | null }; payment: Date; offer: Offer; currency: string;
  }
) {
  const lines = await Promise.all([
    // not when it would be turned down (subscription.ts, refund)
    orNothing(async () => inTrialPeriod(plan) && !(await plans.reversalHold(organizationId, plan.planStartedAt))
      ? refundPromise(payment, offer, currency) : null),
    orNothing(() => postsSoFar(posts, organizationId)),
  ]);
  return lines.filter(Boolean).map((line) => `<p style="font-size:13px;color:#5B5670;">${line}</p>`).join('');
}
