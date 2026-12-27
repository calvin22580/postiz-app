// OURS (2026-12-27): Free social media planner template (/guides/social-media-planner-template/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'social-media-planner-template/',
  name: 'Free social media planner template',
  short: 'A spreadsheet for a small UK business, with the 2027 dates already in it.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Free social media planner template',
    description: 'To be written. A spreadsheet for a small UK business, with the 2027 dates already in it. A spreadsheet for a small UK business, with the 2027 dates already in it.',
    heroContent: hero(esc, { h1Html: 'Free social media planner template', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
