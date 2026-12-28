// OURS (2026-12-28): Giveaway rules maker (/guides/giveaway-rules/).
import { BASICS_PATH, hero } from '../basics.mjs';

export const CHECKED = '28/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'giveaway-rules/',
  name: 'Giveaway rules maker',
  short: 'Answer a few questions and get terms, a post and a winner’s record for a free prize draw.',
};
export const files = { scripts: ['giveaway-rules'], styles: ['giveaway-rules'] };

export function page(esc) {
  return {
    ...guide,
    title: 'Giveaway rules maker | Kanosena',
    description: 'Answer a few questions and get terms, a post and a winner’s record for a free prize draw. Answer a few questions and get terms, a post and a winner’s record for a free prize draw.',
    heroContent: hero(esc, { h1Html: 'Giveaway rules maker', lede: 'Answer a few questions and get terms, a post and a winner’s record for a free prize draw.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, a tool for scheduling posts.` }),
    body: '',
  };
}
