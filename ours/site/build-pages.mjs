// OURS (2026-12-16): assembles the home and sample templates with the shared site frame.
// Builds the kanosena.com guide pages ("Social media for your trade")
// from pages/trades.mjs, pages/industries.mjs and pages/roofers.mjs, the free guides for any trade from
// pages/basics.mjs, pages/howtos.mjs, pages/facebook.mjs, pages/reviews.mjs and pages/awareness.mjs, the comparisons from pages/compare.mjs and pages/buyers.mjs, the pages adverts open from pages/adverts.mjs, the company pages (About us, Connected accounts,
// Updates, the app page) from pages/company.mjs, the legal pages (privacy, terms, data
// deletion) from the app's own legal components via pages/legal.mjs, and the
// sitemap. The output is plain static
// HTML that is committed under public/, so deploying needs no build step.
//
//   node ours/site/build-pages.mjs                  what goes live before sign-up opens
//   node ours/site/build-pages.mjs --sign-up open --out <a copy of public>   what goes live when it does
//   Add --plans all for the same with the bigger plans and paying by the year.
//
// Run it after editing a guide, pages/company.mjs or the app's
// legal pages (apps/frontend/src/ours/legal), then commit the changed files.
// Update lastModified() when a page changes (sitemap + dateModified).
// Details: ours/site/README.md
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { unreleased } from './pages/professions.mjs';
import { trades, hub, CHECKED } from './pages/trades.mjs';
import { COMPANY, connectable as available, notYetLine, promises, platforms, updates } from './pages/company.mjs';
import { AI_PATH, assistantPage, connectionPrompt, guides } from './pages/assistants.mjs';
import { calendar, monthOf, otherMonths } from './pages/calendar.mjs';
import { businesses } from './pages/showcase.mjs';
import { PHOTO_CHANNELS, PHOTO_LIMIT, storyFacts, storyStage, storySteps, storyUpdate, storyWords } from './pages/photo-story.mjs';
import { channelPage, channelPath, examples } from './pages/channels.mjs';
import { AWARENESS_PATH, BASICS_PATH, CALENDAR_FILE, CALENDAR_PATH, SCHEDULE_PATH, TIMES_PATH, basics, basicsPages, calendarCsv, calendarIcs } from './pages/basics.mjs';
import { SAFE_PATH, howtos, howtosPages } from './pages/howtos.mjs';
import { facebookGuides, facebookPages } from './pages/facebook.mjs';
import { QR_PATH, reviewGuides, reviewPages } from './pages/reviews.mjs';
import { AWARENESS_FILE, awarenessDays, awarenessGuides, awarenessPages } from './pages/awareness.mjs';
import { HUB_PATH, ROOFERS_PATH, guideMain, hubMain } from './pages/guide.mjs';
import { INDUSTRIES_CHECKED, industries } from './pages/industries.mjs';
import { comparePages, comparisons } from './pages/compare.mjs';
import { CALCULATOR_PATH, buyerGuides, buyerPages } from './pages/buyers.mjs';
import { freeTools, toolExtras, toolFiles, toolPages } from './pages/tools.mjs';
import { EMBED_PATH } from './pages/tools/make-a-dates-calendar.mjs';
import { START_PATH, advertPages, adverts } from './pages/adverts.mjs';
import { cards } from './share-cards.mjs';
import { roofers } from './pages/roofers.mjs';
import { renderLegalPages } from './pages/legal.mjs';
import { VISITORS_SCRIPT, buildVisitors } from './pages/visitors.bundle.mjs';

const ORIGIN = 'https://kanosena.com';
const ABOUT_PATH = '/about/';
const ACCOUNTS_PATH = '/connected-accounts/';
const UPDATES_PATH = '/updates/';
const APP_PATH = '/app/';
const PRIVACY_PATH = '/privacy/';
const TERMS_PATH = '/terms/';
const DELETION_PATH = '/data-deletion/';
const channelPaths = available.map(channelPath);
// Self-service sign-up in the app. OURS (2026-12-22): only publish links to it once sign-up is open.
const TRIAL_URL = 'https://app.kanosena.com/auth/trial';
// The legal pages keep the header Google's branding review saw (legalFrame below).
const ACCESS_URL = 'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena';
// The new look changed what every page shows on 25/12/2026.
// Only significant page edits change the date. Shared navigation can change separately.
const lastModified = (path) => ({
  '/': '2026-12-30',
  '/sample-week/': '2026-12-27',
  ...Object.fromEntries(channelPaths.map(url => [url, '2026-12-30'])),
  '/channels/x/': '2026-12-30',
  '/channels/telegram/': '2026-12-30',
  ...Object.fromEntries(adverts.map(({ slug }) => [`${START_PATH}${slug}/`, '2026-12-29'])),
  [ACCOUNTS_PATH]: '2026-12-29',
  [UPDATES_PATH]: '2026-12-29',
  ...Object.fromEntries(trades.map(t => [HUB_PATH + t.slug + '/', '2026-12-30'])),
  [HUB_PATH + 'vets/']: '2026-12-30',
  [HUB_PATH + 'electricians/']: '2026-12-30',
  [HUB_PATH + 'tradespeople/']: '2026-12-30',
  [HUB_PATH + 'therapists-and-counsellors/']: '2026-12-30',
  [HUB_PATH + 'audiologists/']: '2026-12-30',
  [`${HUB_PATH}dental-practices/`]: '2026-12-30',
  [AI_PATH]: '2026-12-30',
  ...Object.fromEntries(guides.map(g => [AI_PATH + g.slug + '/', '2026-12-30'])),
  [HUB_PATH]: '2026-12-30',
  ...Object.fromEntries(basics.map(b => [b.path, '2026-12-27'])),
  ...Object.fromEntries([...howtos, ...facebookGuides, ...reviewGuides, ...awarenessGuides, ...freeTools].map(h => [h.path, '2026-12-30'])),
  [CALENDAR_PATH]: '2026-12-30',
  [SCHEDULE_PATH]: '2026-12-30',
  [TIMES_PATH]: '2026-12-30',
  ...Object.fromEntries([...comparisons, ...buyerGuides].map(c => [c.path, '2026-12-30'])),
  [ROOFERS_PATH]: '2026-12-27',
  [ABOUT_PATH]: '2026-12-30',
  [PRIVACY_PATH]: '2026-12-30',
  [TERMS_PATH]: '2026-12-30',
  [DELETION_PATH]: '2026-12-30',
}[path] ?? '2026-12-12');

// Frozen CTA used only by appPage() so public/app/index.html stays byte-for-byte
// identical while Google's OAuth branding human review (submitted 10/12/2026) is open.
const APP_REVIEW_CTA = 'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena';
// OURS (2026-12-20): the platform sentence as it stood when that review was
// submitted. The connected-accounts page carries the current list.
const APP_REVIEW_PLATFORMS =
  'You can connect Facebook Pages, Instagram professional accounts, X, Discord servers and Tumblr today. LinkedIn Pages, Google Business Profile, YouTube, TikTok, Pinterest, Threads, Bluesky, Telegram channels and groups, Mastodon, Twitch, Kick, Dribbble, MeWe, Whop, DEV, WordPress and Listmonk are on the way: we switch each one on once the platform has approved our app and we have tested it.';
