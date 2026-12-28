// OURS (2026-12-28): the cookie question, in the same words on kanosena.com
// and in the app (ours/docs/visitors.md). The privacy policy says the rest.
import type { Purpose } from '@gitroom/helpers/ours/cookie.choice';
import { brand } from '@gitroom/frontend/ours/brand/brand';

export const choiceWords = {
  title: 'Can we use cookies?',
  intro: {
    analytics: `We’d like to see which pages you open and what you click, to make ${brand.name} better. Never what you type or post.`,
    adverts: 'We’d like to tell OpenAI if its advert leads to an account, a free trial or a payment. Never your name or email.',
  } satisfies Record<Purpose, string>,
  options: {
    analytics: 'See how I use the website and app',
    adverts: 'Tell OpenAI what its advert led to',
  } satisfies Record<Purpose, string>,
  allow: 'Allow',
  refuse: 'No thanks',
  choose: 'Choose',
  save: 'Save my choice',
  change: 'Change your mind at any time in Cookie settings, at the bottom of the page.',
  privacy: 'Privacy policy',
  settings: 'Cookie settings',
};
