// OURS (2026-12-16): assembles the home and sample templates with the shared site frame.
// Builds the kanosena.com guide pages ("Social media for your trade")
// from pages/trades.mjs, pages/industries.mjs and pages/roofers.mjs, the free guides for any trade from
// pages/basics.mjs, the company pages (About us, Connected accounts,
// Updates, the app page) from pages/company.mjs, the legal pages (privacy, terms, data
// deletion) from the app's own legal components via pages/legal.mjs, and the
// sitemap. The output is plain static
// HTML that is committed under public/, so deploying needs no build step.
//
//   node ours/site/build-pages.mjs
//
// Run it after editing a guide, pages/company.mjs or the app's
// legal pages (apps/frontend/src/ours/legal), then commit the changed files.
// Update lastModified() when a page changes (sitemap + dateModified).
// Details: ours/site/README.md
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trades, hub, CHECKED } from './pages/trades.mjs';
import { COMPANY, promises, platforms, updates } from './pages/company.mjs';
import { AI_PATH, assistantPage, connectionPrompt, guides } from './pages/assistants.mjs';
import { calendar } from './pages/calendar.mjs';
import { showcase } from './pages/showcase.mjs';
import { CHANNELS_PATH, channelPage, channelPath, examples } from './pages/channels.mjs';
import { BASICS_PATH, CALENDAR_FILE, CALENDAR_PATH, SCHEDULE_PATH, basics, basicsPages, calendarCsv, calendarIcs } from './pages/basics.mjs';
import { INDUSTRIES_CHECKED, industries, industryLinks, industrySections } from './pages/industries.mjs';
import { cards } from './share-cards.mjs';
import { roofers } from './pages/roofers.mjs';
import { renderLegalPages } from './pages/legal.mjs';

const ORIGIN = 'https://kanosena.com';
const HUB_PATH = '/social-media-for/';
const ABOUT_PATH = '/about/';
const ACCOUNTS_PATH = '/connected-accounts/';
const UPDATES_PATH = '/updates/';
const APP_PATH = '/app/';
const PRIVACY_PATH = '/privacy/';
const TERMS_PATH = '/terms/';
const DELETION_PATH = '/data-deletion/';
const ROOFERS_PATH = HUB_PATH + 'roofers/';
const available = platforms.filter(p => p.status === 'now' && !p.limitedAccess);
const channelPaths = available.map(channelPath);
// Self-service sign-up in the app. OURS (2026-12-22): only publish links to it once sign-up is open.
const TRIAL_URL = 'https://app.kanosena.com/auth/trial';
// The legal pages keep the header Google's branding review saw (legalFrame below).
const ACCESS_URL = 'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena';
// Only significant page edits change the date. Shared navigation can change separately.
const lastModified = (path) => ({
  '/': '2026-12-21',
  '/sample-week/': '2026-12-16',
  ...Object.fromEntries(channelPaths.map(url => [url, '2026-12-16'])),
  [ACCOUNTS_PATH]: '2026-12-21',
  [UPDATES_PATH]: '2026-12-21',
  ...Object.fromEntries(trades.map(t => [HUB_PATH + t.slug + '/', '2026-12-16'])),
  ...Object.fromEntries(Object.keys(industries).map(slug => [HUB_PATH + slug + '/', '2026-12-22'])),
  [AI_PATH]: '2026-12-16',
  ...Object.fromEntries(guides.map(g => [AI_PATH + g.slug + '/', '2026-12-16'])),
  [AI_PATH + 'chatgpt/']: '2026-12-20',
  [HUB_PATH]: '2026-12-22',
  ...Object.fromEntries(basics.map(b => [b.path, '2026-12-21'])),
  [ROOFERS_PATH]: '2026-12-16',
  [ABOUT_PATH]: '2026-12-16',
  [PRIVACY_PATH]: '2026-12-20',
  [TERMS_PATH]: '2026-12-20',
  [DELETION_PATH]: '2026-12-20',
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
const TRIAL_SHORT =
  `14-day free trial, then ${PRICE} a month, charged automatically unless you cancel on the Plan and usage page before the trial ends. You need a card to start.`;
const TRIAL_EXPIRY =
  `When your trial ends, we charge your card ${PRICE} automatically, then every month until you cancel. To cancel, choose Cancel plan on the Plan and usage page. Cancel before the trial ends and you won’t be charged.`;
const CLOSING_LINE = `${TRIAL_SHORT} Questions? Email ${COMPANY.email}.`;
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), 'public');

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ld = (o) => JSON.stringify(o, null, 1).replace(/</g, '\\u003c');

const LOGO = (stroke) =>
  `<svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-6 50 50)"><rect x="8" y="14" width="84" height="72" rx="17" fill="#FFE15A" stroke="${stroke}" stroke-width="5"/><path fill="#121212" transform="translate(-10 -9) scale(.11)" d="M324 305h108v191l173-191h150L556 520l209 253H617L466 587l-34 35v151H324z"/></g></svg>`;

const MARK = (deg) =>
  `<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><rect x="3" y="3" width="34" height="34" rx="10" fill="#FFE15A" stroke="#121212" stroke-width="2.5" transform="rotate(${deg} 20 20)"/><path d="M20 11 v11" fill="none" stroke="#121212" stroke-width="3.6" stroke-linecap="round"/><circle cx="20" cy="28.5" r="2.4" fill="#121212"/></svg>`;