// OURS (2026-12-22): the one place for the price and the trial. They must match
// Standard in ours/autumn and section 8 of the terms.
const PRICE = '£29';
// OURS (2026-12-26): the length of the trial. It must match TRIAL_DAYS in ours/autumn/catalogue.ts.
const TRIAL_DAYS = 7;
// OURS (2026-12-24): the plans as [name, channels, a month, a year]. They must
// match TIERS in ours/autumn/catalogue.ts. Shown with --plans all.
const TIERS = [
  ['Standard', 5, '£29', '£278'],
  ['Team', 10, '£39', '£374'],
  ['Pro', 30, '£49', '£470'],
  ['Ultimate', 100, '£99', '£950'],
];
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');
// OURS (2026-12-22): 'open' while anyone can sign up, which is what public/
// holds, so deploying it publishes the price and the trial. With 'invitation'
// every page says accounts are by invitation, and the price, the trial and the
// comparison guides stay out (ours/docs/go-live.md, step D8). The specs build both.
const LIVE = 'open';
// OURS (2026-12-24): 'one' for Standard by the month alone, 'all' once the
// bigger plans and paying by the year are on sale (OURS_BIGGER_PLANS). Only
// shows once sign-up is open.
const LIVE_PLANS = 'all';
const LIVE_TRIAL_POSTS = 0;
// OURS (2026-12-28): PostHog's project key (public by design) and whether we
// measure ChatGPT adverts. Both off: no cookie question and no script. The
// privacy policy's words come first (ours/docs/visitors.md, "Switching on").
const LIVE_POSTHOG_KEY = '';
const LIVE_ADVERT_RESULTS = false;
// OURS (2026-12-28): 'on' while owners can turn photos into scheduled posts in
// the live app (pages/photo-story.mjs). Never release it before the app has it.
const LIVE_PHOTOS = 'on';
// OURS (2026-12-28): 'on' once anyone can get posts from their own photos on
// the app's /three-posts page (pull request 308). Only shows with photos on.
const LIVE_FREE_TRY = 'off';
// Whether the app takes a whole list of posts at once (OURS_MANY_POSTS). The adverts' pages say so only then.
const LIVE_LIST = 'on';
const { values: options } = parseArgs({ options: {
  'sign-up': { type: 'string', default: LIVE },
  plans: { type: 'string', default: LIVE_PLANS },
  'trial-posts': { type: 'string', default: String(LIVE_TRIAL_POSTS) },
  photos: { type: 'string', default: LIVE_PHOTOS },
  'free-try': { type: 'string', default: LIVE_FREE_TRY },
  list: { type: 'string', default: LIVE_LIST },
  out: { type: 'string', default: PUBLIC },
  'posthog-key': { type: 'string', default: LIVE_POSTHOG_KEY },
  'advert-results': { type: 'boolean', default: LIVE_ADVERT_RESULTS },
} });
const VISITORS = !!options['posthog-key'] || options['advert-results'];
if ((options['sign-up'] !== LIVE || options.plans !== LIVE_PLANS || Number(options['trial-posts']) !== LIVE_TRIAL_POSTS || options.photos !== LIVE_PHOTOS || options['free-try'] !== LIVE_FREE_TRY || options.list !== LIVE_LIST || options['posthog-key'] !== LIVE_POSTHOG_KEY || options['advert-results'] !== LIVE_ADVERT_RESULTS) && resolve(options.out) === PUBLIC) {
  throw new Error('public/ holds the part that is live. Build the other one elsewhere with --out.');
}
const OPEN = options['sign-up'] === 'open';
const ALL_PLANS = options.plans === 'all';
const PHOTOS = options.photos === 'on';
const FREE_TRY = OPEN && PHOTOS && options['free-try'] === 'on';
const TRY_URL = 'https://app.kanosena.com/three-posts';
const TRY_LINK = `<a href="${TRY_URL}">Try it with your own photos</a>`;
// OURS (2026-12-27): what every plan has, on the plan cards. Only what a new
// customer can use today on that plan (no AI images or videos, and no promise
// about how many posts). On a phone only Standard lists them, and the others
// say "Everything in Standard".
const EVERY_PLAN = [
  ...(PHOTOS ? ['Turn photos into scheduled posts'] : []),
  'One calendar for every post',
  'Post to several channels at once',
  'Different words on each channel',
  'Check a preview before it goes out',
  'Repeat posts daily or weekly',
  'Save drafts from AI assistants, such as Claude',
  'On your phone and computer',
  'Help by email',
];
// OURS (2026-12-27): the plan in each button's link. It must match the ids in
// libraries/nestjs-libraries/src/ours/plans/autumn/offers.ts. The app opens
// checkout on that plan, or on Standard if it doesn't know it.
const offerId = (name, paid) => name === 'Standard' && paid === 'month' ? 'standard' : `${name.toLowerCase()}_${paid}`;
// OURS (2026-12-27): the trial's limit on scheduled posts, for each of the
// plan's channels: TRIAL_POSTS_PER_CHANNEL in offers.ts (pull request 297). The
// line under each button gives it. Leave LIVE_TRIAL_POSTS at 0, which shows
// nothing, until that limit is live in the app. To look first: --trial-posts 30.
const TRIAL_POSTS = Number(options['trial-posts']);
const pounds = (price) => Number(price.slice(1));
const offerPrice = (name, channels, paid, price, other) => `<div class="${paid}">
              <p class="cost"><b>${price}</b> a ${paid}</p>
              <p class="other">${other}</p>
              <a class="btn" href="${TRIAL_URL}?plan=${offerId(name, paid)}">Start a ${TRIAL_DAYS}-day trial for £0<span> on ${name}, paid ${paid}ly</span></a>
              <p class="cap">Free for ${TRIAL_DAYS} days${TRIAL_POSTS ? `, with up to ${(channels * TRIAL_POSTS).toLocaleString('en-GB')} scheduled posts` : ''}, then ${price} is charged to your card every ${paid} until you cancel.</p>
            </div>`;
const offerCards = `<ul class="offers">
          ${TIERS.map(([name, channels, month, year]) => `<li>
            <h3>${name}</h3>
            ${offerPrice(name, channels, 'month', month, `or ${year} a year`)}
            ${offerPrice(name, channels, 'year', year, `£${pounds(month) * 12 - pounds(year)} less than 12 monthly payments`)}
            <ul>
              ${[
                `<li><b>Up to ${channels} channels</b></li>`,
                ...(name === 'Standard' ? [] : ['<li><b>Invite your team</b></li>', '<li class="same">Everything in Standard</li>']),
                ...EVERY_PLAN.map((has) => `<li>${has}</li>`),
              ].join('\n              ')}
            </ul>
          </li>`).join('\n          ')}
        </ul>`;
const FROM = ALL_PLANS ? 'from ' : '';
const TRIAL_SHORT =
  `${TRIAL_DAYS}-day free trial, then ${FROM}${PRICE} a month, charged automatically unless you cancel on the Plan and usage page before the trial ends. You need a card to start.`;
const TRIAL_EXPIRY =
  `When your trial ends, we ${ALL_PLANS ? 'automatically charge your card for the plan you chose' : `charge your card ${PRICE} automatically`}, then every month ${ALL_PLANS ? 'or year ' : ''}until you cancel. To cancel, choose Cancel plan on the Plan and usage page. Cancel before the trial ends and you won’t be charged.`;
const access = OPEN ? {
  nav: 'Price',
  footer: 'Price and trial',
  button: `<a class="btn btn-butter" href="/#pricing">Free trial</a>`,
  start: `<a class="btn btn-butter" href="${TRIAL_URL}">Start a ${TRIAL_DAYS}-day trial for £0</a>`,
  line: TRIAL_SHORT,
  more: 'See the price and free trial',
  updates: 'the current price and trial',
  closing: 'Next month’s posts, sorted today',
  about: `Every new business can start one ${TRIAL_DAYS}-day free trial. You add a card to start and pay nothing during it. After that it’s ${FROM}${PRICE} a month, charged automatically, unless you cancel on the Plan and usage page before the trial ends.`,
  offer: ALL_PLANS
    ? `"offers":{"@type":"AggregateOffer","lowPrice":"${TIERS[0][2].slice(1)}","highPrice":"${TIERS.at(-1)[2].slice(1)}","priceCurrency":"GBP","offerCount":${TIERS.length},"description":"From ${PRICE} a month after a ${TRIAL_DAYS}-day free trial, or pay by the year."},`
    : `"offers":{"@type":"Offer","price":"${PRICE.slice(1)}","priceCurrency":"GBP","description":"${PRICE} a month after a ${TRIAL_DAYS}-day free trial."},`,
} : {
  nav: 'Early access',
  footer: 'Early access',
  button: '<a class="btn btn-butter" href="/#try">Try it out</a>',
  start: `<a class="btn btn-butter" href="${ACCESS_URL}">Ask for an invitation</a>`,
  line: 'New accounts are by invitation for now. Email us what your business does and where you work.',
  more: 'Ask for an invitation',
  updates: 'how to get an account',
  closing: 'Want to plan your own month?',
  about: `New accounts are by invitation for now. To ask for one, <a href="${ACCESS_URL}">email us</a> what your business does and where you work.`,
  offer: '',
};
// The comparisons give our price, so they wait for the second part.
const compared = OPEN ? [...comparisons, ...buyerGuides] : [];

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ld = (o) => JSON.stringify(o, null, 1).replace(/</g, '\\u003c');

const LOGO = (stroke) =>
  `<svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-6 50 50)"><rect x="8" y="14" width="84" height="72" rx="17" fill="#FFE15A" stroke="${stroke}" stroke-width="5"/><path fill="#121212" transform="translate(-10 -9) scale(.11)" d="M324 305h108v191l173-191h150L556 520l209 253H617L466 587l-34 35v151H324z"/></g></svg>`;

const ORG_ID = `${ORIGIN}/#organization`;

// OURS (2026-12-15): the homepage and guides have wide artwork, the rest the logo.
// A guide shows the general guides picture until its own is made (render-share-cards.mjs).
function shareImage(path) {
  const guide = path.startsWith(HUB_PATH) && path.split('/')[2];
  const name = path === '/' ? 'home'
    : path.startsWith(AI_PATH) ? 'assistants'
    : path === ROOFERS_PATH || path === '/sample-week/' ? 'roofers'
    : guide && existsSync(join(PUBLIC, 'share', `${guide}.jpg`)) ? guide
    : path.startsWith(HUB_PATH) || path.startsWith(BASICS_PATH) ? 'guides'
    : null;
  if (!name) return `<meta property="og:image" content="${ORIGIN}/logo-512.png">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="Kanosena">
<meta name="twitter:card" content="summary">`;

  const image = `${ORIGIN}/share/${name}.jpg`;
  const { lines, caption } = cards[name];
  const alt = esc(`Kanosena. ${lines.join(' ')}. ${caption}.`);
  return `<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${alt}">`;
}

// Pages a platform is reviewing keep the look it saw, byte for byte (site.css).
const REVIEWED = [APP_PATH, PRIVACY_PATH, TERMS_PATH, DELETION_PATH];

