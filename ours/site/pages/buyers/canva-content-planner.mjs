// OURS (2026-12-27): Canva’s Content Planner (/guides/canva-content-planner/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'canva-content-planner/',
  name: 'Canva’s Content Planner',
  short: 'What it can schedule, what it costs in the UK and when you’d want something else.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Canva’s Content Planner',
    description: 'To be written. What it can schedule, what it costs in the UK and when you’d want something else. What it can schedule, what it costs in the UK and when you’d want something else.',
    heroContent: hero(esc, { h1Html: 'Canva’s Content Planner', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
