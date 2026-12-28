// OURS (2026-12-22): the trial sign-up form, told by the server whether the
// free trial starts with a card. It does when Autumn does the billing: the
// card is taken on the plan page after signing in, never on this form.
import { signupSource, signupSourceOn } from '@gitroom/helpers/ours/signup.source';
import { isPhotoPostsEnabled } from '@gitroom/nestjs-libraries/ours/photo-posts/photo.posts.plan';
import { closedCountries, EEA } from '@gitroom/nestjs-libraries/ours/plans/autumn/countries';
import { TrialRegistration as Form } from './trial.registration';

export const trialTakesCard = (env: Record<string, string | undefined> = process.env) =>
  env.OURS_BILLING_MODE === 'autumn';

// OURS (2026-12-24): the plan page refuses these countries, so say so first.
export const trialClosedInEurope = (env: Record<string, string | undefined> = process.env) =>
  trialTakesCard(env) && EEA.some((country) => closedCountries(env).includes(country));

// OURS (2026-12-22): the label from the link they followed (from=), read here
// on the server. A label on our list, or 'unknown'; undefined while off.
export const trialSource = (from: unknown, env: Record<string, string | undefined> = process.env) =>
  signupSourceOn(env) ? signupSource(from) : undefined;

export const TrialRegistration = ({ from }: { from?: unknown }) => (
  <Form takesCard={trialTakesCard()} closedInEurope={trialClosedInEurope()} source={trialSource(from)} photoPosts={isPhotoPostsEnabled()} />
);