function head({ title, description, path, type = 'article', look = [], scripts: own }) {
  const url = ORIGIN + path;
  const reviewed = REVIEWED.includes(path);
  const styles = path === APP_PATH ? ['site'] : reviewed ? ['site', 'marketing'] : ['look', ...(path === ROOFERS_PATH ? ['guide', 'pages'] : [path.startsWith(HUB_PATH) ? 'guide' : 'pages', ...toolFiles(path)?.styles ?? []]), ...look];
  const prompt = path.startsWith(AI_PATH) ? '\n<link rel="stylesheet" href="/assistants.css">\n<link rel="alternate" type="text/plain" title="Connection prompt" href="' + path + 'prompt.txt">' : '';
  const scripts = own ?? (path.startsWith(HUB_PATH) ? ['guide', 'marketing'] : path === SAFE_PATH ? ['safe-zone'] : path === QR_PATH ? ['qrcode-generator', 'qr-code'] : path === CALCULATOR_PATH ? ['tool-prices'] : toolFiles(path) ? toolFiles(path).scripts : prompt || [ACCOUNTS_PATH, CALENDAR_PATH, AWARENESS_PATH].includes(path) ? ['marketing'] : adverts.some(({ slug, paste }) => paste && path === `${START_PATH}${slug}/`) ? ['start'] : []);
  return `<!doctype html>
<!-- OURS: generated by ours/site/build-pages.mjs from ours/site/pages/*.mjs. Edit those, not this file. -->
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="application-name" content="Kanosena">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">${path.startsWith(START_PATH) || unreleased.some(slug => path === `${HUB_PATH}${slug}/`) ? '\n<meta name="robots" content="noindex, follow">' : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="Kanosena">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(title.replace(/ \| Kanosena$/, ''))}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
${shareImage(path)}
<meta name="theme-color" content="${reviewed ? '#6B3BFF' : '#121212'}">
<link rel="preload" href="/fonts/DelaGothicOne-Regular-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/InstrumentSans-Variable-latin.woff2" as="font" type="font/woff2" crossorigin>
${styles.map(name => `<link rel="stylesheet" href="/${name}.css">`).join('\n')}${prompt}${scripts.map(name => `\n<script defer src="/${name}.js"></script>`).join('')}`;
}

// Keep the complete app review frame and its stylesheet frozen.
const renderHeader = (ctaHref, desktopLabel, mobileLabel) => `<a class="skip" href="#main">Skip to content</a>
<header>
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#121212')}<span>Kanosena</span></a>
    <nav aria-label="Main">
      <a class="hide-sm" href="/#how">How it works</a>
      <a class="hide-sm" href="/#pricing">Pricing</a>
      <a href="https://app.kanosena.com/auth/login">Log in</a>
      <a class="btn btn-butter btn-sm" href="${ctaHref}"><span class="hide-xs">${desktopLabel}</span><span class="show-xs">${mobileLabel}</span></a>
    </nav>
  </div>
</header>`;

const reviewFooter = `<footer>
  <div class="wrap">
    <div class="foot">
      <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#FFE15A')}Kanosena</a>
      <nav class="foot-links" aria-label="Footer">
        <a href="${HUB_PATH}">Guides by trade</a>
        <a href="${ABOUT_PATH}">About us</a>
        <a href="${ACCOUNTS_PATH}">Connected accounts</a>
        <a href="${UPDATES_PATH}">Updates</a>
        <a href="${PRIVACY_PATH}">Privacy policy</a>
        <a href="${TERMS_PATH}">Terms of service</a>
        <a href="${DELETION_PATH}">Data deletion</a>
        <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>
        <a href="${COMPANY.linkedin}">LinkedIn</a>
        <a href="https://github.com/calvin22580/postiz-app">Source code</a>
      </nav>
    </div>
    <p class="legal">© 2026 ${esc(COMPANY.legalName)}. Registered in England and Wales, company number <a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a>. Registered office: ${esc(COMPANY.office)}.</p>
  </div>
</footer>
</body>
</html>
`;

const destinations = [
  ['Try the calendar', '/#try'], ['How it works', '/#how'], ['Industries', HUB_PATH],
  ['UK calendar 2027', CALENDAR_PATH], ['Account eligibility', ACCOUNTS_PATH], [access.footer, '/#pricing'],
];
// Keep the reviewed legal frame intact, including its original menu labels.
const legalDestinations = [
  ['How it works', '/#how'], ['AI assistants', AI_PATH], ['Guides by trade', HUB_PATH],
  ['Account eligibility', ACCOUNTS_PATH], ['Sample week', '/sample-week/'], ['Early access', '/#pricing'],
];
const links = (items) => items.map(([label, href]) => `<a href="${href}">${esc(label)}</a>`).join('\n        ');
// The legal pages keep the small icons their reviewers saw.
const channelLink = (p, icons = '/platforms/large/') => {
  const label = esc(p.name);
  return `<a href="${channelPath(p)}" title="${label}"><img src="${icons}${p.icon}.png" width="36" height="36" alt="">${label}</a>`;
};
const assistantLinks = links([
  ['Connection prompt', AI_PATH + '#request'],
  ...guides.map(g => [g.name, AI_PATH + g.slug + '/']),
  ['Review a draft', AI_PATH + '#review'],
]);

const dropdown = (id, label, url, content) => `<button class="nav-trigger" popovertarget="${id}">${label}</button>
      <div popover class="nav-panel" id="${id}">
        <a href="${url}">${label} overview</a>
        ${content}
      </div>`;
// The legal pages' header, as the platforms reviewed it.
const legalHeader = () => {
  const reviewed = ['facebook', 'instagram', 'discord', 'tumblr'];
  const channelLinks = available.filter(p => reviewed.includes(p.icon)).map(p => channelLink(p, '/platforms/')).join('\n        ');
  return `<a class="skip" href="#main">Skip to content</a>
<header id="top">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#121212')}<span>Kanosena</span></a>
    <nav class="wide" aria-label="Main">
      ${dropdown('assistants-menu', 'AI assistants', AI_PATH, assistantLinks)}
      <a href="/#how">How it works</a>
      ${dropdown('channels-menu', 'Channels', ACCOUNTS_PATH, channelLinks)}
      <a href="${HUB_PATH}">Guides by trade</a>
      <a href="/#questions">Questions</a>
    </nav>
    <nav aria-label="Access">
      <a href="https://app.kanosena.com/auth/login">Log in</a>
      <a class="btn btn-butter btn-sm" href="${ACCESS_URL}"><span class="hide-xs">Request early access</span><span class="show-xs">Early access</span></a>
      <button class="menu-toggle" popovertarget="menu" aria-label="Menu"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></button>
    </nav>
    <nav popover id="menu" aria-label="Explore">
        <a href="/#how">How it works</a>
        <details><summary>AI assistants</summary>
          <a href="${AI_PATH}">AI assistants overview</a>
          ${assistantLinks}
        </details>
        <details><summary>Channels</summary>
          <a href="${ACCOUNTS_PATH}">All accounts</a>
          ${channelLinks}
        </details>
        ${links([['Guides by trade', HUB_PATH], ['Sample week', '/sample-week/'], ['Early access', '/#pricing'], ['Questions', '/#questions'], ['About us', ABOUT_PATH]])}
    </nav>
  </div>
</header>`;
};
// The homepage links to its own sections, and the guides to the same ones there.
// A trade guide's menu opens the calendar on that trade.
const siteHeader = ({ home = '/', example = '', skip = ['main', 'Skip to content'] } = {}) => `<a class="skip" href="#${skip[0]}">${skip[1]}</a>
<header id="top">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#121212')}<span>Kanosena</span></a>
    <nav class="wide" aria-label="Main">
      <a href="${home}#how">How it works</a>
      <a href="${HUB_PATH}">Industries</a>
      <a href="${home}#pricing">${access.nav}</a>
      <a href="${home}#questions">Questions</a>
    </nav>
    <nav aria-label="Access">
      <a class="login" href="https://app.kanosena.com/auth/login">Log in</a>
      ${access.button}
      <button class="menu-toggle" popovertarget="menu" aria-label="Menu"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18M3 17h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="close" d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
    </nav>
    <nav popover id="menu" aria-label="Explore">
      <a href="${home}#how">How it works</a>
      <a href="${home}${example && `?example=${example}`}#try">Try the calendar</a>
      <a href="${HUB_PATH}">Industries</a>
      <a href="${home}#pricing">${access.nav}</a>
      <a href="${home}#questions">Questions</a>
      <a href="https://app.kanosena.com/auth/login">Log in</a>
    </nav>
  </div>
</header>`;
// An advert's page keeps its visitor: its Free trial button goes to its own
// price, because one that led to the homepage would lose the advert's label.
const advertHeader = `<a class="skip" href="#main">Skip to content</a>
<header id="top">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#121212')}<span>Kanosena</span></a>
    <nav aria-label="Access">
      <a href="https://app.kanosena.com/auth/login">Log in</a>
      <a class="btn btn-butter" href="#pricing">Free trial</a>
    </nav>
  </div>
</header>`;
// A page about one line of work ends on that business's own month, and a page about us on words alone.
const siteClosing = (slug, drawn = true) => `<section class="closing">
    <div class="wrap">${drawn ? `
      ${phone(monthOf(available, slug).posts.filter(({ week }) => week))}` : ''}
      <div>
        <h2>${access.closing}</h2>
        <div>
          ${access.start}
          <p>${access.line} Questions? Email <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>.</p>
        </div>
      </div>
    </div>
  </section>`;

