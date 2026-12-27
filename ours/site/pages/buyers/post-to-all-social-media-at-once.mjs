// OURS (2026-12-27): Post to all your social media at once (/guides/post-to-all-social-media-at-once/). The rules at the top of
// compare.mjs apply here too.
import { BASICS_PATH, answers, faq, hero, sourceList, steps, table } from '../basics.mjs';
import { PRICES_PATH, RATES, inPounds } from '../compare.mjs';

export const CHECKED = '27/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'post-to-all-social-media-at-once/',
  name: 'Post to all your social media at once',
  short: 'Which tools post to which networks, so you can pick one that covers yours.',
};

export function page(esc, { hubPath, accountsPath, price, trialShort, allPlans, tiers }) {
  return {
    ...guide,
    title: 'Post to all your social media at once',
    description: 'To be written. Which tools post to which networks, so you can pick one that covers yours. Which tools post to which networks, so you can pick one that covers yours.',
    heroContent: hero(esc, { h1Html: 'Post to all your social media at once', lede: 'To be written.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, one of the tools on this page, so weigh our view with that in mind.` }),
    body: '',
  };
}
