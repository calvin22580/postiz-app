// @vitest-environment jsdom
// OURS (2026-12-16): run the same static markup and script the owner gets, with no app or network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { SIGNUP_SOURCES } from '@gitroom/helpers/ours/signup.source';
import * as offers from '@gitroom/nestjs-libraries/ours/plans/autumn/offers';
import { PUBLIC, site } from './site';
import { trades } from './trades.mjs';
import { STANDARD_CHANNELS, STANDARD_MONTHLY, TIERS, TRIAL_DAYS } from '../../autumn/catalogue';

const { OFFERS } = offers;
// Once sign-up opens. access.spec.ts checks the site before that.
const root = site('open', 'one');
const all = site('open', 'all');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const sample = read('sample-week/index.html');
const TRIAL_URL = 'https://app.kanosena.com/auth/trial';
const LOGIN_URL = 'https://app.kanosena.com/auth/login';
const NON_MARKETING_PAGES = new Set([
  'app/index.html',
  'privacy/index.html',
  'terms/index.html',
  'data-deletion/index.html',
]);
// This is a standalone script loaded by a deferred script tag, with no module exports.
const sampleScript = '../public/sample-week/week.js';
const publicFiles = (folder = ''): string[] =>
  readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return publicFiles(path);
    return entry.isFile() ? [path] : [];
  });
const pagePaths = () => publicFiles().filter((path) => basename(path) === 'index.html');
const html = (source: string) => new DOMParser().parseFromString(source, 'text/html');
const get = (id: string) => document.getElementById(id)!;
const click = (id: string) => get(id).click();
const days = () => Array.from(document.querySelectorAll<HTMLButtonElement>('#days button'));
const copy = () => document.querySelector<HTMLElement>('#drafts article:not([hidden]) p')!;
const editor = () => get('editor') as HTMLTextAreaElement;

