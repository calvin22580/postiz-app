// OURS (2026-12-28): tells OpenAI that one of our ChatGPT adverts led to an
// account, a free trial or a payment (its Conversions API, ours/docs/visitors.md).
// It gets its own click reference back, what happened, when, and the plan with
// its price. Never a name, an email, an IP address, a browser or anything a
// customer wrote.
import { Logger } from '@nestjs/common';
import { openAiAds } from './ad.results.config';

const API = 'https://bzr.openai.com/v1/events';
const ANSWER_TIMEOUT = 8000;
// It takes nothing that happened more than 7 days ago. An hour less, to be sure.
export const SEND_WINDOW = (7 * 24 - 1) * 60 * 60_000;

type Env = Record<string, string | undefined>;

export type AdResult = {
  // the same on every try, so OpenAI counts it once
  id: string;
  type: 'registration_completed' | 'checkout_started' | 'trial_started' | 'subscription_created';
  clickId: string;
  happenedAt: Date;
  planId: string | null;
  amount: number | null;
  currency: string | null;
};

// The kind of details OpenAI expects with each event.
const DATA_TYPE = {
  registration_completed: 'customer_action',
  checkout_started: 'contents',
  trial_started: 'plan_enrollment',
  subscription_created: 'plan_enrollment',
} satisfies Record<AdResult['type'], string>;

export const openAiEvent = ({ id, type, clickId, happenedAt, planId, amount, currency }: AdResult, env: Env = process.env) => ({
  id,
  type,
  timestamp_ms: +happenedAt,
  oppref: clickId,
  source_url: `${env.FRONTEND_URL}${type === 'registration_completed' ? '/auth/trial' : '/plan'}`,
  action_source: 'web',
  // not for choosing which adverts that person sees later
  opt_out: true,
  data: {
    type: DATA_TYPE[type],
    ...(DATA_TYPE[type] === 'plan_enrollment' && planId && { plan_id: planId }),
    ...(amount !== null && currency && { amount, currency: currency.toUpperCase() }),
  },
});

// True once OpenAI has it. One at a time: one it refuses fails its whole batch.
// Only the status is logged.
export async function tellOpenAi(result: AdResult) {
  const ads = openAiAds();
  if (!ads) return false;
  let reason = 'no answer';
  try {
    const response = await fetch(`${API}?pid=${encodeURIComponent(ads.pixel)}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ANSWER_TIMEOUT),
      headers: { Authorization: 'Bearer ' + ads.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ validate_only: false, events: [openAiEvent(result)] }),
    });
    if (response.ok) return true;
    reason = `status ${response.status}`;
  } catch {
    // Neither a network error nor a reply is safe to pass on.
  }
  Logger.warn(`OpenAI ads: ${result.type} wasn’t accepted (${reason}).`, 'OpenAiAds');
  return false;
}