// The ticked sticker used for our promises (as on the homepage).
const CHECK = (deg) =>
  `<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><rect x="3" y="3" width="34" height="34" rx="10" fill="#FFE15A" stroke="#121212" stroke-width="2.5" transform="rotate(${deg} 20 20)"/><path d="M12 21 l5 5 l11 -12" fill="none" stroke="#121212" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const ORG_ID = `${ORIGIN}/#organization`;

// OURS (2026-12-15): only the featured pages use wide artwork.
function shareImage(path) {
  const name = path === '/' ? 'home'
    : path.startsWith(AI_PATH) ? 'assistants'
    : path === ROOFERS_PATH || path === '/sample-week/' ? 'roofers'
    : null;
  if (!name) return `<meta property="og:image" content="${ORIGIN}/logo-512.png">
<meta property="og:image:width" content="512">
<meta property="og:image:height" content="512">
<meta property="og:image:alt" content="Kanosena">
<meta name="twitter:card" content="summary">`;

  const image = `${ORIGIN}/share-${name}.png`;
  const [first, second, caption] = cards[name];
  const title = `${first} ${second}`.replace(/\.$/, '');
  const alt = esc(`Kanosena. ${title}. ${caption}.`);
  return `<meta property="og:image" content="${image}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${alt}">`;
}

