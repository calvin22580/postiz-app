// OURS (2026-12-27): Social media tool price calculator (/guides/social-media-tool-price-calculator/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'social-media-tool-price-calculator/',
  name: 'Social media tool price calculator',
  short: 'Say how many accounts and people you have, and see what each tool costs in pounds.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Social media tool price calculator',
    description: 'To be written. Say how many accounts and people you have, and see what each tool costs in pounds. Say how many accounts and people you have, and see what each tool costs in pounds.',
    heroContent: hero(esc, { h1Html: 'Social media tool price calculator', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
