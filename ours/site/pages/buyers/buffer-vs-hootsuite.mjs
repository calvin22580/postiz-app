// OURS (2026-12-27): Buffer or Hootsuite? (/guides/buffer-vs-hootsuite/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'buffer-vs-hootsuite/',
  name: 'Buffer or Hootsuite?',
  short: 'Which one suits a small UK business, with both prices in pounds.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Buffer or Hootsuite?',
    description: 'To be written. Which one suits a small UK business, with both prices in pounds. Which one suits a small UK business, with both prices in pounds.',
    heroContent: hero(esc, { h1Html: 'Buffer or Hootsuite?', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