function head({ title, description, path, type = 'article' }) {
  const url = ORIGIN + path;
  const styles = path === APP_PATH ? '' : '\n<link rel="stylesheet" href="/marketing.css">';
  const guide = path.startsWith(AI_PATH) ? '\n<link rel="stylesheet" href="/assistants.css">\n<link rel="alternate" type="text/plain" title="Connection prompt" href="' + path + 'prompt.txt">' : '';
  const channel = path.startsWith(CHANNELS_PATH) ? '\n<link rel="stylesheet" href="/channels.css">' : '';
  const basic = path.startsWith(BASICS_PATH) || path.startsWith(HUB_PATH) ? '\n<link rel="stylesheet" href="/guides.css">' : '';
  const script = guide || path === ACCOUNTS_PATH ? '\n<script defer src="/marketing.js"></script>' : '';
  return `<!doctype html>
<!-- OURS: generated by ours/site/build-pages.mjs from ours/site/pages/*.mjs. Edit those, not this file. -->
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="application-name" content="Kanosena">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="Kanosena">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(title.replace(/ \| Kanosena$/, ''))}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
${shareImage(path)}
<meta name="theme-color" content="#6B3BFF">
<link rel="preload" href="/fonts/DelaGothicOne-Regular-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/InstrumentSans-Variable-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">${styles}${guide}${channel}${basic}${script}`;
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
  ['Try the calendar', '/#try'], ['How it works', '/#how'], ['Guides by trade', HUB_PATH],
  ['UK calendar 2027', CALENDAR_PATH], ['Account eligibility', ACCOUNTS_PATH], ['Price and trial', '/#pricing'],
];
// Keep the reviewed legal frame intact, including its original menu labels.
const legalDestinations = [
  ['How it works', '/#how'], ['AI assistants', AI_PATH], ['Guides by trade', HUB_PATH],
  ['Account eligibility', ACCOUNTS_PATH], ['Sample week', '/sample-week/'], ['Early access', '/#pricing'],
];
const links = (items) => items.map(([label, href]) => `<a href="${href}">${esc(label)}</a>`).join('\n        ');
const channelLink = (p) => {
  const label = esc(p.name);
  return `<a href="${channelPath(p)}" title="${label}"><img src="/platforms/${p.icon}.png" width="36" height="36" alt="">${label}</a>`;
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
const marketingHeader = (target, label, legalFrame = false) => {
  const channelLinks = available.map(p => channelLink(p)).join('\n        ');
  return `<a class="skip" href="#${target}">${label}</a>
<header id="top">
  <div class="wrap bar">
    <a class="brand" href="/" aria-label="Kanosena home">${LOGO('#121212')}<span>Kanosena</span></a>
    <nav class="wide" aria-label="Main">
      ${legalFrame ? dropdown('assistants-menu', 'AI assistants', AI_PATH, assistantLinks) : '<a href="/#try">Try the calendar</a>'}
      <a href="/#how">How it works</a>
      ${dropdown('channels-menu', 'Channels', ACCOUNTS_PATH, channelLinks)}
      <a href="${HUB_PATH}">Guides by trade</a>
      <a href="/#questions">Questions</a>
    </nav>
    <nav aria-label="Access">
      <a href="https://app.kanosena.com/auth/login">Log in</a>
      ${legalFrame
        ? `<a class="btn btn-butter btn-sm" href="${ACCESS_URL}"><span class="hide-xs">Request early access</span><span class="show-xs">Early access</span></a>`
        : `<a class="btn btn-butter btn-sm" href="/#pricing">Free trial</a>`}
      <button class="menu-toggle" popovertarget="menu" aria-label="Menu"><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></button>
    </nav>
    <nav popover id="menu" aria-label="Explore">
        ${legalFrame ? `<a href="/#how">How it works</a>
        <details><summary>AI assistants</summary>
          <a href="${AI_PATH}">AI assistants overview</a>
          ${assistantLinks}
        </details>` : links([['Try the calendar', '/#try'], ['How it works', '/#how']])}
        <details><summary>Channels</summary>
          <a href="${ACCOUNTS_PATH}">All accounts</a>
          ${channelLinks}
        </details>
        ${links([['Guides by trade', HUB_PATH], ['Sample week', '/sample-week/'], [legalFrame ? 'Early access' : 'Price and trial', '/#pricing'], ['Questions', '/#questions'], ['About us', ABOUT_PATH]])}
    </nav>
  </div>
</header>`;
};
const header = marketingHeader('main', 'Skip to content');

const renderFooter = (legalFrame = false) => `<footer>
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
        ${links([['Questions', '/#questions'], ...(legalFrame ? [] : [['Optional AI guides', AI_PATH]]), ['Privacy policy', PRIVACY_PATH], ['Terms of service', TERMS_PATH], ['Data deletion', DELETION_PATH]])}
      </nav>
    </div>
    <p class="legal">© 2026 ${esc(COMPANY.legalName)}. Registered in England and Wales, company number <a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a>. Registered office: ${esc(COMPANY.office)}.</p>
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

const closing = (
  line,
  how,
  {
    heading = '<span class="hl">Your business.</span><br><span class="hl w">Your calendar.</span>',
    ctaHref = TRIAL_URL,
    ctaLabel = 'Start free trial',
  } = {},
) => `<section class="closing">
    <div class="wrap">
      <h2>${heading}</h2>
      <p>${esc(line)}</p>
      <div class="ctas">
        <a class="btn btn-butter" href="${ctaHref}">${esc(ctaLabel)}</a>
        <a class="btn btn-ghost" href="${how}">${how === '/#how' ? 'See how it works' : 'Try the calendar'}</a>
      </div>
    </div>
  </section>`;

// The made-up business's own type: font, weight, italic, capitals.
const artType = (a) =>
  [`font-family:${a.font}`, a.weight && `font-weight:${a.weight}`, a.italic && 'font-style:italic', a.upper && 'text-transform:uppercase']
    .filter(Boolean)
    .join(';');

function card(c) {
  const a = c.art;
  const when = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][c.day] + ' · ' + c.time;
  return `<article class="card">
          <div class="art" role="img" aria-label="Example graphic: ${esc(c.big)}" style="background:${a.bg};color:${a.fg}">
            <span class="kick" style="color:${a.acc}">${esc(c.kick)}</span>
            <span class="big" style="${esc(artType(a))}">${esc(c.big)}</span>
          </div>
          <div class="bd"><span class="wh"><img src="/platforms/${c.channel}.png" width="20" height="20" alt="">${esc(when)} · ${esc(examples[c.channel].name)}</span><p class="cp">${esc(c.cp)}</p></div>
        </article>`;
}

const roofersLink = `
      <p class="guide-link"><a href="${ROOFERS_PATH}">5 Facebook posts for roofers</a> to invite quote requests, with a reply you can adapt for private messages.</p>`;

function tradePage(t) {
  const path = `${HUB_PATH}${t.slug}/`;
  const bc = crumbs([
    ['Home', '/'],
    ['Social media for your trade', HUB_PATH],
    [t.name, path],
  ]);
  const others = trades.filter((o) => o.slug !== t.slug);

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

  const yearSrc = t.yearSrc
    ? `<p class="fine">Sources: ${t.yearSrc.map(([l, u]) => `<a href="${u}">${esc(l)}</a>`).join(', ')}.</p>`
    : '';

  return `${head({ title: t.title, description: t.description, path })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${header}

<main id="main">
  <div class="hero">
    <div class="wrap">
      ${bc.html}
      <div class="trade-intro">
        <div>
          <span class="eyebrow">UK trade guide</span>
          <h1>${t.h1Html}</h1>
          <p class="lede">${esc(t.lede)}</p>
          <div class="ctas">
            <a class="btn btn-butter" href="/?example=${t.slug}#try">Try this week in the demo</a>
            <a class="btn btn-ghost" href="#example">See example posts</a>
          </div>
          <p class="small">${TRIAL_SHORT}</p>
        </div>
        ${tradeArt(t)}
      </div>
      <nav class="jump" aria-label="In this guide">${links([['Post ideas', '#ideas'], ...industryLinks(t.slug), ['Key dates', '#year'], ['Rules', '#rules'], ['Example week', '#example'], ['Questions', '#questions']])}</nav>
    </div>
  </div>

  <section id="ideas">
    <div class="wrap">
      <div class="section-head">
        <h2>What’s worth <span class="hl">posting</span></h2>
        <p>${esc(t.ideasIntro)}</p>
      </div>
      <ul class="ideas">
        ${t.ideas.map(([h, p]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n        ')}
      </ul>${t.slug === 'tradespeople' ? roofersLink : ''}
    </div>
  </section>${industrySections(t.slug, esc)}

  <section id="year">
    <div class="wrap">
      <div class="section-head">
        <h2>Your year <span class="hl">at a glance</span></h2>
        <p>${esc(t.yearIntro || 'Moments in the UK calendar worth planning posts around.')}</p>
      </div>
      <div class="year"><dl>
        ${t.year.map(([w, d]) => `<dt>${esc(w)}</dt><dd>${esc(d)}</dd>`).join('\n        ')}
      </dl></div>
      ${yearSrc}
      <p class="guide-link">Planning the whole year? <a href="${CALENDAR_PATH}">Download the UK social media calendar for 2027</a>.</p>
    </div>
  </section>

  <section id="rules">
    <div class="wrap">
      <div class="section-head">
        <h2>Rules worth <span class="hl">knowing</span></h2>
        <p>Social media posts are advertising, so the usual rules apply. These are the ones that come up most in your line of work.</p>
      </div>
      <ul class="rules">
        ${t.rules
          .map(
            (r, i) =>
              `<li>${MARK([-5, 4, -3, 5][i % 4])}<div><h3>${esc(r.h)}</h3><p>${esc(r.p)}</p>${
                r.src ? `<a class="src" href="${r.src[1]}">${esc(r.src[0])}</a>` : ''
              }</div></li>`,
          )
          .join('\n        ')}
      </ul>
      <p class="fine">General information, checked on ${t.checked ?? `${CHECKED} and ${INDUSTRIES_CHECKED}`}. It isn’t legal advice: check with the body named for your own situation.</p>
    </div>
  </section>

  <section id="example">
    <div class="wrap">
      <div class="section-head">
        <h2>A week of <span class="hl">example posts</span></h2>
        <p>These posts are for a fictional business. Try changing a time or editing the words to suit your own week.</p>
      </div>
      <div class="week">
        <div class="week-top">
          <h3>${esc(t.example.label)}</h3>
          <small>UK time · Simulation only · Nothing scheduled</small>
        </div>
        <div class="cards">
        ${t.example.cards.map(card).join('\n        ')}
        </div>
        <div><a class="btn btn-violet" href="/?example=${t.slug}#try">Edit this example week</a></div>
      </div>
    </div>
  </section>

  <section id="how">
    <div class="wrap">
      <div class="section-head">
        <h2>Schedule <span class="hl">in the app</span></h2>
        <p>Start with a date your customers care about and work backwards.</p>
      </div>
      <ul class="helps">
        <li><b>Connect an account</b><span>Verify your email, create your account and start your free trial. In Calendar, choose Add Channel to connect a supported account you manage. Check the <a href="${ACCOUNTS_PATH}">account requirements</a> first.</span></li>
        <li><b>Write your post</b><span>Choose Create Post, select your connected account and write or paste your text. Include a picture for an Instagram feed post.</span></li>
        <li><b>Review the timing</b><span>Choose the date and local time. Leave enough time for customers to respond.</span></li>
        <li><b>Check the details</b><span>Review the post, account and time, then choose Schedule. You can edit or cancel before the post goes out.</span></li>
      </ul>
      <p class="guide-link">Not using Kanosena? See <a href="${SCHEDULE_PATH}">how to schedule Facebook and Instagram posts</a> with Meta’s free tools.</p>
    </div>
  </section>

  <section id="questions">
    <div class="wrap">
      <div class="section-head"><h2>Questions</h2></div>
      <div class="faq">
        ${t.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n        ')}
      </div>
    </div>
  </section>

  <section id="other-trades">
    <div class="wrap">
      <div class="section-head"><h2>Guides for other trades</h2></div>
      <ul class="trades">
        ${others.map(tradeCard).join('\n        ')}
      </ul>
    </div>
  </section>

  ${closing(CLOSING_LINE, `/?example=${t.slug}#try`)}
</main>

${footer}`;
}

function tradeArt(t) {
  return `<svg class="trade-art" viewBox="0 0 100 100" aria-hidden="true"><use href="/trades.svg#${t.slug}"/></svg>`;
}

// The homepage's example posts: three at the top, and the middle one again as
// it looks on Facebook and Instagram. trade.js fills them for the other trades.
const shownTrades = Object.keys(showcase).map(slug => trades.find(t => t.slug === slug));
const showcasePosts = shownTrades.map(({ slug, example }) => ({
  slug,
  business: example.label,
  word: showcase[slug].word,
  posts: showcase[slug].posts.map(({ photo, ...post }, i) => ({
    ...post,
    photo: `/photos/${photo}.webp`,
    when: `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][example.cards[i].day]} ${example.cards[i].time}`,
  })),
}));
const showcaseWord = () => showcasePosts[0].word;
const picture = ({ photo, alt }) => `<img class="photo" src="${photo}" width="840" height="600" alt="${esc(alt)}">`;
const accountIcons = ['facebook', 'instagram']
  .map(icon => `<img src="/platforms/${icon}.png" width="22" height="22" alt="${esc(examples[icon].name)}">`).join('');

const showcaseCards = () => `<div class="stack">
      ${showcasePosts[0].posts.map(post => `<article>
        ${picture(post)}
        <div><p class="when"><span class="slot">${post.when}</span>${accountIcons}</p><p class="copy">${esc(post.copy)}</p></div>
      </article>`).join('\n      ')}
    </div>
    <div class="wrap">
      <div class="chips" id="pick" role="group" aria-label="Your trade" hidden>
        ${showcasePosts.map(({ word }, i) => `<button aria-pressed="${!i}">${esc(word[0].toUpperCase() + word.slice(1))}</button>`).join('\n        ')}
      </div>
      <p class="note">Example posts for made-up businesses. <a id="guide" href="${HUB_PATH}${shownTrades[0].slug}/">Read the guide for <span>${esc(showcaseWord())}</span></a> <button id="pause" hidden>Pause</button></p>
      <template id="trade-posts">${esc(JSON.stringify(showcasePosts))}</template>
    </div>`;

const stroke = (paths) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const HEART = stroke('<path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 8 1.7C20 15 12 20 12 20z"/>');
const BUBBLE = stroke('<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5 6 15.2a7.5 7.5 0 1 1 14-3.7z"/>');
const SEND = stroke('<path d="M20.5 4L3.5 10l7 3.5L14 20.5z"/><path d="M20.5 4l-10 9.5"/>');
const THUMB = stroke('<path d="M7 11l4-7c1.7 0 2.5 1.2 2.2 3L12.7 10H18a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 16.8 20H7zM7 11H4v9h3"/>');

const showcasePreviews = () => {
  const { business, posts } = showcasePosts[0];
  const post = posts[1];
  const name = `<span class="initial" aria-hidden="true">${esc(business.replace('Example ', '')[0].toUpperCase())}</span><b class="business">${esc(business)}</b>`;
  return `<div class="previews">
          <figure><figcaption>On Facebook</figcaption>
            <div class="mock"><p class="by">${name}</p><p class="copy">${esc(post.copy)}</p>${picture(post)}<p class="acts">${THUMB}${BUBBLE}${SEND}</p></div></figure>
          <figure><figcaption>On Instagram</figcaption>
            <div class="mock tall"><p class="by">${name}</p>${picture(post)}<p class="acts">${HEART}${BUBBLE}${SEND}</p><p class="copy">${esc(post.copy)}</p></div></figure>
        </div>`;
};

function tradeCard(t) {
  return `<li><a href="${HUB_PATH}${t.slug}/">${tradeArt(t)}<h3>${esc(t.name)}</h3><p>${esc(t.short)}</p><span class="go">Read the guide</span></a></li>`;
}

const basicCards = () =>
  basics.map((b) => `<li><a href="${b.path}"><h3>${esc(b.name)}</h3><p>${esc(b.short)}</p><span class="go">Read the guide</span></a></li>`).join('\n        ');

function hubPage() {
  const bc = crumbs([
    ['Home', '/'],
    ['Social media for your trade', HUB_PATH],
  ]);
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${ORIGIN}${HUB_PATH}#webpage`,
        url: ORIGIN + HUB_PATH,
        name: 'Social media for your trade',
        description: hub.description,
        inLanguage: 'en-GB',
        isPartOf: { '@id': `${ORIGIN}/#website` },
        publisher: { '@id': ORG_ID },
        dateModified: lastModified(HUB_PATH),
        breadcrumb: { '@id': `${ORIGIN}${HUB_PATH}#breadcrumb` },
        hasPart: [...trades.map((t) => `${HUB_PATH}${t.slug}/`), ROOFERS_PATH, ...basics.map((b) => b.path)]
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
${header}

<main id="main">
  <div class="hero">
    <div class="wrap">
      ${bc.html}
      <span class="eyebrow">${esc(hub.eyebrow)}</span>
      <h1>${hub.h1Html}</h1>
      <p class="lede">${esc(hub.lede)}</p>
      <div class="ctas">
        <a class="btn btn-butter" href="#guides">Find your trade</a>
        <a class="btn btn-ghost" href="/#try">Try the calendar</a>
      </div>
      <p class="small">Try the offline demo with fictional posts and no account. In the app: ${TRIAL_SHORT}</p>
    </div>
  </div>

  <section id="guides">
    <div class="wrap">
      <div class="section-head">
        <h2>Pick your <span class="hl">trade</span></h2>
        <p>Each guide covers what to post, the UK dates worth planning around, and the advertising rules that apply to you, with links to the source.</p>
      </div>
      <ul class="trades">
        ${trades.map(tradeCard).join('\n        ')}
      </ul>${roofersLink}
    </div>
  </section>

  <section id="any-trade">
    <div class="wrap">
      <div class="section-head">
        <h2>For <span class="hl">any business</span></h2>
        <p>Free help with what to post, how to schedule it and when. No sign-up needed.</p>
      </div>
      <ul class="trades">
        ${basicCards()}
      </ul>
    </div>
  </section>

  <section id="not-listed">
    <div class="wrap narrow prose">
      <h2>Don’t see your trade?</h2>
      <p>In Calendar, choose Add Channel to connect a <a href="${ACCOUNTS_PATH}">supported account</a>. Choose Create Post to add your text. Check the account and time, then select Schedule.</p>
      <p>Email <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a> if you’re not sure Kanosena suits your business. Tell us what you do and where you work.</p>
    </div>
  </section>

  ${closing(CLOSING_LINE, '/#try')}
</main>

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
  pageType = 'WebPage',
  pageHeader = header,
  pageClosing = closing(CLOSING_LINE, '/#try'),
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
  return `${head({ title, description, path, type: 'website' })}
<script type="application/ld+json">
${ld(graph)}
</script>
</head>
<body>
${pageHeader}

<main id="main">
  <div class="hero">
    <div class="wrap">
      ${bc.html}
      ${heroContent ?? `<span class="eyebrow">${esc(eyebrow)}</span>
      <h1>${h1Html}</h1>
      <p class="lede">${esc(lede)}${path.startsWith(AI_PATH) ? ' <a href="#connect">Setup and permissions</a>' : ''}</p>`}
    </div>
  </div>

  ${body}

  ${pageClosing}
</main>

${path === APP_PATH ? reviewFooter : footer}`;
}


const promiseList = () =>
  promises.map(([h, p], i) => `<li>${CHECK([-5, 4, -3, 5][i % 4])}<div><h3>${esc(h)}</h3><p>${esc(p)}</p></div></li>`).join('\n        ');

function aboutPage() {
  const facts = [
    ['Trading name', 'Kanosena'],
    ['Company', `${esc(COMPANY.legalName)}, a private limited company registered in England and Wales`],
    ['Company number', `<a href="${COMPANY.companiesHouse}">${esc(COMPANY.number)}</a> (Companies House)`],
    ['Incorporated', `<time datetime="${COMPANY.incorporatedIso}">${esc(COMPANY.incorporated)}</time>`],
    ['Registered office', esc(COMPANY.office)],
    ['Email', `<a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>`],
  ];
  if (COMPANY.founder) facts.splice(1, 0, ['Founder and director', esc(COMPANY.founder)]);
  const body = `<section id="who">
    <div class="wrap">
      <div class="section-head">
        <h2>Who <span class="hl">we are</span></h2>
        <p>Kanosena is a trading name of ${esc(COMPANY.legalName)}, a UK software company. These details match our entry at Companies House.</p>
      </div>
      <div class="year facts"><dl>
        ${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('\n        ')}
      </dl></div>
    </div>
  </section>

  <section id="what">
    <div class="wrap narrow prose">
      <h2>What we do</h2>
      <p>Kanosena helps UK small businesses plan social posts in a weekly calendar. In Calendar, choose Add Channel to connect a supported account. Choose Create Post to write or paste your text. Check the account and time, then select Schedule. You can change or cancel a scheduled post before it goes out.</p>
      <p>Every new business can start one 14-day free trial. You add a card to start and pay nothing during it. After that it’s ${PRICE} a month, charged automatically, unless you cancel on the Plan and usage page before the trial ends. Check the <a href="${ACCOUNTS_PATH}">account requirements</a> before you start. Our <a href="${UPDATES_PATH}">updates page</a> says what has changed.</p>
    </div>
  </section>

  <section id="promises">
    <div class="wrap">
      <div class="section-head">
        <h2>What we <span class="hl">promise</span></h2>
        <p>It’s your business and your name. We built Kanosena around that.</p>
      </div>
      <ul class="rules">
        ${promiseList()}
      </ul>
    </div>
  </section>

  <section id="open">
    <div class="wrap narrow prose">
      <h2>Open about how it works</h2>
      <p>Kanosena is built on open-source software under the GNU Affero General Public License, and <a href="https://github.com/calvin22580/postiz-app">our source code</a> is public, so anyone can see how it handles your posts and your data.</p>
      <p>Read our <a href="https://app.kanosena.com/privacy.html">privacy policy</a>, our <a href="https://app.kanosena.com/terms.html">terms of service</a> and <a href="https://app.kanosena.com/data-deletion.html">how to delete your data</a>. Questions about any of it: email <a href="mailto:${COMPANY.email}">${esc(COMPANY.email)}</a>.</p>
    </div>
  </section>`;
  return companyPage({
    path: ABOUT_PATH,
    pageType: 'AboutPage',
    name: 'About us',
    title: 'About Kanosena | Kanosena',
    description: `Who runs Kanosena, what it does and what we promise. Kanosena is a trading name of ${COMPANY.legalName}, company number ${COMPANY.number}, registered in England and Wales.`,
    eyebrow: 'About us',
    h1Html: '<span class="hl">About</span> Kanosena',
    lede: 'Plan a week of your own social posts. Choose where and when to share each one.',
    body,
  });
}

function platformCard(p) {
  const sticker = p.review
    ? '<span class="stk wait">Limited until review</span>'
    : p.limitedAccess
    ? '<span class="stk wait">Older accounts only</span>'
    : p.status === 'now'
      ? '<span class="stk ok">Open to new accounts</span>'
      : '<span class="stk wait">On the way</span>';
  const when = p.status === 'now' ? ['What we see', 'What we do with it'] : ['What we will see', 'What we will do with it'];
  return `<li${p.icon ? ` id="${p.icon}"` : ''}>
          <div class="acct-top"><h3>${esc(p.name)}</h3>${sticker}</div>${p.note ? `
          <p class="acct-note">${esc(p.note)}</p>` : ''}
          <dl><dt>${when[0]}</dt><dd>${esc(p.sees)}</dd><dt>${when[1]}</dt><dd>${esc(p.does)}</dd></dl>${available.includes(p) ? `
          <a class="route" href="${channelPath(p)}">Scheduling guide for ${esc(p.name)}</a>` : ''}
        </li>`;
}

function accountsPage() {
  // Fully working platforms first, then those still limited by a review.
  const earlier = platforms.filter((p) => p.limitedAccess).sort((a, b) => Number(!!a.review) - Number(!!b.review));
  const next = platforms.filter((p) => p.status === 'next');
  const body = `<section id="promises">
    <div class="wrap">
      <div class="section-head">
        <h2>Before you connect</h2>
        <nav aria-label="Account information">${links([['Current accounts', '#now'], ['On the way', '#next'], ['Disconnecting', '#disconnect']])}</nav>
      </div>
      <ul class="rules">
        ${promiseList()}
      </ul>
    </div>
  </section>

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

  <section id="earlier">
    <div class="wrap">
      <div class="section-head">
        <h2>For some older accounts</h2>
        <p>New Kanosena accounts can’t connect these. If your account is older, check Add Channel in your calendar to see which of them you can use. Where a platform is still reviewing our app, the card says what is limited until it finishes.</p>
      </div>
      <ul class="accts">
        ${earlier.map(platformCard).join('\n        ')}
      </ul>
    </div>
  </section>

  <section id="next">
    <div class="wrap">
      <div class="section-head">
        <h2>On <span class="hl">the way</span></h2>
        <p>We switch each of these on once the platform has approved our app and we have tested it. Before we do, we update our privacy policy to cover it.</p>
      </div>
      <ul class="accts">
        ${next.map(platformCard).join('\n        ')}
      </ul>
    </div>
  </section>

  <section id="google">
    <div class="wrap narrow prose">
      <h2>Google and YouTube</h2>
      <p>We use Google data only to manage the Business Profiles and YouTube channels you connect. Kanosena’s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
      <p>Kanosena uses YouTube API Services. By connecting a YouTube channel you agree to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>, and the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> applies to the data YouTube holds.</p>
    </div>
  </section>

  <section id="disconnect">
    <div class="wrap narrow prose">
      <h2>Disconnecting and deleting</h2>
      <p>Disconnect any account in Kanosena and its access tokens and profile details are deleted straight away. You can also remove our access from the platform’s own settings: <a href="${DELETION_PATH}">how to delete your data</a> explains both, for every platform. The full detail is in our <a href="${PRIVACY_PATH}">privacy policy</a>.</p>
      <p>Kanosena is not affiliated with, endorsed by or sponsored by any of these platforms. Their names are trademarks of their owners.</p>
    </div>
  </section>`;
  return companyPage({
    path: ACCOUNTS_PATH,
    name: 'Connected accounts',
    title: 'What we do with the accounts you connect | Kanosena',
    description: 'Which social media accounts you can connect to Kanosena, what each one lets us see, what we do with it and how to disconnect it.',
    eyebrow: 'Connected accounts',
    h1Html: 'What we do with <span class="hl">your accounts</span>',
    lede: 'Schedule on supported connected accounts only. Check which accounts you can connect and what each connection shares.',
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
    pageClosing: closing(
      'Tell us your web address and we’ll draft a week of posts for you to review. Nothing is published until you approve it.',
      '/#how',
      {
        heading: '<span class="hl">Get your first week</span><br><span class="hl w">of posts</span>',
        ctaHref: APP_REVIEW_CTA,
        ctaLabel: 'Request early access',
      },
    ),
  });
}

function updatesPage() {
  const body = `<section id="updates">
    <div class="wrap narrow">
      <p class="history">These are historical announcements, so some details have changed. See <a href="/connected-accounts/#now">which accounts you can connect now</a> and <a href="/#pricing">the current price and trial</a>.</p>
      <ol class="updates">
        ${updates
          .map(
            (u) => `<li id="u-${u.iso}${u.anchor ? '-' + u.anchor : ''}">
          <time datetime="${u.iso}">${esc(u.date)}</time>
          <h2>${esc(u.title)}</h2>
          <p>${u.bodyHtml}</p>
        </li>`,
          )
          .join('\n        ')}
      </ol>
    </div>
  </section>

  <section id="coming">
    <div class="wrap narrow prose">
      <h2>Coming next</h2>
      <p>${platforms
        .filter((p) => p.status === 'next')
        .map((p) => esc(p.name))
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1')}. There are no dates yet: each one goes live once the platform has approved our app and we have tested it. <a href="${ACCOUNTS_PATH}">What we will do with each one</a>.</p>
    </div>
  </section>`;
  return companyPage({
    path: UPDATES_PATH,
    name: 'Updates',
    title: 'Updates | Kanosena',
    description: 'What’s new at Kanosena: new platforms, new guides and other changes that matter to the businesses we work with.',
    eyebrow: 'Updates',
    h1Html: 'What’s <span class="hl">new</span>',
    lede: 'We add a note here whenever something changes that matters to the businesses we work with.',
    body,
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
${marketingHeader('main', 'Skip to content', true)}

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
  const examples = roofers.examples.map(({ id, title, post, note }, i) => `<section id="${id}">
    <div class="wrap narrow prose">
      <h2>${i + 1}. ${esc(title)}</h2>
      <blockquote class="example-post"><p>${esc(post)}</p></blockquote>
      <p>${esc(note)}</p>
    </div>
  </section>`).join('\n\n  ');

  return companyPage({
    path: ROOFERS_PATH,
    name: 'Roofers',
    parents: [['Social media for your trade', HUB_PATH]],
    title: roofers.title,
    description: roofers.description,
    eyebrow: 'UK trade guide',
    h1Html: '5 Facebook posts for <span class="hl">roofers</span>',
    lede: 'Make it easy to ask for a quote. Name the job, the area and one detail to send privately. These posts are for a fictional roofer. Swap in your own facts before sharing.',
    body: `${examples}

  <section id="reply">
    <div class="wrap narrow prose">
      <h2>What to send back in a private message</h2>
      <p>Say a customer comments “How much?” on your garage roof post. Keep their address and phone number out of the public replies. Ask if they’d like to carry on privately, then try this.</p>
      <blockquote class="example-post"><p>Thanks for asking about the garage roof. Which part of town are you in, and is the garage attached to the house or separate? Once I know that, I can suggest a time to come and have a look.</p></blockquote>
      <p>Use what they’ve already told you. If they’ve given you a location, skip that question and ask about the job.</p>
    </div>
  </section>

  <section id="next">
    <div class="wrap narrow prose">
      <h2>Turn one roofing job into a week of posts</h2>
      <p>Take a porch with six cracked tiles. What did you keep? What did you replace? How did you find a match? <a href="/sample-week/">Edit five sample drafts for this job</a> without signing up. Nothing gets posted.</p>
      <p><a href="/?example=roofers#try">Plan these five examples in the simulated calendar</a>. Move posts to the days you can handle enquiries.</p>
      <p>For other jobs, see our <a href="${HUB_PATH}tradespeople/">social media guide for tradespeople</a>.</p>
    </div>
  </section>`,
  });
}

function sitemap() {
  const urls = ['/', AI_PATH, ...guides.map(g => AI_PATH + g.slug + '/'), '/sample-week/', ROOFERS_PATH, APP_PATH, ABOUT_PATH, ACCOUNTS_PATH, ...channelPaths, UPDATES_PATH, PRIVACY_PATH, TERMS_PATH, DELETION_PATH, HUB_PATH, ...trades.map((t) => `${HUB_PATH}${t.slug}/`), ...basics.map((b) => b.path)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- OURS: generated by ours/site/build-pages.mjs -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc><lastmod>${lastModified(u)}</lastmod></url>`).join('\n')}
</urlset>
`;
}

function write(rel, content) {
  const file = join(PUBLIC, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  console.log('wrote', rel);
}

function template(file, path) {
  return readFileSync(join(PUBLIC, '..', 'pages', file), 'utf8')
    .replace('<!-- share image -->', () => shareImage(path))
    .replace('<!-- header -->', () => file === 'sample-week.html' ? marketingHeader('review', 'Skip to drafts') : header)
    .replaceAll('<!-- trial link -->', TRIAL_URL)
    .replaceAll('<!-- price -->', PRICE)
    .replaceAll('<!-- trial short -->', TRIAL_SHORT)
    .replaceAll('<!-- trial expiry -->', TRIAL_EXPIRY)
    .replace('<!-- logo -->', () => LOGO('#121212'))
    .replace('<!-- word -->', () => esc(showcaseWord()))
    .replace('<!-- showcase -->', showcaseCards)
    .replace('<!-- previews -->', showcasePreviews)
    .replace('<!-- facts -->', () => promises.map(([h, p]) => `<div><dt>${esc(h)}</dt><dd>${esc(p)}</dd></div>`).join('\n        '))
    .replace('<!-- networks -->', () => available.map(p => `<li>${channelLink(p)}</li>`).join(''))
    .replace('<!-- calendar -->', () => calendar(available, esc))
    .replace('<!-- trades -->', () => shownTrades.map(t => `<li><a href="${HUB_PATH}${t.slug}/">${esc(t.name)}</a></li>`).join('\n        '))
    .replace('<!-- footer -->', () => footer);
}

write('index.html', template('home.html', '/'));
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
for (const page of basicsPages(esc, { hubPath: HUB_PATH, accountsPath: ACCOUNTS_PATH, trialShort: TRIAL_SHORT })) {
  write(page.path.slice(1) + 'index.html', companyPage({ ...page, parents: [['Social media for your trade', HUB_PATH]] }));
}
write(CALENDAR_PATH.slice(1) + CALENDAR_FILE + '.ics', calendarIcs());
write(CALENDAR_PATH.slice(1) + CALENDAR_FILE + '.csv', calendarCsv());
write('about/index.html', aboutPage());
write('connected-accounts/index.html', accountsPage());
for (const platform of available) {
  const page = channelPage(platform, esc, ACCOUNTS_PATH, { url: TRIAL_URL, short: TRIAL_SHORT });
  write(page.path.slice(1) + 'index.html', companyPage(page));
}
write('updates/index.html', updatesPage());
write('app/index.html', appPage());
write('privacy/index.html', legalPage({ path: PRIVACY_PATH, name: 'Privacy policy', description: 'What personal data Kanosena collects, why, how long we keep it, who we share it with, how we use data from Google and other platforms, and your rights.', html: legal.privacy, appPath: '/privacy.html' }));
write('terms/index.html', legalPage({ path: TERMS_PATH, name: 'Terms of service', description: 'The terms for using Kanosena, the AI social media service for UK small businesses run by Steady Lamp Ltd.', html: legal.terms, appPath: '/terms.html' }));
write('data-deletion/index.html', legalPage({ path: DELETION_PATH, name: 'How to delete your data', description: 'How to disconnect your accounts from Kanosena, remove our access on each platform, and ask us to delete your data.', html: legal.dataDeletion, appPath: '/data-deletion.html' }));
write('sitemap.xml', sitemap());
