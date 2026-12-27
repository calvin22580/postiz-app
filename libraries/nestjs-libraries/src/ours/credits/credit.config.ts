// OURS: AI credits (22/12/2026). One balance a business spends on the paid AI
// tools and on posts that cost us money, and a daily limit on what those tools
// may cost us across every business.
// OURS (2026-12-27): one credit is a penny. A plan includes some each month
// (OURS_AI_CREDITS=true), and a paying business can buy more
// (OURS_CREDIT_SALES=true). Both are off unless switched on. The book is kept
// here; Autumn only takes the payment for a top-up (credit.top.ups.ts).
import { PHOTO_EDIT_FEATURE, PHOTO_REQUEST_CHECK_FEATURE } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import { advertCreditUses, PHOTO_ADVERT_FEATURE } from '@gitroom/nestjs-libraries/ours/photos/adverts/advert.config';
import { autumnMode, trialOnlyMode } from '@gitroom/nestjs-libraries/ours/plans/plans.config';

// The paid tools, by their feature name in the cost log (ours_ai_usage). Each
// says itself how many credits a job takes. Photo touch-ups take none: the
// plan counts them its own way for now, but they share the daily limit.
export const CREDIT_TOOLS = [PHOTO_ADVERT_FEATURE, PHOTO_EDIT_FEATURE] as const;
export type CreditTool = (typeof CREDIT_TOOLS)[number];

// every feature of the paid AI tools, for the daily limit
export const DAILY_LIMIT_FEATURES = [...CREDIT_TOOLS, PHOTO_REQUEST_CHECK_FEATURE];

// How long a job's credits stay held if it never says how it went. Longer
// than the slowest job (EDIT_STALE_AFTER_MS, five minutes). A slower tool
// says how long itself (CreditService.hold).
export const HOLD_EXPIRES_MS = 15 * 60 * 1000;

const amount = (value: string | undefined) => {
  const n = Number((value || '').trim() || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

// credits a plan includes each month, or a trial for the whole of it
// (Calvin, 25/12/2026). The test plans get Standard's.
const INCLUDED: Record<string, number> = {
  trial: 100, scheduler_standard: 600, scheduler_team: 1200, scheduler_pro: 2000, scheduler_ultimate: 4500,
};
export const includedCredits = (plan: string, env: NodeJS.ProcessEnv = process.env) =>
  (env.OURS_AI_CREDITS === 'true' ? INCLUDED[plan] ?? INCLUDED.scheduler_standard : 0);

// What can be bought: one-off payments, never repeated. The ids are the plans
// in ours/autumn/catalogue.ts (catalogue.spec.ts checks they match), and each
// costs the same number in every currency, as our plans do.
export const CREDIT_PACKS = [500, 1000, 2500].map((credits) => ({ id: `credits_${credits}`, credits, minor: credits }));
export type CreditPack = (typeof CREDIT_PACKS)[number];
export const findPack = (id: string) => CREDIT_PACKS.find((pack) => pack.id === id);

// What a credit buys, for the price list on Plan and usage. Each tool adds its
// own lines, and only while it is switched on.
export const creditUses = (env: NodeJS.ProcessEnv = process.env): { name: string; credits: number }[] => [...advertCreditUses(env)];

// Only through Autumn, while new plans are sold at all, and never with nothing
// to spend them on. Whether one business may buy depends on its plan too
// (AutumnSubscription.buyCredits).
export const creditSalesOpen = (env: NodeJS.ProcessEnv = process.env) =>
  env.OURS_CREDIT_SALES === 'true' && autumnMode(env) && !trialOnlyMode(env) && creditUses(env).length > 0;
// "paused" sells no more, and everyone keeps, sees and can use what they have
export const creditsOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.OURS_AI_CREDITS === 'true' || ['true', 'paused'].includes(env.OURS_CREDIT_SALES || '');

// the most top-ups can cost in a calendar month: to start with, and at all
export const MONTHLY_CAP_MINOR = 5000;
export const HIGHEST_CAP_MINOR = 50_000;

// How long a payment is looked for after an admin goes to pay: Stripe's page
// closes after a day.
export const LOOK_FOR_PAYMENT_MS = 25 * 60 * 60 * 1000;

// the most the paid AI tools may cost us in a day, in US dollars, as the
// providers charge
export const dailyLimitUsd = (env: NodeJS.ProcessEnv = process.env) => amount(env.OURS_AI_TOOLS_DAILY_USD);
