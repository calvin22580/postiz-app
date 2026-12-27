// OURS (2026-12-27): How to schedule Instagram Stories (/guides/schedule-instagram-stories/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'schedule-instagram-stories/',
  name: 'How to schedule Instagram Stories',
  short: 'What you can schedule, what you can’t, and how to do it for free.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'How to schedule Instagram Stories',
    description: 'To be written. What you can schedule, what you can’t, and how to do it for free. What you can schedule, what you can’t, and how to do it for free.',
    heroContent: hero(esc, { h1Html: 'How to schedule Instagram Stories', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
