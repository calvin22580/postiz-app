// OURS (2026-12-22): which of our pages or adverts a new account came from.
// The trial buttons on kanosena.com carry one of these labels in their link
// (/auth/trial?from=home). The server reads it when the sign-up page opens and
// it is saved with the account. Nothing is kept in the browser, and nothing
// outside this list is ever saved, so a link can't carry personal details.
// Shared by the frontend and the server. How it works: ours/docs/signup-source.md.

export const SIGNUP_SOURCES = [
  // kanosena.com, one label for each page, for its trial button. Some pages
  // and all the buttons are still to come.
  'home',
  'about',
  'updates',
  'sample-week',
  'connected-accounts',
  'ai-assistants',
  'ai-chatgpt',
  'ai-claude',
  'ai-claude-code',
  'ai-codex',
  'ai-mcp',
  'channel-facebook',
  'channel-instagram',
  'channel-tumblr',
  'channel-discord',
  'guide-calendar',
  'guide-schedule-posts',
  'guide-best-time',
  'guide-free-schedulers',
  'guide-hootsuite-buffer',
  'guide-costs',
  'trades',
  'trade-restaurants-and-cafes',
  'trade-hair-and-beauty-salons',
  'trade-tradespeople',
  'trade-roofers',
  'trade-estate-agents',
  'trade-accountants',
  'trade-dental-practices',
  'trade-independent-shops',
  'trade-gyms-and-studios',
  'trade-gardeners-and-landscapers',
  'trade-pet-businesses',
  'trade-photographers-and-weddings',
  'trade-bnbs-and-holiday-lets',
  // adverts
  'ad-facebook-a',
  'ad-facebook-b',
  'ad-instagram-a',
  'ad-instagram-b',
] as const;

export const UNKNOWN_SOURCE = 'unknown';

// The usage counter row that holds it: this period, with the label as metric.
export const SIGNUP_SOURCE_PERIOD = 'signupSource';

export type SignupSource = (typeof SIGNUP_SOURCES)[number] | typeof UNKNOWN_SOURCE;

// Off by default. The privacy policy's wording for it is switched on first
// (signupSource in legal.defaults.json).
export const signupSourceOn = (env: Record<string, string | undefined> = process.env) =>
  env.OURS_SIGNUP_SOURCE === 'true';

export const signupSource = (value: unknown): SignupSource =>
  SIGNUP_SOURCES.find((source) => source === value) ?? UNKNOWN_SOURCE;