it('offers an immediate sample and a way to start a trial from the homepage', () => {
  const home = html(read('index.html'));
  // the main button goes to the price and how to cancel, never straight to sign-up
  const heroPrimary = home.querySelector('.hero a.btn');
  expect(heroPrimary?.getAttribute('href')).toBe('#pricing');
  expect(heroPrimary?.textContent).toBe(`Start a ${TRIAL_DAYS}-day trial for £0`);
  expect(home.querySelector('.hero .small')?.textContent).toBe('Then £29 a month unless you cancel.');
  expect(home.querySelector('#menu a[href="#try"]')).toBeTruthy();
  expect(home.querySelector('#try #week')).toBeTruthy();
  expect(home.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(home.querySelector('header a.btn-butter')?.getAttribute('href')).toBe('/#pricing');

  const howText = home.querySelector('#how')!.textContent || '';
  expect(howText).toContain('Edit or cancel');
  expect(howText).toMatch(/verify your email/i);
  expect(howText).toMatch(/connect a supported account/i);

  const pricingText = home.querySelector('#pricing')!.textContent || '';
  // the price, the first payment and how to cancel sit beside the button
  for (const fact of ['£29 a month', `${TRIAL_DAYS}-day free trial`, 'add a card', 'You pay nothing that day',
    'date of your first payment before you start', 'no VAT is added', 'Disabled channels still count',
    'a few trial places at a time']) expect(pricingText).toContain(fact);
  expect(home.querySelector('#pricing .btn')?.getAttribute('href')).toBe(TRIAL_URL + '?from=home');
  expect(pricingText).not.toMatch(/discount|coupon|promo|a post every weekday/i);

  expect(home.head.innerHTML + home.querySelector('.hero')!.textContent).not.toMatch(
    /we handle the rest|schedules them|sign up now|invite a few/i,
  );
  expect(read('index.html')).not.toContain('· LinkedIn');
});

it('leads with the scheduler in visible copy and share metadata', () => {
  const home = html(read('index.html'));
  expect(home.title).toContain('Social media scheduler');
  expect(home.querySelector('h1')?.textContent).toContain('social posts');
  expect(home.querySelector('.lede')?.textContent).toContain('Write your social media posts in one go');
  expect(home.querySelector('meta[property="og:description"]')?.getAttribute('content')).toContain('month of social media posts');
  expect(home.querySelector('.hero')?.textContent).not.toMatch(/weekly drafts|AI assistant|graphic template/i);
  expect(home.querySelector('#try')?.textContent).toContain('Simulation only');
  expect(home.querySelector('#schedule')?.textContent).toBe('Schedule in demo');
});

it('says the trial charges by itself, and how to stop it, in both trial notices', () => {
  const home = html(read('index.html'));
  const expiry = Array.from(home.querySelectorAll('.faq details')).find(
    item => item.querySelector('summary')?.textContent?.includes('trial ends'),
  );
  for (const notice of [home.querySelector('#pricing'), expiry]) {
    expect(notice?.textContent).toContain('When your trial ends, we charge your card £29 automatically, then every month until you cancel.');
    expect(notice?.textContent).toContain('choose Cancel plan on the Plan and usage page');
    expect(notice?.textContent).toContain('Cancel before the trial ends and you won’t be charged.');
    expect(notice?.textContent).not.toMatch(/draft|writ(e|ing)/i);
  }
  expect(expiry?.textContent).toContain('Queued posts may still go out unless you cancel them');
});

it('shows the price and channels Autumn sells', () => {
  const pricing = html(read('index.html')).querySelector('#pricing')!.textContent;
  expect(pricing).toContain(`£${STANDARD_MONTHLY} a month`);
  expect(pricing).toContain(`${TRIAL_DAYS}-day free trial`);
  expect(pricing).toContain(`up to ${STANDARD_CHANNELS} connected channels`);
  // About us says it in its own words
  expect(html(read('about/index.html')).querySelector('#what')!.textContent).toMatch(new RegExp(
    `${TRIAL_DAYS}-day free trial.*add a card.*£${STANDARD_MONTHLY} a month, charged automatically, unless you cancel on the Plan and usage page`,
  ));
});

// OURS (2026-12-24): what goes live once the bigger plans are on sale
it('shows all four plans, by the month and by the year, once they are on sale', () => {
  const page = (file: string) => html(readFileSync(join(all, file), 'utf8'));
  const home = page('index.html');
  const cards = [...home.querySelectorAll('#pricing .offers > li')];
  const cost = (card: Element, paid: string) => card.querySelector(`.${paid} .cost`)!.textContent;
  expect(cards.map((card) => [card.querySelector('h3')!.textContent, card.querySelector('ul li')!.textContent, cost(card, 'month'), cost(card, 'year')]))
    .toEqual(TIERS.map(([name, channels, month, year]) => [name, `Up to ${channels} channels`, `£${month} a month`, `£${year} a year`]));
  // OURS (2026-12-27): each button starts a trial of its own plan, with what is
  // charged and when beside it (trial.sign.up.tsx reads the plan)
  const buttons = [...home.querySelectorAll('#pricing .offers a')];
  expect(buttons.map((button) => button.getAttribute('href'))).toEqual(OFFERS.map(({ id }) => `${TRIAL_URL}?from=home&plan=${id}`));
  for (const [i, { plan, minor, interval }] of OFFERS.entries()) {
    expect(buttons[i].textContent).toBe(`Start a ${TRIAL_DAYS}-day trial for £0 on ${plan.name}, paid ${interval}ly`);
    expect(buttons[i].nextElementSibling!.textContent).toBe(`Free for ${TRIAL_DAYS} days, then £${minor / 100} is charged to your card every ${interval} until you cancel.`);
  }
  // only the plans with team members say so
  expect(cards.map((card) => card.textContent!.includes('Invite your team'))).toEqual(OFFERS.filter(({ interval }) => interval === 'month').map(({ plan }) => !!plan.teamMembers));
  expect(home.querySelector('#pricing')!.textContent).not.toMatch(/unlimited|AI (?:image|video)/i);
  expect(home.querySelector('#pricing')!.textContent).not.toMatch(/One plan|towards the 5|up to 5 connected|team member/);
  expect(home.querySelector('#pricing')!.textContent).toContain('charged to your card automatically each month or year unless you cancel');
  expect(home.querySelector('#pricing')!.textContent).toContain('Each yearly renewal gets the same 14 days.');
  // the sums above the cards are Standard's: its accounts, and its price by the day
  const [taps, posts, day] = [...home.querySelectorAll('#worth .sums b')].map((b) => b.textContent!);
  const worth = home.querySelector('#worth')!.textContent;
  expect(Number(taps)).toBe(Number(posts) * STANDARD_CHANNELS);
  expect(Math.abs((STANDARD_MONTHLY * 12) / 365 - Number(day.slice(1)))).toBeLessThan(0.1);
  expect(worth).toContain(`${posts} posts on ${STANDARD_CHANNELS} accounts`);
  expect(worth).toContain(`Standard is £${STANDARD_MONTHLY} a month for up to ${STANDARD_CHANNELS} accounts`);
  expect(home.querySelector('#worth')!.nextElementSibling!.id).toBe('pricing');
  const app = JSON.parse(home.querySelector('script[type="application/ld+json"]')!.textContent!)['@graph'][2];
  expect(app.offers).toMatchObject({ '@type': 'AggregateOffer', lowPrice: '29', highPrice: '99', priceCurrency: 'GBP', offerCount: 4 });
  const files = publicFiles().filter((file) => basename(file) === 'index.html');
  for (const file of files) {
    const source = readFileSync(join(all, file), 'utf8');
    expect(source, file).not.toMatch(/<!-- \/?(?:all plans|one plan|tiers|offers) -->/);
    // £29 is only ever the least you can pay, or Standard's own price
    if (NON_MARKETING_PAGES.has(file)) continue;
    expect(html(source).body.textContent, file).not.toMatch(/(?:then|it’s|at) £29 a month|one plan\b|No yearly plan/);
  }
  expect(page('guides/hootsuite-and-buffer-alternatives/index.html').querySelector('#prices table')!.textContent).toContain('£278 once a year');
});

// OURS (2026-12-27): the trial's limit on scheduled posts. The app's number is
// TRIAL_POSTS_PER_CHANNEL in offers.ts, once that limit is in this branch too.
it('gives the trial’s posts for each plan under its button, and only the number the app allows', () => {
  const each = (offers as { TRIAL_POSTS_PER_CHANNEL?: number }).TRIAL_POSTS_PER_CHANNEL;
  const home = html(readFileSync(join(site('open', 'all', each ?? 30), 'index.html'), 'utf8'));
  expect([...home.querySelectorAll('#pricing .offers .cap')].map((cap) => cap.textContent)).toEqual(OFFERS.map(({ plan, minor, interval }) =>
    `Free for ${TRIAL_DAYS} days, with up to ${(plan.limits.channels * (each ?? 30)).toLocaleString('en-GB')} scheduled posts, then £${minor / 100} is charged to your card every ${interval} until you cancel.`));
  const live = html(readFileSync(join(PUBLIC, 'index.html'), 'utf8')).querySelector('#pricing .offers .cap')!.textContent!;
  const shown = live.match(/up to ([\d,]+) scheduled posts/);
  if (shown) expect(Number(shown[1].replace(',', ''))).toBe(STANDARD_CHANNELS * (each ?? 0));
});

it('sells the bigger plans only once the terms cover paying by the year', () => {
  const live = (file: string) => readFileSync(join(PUBLIC, file), 'utf8');
  if (live('index.html').includes('class="offers"')) expect(live('terms/index.html')).toContain('every year');
});

it('connects a channel before composing the first post in the app', () => {
  const answers = [...html(read('index.html')).querySelectorAll('.faq details')];
  const written = answers.find((answer) => answer.querySelector('summary')?.textContent === 'Can I use posts I’ve already written?');
  expect(written?.textContent).toMatch(/Verify your email, create your account.*free trial.*Add Channel.*Create Post.*Schedule/);
  for (const [path, selector] of [['about/index.html', '#what'], ['social-media-for/index.html', '#not-listed']]) {
    expect(html(read(path)).querySelector(selector)?.textContent, path).toMatch(/Add Channel.*Create Post.*Schedule/);
  }
  const steps = html(read('index.html')).querySelectorAll('#how .steps > li');
  expect(steps[0]?.textContent).toMatch(/Verify your email, create your account.*free trial.*Add Channel.*connect/);
  expect(steps[1]?.textContent).toContain('Create Post');
  expect(steps[2]?.textContent).toContain('Schedule');
  for (const { slug } of trades) {
    const guide = html(read(`social-media-for/${slug}/index.html`));
    expect(guide.querySelector('#questions a[href="/#how"]'), slug).toBeTruthy();
  }
});

// Labels the app learns before their pages are on the website, because the app
// goes live first. Whoever adds a page takes its label off this list.
const COMING = [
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
  'trade-electricians',
];

it('says on every trial button which page it is on, with a label the app knows', () => {
  const labels = pagePaths().filter((path) => !NON_MARKETING_PAGES.has(path)).map((path) => {
    const links = Array.from(html(read(path)).querySelectorAll('a[href*="/auth/trial"]'), (link) => link.getAttribute('href')!);
    expect(new Set(links).size, path).toBe(1);
    expect(links[0], path).toContain(TRIAL_URL + '?from=');
    return links[0].split('?from=')[1];
  });
  // one for each page, and none on the list for a page that isn't there (adverts.spec.ts checks the adverts' own)
  expect([...labels.filter((label) => !label.startsWith('ad-')), ...COMING].sort()).toEqual(SIGNUP_SOURCES.filter((source) => !source.startsWith('ad-')).sort());
});

it('offers the same trial on every marketing page, with its price, and no old promise', () => {
  const marketingPages = pagePaths().filter((path) => !NON_MARKETING_PAGES.has(path));
  expect(marketingPages).toContain('index.html');
  expect(marketingPages).toContain('social-media-for/roofers/index.html');
  expect(marketingPages).toContain('sample-week/index.html');
  expect(marketingPages).toContain('social-media-for/tradespeople/index.html');
  for (const path of marketingPages) {
    const source = read(path);
    const page = html(source);
    expect(page.querySelector(`header a[href="${LOGIN_URL}"]`), path).toBeTruthy();
    expect(page.body.textContent, path).not.toMatch(
      /our AI drafts|uses AI to write|AI (?:makes|creates) graphics|invited businesses get|every weekday|only you can schedule|full access/i,
    );
    const example = page.querySelector('#try, #example');
    if (example) expect(example.parentElement!.textContent, path).toContain('Simulation only');
    const headerCta = page.querySelector('header a.btn-butter');
    // to the section with the price and how to cancel, never straight to sign-up
    expect(headerCta?.getAttribute('href'), path).toBe(path.startsWith('start/') ? '#pricing' : '/#pricing');
    expect(headerCta?.textContent, path).toBe('Free trial');

    const closing = page.querySelector('.closing');
    if (closing) expect(closing.textContent, path).toContain('support@kanosena.com');

    // someone to ask, in the corner of every marketing page
    expect(page.querySelectorAll('aside > a.support'), path).toHaveLength(1);
    const emailLinks = Array.from(page.querySelectorAll('a[href^="mailto:"]'))
      .map((link) => link.getAttribute('href'));
    for (const link of emailLinks) expect(link, path).toBe('mailto:support@kanosena.com');
    // every link to sign-up says beside it what it costs, that it charges by
    // itself, how to stop that and that a card is needed
    for (const link of Array.from(page.querySelectorAll('a[href*="/auth/trial"]'))) {
      const beside = link.closest('section')?.textContent;
      expect(beside, path).toContain(`${TRIAL_DAYS}-day free trial`);
      expect(beside, path).toContain(`£${STANDARD_MONTHLY} a month`);
      expect(beside, path).toMatch(new RegExp(`(?:charged|charge your card £${STANDARD_MONTHLY}) automatically`));
      expect(beside, path).toMatch(/(?:need|add) a card/);
      expect(beside, path).toMatch(/cancel.*Plan and usage page/);
    }
    expect(source, path).not.toMatch(
      /by invitation|for an invitation|\binvited\b|if (?:we offer|offered, the)|request early access|(?:no|without a|n[’']t need a|not need a) (?:payment )?card|no automatic charge|(?:not|not be|won[’']t|won[’']t be) charged? (?:you )?automatically|(?:3|three) channel|15 (?:new )?(?:posts|schedules)|first checks your plan|checkout is not open|depends on your workspace|var(?:y|ies) by workspace|sign up now|request (?:a|my|your own) sample|email us your web/i,
    );
    expect(page.body.textContent, path).not.toMatch(/has a \d+-day free trial, then/);
  }
});

it('keeps the same promise on every page and in link previews', () => {
  const pages = pagePaths();
  expect(pages).toContain('app/index.html');
  expect(pages).toContain('social-media-for/tradespeople/index.html');
  for (const path of pages) {
    const source = read(path);
    expect(source, path).not.toMatch(
      /we handle the rest|approved posts go out|only the posts you approve are scheduled|we schedule them|goes out Mon|og-image\.png/i,
    );
    const page = html(source);
    if (path === 'app/index.html') {
      expect(page.body.textContent, path).toContain('Approving a weekly draft doesn’t schedule it');
    } else if (!NON_MARKETING_PAGES.has(path)) {
      expect(source, path).not.toContain('You can still write and save drafts yourself.');
      expect(source, path).not.toMatch(/writing and scheduling new posts pause|AI writing is (?:planned|unavailable)|weekly drafts (?:are|will be) (?:unavailable|coming)/i);
      if (!path.startsWith('start/')) {
        const first = path === 'index.html' ? '#how' : page.querySelector('link[href="/look.css"]') ? '/#how' : '/#try';
        expect(page.querySelector('header .wide > a')?.getAttribute('href'), path).toBe(first);
        expect(page.querySelector('header #menu > a')?.getAttribute('href'), path).toBe(first);
      }
      expect(page.querySelector('header [href*="ai-assistants"]'), path).toBeNull();
      expect(page.querySelector('footer a[href="/ai-assistants/"]'), path).toBeTruthy();
      if (path !== 'updates/index.html') expect(source, path).not.toMatch(/we draft[.]|Kanosena writes|we draft your|already scheduled still go out unless|available now/i);
    }
  }
});

it('shares the right artwork on each page and keeps the search logo', () => {
  const pages = pagePaths();
  expect(pages).toEqual(expect.arrayContaining([
    'index.html', 'sample-week/index.html', 'social-media-for/roofers/index.html',
    'ai-assistants/index.html', ...['chatgpt', 'claude', 'claude-code', 'codex', 'mcp']
      .map(slug => `ai-assistants/${slug}/index.html`),
  ]));
  const descriptions: Record<string, string> = {
    home: 'Kanosena. Schedule a month of social media posts. For cafés, law firms, shops and more.',
    assistants: 'Kanosena. Optional AI guides. Check access and permissions before connecting.',
    roofers: 'Kanosena. Five posts for roofers. Facebook examples you can adapt.',
    guides: 'Kanosena. What to post on social media. Free guides for UK businesses.',
    vets: 'Kanosena. Social media for vets and veterinary practices. What to post, when to start and which rules apply.',
  };
  for (const path of pages) {
    const page = html(read(path));
    const card = path === 'index.html' ? 'home'
      : path.startsWith('ai-assistants/') ? 'assistants'
      : ['sample-week/index.html', 'social-media-for/roofers/index.html'].includes(path) ? 'roofers'
      : /^(social-media-for|guides)\//.test(path) ? path.split('/').at(-2)!
      : null;
    const meta = (key: string) => Array.from(
      page.head.querySelectorAll(`meta[${key.startsWith('og:') ? 'property' : 'name'}="${key}"]`),
      tag => tag.getAttribute('content'),
    );
    // a guide waits behind the shared picture until its own is made
    const name = meta('og:image')[0]!.match(/share\/([\w-]+)\.jpg$/)?.[1];
    if (card) expect([card, 'guides'], path).toContain(name);
    const image = card ? `https://kanosena.com/share/${name}.jpg` : 'https://kanosena.com/logo-512.png';
    const alt = card ? descriptions[name!] ?? expect.stringMatching(/^Kanosena\. Social media for .+ rules apply\.$/) : 'Kanosena';
    if (card) expect(publicFiles(), path).toContain(`share/${name}.jpg`);
    expect(meta('og:site_name'), path).toEqual(['Kanosena']);
    expect(meta('og:locale'), path).toEqual(['en_GB']);
    expect(meta('og:image'), path).toEqual([image]);
    expect(meta('og:image:width'), path).toEqual([card ? '1200' : '512']);
    expect(meta('og:image:height'), path).toEqual([card ? '630' : '512']);
    expect(meta('og:image:alt'), path).toEqual([alt]);
    expect(meta('og:image:type'), path).toEqual(card ? ['image/jpeg'] : []);
    expect(meta('twitter:card'), path).toEqual([card ? 'summary_large_image' : 'summary']);
    expect(meta('twitter:image'), path).toEqual(card ? [image] : []);
    expect(meta('twitter:image:alt'), path).toEqual(card ? [alt] : []);
  }
  expect(read('index.html')).toContain('"logo":"https://kanosena.com/logo-512.png"');
});

it('keeps the retired automatic posting preview out of public files', () => {
  for (const file of publicFiles()) {
    if (/\.(html|css|js|svg|xml|txt)$|^_headers$/.test(file)) {
      expect(read(file), file).not.toMatch(/og-image\.png/i);
    }
  }
});

it('ships every link preview as a 1200 × 630 JPEG that is quick to fetch', () => {
  const files = publicFiles().filter(file => /^share\//.test(file));
  expect(files).toEqual(expect.arrayContaining(['home', 'assistants', 'roofers', 'guides'].map(name => `share/${name}.jpg`)));
  for (const file of files) {
    const jpg = readFileSync(join(root, file));
    expect(jpg.subarray(0, 3).toString('hex'), file).toBe('ffd8ff');
    const size = jpg.indexOf(Buffer.from([0xff, 0xc0]));
    expect([jpg.readUInt16BE(size + 7), jpg.readUInt16BE(size + 5)], file).toEqual([1200, 630]);
    expect(jpg.length, file).toBeLessThan(250_000);
  }
});

it('keeps five readable drafts, the trial and support email without JavaScript', () => {
  const page = html(sample);
  expect(page.body.textContent).toContain('fictional UK roofer');
  expect(page.querySelector('#trial')!.textContent).toContain('support@kanosena.com');
  expect(page.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL + '?from=sample-week');
  expect(page.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(page.querySelector('header a.btn-butter')?.getAttribute('href')).toBe('/#pricing');
  expect(page.querySelector('form')).toBeNull();
  expect(page.querySelectorAll('#drafts article:not([hidden]) p')).toHaveLength(5);
  expect(page.querySelector('script[src="./week.js"][defer]')).toBeTruthy();
  expect(read('sample-week/week.js')).not.toMatch(
    /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|cookie)\b/,
  );
  for (const el of Array.from(page.querySelectorAll('[src], link[rel="stylesheet"]'))) {
    expect(el.getAttribute('src') || el.getAttribute('href')).toMatch(/^\.?\/(?!\/)/);
  }
});

describe('sample week', () => {
  beforeEach(async () => {
    document.body.replaceChildren(...Array.from(html(sample).body.children));
    vi.resetModules();
    await import(sampleScript);
  });

  it('offers a shorter version of each draft and wraps to the next undecided day', () => {
    expect(days().map((button) => button.getAttribute('aria-label'))).toEqual([
      'Mon To do. Monday’s post', 'Tue To do. Tuesday’s post', 'Wed To do. Wednesday’s post',
      'Thu To do. Thursday’s post', 'Fri To do. Friday’s post',
    ]);
    for (const day of days()) {
      day.click();
      const original = copy().textContent!;
      click('shorten');
      expect(copy().textContent!.length).toBeGreaterThan(0);
      expect(copy().textContent!.length).toBeLessThan(original.length);
      click('shorten');
      expect(copy().textContent).toBe(original);
    }
    click('keep'); // Friday
    expect(days()[0].getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement?.textContent).toContain('Monday');
    click('skip');
    expect(get('score').textContent).toBe('2 of 5 reviewed · 1 kept');
    expect(days()[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps edits as plain text, reopens decisions and never includes edits in links', () => {
    const own = '<b>Example only</b>\nA different ending.';
    const original = copy().textContent;
    click('keep');
    days()[0].click();
    click('edit');
    editor().value = own;
    click('save');
    expect(get('score').textContent).toContain('0 of 5 reviewed');
    expect(document.activeElement).toBe(get('keep'));
    click('shorten');
    expect(copy().textContent).not.toBe(own);
    click('shorten');
    expect(copy().textContent).toBe(own);
    click('keep');
    for (let i = 0; i < 4; i++) click('skip');
    expect(document.activeElement).toBe(get('summary'));
    expect(get('kept').textContent).toBe('Monday' + own);
    expect(get('kept').querySelector('b')).toBeNull();
    expect(document.querySelector('#results a')?.getAttribute('href')).toBe('#trial');
    expect(document.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL + '?from=sample-week');
    for (const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
      expect(link.getAttribute('href')).not.toContain('Example only');
    }
    expect(editor().value).toBe('');
    days()[0].click();
    click('back');
    expect(get('results').hidden).toBe(false);
    days()[0].click();
    click('shorten');
    expect(get('back').hidden).toBe(true);
    expect(get('score').textContent).toBe('4 of 5 reviewed · 0 kept');
    click('skip');
    expect(get('kept').textContent).toBe('');
    expect(get('outcome').textContent).toContain('Choose any day');
    click('reset');
    expect(get('score').textContent).toBe('0 of 5 reviewed · 0 kept');
    expect(copy().textContent).toBe(original);
    expect(document.body.textContent).not.toContain(own);
  });

  it('protects unsaved text and cancels without losing the existing decision', () => {
    click('shorten');
    const short = copy().textContent;
    click('keep');
    days()[0].click();
    click('edit');
    expect(editor().value).toBe(short);
    expect(days().every((day) => day.disabled)).toBe(true);
    editor().value = '   ';
    click('save');
    expect(editor().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(editor());
    click('cancel');
    expect(copy().textContent).toBe(short);
    expect(get('score').textContent).toBe('1 of 5 reviewed · 1 kept');
    expect(document.activeElement).toBe(get('edit'));
    expect(days().every((day) => !day.disabled)).toBe(true);
  });
});