const stroke = (paths, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const BUBBLE = stroke('<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5 6 15.2a7.5 7.5 0 1 1 14-3.7z"/>');

const renderFooter = (legalFrame = false) => `${legalFrame ? '' : `<aside aria-label="Support"><a class="support" href="mailto:${COMPANY.email}">${BUBBLE}<span>Email support</span></a></aside>
`}<footer>
  <div class="wrap">
    <div class="foot">
      <div>
        <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#FFE15A')}Kanosena</a>
        <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>
      </div>
      <nav aria-label="Product"><strong>Product</strong>
        ${links(legalFrame ? legalDestinations : destinations)}
      </nav>
      <nav aria-label="Company"><strong>Company</strong>
        ${links([['About us', ABOUT_PATH], ['Updates', UPDATES_PATH], ['LinkedIn', COMPANY.linkedin], ['Source code', 'https://github.com/calvin22580/postiz-app']])}
      </nav>
      <nav aria-label="Help"><strong>Help</strong>
        ${links([['Questions', '/#questions'], ...(legalFrame ? [] : [['Using the app', 'https://app.kanosena.com/help.html'], ['Optional AI guides', AI_PATH]]), ['Privacy policy', PRIVACY_PATH], ['Terms of service', TERMS_PATH], ['Data deletion', DELETION_PATH]])}
      </nav>
    </div>
    <p class="legal">© 2026 ${esc(COMPANY.legalName)}.${legalFrame ? '' : ` Kanosena is a trading name of ${esc(COMPANY.legalName)}.`} Registered in England and Wales, company number <a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a>. Registered office: ${esc(COMPANY.office)}.</p>
  </div>
</footer>
</body>
</html>
`;

const footer = renderFooter();

function crumbs(items) {
  const html = items
    .map(([name, path], i) =>
      i === items.length - 1
        ? `<li><span aria-current="page">${esc(name)}</span></li>`
        : `<li><a href="${path}">${esc(name)}</a></li>`,
    )
    .join('');
  const data = {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: ORIGIN + path,
    })),
  };
  return { html: `<nav class="crumbs" aria-label="Breadcrumb"><ol>${html}</ol></nav>`, data };
}

function tradePage(t) {
  const path = `${HUB_PATH}${t.slug}/`;
  const bc = crumbs([
    ['Home', '/'],
    ['Social media guides', HUB_PATH],
    [t.name, path],
  ]);

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${path}#webpage`,
        url: ORIGIN + path,
        name: t.title.replace(/ \| Kanosena$/, ''),
        description: t.description,
        inLanguage: 'en-GB',
        isPartOf: { '@id': `${ORIGIN}/#website` },
        publisher: { '@id': ORG_ID },
        dateModified: lastModified(path),
        breadcrumb: { '@id': `${ORIGIN}${path}#breadcrumb` },
      },
      { ...bc.data, '@id': `${ORIGIN}${path}#breadcrumb` },
      {
        '@type': 'FAQPage',
        '@id': `${ORIGIN}${path}#faq`,
        mainEntity: t.faq.map(([q, a]) => ({
          '@type': 'Question',
          name: q,
          acceptedAnswer: { '@type': 'Answer', text: a },
        })),
      },
    ],
  };

  return `${head({ title: t.title, description: t.description, path })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${siteHeader({ example: t.slug })}

${guideMain(t, { crumbs: bc.html, closing: siteClosing(t.slug), more: access.more, checked: `${CHECKED} and ${INDUSTRIES_CHECKED}`, post: socialPost, photos: PHOTOS, tryLink: FREE_TRY && TRY_LINK, esc })}

${footer}`;
}

// The homepage's example posts: one opened beside the calendar, and
// another as it looks on Facebook and Instagram. trade.js fills them for the other businesses.
const showcasePosts = businesses.map(({ slug, business, word, guide, posts }) => ({
  slug,
  business,
  word,
  guide: guide && `${HUB_PATH}${slug}/`,
  posts: posts.map(({ photo, alt, copy, words, day, time, channel }) => ({
    alt,
    copy,
    words,
    channel,
    photo: `/photos/${photo}.webp`,
    when: `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day]} ${time}`,
  })),
}));
const showcaseWord = () => showcasePosts[0].word;
const picture = ({ photo, alt }, wait = '') => `<img class="photo" src="${photo}" width="840" height="600"${wait} alt="${esc(alt)}">`;

const initial = business => `<span class="initial" aria-hidden="true">${esc(business.replace('Example ', '')[0].toUpperCase())}</span>`;

// A post as it looks once it is out: the homepage's open one, and a guide's examples.
const socialPost = ({ business, channel, when, photo, alt, words }, wait) => `<article>
            <div class="by">${initial(business)}<p><b class="business">${esc(business)}</b><span class="slot">${when}</span></p><span class="when"><img src="/platforms/large/${channel}.png" width="24" height="24" alt="${esc(examples[channel].name)}"></span></div>
            ${picture({ photo: photo.replace(/^(?!\/)(.*)$/, '/photos/$1.webp'), alt }, wait ? ' loading="lazy"' : '')}
            <p class="acts">${HEART.replace('<svg', '<svg class="heart"')}${THUMB.replace('<svg', '<svg class="thumb"')}${BUBBLE}${SEND}</p>
            <p class="copy">${esc(words)}</p>
          </article>`;

const showcaseCards = () => {
  return `<div class="stage">
      <div class="chips">
        <div id="pick" role="group" aria-label="Your business" hidden>
          ${showcasePosts.map(({ word }, i) => `<button aria-pressed="${!i}">${esc(word[0].toUpperCase() + word.slice(1))}</button>`).join('\n          ')}
        </div>
        <button id="more" hidden>More</button>
      </div>
      <div class="desk">
        ${calendar(available, esc)}
        <div class="opened">
          ${socialPost({ business: showcasePosts[0].business, ...showcasePosts[0].posts[1] })}
          <a id="guide" href="${showcasePosts[0].guide}">Read the guide for ${esc(showcaseWord())}</a>
        </div>
      </div>
      <p class="note"><span id="how-to" hidden>Open a post to change it, or pick a day to add your own.</span> <button id="pause" hidden>Pause examples</button></p>
      <template id="trade-posts">${esc(JSON.stringify(showcasePosts))}</template>
    </div>`;
};

const HEART = stroke('<path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 8 1.7C20 15 12 20 12 20z"/>');
const SEND = stroke('<path d="M20.5 4L3.5 10l7 3.5L14 20.5z"/><path d="M20.5 4l-10 9.5"/>');
const THUMB = stroke('<path d="M7 11l4-7c1.7 0 2.5 1.2 2.2 3L12.7 10H18a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 16.8 20H7zM7 11H4v9h3"/>');

const showcasePreviews = () => {
  const { business, posts } = showcasePosts[0];
  const post = posts[0];
  const name = `${initial(business)}<b class="business">${esc(business)}</b>`;
  return `<div class="previews">
          <figure><figcaption>On Facebook</figcaption>
            <div class="mock"><p class="by">${name}</p><p class="copy">${esc(post.copy)}</p>${picture(post)}<p class="acts">${THUMB}${BUBBLE}${SEND}</p></div></figure>
          <figure><figcaption>On Instagram</figcaption>
            <div class="mock tall"><p class="by">${name}</p>${picture(post)}<p class="acts">${HEART}${BUBBLE}${SEND}</p><p class="copy">${esc(post.copy)}</p></div></figure>
        </div>`;
};

// The homepage's big cards: a line of work, with one of its example posts.
const SHOWN = [
  ['restaurants-and-cafes', 0], ['law-firms', 2], ['tradespeople', 2],
  ['hair-and-beauty-salons', 0], ['estate-agents', 2], ['dental-practices', 0],
  ['independent-shops', 0], ['accountants', 2], ['gyms-and-studios', 1],
];
const industryCards = () => SHOWN.map(([slug, chosen]) => {
  const { business, word, posts } = businesses.find((b) => b.slug === slug);
  const { photo, copy, channel } = posts[chosen];
  return `<li><a href="${HUB_PATH}${slug}/"><h3>For ${esc(word)}</h3>
          <div aria-hidden="true"><img src="/photos/${photo}.webp" width="840" height="600" loading="lazy" alt=""><div><p class="by">${initial(business)}<b>${esc(business)}</b><img src="/platforms/large/${channel}.png" width="22" height="22" loading="lazy" alt=""></p><p>${esc(copy)}</p></div></div></a></li>`;
}).join('\n        ');
const everyIndustry = () => [...trades, { slug: 'roofers', name: 'Roofers' }]
  .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
  .map(({ slug, name }) => `<li><a href="${HUB_PATH}${slug}/">${esc(name)}</a></li>`).join('') + `<li class="all"><a href="${HUB_PATH}">See all ${trades.length + 1} industries</a></li>`;

// The rest of "How it works" is drawn from the café's month too.
const connectRows = () => available.slice(0, 6).map(({ icon }, i) =>
  `<li><img src="/platforms/large/${icon}.png" width="32" height="32" loading="lazy" alt=""><span>${esc(examples[icon].name)}</span><b${i < 2 ? ' class="on"' : ''}>${i < 2 ? 'Connected' : 'Connect'}</b></li>`).join('');

// Four weeks for each of five accounts, with a morning and an afternoon for every day.
const reachRows = () => ['facebook', 'instagram', 'bluesky', 'tumblr', 'discord'].map(icon =>
  `<div><img src="/platforms/large/${icon}.png" width="32" height="32" loading="lazy" alt="">${`<p>${'<i></i>'.repeat(14)}</p>`.repeat(4)}</div>`).join('');

