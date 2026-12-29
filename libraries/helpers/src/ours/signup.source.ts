// OURS (2026-12-22): which of our pages or adverts a new account came from.
// The trial buttons on kanosena.com carry one of these labels in their link
// (/auth/trial?from=home). The server reads it when the sign-up page opens and
// it is saved with the account. Nothing is kept in the browser, and nothing
// outside this list is ever saved, so a link can't carry personal details.
// Shared by the frontend and the server. How it works: ours/docs/signup-source.md.

export const SIGNUP_SOURCES = [
  // kanosena.com, one label for each page with a trial button. The site's build
  // makes them from the page's address (signUpLabel in ours/site/build-pages.mjs).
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
  'channel-bluesky',
  'channel-x',
  'channel-telegram',
  'channel-wordpress',
  'channel-listmonk',
  'guide-uk-social-media-calendar',
  'guide-schedule-facebook-and-instagram-posts',
  'guide-best-time-to-post-uk',
  'guide-when-uk-customers-search',
  'guide-see-scheduled-posts',
  'guide-instagram-and-facebook-image-sizes',
  'guide-set-up-a-facebook-page',
  'guide-instagram-safe-zones',
  'guide-link-instagram-to-a-facebook-page',
  'guide-facebook-page-access',
  'guide-change-a-facebook-page-name',
  'guide-google-review-link',
  'guide-reply-to-google-reviews',
  'guide-facebook-and-instagram-qr-codes',
  'guide-uk-awareness-days',
  'guide-ai-social-media-tools-uk',
  'guide-free-social-media-schedulers',
  'guide-hootsuite-and-buffer-alternatives',
  'guide-social-media-management-cost-uk',
  'guide-buffer-pricing-uk',
  'guide-hootsuite-pricing-uk',
  'guide-metricool-pricing-uk',
  'guide-later-pricing-and-alternatives',
  'guide-sprout-social-pricing-and-alternatives',
  'guide-buffer-vs-hootsuite',
  'guide-canva-content-planner',
  'guide-post-to-all-social-media-at-once',
  'guide-post-to-facebook-and-instagram-together',
  'guide-schedule-instagram-stories',
  'guide-social-media-planner-template',
  'guide-social-media-tool-price-calculator',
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
  'trade-nurseries-and-childminders',
  'trade-law-firms',
  'trade-garages',
  'trade-therapists-and-counsellors',
  'trade-builders',
  'trade-vets',
  'trade-banks',
  'trade-financial-advisers',
  'trade-architects',
  'trade-recruiters',
  'trade-manufacturers',
  'trade-mortgage-brokers',
  'trade-care-homes',
  'trade-opticians',
  'trade-funeral-directors',
  'trade-tutors',
  'trade-charities',
  'trade-surveyors',
  'trade-insurance-brokers',
  'trade-car-dealers',
  'trade-driving-instructors',
  'trade-aesthetic-clinics',
  'trade-audiologists',
  'trade-pharmacies',
  'trade-solar-and-heat-pump-installers',
  'trade-electricians',
  'trade-it-support',
  'trade-letting-agents',
  'trade-visitor-attractions',
  'trade-osteopaths-and-chiropractors',
  'trade-childrens-classes',
  'trade-butchers-and-farm-shops',
  'trade-pubs',
  'trade-travel-agents',
  'trade-kitchen-and-bathroom-showrooms',
  'trade-bed-and-furniture-shops',
  'trade-hauliers-and-couriers',
  // the free page on app.kanosena.com (ours/docs/three-posts.md)
  'three-posts',
  // adverts: the place we advertise and a version (pages: ours/site/pages/adverts.mjs)
  'ad-facebook-a',
  'ad-facebook-b',
  // goes to the three posts page
  'ad-facebook-c',
  'ad-instagram-a',
  'ad-instagram-b',
  'ad-google-a',
  'ad-google-b',
  'ad-chatgpt-a',
  'ad-chatgpt-b',
  'ad-linkedin-a',
  'ad-linkedin-b',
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
