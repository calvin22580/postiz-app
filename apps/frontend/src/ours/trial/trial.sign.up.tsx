// OURS (2026-12-22): the trial sign-up form, told by the server whether the
// free trial starts with a card. It does when Autumn does the billing: the
// card is taken on the plan page after signing in, never on this form.
import { TrialRegistration as Form } from './trial.registration';

export const trialTakesCard = (env: Record<string, string | undefined> = process.env) =>
  env.OURS_BILLING_MODE === 'autumn';

export const TrialRegistration = () => <Form takesCard={trialTakesCard()} />;