// February 2027 starts on a Monday, so the days fill four whole weeks.
const showcaseMonth = () => `<div class="pick" aria-hidden="true">
            <p><b>February 2027</b></p>
            <div class="names">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day) => `<span>${day}</span>`).join('')}</div>
            <ol>${Array.from({ length: 28 }, (_, i) => `<li${i === 2 ? ' class="on"' : [0, 4, 7, 9, 11, 15, 17, 18, 21, 23, 26].includes(i) ? ' class="has"' : ''}>${i + 1}</li>`).join('')}</ol>
            <p><span>Wed 3 February</span><span class="time">12:00</span><b class="go">Schedule</b></p>
          </div>`;
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// The same month as a list, as it looks on a phone.
const phone = (posts) => `<div class="phone" aria-hidden="true">
            <p><b>February</b><span>+ Create Post</span></p>
            <ul>${posts.slice(0, 6).map(({ week = 0, day, time, channel, copy, cut, art }) => `<li><span><b>${week * 7 + day + 1}</b>${SHORT_DAYS[day]}</span><div><p><img src="/platforms/large/${channel}.png" width="16" height="16" loading="lazy" alt="">${time}</p><p>${esc(copy.slice(0, cut))}</p></div>${art ? `<img src="${art}" width="56" height="56" loading="lazy" alt="">` : ''}</li>`).join('')}</ul>
          </div>`;

function hubPage() {
  const bc = crumbs([
    ['Home', '/'],
    ['Social media guides', HUB_PATH],
  ]);
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${ORIGIN}${HUB_PATH}#webpage`,
        url: ORIGIN + HUB_PATH,
        name: 'Social media guides',
        description: hub.description,
        inLanguage: 'en-GB',
        isPartOf: { '@id': `${ORIGIN}/#website` },
        publisher: { '@id': ORG_ID },
        dateModified: lastModified(HUB_PATH),
        breadcrumb: { '@id': `${ORIGIN}${HUB_PATH}#breadcrumb` },
        hasPart: [...trades.map((t) => `${HUB_PATH}${t.slug}/`), ROOFERS_PATH, ...[...basics, ...howtos, ...facebookGuides, ...reviewGuides, ...awarenessGuides, ...freeTools, ...compared].map((b) => b.path)]
          .map((path) => ({ '@id': `${ORIGIN}${path}#webpage` })),
      },
      { ...bc.data, '@id': `${ORIGIN}${HUB_PATH}#breadcrumb` },
    ],
  };
  return `${head({ title: hub.title, description: hub.description, path: HUB_PATH })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${siteHeader()}

${hubMain(hub, { crumbs: bc.html, closing: siteClosing(), compared, accountsPath: ACCOUNTS_PATH, email: COMPANY.email, photos: PHOTOS, tryLink: FREE_TRY && TRY_LINK, esc })}

${footer}`;
}

// Company pages: About us, Connected accounts, Updates (pages/company.mjs).
function companyPage({
  path,
  name,
  title,
  description,
  eyebrow,
  h1Html,
  lede,
  body,
  parents = [],
  heroContent,
  panel,
  pageType = 'WebPage',
  pageHeader = siteHeader(),
  crumbless = false,
  look,
  scripts,
  stage = '',
  pageClosing = siteClosing('', !path.startsWith(AI_PATH)),
}) {
  const bc = crumbs([
    ['Home', '/'],
    ...parents,
    [name, path],
  ]);
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': pageType,
        '@id': `${ORIGIN}${path}#webpage`,
        url: ORIGIN + path,
        name: title.replace(/ \| Kanosena$/, ''),
        description,
        inLanguage: 'en-GB',
        isPartOf: { '@id': `${ORIGIN}/#website` },
        publisher: { '@id': ORG_ID },
        dateModified: lastModified(path),
        breadcrumb: { '@id': `${ORIGIN}${path}#breadcrumb` },
      },
      { ...bc.data, '@id': `${ORIGIN}${path}#breadcrumb` },
    ],
  };
  return `${head({ title, description, path, type: 'website', look, scripts })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${pageHeader}

<main id="main">
  <div class="hero${panel ? ' side' : ''}">
    <div class="${panel ? 'top' : 'wrap'}">
      ${crumbless ? '' : `${bc.html}
      `}${heroContent ?? `${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>
      ` : ''}<h1>${h1Html}</h1>
      <p class="lede">${esc(lede)}</p>${path.startsWith(AI_PATH) ? `
      <p class="ctas"><a class="btn" href="#connect">Setup and permissions</a> <a class="btn-line" href="#chat-only">Draft in chat</a></p>` : ''}`}
    </div>${panel ? `
    <div class="panel">${panel}</div>` : ''}${stage}
  </div>

  ${body}

  ${pageClosing}
</main>

