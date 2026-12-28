// OURS (2026-12-28): Holiday opening hours maker (/guides/holiday-opening-hours/).
import { BASICS_PATH, hero } from '../basics.mjs';

export const CHECKED = '28/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'holiday-opening-hours/',
  name: 'Holiday opening hours maker',
  short: 'Say when you’re open over a bank holiday, and get a notice for the door and pictures and words to post.',
};
export const files = { scripts: ['holiday-opening-hours'], styles: ['holiday-opening-hours'] };

export function page(esc) {
  return {
    ...guide,
    title: 'Holiday opening hours maker | Kanosena',
    description: 'Say when you’re open over a bank holiday, and get a notice for the door and pictures and words to post. Say when you’re open over a bank holiday, and get a notice for the door and pictures and words to post.',
    heroContent: hero(esc, { h1Html: 'Holiday opening hours maker', lede: 'Say when you’re open over a bank holiday, and get a notice for the door and pictures and words to post.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, a tool for scheduling posts.` }),
    body: '',
  };
}
