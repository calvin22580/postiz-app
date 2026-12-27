// OURS (2026-12-27): Later: UK prices and alternatives (/guides/later-pricing-and-alternatives/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'later-pricing-and-alternatives/',
  name: 'Later: UK prices and alternatives',
  short: 'What Later costs in pounds, its limits, and what else to look at.',
};

// What each paid plan costs before tax, for the price calculator: the monthly
// price and the monthly price when you pay for a year, or null when the plan
// doesn't stretch to that many accounts or people.
export const quotes = [
  // { tool: 'Buffer', plan: 'Essentials', currency: '$', addsVat: true, note: '', quote: (accounts, people) => (people > 1 ? null : { monthly: 6 * accounts, yearly: 5 * accounts }) },
];

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Later: UK prices and alternatives',
    description: 'To be written. What Later costs in pounds, its limits, and what else to look at. What Later costs in pounds, its limits, and what else to look at.',
    heroContent: hero(esc, { h1Html: 'Later: UK prices and alternatives', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