${path === APP_PATH ? reviewFooter : footer}`;
}


const facts = PHOTOS ? storyFacts(promises) : promises;
const promiseList = () =>
  facts.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ');

// Four posts from a business's example month.
const run = (slug) => `<ul class="run">
          ${monthOf(available, slug).posts.filter(({ art }) => art).slice(0, 4).map(({ week = 0, day, time, channel, copy, cut, art }) => `<li><p class="when"><span class="slot">${SHORT_DAYS[day]} ${week * 7 + day + 1} Feb, ${time}</span><img src="/platforms/large/${channel}.png" width="20" height="20" alt="${esc(examples[channel].name)}"></p><img class="photo" src="${art}" width="840" height="600" alt=""><p>${esc(copy.slice(0, cut))}</p></li>`).join('\n          ')}
        </ul>`;

function aboutPage() {
  const facts = [
    ['Trading name', 'Kanosena'],
    ['Company', `${esc(COMPANY.legalName)}, a private limited company registered in England and Wales`],
    ['Company number', `<a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a> (Companies House)`],
    ['Incorporated', `<time datetime="${COMPANY.incorporatedIso}">${esc(COMPANY.incorporated)}</time>`],
    ['Registered office', esc(COMPANY.office)],
    ['Email', `<a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>`],
  ];
  if (COMPANY.founder) facts.unshift(['Founder and director', esc(COMPANY.founder)]);
  const names = available.map(({ name }) => name);
  const body = `<section id="what">
    <div class="wrap split what">
      <div class="say">
        <h2>What is Kanosena?</h2>
        <p>${PHOTOS ? 'Kanosena helps UK small businesses keep up with social media. Choose photos of your work and press one button, and it writes the posts and puts them in your calendar. You can write your own posts too.' : 'Kanosena is a social media calendar for UK small businesses. You write a post once, choose the accounts it goes to and pick the time. Kanosena publishes it for you, so you can plan a month of posts in one sitting.'}</p>
        <p>It’s for people who run their own business and do their own posts, such as cafés, salons, builders, shops and solicitors. New accounts can connect ${names.slice(0, -1).map(esc).join(', ')} and ${esc(names.at(-1))}.</p>
        <p>In Calendar, choose Add Channel to connect an account. ${PHOTOS ? 'Then choose photos and press Create and schedule, or choose Create Post to write your own' : 'Choose Create Post to write or paste your text. Check the account and time, then select Schedule'}. You can change or cancel a scheduled post before it goes out.</p>
        <p>${access.about} Check the <a href="${ACCOUNTS_PATH}">account requirements</a> before you start. Our <a href="${UPDATES_PATH}">updates page</a> says what has changed.</p>
      </div>
      <div class="card" id="who">
        <h2>Who we are</h2>
        <dl>
          ${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('\n          ')}
        </dl>
        <p>These details match our entry at Companies House.</p>
      </div>
    </div>
  </section>

  <section id="promises" class="band butter">
    <div class="wrap">
      <div class="section-head">
        <h2>What we <span class="hl">promise</span></h2>
        <p>It’s your business and your name. We built Kanosena around that.</p>
      </div>
      <ul class="helps">
        ${promiseList()}
      </ul>
    </div>
  </section>

  <section id="open">
    <div class="wrap split">
      <h2>Open about how it works</h2>
      <div class="say">
        <p>Kanosena is built on open-source software under the GNU Affero General Public License, and <a href="https://github.com/calvin22580/postiz-app">our source code</a> is public, so anyone can see how it handles your posts and your data.</p>
        <p>Read our <a href="https://app.kanosena.com/privacy.html">privacy policy</a>, our <a href="https://app.kanosena.com/terms.html">terms of service</a> and <a href="https://app.kanosena.com/data-deletion.html">how to delete your data</a>. Questions about any of it: email <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>.</p>
      </div>
    </div>
  </section>`;
  return companyPage({
    path: ABOUT_PATH,
    pageType: 'AboutPage',
    name: 'About us',
    title: 'What is Kanosena, and who runs it?',
    description: `Who runs Kanosena, what it does and what we promise. Kanosena is a trading name of ${COMPANY.legalName}, company number ${COMPANY.number}, registered in England and Wales.`,
    h1Html: '<span class="hl">About</span> Kanosena',
    lede: `We help small businesses stay in front of their customers, with one calendar to plan a month of posts in. Kanosena is a trading name of ${COMPANY.legalName}, a UK software company founded by ${COMPANY.founder}.`,
    panel: `${run()}
        <p class="note">Part of a month planned for a made-up café.</p>`,
    pageClosing: siteClosing('', false),
    body,
  });
}

const logo = (p, size = 48) => p.icon ? `<img src="/platforms/large/${p.icon}.png" width="${size}" height="${size}" loading="lazy" alt="">` : '';
const shared = (p) => {
  const when = p.status === 'now' ? ['What we see', 'What we do with it'] : ['What we will see', 'What we will do with it'];
  return `<dl><div><dt>${when[0]}</dt><dd>${esc(p.sees)}</dd></div><div><dt>${when[1]}</dt><dd>${esc(p.does)}</dd></div></dl>`;
};
const platformCard = (p) => `<li id="${p.icon}">
          ${logo(p)}
          <div><h3>${esc(p.name)}</h3>${p.note ? `<p>${esc(p.note)}</p>` : ''}
          <a class="route" href="${channelPath(p)}">Scheduling guide<span> for ${esc(p.name)}</span></a></div>
          ${shared(p)}
        </li>`;
// The ones new accounts can't connect fold away, so the page starts with the ones they can.
const platformRow = (p) => `<details><summary><span>${esc(p.name)}</span>${p.limitedAccess ? `<small>${p.review ? 'Limited until review' : 'Older accounts only'}</small>` : ''}</summary>
          <div>${p.note ? `<p>${esc(p.note)}</p>` : ''}${shared(p)}</div></details>`;

function accountsPage() {
  // Fully working platforms first, then those still limited by a review.
  const earlier = platforms.filter((p) => p.limitedAccess).sort((a, b) => Number(!!a.review) - Number(!!b.review));
  const next = platforms.filter((p) => p.status === 'next');
  const body = `<nav class="jump" aria-label="Account information"><div class="wrap">
    ${links([['Accounts you can connect', '#now'], ['Before you connect', '#promises'], ['For some older accounts', '#earlier'], ['On the way', '#next'], ['Disconnecting', '#disconnect']])}
  </div></nav>

  <section id="now">
    <div class="wrap">
      <div class="section-head">
        <h2>Accounts you <span class="hl">can connect</span></h2>
        <p>Every new Kanosena account can connect these. Look under Add Channel in Calendar. Where supported, you choose what to allow. We keep an access token, the ID and link of each post we publish for you, and statistics where the platform provides them.</p>
      </div>
      <ul class="accts">
        ${available.map(platformCard).join('\n        ')}
      </ul>
    </div>
  </section>

  <section id="promises" class="band">
    <div class="wrap">
      <h2>Before you connect</h2>
      <ul class="helps">
        ${promiseList()}
      </ul>
    </div>
  </section>

  <section id="earlier">
    <div class="wrap split">
      <div><h2>For some older accounts</h2>
        <p>New Kanosena accounts can’t connect these. If your account is older, check Add Channel in your calendar to see which of them you can use. Where a platform is still reviewing our app, the card says what is limited until it finishes.</p></div>
      <div class="faq">
        ${earlier.map(platformRow).join('\n        ')}
      </div>
    </div>
  </section>

  <section id="next">
    <div class="wrap split">
      <div><h2>On <span class="hl">the way</span></h2>
        <p>We switch each of these on once the platform has approved our app and we have tested it. Before we do, we update our privacy policy to cover it.</p></div>
      <div class="faq pairs">
        ${next.map(platformRow).join('\n        ')}
      </div>
    </div>
  </section>

  <section id="google">
    <div class="wrap split">
      <h2>Google and YouTube</h2>
      <div class="say">
      <p>We use Google data only to manage the Business Profiles and YouTube channels you connect. Kanosena’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
      <p>Kanosena uses YouTube API Services. By connecting a YouTube channel you agree to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> applies to the data YouTube holds.</p>
      </div>
    </div>
  </section>

  <section id="disconnect">
    <div class="wrap split">
      <h2>Disconnecting and deleting</h2>
      <div class="say">
      <p>Disconnect any account in Kanosena and its access tokens and profile details are deleted straight away. The posts already on your Page or profile stay where they are. You can also remove our access from the platform’s own settings: <a href="${DELETION_PATH}">how to delete your data</a> explains both, for every platform. The full detail is in our <a href="${PRIVACY_PATH}">privacy policy</a>.</p>
      <p>Kanosena is not affiliated with, endorsed by or sponsored by any of these platforms. Their names are trademarks of their owners.</p>
      <p>This service uses the Tumblr application programming interface but is not endorsed or certified by Tumblr, Inc. All of the Tumblr logos and trademarks displayed on this service are the property of Tumblr, Inc.</p>
      </div>
    </div>
  </section>`;
  return companyPage({
    path: ACCOUNTS_PATH,
    name: 'Connected accounts',
    title: 'What we do with the accounts you connect | Kanosena',
    description: 'Which social media accounts you can connect to Kanosena, what each one lets us see, what we do with it and how to disconnect it.',
    h1Html: 'What we do with <span class="hl">your accounts</span>',
    lede: 'Schedule on supported connected accounts only. Check which accounts you can connect and what each connection shares.',
    panel: `<ul class="logos">${available.map((p) => `<li><a href="#${p.icon}">${logo(p, 72).replace(' loading="lazy"', '')}<span>${esc(examples[p.icon].name)}</span></a></li>`).join('')}<li><a href="#next"><b>+${platforms.filter((p) => p.status === 'next').length}</b><span>On the way</span></a></li></ul>`,
    body,
  });
}

// The app page: one plain page about the app itself, for platform reviewers
// as much as for customers. Google's OAuth consent screen names it as the
// "App home page" (Google asks for a page that says what the app is for and
// how it uses Google data). Keep it true to the privacy policy.
function appPage() {
  const body = `<section id="what">
    <div class="wrap narrow prose">
      <h2>What Kanosena does</h2>
      <p>Kanosena is a web app for UK businesses with 1 to 20 staff. Here’s how it helps you write and plan your posts.</p>
      <ol>
        <li><strong>We read your website.</strong> You give us your web address and we build a short profile of your business. Every fact shows where it came from, and you can edit any of it.</li>
        <li><strong>We write your week.</strong> A week of posts with simple branded graphics in your colours, written only from your profile.</li>
        <li><strong>You review each draft.</strong> Approve, edit, reject or ask for a new version.</li>
        <li><strong>You choose when to share.</strong> Approving a weekly draft doesn’t schedule it. Copy its words into your calendar, choose a connected account and set a time.</li>
      </ol>
      <p>${esc(APP_REVIEW_PLATFORMS)}</p>
    </div>
  </section>

  <section id="google">
    <div class="wrap narrow prose">
      <h2>Kanosena and your Google Business Profile</h2>
      <p>Once Google Business Profile is switched on, you will connect it with Google’s own sign-in. This is exactly what Kanosena does with it:</p>
      <ul>
        <li><strong>What we ask Google for:</strong> your name, email address and profile picture, and permission to manage your Business Profiles. You choose which profile to connect.</li>
        <li><strong>What we do with it:</strong> list your profiles so you can pick one, publish the updates you approve, and show how the profile is doing: website clicks, calls, direction requests and map views. Nothing is posted without your approval.</li>
        <li><strong>What we never do:</strong> read or reply to reviews, change your business details, verify locations, sell your data, use it for advertising or use it to train AI models.</li>
        <li><strong>Images:</strong> we never use Google APIs or Google data to create or edit images or video. Kanosena must never be used to make sexual or intimate images of anyone, including AI-generated ones, and our <a href="${TERMS_PATH}#acceptable-use">terms</a> forbid it.</li>
        <li><strong>Taking it back:</strong> disconnect the profile in Kanosena and we delete its access tokens and profile details straight away. You can also remove our access in your Google Account. <a href="${DELETION_PATH}">How to delete your data</a>.</li>
      </ul>
      <p>Kanosena’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. The full detail is in our <a href="${PRIVACY_PATH}#google-user-data">privacy policy</a>.</p>
    </div>
  </section>

  <section id="who">
    <div class="wrap narrow prose">
      <h2>Who runs it</h2>
      <p>Kanosena is run by ${esc(COMPANY.legalName)}, a company registered in England and Wales, company number <a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a>, registered office ${esc(COMPANY.office)}. Questions go to <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>. Read our <a href="${PRIVACY_PATH}">privacy policy</a>, <a href="${TERMS_PATH}">terms of service</a> and <a href="${ACCOUNTS_PATH}">what we do with each account you connect</a>.</p>
    </div>
  </section>`;
  return companyPage({
    path: APP_PATH,
    name: 'The Kanosena app',
    title: 'Kanosena: what the app does and how it uses your data | Kanosena',
    description: 'How Kanosena drafts posts from your website, how you schedule them and how the app uses Google Business Profile data.',
    eyebrow: 'The app',
    h1Html: '<span class="hl">Kanosena</span>',
    lede: 'Kanosena is a social media service for UK small businesses. It drafts posts from your website. You can schedule posts separately in the calendar.',
    body,
    pageHeader: renderHeader(APP_REVIEW_CTA, 'Request early access', 'Early access'),
    pageClosing: `<section class="closing">
    <div class="wrap">
      <h2><span class="hl">Get your first week</span><br><span class="hl w">of posts</span></h2>
      <p>Tell us your web address and we’ll draft a week of posts for you to review. Nothing is published until you approve it.</p>
      <div class="ctas">
        <a class="btn btn-butter" href="${APP_REVIEW_CTA}">Request early access</a>
        <a class="btn btn-ghost" href="/#how">See how it works</a>
      </div>
    </div>
  </section>`,
  });
}

const updateId = (u) => `u-${u.iso}${u.anchor ? '-' + u.anchor : ''}`;
function updatesPage() {
  const body = `<section id="updates">
    <div class="wrap">
      <ol class="updates">
        ${(PHOTOS ? [storyUpdate, ...updates] : updates)
          .map(
            (u) => `<li id="${updateId(u)}">
          <time datetime="${u.iso}">${esc(u.date)}</time>
          <div><h2>${esc(u.title)}</h2>
          <p>${u.bodyHtml}</p>${u.photos ? `
          <p class="shots">${u.photos.map((photo) => `<img src="/photos/${photo}.webp" width="840" height="600" alt="">`).join('')}</p>` : ''}</div>
          ${u.icons ? `<p class="icons">${u.icons.map((icon) => logo({ icon }, 48)).join('')}</p>` : ''}
        </li>`,
          )
          .join('\n        ')}
      </ol>
      <p class="fine">These are historical announcements, so some details have changed. See <a href="/connected-accounts/#now">which accounts you can connect now</a>, <a href="${ACCOUNTS_PATH}">what we do with each one</a> and <a href="/#pricing">${access.updates}</a>.</p>
    </div>
  </section>

  <section id="coming" class="band">
    <div class="wrap split">
      <h2>Coming next</h2>
      <div class="say"><p>${platforms
        .filter((p) => p.status === 'next')
        .map((p) => esc(p.name))
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1')}. There are no dates yet: each one goes live once the platform has approved our app and we have tested it. <a href="${ACCOUNTS_PATH}">What we will do with each one</a>.</p></div>
    </div>
  </section>`;
  return companyPage({
    path: UPDATES_PATH,
    name: 'Updates',
    title: 'Updates | Kanosena',
    description: 'What’s new at Kanosena: new platforms, new guides and other changes that matter to the businesses we work with.',
    h1Html: 'What’s <span class="hl">new</span>',
    lede: 'We add a note here whenever something changes that matters to the businesses we work with.',
    body,
    pageClosing: siteClosing('', false),
  });
}

// Legal pages: the app's own words (pages/legal.mjs), in kanosena.com's frame.
// The same pages stay in the app at app.kanosena.com/*.html.
const legal = await renderLegalPages();

function legalPage({ path, name, description, html, appPath }) {
  const bc = crumbs([
    ['Home', '/'],
    [name, path],
  ]);
  const title = `${name} | Kanosena`;
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${ORIGIN}${path}#webpage`,
        url: ORIGIN + path,
        name,
        description,
        inLanguage: 'en-GB',
        isPartOf: { '@id': `${ORIGIN}/#website` },
        publisher: { '@id': ORG_ID },
        breadcrumb: { '@id': `${ORIGIN}${path}#breadcrumb` },
      },
      { ...bc.data, '@id': `${ORIGIN}${path}#breadcrumb` },
    ],
  };
  return `${head({ title, description, path, type: 'website' })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${legalHeader()}

<main id="main">
  <div class="hero">
    <div class="wrap">
      ${bc.html}
      <span class="eyebrow">Legal</span>
      <h1>${esc(name)}</h1>
      <p class="lede">Effective from ${esc(legal.facts.effectiveDate)}. Last updated ${esc(legal.facts.lastUpdated)}.</p>
    </div>
  </div>

  <section class="legal-page">
    <div class="wrap narrow prose">
      ${html}
      <p class="fine">This page is also in the Kanosena app, at <a href="https://app.kanosena.com${appPath}">app.kanosena.com${appPath}</a>.</p>
    </div>
  </section>
</main>

${renderFooter(true)}`;
}

