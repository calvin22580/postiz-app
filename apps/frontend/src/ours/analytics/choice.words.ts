// OURS (2026-12-28): the cookie question, in the same words on kanosena.com
// and in the app (ours/docs/visitors.md). The privacy policy says the rest.
import type { Purpose } from '@gitroom/helpers/ours/cookie.choice';
import { brand } from '@gitroom/frontend/ours/brand/brand';

export const choiceWords = {
  title: 'Can we use cookies?',
  intro: {
    analytics: `We’d like to see which pages you open and what you click, so we can make ${brand.name} better. We never record what you type, your posts or your screen.`,
    adverts:
      'You came from our advert in ChatGPT. We’d like to tell OpenAI if it leads to an account, a free trial or a payment. We don’t send your name or email.',
  } satisfies Record<Purpose, string>,
  options: {
    analytics: 'See how I use the website and app',
    adverts: 'Tell OpenAI what its advert led to',
  } satisfies Record<Purpose, string>,
  allow: 'Allow',
  refuse: 'No thanks',
  choose: 'Choose',
  save: 'Save my choice',
  change: 'You can change this at any time in Cookie settings, at the bottom of the page.',
  privacy: 'Privacy policy',
  settings: 'Cookie settings',
};
