// OURS (2026-12-28): Make your own UK dates calendar (/guides/make-a-dates-calendar/).
import { BASICS_PATH, hero } from '../basics.mjs';

export const CHECKED = '28/12/2026';

// The card on the guides hub.
export const guide = {
  path: BASICS_PATH + 'make-a-dates-calendar/',
  name: 'Make your own UK dates calendar',
  short: 'Pick your nation and the days you care about, then download the calendar or add it to your phone.',
};
export const files = { scripts: ['make-a-dates-calendar'], styles: ['make-a-dates-calendar'] };

export function page(esc) {
  return {
    ...guide,
    title: 'Make your own UK dates calendar | Kanosena',
    description: 'Pick your nation and the days you care about, then download the calendar or add it to your phone. Pick your nation and the days you care about, then download the calendar or add it to your phone.',
    heroContent: hero(esc, { h1Html: 'Make your own UK dates calendar', lede: 'Pick your nation and the days you care about, then download the calendar or add it to your phone.', ctas: '', small: `Checked on ${CHECKED}. We make Kanosena, a tool for scheduling posts.` }),
    body: '',
  };
}