// Reuse the shared guide layout so every example works without scripts.
function roofersPage() {
  const examples = roofers.examples.map(({ id, title, post, note }, i) => `<li id="${id}">
          <h3>${esc(title)}</h3>
          <blockquote><p id="post-${i + 1}" tabindex="-1">${esc(post)}</p></blockquote>
          <div class="copy-row"><button data-copy="post-${i + 1}" aria-label="Copy “${esc(title)}”" hidden>Copy</button><p role="status"></p></div>
          <p>${esc(note)}</p>
        </li>`).join('\n        ');

  return companyPage({
    path: ROOFERS_PATH,
    name: 'Roofers',
    parents: [['Social media guides', HUB_PATH]],
    title: roofers.title,
    description: roofers.description,
    heroContent: `<h1>5 Facebook posts for <span class="hl">roofers</span></h1>
      <p class="lede">Make it easy to ask for a quote. Name the job, the area and one detail to send privately. These posts are for a fictional roofer. Swap in your own facts before sharing.</p>
      <div class="ctas"><a class="btn" href="#posts">Copy a post</a> <a class="btn-line" href="/?example=roofers#try">Try them in the calendar</a></div>`,
    panel: `<div class="single">${socialPost({ business: 'Example roofer', channel: 'facebook', when: 'Monday 08:00', photo: 'surveyors-2', alt: 'A brick chimney on a tiled roof', words: roofers.examples[0].post })}</div>`,
    body: `<section id="posts">
    <div class="wrap">
      <div class="section-head">
        <h2>Five posts to copy</h2>
        <p>Change the towns, the dates and the details to yours. If one doesn’t fit your work, leave it out.</p>
      </div>
      <ol class="drafts five" role="list">
        ${examples}
      </ol>
    </div>
  </section>

  <section id="reply" class="band butter">
    <div class="wrap split">
      <div><h2>What to send back in a private message</h2></div>
      <div class="say">
        <p>Say a customer comments “How much?” on your garage roof post. Keep their address and phone number out of the public replies. Ask if they’d like to carry on privately, then try this.</p>
        <blockquote class="example-post"><p>Thanks for asking about the garage roof. Which part of town are you in, and is the garage attached to the house or separate? Once I know that, I can suggest a time to come and have a look.</p></blockquote>
        <p>Use what they’ve already told you. If they’ve given you a location, skip that question and ask about the job.</p>
      </div>
    </div>
  </section>

  <section id="next">
    <div class="wrap split">
      <div><h2>Turn one roofing job into a week of posts</h2></div>
      <div class="say">
        <p>Take a porch with six cracked tiles. What did you keep? What did you replace? How did you find a match? <a href="/sample-week/">Edit five sample drafts for this job</a> without signing up. Nothing gets posted.</p>
        <p><a href="/?example=roofers#try">Plan these five examples in the simulated calendar</a>. Move posts to the days you can handle enquiries.</p>
        <p>For other jobs, see our <a href="${HUB_PATH}tradespeople/">social media guide for tradespeople</a>.</p>
      </div>
    </div>
  </section>`,
  });
}

