// OURS (2026-12-28): the cookie pop-up, in the same words on kanosena.com and
// in the app (ours/docs/visitors.md). The privacy policy says the rest.
import type { Purpose } from '@gitroom/helpers/ours/cookie.choice';
import { brand } from '@gitroom/frontend/ours/brand/brand';

export const choiceWords = {
  title: `Allow cookies on ${brand.name}?`,
  intro: 'We use cookies to run our website and app and, if you allow it, to improve them and measure our adverts.',
  necessary: { name: 'Necessary cookies', about: 'keep you signed in and remember your choices.' },
  // only what is switched on is named
  optional: {
    name: 'Optional cookies',
    about: {
      analytics: 'PostHog shows us which pages you open, how far you scroll and what you click, never what you type or post.',
      adverts: 'We tell OpenAI if its advert leads to an account, a free trial or a payment, never your name or email.',
    } satisfies Record<Purpose, string>,
  },
  refuse: 'Decline optional',
  accept: 'Allow all',
  // Cookie settings: one answer for each
  options: {
    analytics: 'PostHog: see how I use the website and app',
    adverts: 'OpenAI: tell it what its advert led to',
  } satisfies Record<Purpose, string>,
  save: 'Save my choices',
  change: 'Change your mind, or choose one by one, at any time in Cookie settings at the bottom of the page.',
  privacy: 'Privacy policy',
  settings: 'Cookie settings',
};
