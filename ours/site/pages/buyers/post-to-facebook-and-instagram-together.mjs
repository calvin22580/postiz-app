// OURS (2026-12-27): Post to Facebook and Instagram together (/guides/post-to-facebook-and-instagram-together/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'post-to-facebook-and-instagram-together/',
  name: 'Post to Facebook and Instagram together',
  short: 'One post on both, step by step, and what to change between them.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Post to Facebook and Instagram together',
    description: 'To be written. One post on both, step by step, and what to change between them. One post on both, step by step, and what to change between them.',
    heroContent: hero(esc, { h1Html: 'Post to Facebook and Instagram together', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