function sitemap() {
  const urls = ['/', AI_PATH, ...guides.map(g => AI_PATH + g.slug + '/'), '/sample-week/', ROOFERS_PATH, APP_PATH, ABOUT_PATH, ACCOUNTS_PATH, ...channelPaths, UPDATES_PATH, PRIVACY_PATH, TERMS_PATH, DELETION_PATH, HUB_PATH, ...trades.filter((t) => !unreleased.includes(t.slug)).map((t) => `${HUB_PATH}${t.slug}/`), ...[...basics, ...howtos, ...facebookGuides, ...reviewGuides, ...awarenessGuides, ...freeTools, ...compared].map((b) => b.path)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- OURS: generated by ours/site/build-pages.mjs -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc><lastmod>${lastModified(u)}</lastmod></url>`).join('\n')}
</urlset>
`;
}

// OURS (2026-12-23): each page's trial buttons say which page they are on. The
// app only saves labels on its own list, so add a new page's there first
// (SIGNUP_SOURCES in libraries/helpers/src/ours/signup.source.ts).
function signUpLabel(rel) {
  const [section, page] = dirname(rel).split('/');
  if (section === 'start') return adverts.find(({ slug }) => slug === page).label ?? `ad-${page}-a`;
  if (section === '.') return 'home';
  if (section === 'social-media-for') return page ? `trade-${page}` : 'trades';
  return page ? `${{ 'ai-assistants': 'ai', channels: 'channel', guides: 'guide' }[section]}-${page}` : section;
}

// An advert's page with its own /go address in public/_redirects uses that instead, and /try for the free try.
function ownLink(rel, name, url) {
  const own = `/${dirname(rel)}/${name}`;
  return readFileSync(join(PUBLIC, '_redirects'), 'utf8').includes(`\n${own} `) ? own : `${url}?from=${signUpLabel(rel)}`;
}

function write(rel, content) {
  const file = join(options.out, rel);
  mkdirSync(dirname(file), { recursive: true });
  // Not on the pages Google's review saw (REVIEWED), nor on the list other websites
  // show on theirs, which promises no tracking: they ask and record nothing.
  const visitors = VISITORS && rel.endsWith('.html') && !REVIEWED.includes(`/${dirname(rel)}/`) && rel !== `${EMBED_PATH.slice(1)}.html`;
  writeFileSync(file, (visitors ? content.replace('</head>', () => `${VISITORS_SCRIPT}\n</head>`) : content)
    .replaceAll(`"${TRIAL_URL}"`, () => `"${ownLink(rel, 'go', TRIAL_URL)}"`)
    .replaceAll(`"${TRY_URL}"`, () => `"${ownLink(rel, 'try', TRY_URL)}"`)
    .replaceAll(`"${TRIAL_URL}?plan=`, () => `"${TRIAL_URL}?from=${signUpLabel(rel)}&amp;plan=`));
  console.log('wrote', rel);
}

function template(file, path) {
  // The words between <!-- open --> or <!-- invitation --> and its closing comment belong to one part only,
  // as do those between <!-- one plan --> or <!-- all plans --> to what is on sale,
  // and <!-- photos --> or <!-- no photos --> to whether photos can become posts,
  // and <!-- free try --> to whether anyone can try that first without an account.
  const part = (html, [keep, drop]) => html
    .replace(new RegExp(`^ *<!-- ${drop} -->\\n.*?<!-- /${drop} -->\\n`, 'gms'), '')
    .replace(new RegExp(`<!-- ${drop} -->.*?<!-- /${drop} -->`, 'gs'), '')
    .replace(new RegExp(`^ *<!-- /?${keep} -->\\n|<!-- /?${keep} -->`, 'gm'), '');
  // The photos version tells its story in three steps, so the price and who we are come straight after them.
  // Everything about writing your own posts follows, instead of coming between the two.
  const inOrder = (html) => {
    const sections = /^  <section .*?^  <\/section>\n/gms;
    const order = ['how', 'pricing', 'control', 'industries', 'calendar-to-try', 'by-hand', 'reach', 'questions', 'google'];
    const place = (section) => order.indexOf(section.match(/ id="(.+?)"/)[1]);
    const sorted = html.match(sections).sort((a, b) => place(a) - place(b));
    return html.replace(sections, () => sorted.shift());
  };
  const page = [OPEN ? ['open', 'invitation'] : ['invitation', 'open'], ALL_PLANS ? ['all plans', 'one plan'] : ['one plan', 'all plans'], PHOTOS ? ['photos', 'no photos'] : ['no photos', 'photos'], FREE_TRY ? ['free try', 'no free try'] : ['no free try', 'free try']]
    .reduce(part, readFileSync(join(PUBLIC, '..', 'pages', file), 'utf8'));
  return (PHOTOS && file === 'home.html' ? inOrder(page) : page)
    .replace('<!-- share image -->', () => shareImage(path))
    .replace('<!-- photo channels -->', PHOTO_CHANNELS)
    .replace('<!-- photo limit -->', PHOTO_LIMIT)
    .replace('<!-- header -->', () => siteHeader(file === 'home.html' ? { home: '' } : { skip: ['review', 'Skip to drafts'] }))
    .replaceAll('<!-- trial link -->', TRIAL_URL)
    .replaceAll('<!-- access link -->', ACCESS_URL)
    .replaceAll('<!-- try link -->', TRY_LINK)
    .replace('<!-- offers -->', offerCards)
    .replace('<!-- offer -->', access.offer)
    .replaceAll('<!-- price -->', PRICE)
    .replaceAll('<!-- trial days -->', TRIAL_DAYS)
    .replaceAll('<!-- trial short -->', TRIAL_SHORT)
    .replaceAll('<!-- trial expiry -->', TRIAL_EXPIRY)
    .replace('<!-- logo -->', () => LOGO('#121212'))
    .replace('<!-- word -->', () => esc(showcaseWord()))
    .replace('<!-- showcase -->', showcaseCards)
    .replace('<!-- story words -->', () => storyWords(esc))
    .replace('<!-- story stage -->', () => storyStage(esc))
    .replace('<!-- story steps -->', () => storySteps(esc))
    .replace('<!-- previews -->', showcasePreviews)
    .replace('<!-- connect -->', connectRows)
    .replace('<!-- reach -->', reachRows)
    .replace('<!-- month -->', showcaseMonth)
    .replace('<!-- phone -->', () => phone(monthOf(available, path === '/' ? undefined : 'roofers').posts))
    .replace('<!-- facts -->', () => facts.map(([h, p]) => `<div><dt>${esc(h)}</dt><dd>${esc(p)}</dd></div>`).join('\n        '))
    .replace('<!-- networks -->', () => available.map(p => `<li>${channelLink(p)}</li>`).join(''))
    .replace('<!-- not yet -->', () => notYetLine(ACCOUNTS_PATH))
    .replace('<!-- coming -->', () => platforms.filter(p => p.wall && !available.includes(p)).map(p => `<li>${esc(p.name)}</li>`).join(''))
    .replace('<!-- face -->', () => `<img id="face" src="${showcasePosts[0].posts[0].photo}" width="840" height="600" alt="">`)
    .replace('<!-- industries -->', industryCards)
    .replace('<!-- every industry -->', everyIndustry)
    .replace('<!-- guides -->', trades.length + 1)
    .replace('<!-- closing -->', () => siteClosing())
    .replace('<!-- footer -->', () => footer);
}

rmSync(join(options.out, 'visitors'), { recursive: true, force: true });
if (VISITORS) await buildVisitors({ out: options.out, posthogKey: options['posthog-key'], adverts: options['advert-results'] });
write('index.html', template('home.html', '/'));
write('examples.json', JSON.stringify(otherMonths(available)) + '\n');
// OURS (2026-12-27): the app's First week offers the same posts to fill in (first-week/trade.posts.ts)
if (resolve(options.out) === PUBLIC) {
  const tradePosts = trades.map(({ slug, name, group }) => JSON.stringify({ slug, name, group, posts: industries[slug].drafts }));
  writeFileSync(join(PUBLIC, '../../../apps/frontend/src/ours/first-week/trade.posts.json'), `[\n${tradePosts.join(',\n')}\n]\n`);
}
write('sample-week/index.html', template('sample-week.html', '/sample-week/'));
for (const guide of [null, ...guides]) {
  const page = assistantPage(guide, esc);
  const dir = page.path.slice(1);
  write(dir + 'index.html', companyPage(page));
  write(dir + 'prompt.txt', connectionPrompt(guide) + '\n');
}
write('social-media-for/index.html', hubPage());
write('social-media-for/roofers/index.html', roofersPage());
for (const t of trades) write(`social-media-for/${t.slug}/index.html`, tradePage(t));
const guidePaths = { hubPath: HUB_PATH, accountsPath: ACCOUNTS_PATH, price: PRICE, trialShort: TRIAL_SHORT, access: access.line, compared: OPEN, allPlans: ALL_PLANS, photos: PHOTOS, tiers: TIERS };
for (const { path } of [...comparisons, ...buyerGuides]) rmSync(join(options.out, path, 'index.html'), { force: true });
for (const page of [...basicsPages(esc, guidePaths), ...howtosPages(esc, guidePaths), ...facebookPages(esc, guidePaths), ...reviewPages(esc), ...awarenessPages(esc, guidePaths), ...toolPages(esc, guidePaths), ...(OPEN ? [...comparePages(esc, guidePaths), ...buyerPages(esc, guidePaths)] : [])]) {
  write(page.path.slice(1) + 'index.html', companyPage({ ...page, parents: [['Social media guides', HUB_PATH]] }));
}
// Adverts lead to a trial, so their pages wait for the second part too.
for (const { slug } of adverts) rmSync(join(options.out, START_PATH, slug), { recursive: true, force: true });
for (const page of OPEN ? advertPages(esc, { ...guidePaths, trialDays: TRIAL_DAYS, trialExpiry: TRIAL_EXPIRY, trialUrl: TRIAL_URL, tryLink: FREE_TRY && TRY_LINK, list: options.list === 'on', run }) : []) {
  write(page.path.slice(1) + 'index.html', companyPage({ ...page, pageHeader: advertHeader, crumbless: true, ...(page.look && { pageClosing: '' }) }));
}
write(CALENDAR_PATH.slice(1) + CALENDAR_FILE + '.ics', calendarIcs());
write(CALENDAR_PATH.slice(1) + CALENDAR_FILE + '.csv', calendarCsv());
write(AWARENESS_PATH.slice(1) + AWARENESS_FILE + '.ics', calendarIcs(awarenessDays, { name: 'UK awareness days 2027', stamp: '20261227', prefix: 'awareness-' }));
write(AWARENESS_PATH.slice(1) + AWARENESS_FILE + '.csv', calendarCsv(awarenessDays, 'Nation'));
for (const [file, content] of toolExtras(esc)) write(file, content);
write('about/index.html', aboutPage());
write('connected-accounts/index.html', accountsPage());
for (const platform of available) {
  const page = channelPage(platform, esc, ACCOUNTS_PATH, access.more, available);
  write(page.path.slice(1) + 'index.html', companyPage(page));
}
write('updates/index.html', updatesPage());
write('app/index.html', appPage());
write('privacy/index.html', legalPage({ path: PRIVACY_PATH, name: 'Privacy policy', description: 'What personal data Kanosena collects, why, how long we keep it, who we share it with, how we use data from Google and other platforms, and your rights.', html: legal.privacy, appPath: '/privacy.html' }));
write('terms/index.html', legalPage({ path: TERMS_PATH, name: 'Terms of service', description: 'The terms for using Kanosena, the social media service run by Steady Lamp Ltd.', html: legal.terms, appPath: '/terms.html' }));
write('data-deletion/index.html', legalPage({ path: DELETION_PATH, name: 'How to delete your data', description: 'How to disconnect your accounts from Kanosena, remove our access on each platform, and ask us to delete your data.', html: legal.dataDeletion, appPath: '/data-deletion.html' }));
write('sitemap.xml', sitemap());
