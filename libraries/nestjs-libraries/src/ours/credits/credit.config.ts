// OURS: AI credits (22/12/2026). One monthly pot a business spends on the
// paid AI tools, and a daily limit on what those tools may cost us across
// every business. Until Autumn holds the pot (billing's catalogue change),
// its size is one setting for everyone. Both settings default to nothing, so
// no paid tool runs until somebody has chosen the amounts.
import { PHOTO_EDIT_FEATURE, PHOTO_REQUEST_CHECK_FEATURE } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { PHOTO_ADVERT_FEATURE } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';

// What each tool costs in credits. The key is also the tool's feature name in
// the cost log (ours_ai_usage). Photo touch-ups take none: the plan counts
// them its own way for now, but they share the daily limit.
export const CREDIT_TOOLS = {
  [PHOTO_ADVERT_FEATURE]: { credits: 5 },
  [PHOTO_EDIT_FEATURE]: { credits: 0 },
} as const;
export type CreditTool = keyof typeof CREDIT_TOOLS;

// every feature of the paid AI tools, for the daily limit
export const DAILY_LIMIT_FEATURES = [...Object.keys(CREDIT_TOOLS), PHOTO_REQUEST_CHECK_FEATURE];

// How long a job's credits stay held if it never says how it went. Longer
// than the slowest job (EDIT_STALE_AFTER_MS, five minutes).
export const HOLD_EXPIRES_MS = 15 * 60 * 1000;

const amount = (value: string | undefined) => {
  const n = Number((value || '').trim() || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// credits a business gets each month (or for its whole trial)
export const monthlyCredits = (env: NodeJS.ProcessEnv = process.env) => Math.floor(amount(env.OURS_AI_CREDITS));

// the most the paid AI tools may cost us in a day, in US dollars, as the
// providers charge
export const dailyLimitUsd = (env: NodeJS.ProcessEnv = process.env) => amount(env.OURS_AI_TOOLS_DAILY_USD);
