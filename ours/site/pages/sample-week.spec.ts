// @vitest-environment jsdom
// OURS (2026-12-15): run the same static markup and script the owner gets, with no app or network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const read = (file: string) => readFileSync(join(__dirname, '..', 'public', file), 'utf8');
const sample = read('sample-week/index.html');
const trialScheduling = 'Approving a weekly draft doesn’t schedule it on a real account during the trial.';
const ACCESS_URL = 'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena';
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
  readdirSync(join(__dirname, '..', 'public', folder), { withFileTypes: true }).flatMap((entry) => {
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

it('offers an immediate sample and a way to request early access from the homepage', () => {
  const home = html(read('index.html'));
  const heroPrimary = home.querySelector('.hero .ctas a.btn-butter');
  expect(heroPrimary?.getAttribute('href')).toBe('#try');
  expect(heroPrimary?.textContent?.trim()).toBe('Try a sample week');
  expect(home.querySelectorAll('.hero .ctas a')).toHaveLength(1);
  expect(home.querySelector('#try #week')).toBeTruthy();
  expect(home.querySelector('#try a[href="/sample-week/"]')).toBeTruthy();
  expect(home.querySelector('.hero .small')?.textContent).toContain('without an account');
  expect(home.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(home.querySelector('header a.btn-butter')?.getAttribute('href')).toBe(ACCESS_URL);
  expect(home.querySelector('header a.btn-butter .hide-xs')?.textContent).toBe('Request early access');
  expect(home.querySelector('header a.btn-butter .show-xs')?.textContent).toBe('Early access');

  const howText = home.querySelector('#how')!.textContent || '';
  expect(howText).toContain(trialScheduling);
  expect(howText).toMatch(/verify your email/i);
  expect(howText).toMatch(/website is optional/i);
  expect(howText).toMatch(/supported connected channels/i);

  const pricingText = home.querySelector('#pricing')!.textContent || '';
  expect(pricingText).toContain('Access is by invitation');
  expect(home.body.textContent).not.toMatch(/£\s*\d/);
  expect(pricingText).toMatch(/14-day free trial/i);
  expect(pricingText).toMatch(/no card needed/i);
  expect(pricingText).toMatch(/no automatic charge/i);
  expect(pricingText).toMatch(/paid checkout is not open yet/i);
  expect(howText).toMatch(/a short profile can mean fewer drafts/i);
  for (const notice of [pricingText, home.querySelector('.faq')!.textContent]) {
    expect(notice).toMatch(/writing and scheduling new posts pause/i);
    expect(notice).toMatch(/posts already scheduled still go out/i);
  }
  expect(pricingText).not.toMatch(/discount|coupon|promo|a post every weekday/i);

  expect(home.head.innerHTML + home.querySelector('.hero')!.textContent).not.toMatch(
    /we handle the rest|schedules them|sign up now|start free trial|invite a few/i,
  );
  expect(read('index.html')).not.toContain('· LinkedIn');
});

it('shows where templates are used and keeps the chat demo separate from setup', () => {
  const home = html(read('index.html'));
  expect(home.querySelector('h1')?.textContent).toContain('social posts');
  const lede = home.querySelector('.intro .lede')!.textContent;
  expect(lede).toContain('weekly drafts');
  expect(lede).toContain('You decide what to schedule');
  expect(lede).toContain('graphic template in your brand colours');
  expect(home.querySelector('#how')?.textContent).toContain('When AI writing is off, templates');
  expect(home.querySelector('#how')?.textContent).toContain('Graphics use templates');
  expect(home.querySelector('#how')?.textContent).toContain('fewer days');
  const chat = home.querySelector('#chat')!;
  expect(chat.querySelector('.demo-note')?.textContent).toContain('assistant and its provider');
  expect(chat.querySelector('#copy-request')?.textContent).toBe('Copy chat prompt');
  expect(chat.querySelector('#first-request')?.textContent).toContain('Don’t use tools or connect to anything');
  expect(home.querySelector('#pricing')?.textContent).toContain('If we offer you a 14-day free trial');
});

it('explains the invitation before asking visitors to verify their email', () => {
  const firstAnswer = html(read('index.html')).querySelector('.faq details p');
  expect(firstAnswer?.textContent).toMatch(/(?:access|invit).*verify your email/i);
  const guides = pagePaths().filter((path) => path.startsWith('social-media-for/'));
  const steps = guides.map((path) => html(read(path)).querySelector('#how li:first-child'));
  expect(steps.filter(Boolean).length).toBeGreaterThan(0);
  for (const step of steps) {
    if (step) expect(step.textContent).toMatch(/(?:access|invit).*verify your email/i);
  }
});

it('keeps every early access link independent of edits while self-service sign-up is closed', () => {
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
    if (page.querySelector('#example .week') && page.querySelector('#how')) {
      expect(page.querySelector('#example')?.textContent, path).toContain('graphic templates');
      expect(page.querySelector('#how')?.textContent, path).toContain('When AI writing is off');
    }
    const headerCta = page.querySelector('header a.btn-butter');
    expect(headerCta?.getAttribute('href'), path).toBe(ACCESS_URL);
    expect(headerCta?.querySelector('.hide-xs')?.textContent, path).toBe('Request early access');
    expect(headerCta?.querySelector('.show-xs')?.textContent, path).toBe('Early access');

    const closing = page.querySelector('.closing');
    if (closing) expect(closing.textContent, path).toContain('support@kanosena.com');

    const emailLinks = Array.from(page.querySelectorAll('a[href^="mailto:"]'))
      .map((link) => link.getAttribute('href'));
    expect(emailLinks.filter((link) => link === ACCESS_URL).length, path).toBeGreaterThanOrEqual(2);
    for (const link of emailLinks) {
      expect([ACCESS_URL, 'mailto:support@kanosena.com'], path).toContain(link);
    }
    expect(source, path).not.toMatch(
      /\/auth\/trial|start (?:a |your )?(?:14-day )?free trial|sign up now|request (?:a|my|your own) sample|email us your web/i,
    );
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
    } else if (['index.html', 'about/index.html', 'connected-accounts/index.html'].includes(path) ||
      (path.startsWith('social-media-for/') && page.querySelector('#how'))) {
      expect(page.body.textContent, path).toContain(trialScheduling);
    }
  }
  const trade = html(read('social-media-for/tradespeople/index.html'));
  expect(trade.querySelector('.hero a[href="/sample-week/"]')).toBeTruthy();
});

it('shares the right artwork on each page and keeps the search logo', () => {
  const pages = pagePaths();
  expect(pages).toEqual(expect.arrayContaining([
    'index.html', 'sample-week/index.html', 'social-media-for/roofers/index.html',
    'ai-assistants/index.html', ...['chatgpt', 'claude', 'claude-code', 'codex', 'mcp']
      .map(slug => `ai-assistants/${slug}/index.html`),
  ]));
  const descriptions = {
    home: 'Kanosena. We draft. You decide. Weekly social posts for UK small businesses.',
    assistants: 'Kanosena. From chat to draft. Social posts with your AI assistant.',
    roofers: 'Kanosena. Five posts for roofers. Facebook examples you can adapt.',
  };
  for (const path of pages) {
    const page = html(read(path));
    const card = path === 'index.html' ? 'home'
      : path.startsWith('ai-assistants/') ? 'assistants'
      : ['sample-week/index.html', 'social-media-for/roofers/index.html'].includes(path) ? 'roofers'
      : null;
    const image = card ? `https://kanosena.com/share-${card}.png` : 'https://kanosena.com/logo-512.png';
    const alt = card ? descriptions[card] : 'Kanosena';
    const meta = (key: string) => Array.from(
      page.head.querySelectorAll(`meta[${key.startsWith('og:') ? 'property' : 'name'}="${key}"]`),
      tag => tag.getAttribute('content'),
    );
    expect(meta('og:site_name'), path).toEqual(['Kanosena']);
    expect(meta('og:locale'), path).toEqual(['en_GB']);
    expect(meta('og:image'), path).toEqual([image]);
    expect(meta('og:image:width'), path).toEqual([card ? '1200' : '512']);
    expect(meta('og:image:height'), path).toEqual([card ? '630' : '512']);
    expect(meta('og:image:alt'), path).toEqual([alt]);
    expect(meta('og:image:type'), path).toEqual(card ? ['image/png'] : []);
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

it.each(['home', 'assistants', 'roofers'])('ships a 1200 × 630 PNG for %s', (name) => {
  const png = readFileSync(join(__dirname, '..', 'public', `share-${name}.png`));
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(12, 16).toString()).toBe('IHDR');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});

it('keeps five readable drafts, early access and support email without JavaScript', () => {
  const page = html(sample);
  expect(page.body.textContent).toContain('fictional UK roofer');
  expect(page.querySelector('#trial')!.textContent).toContain('support@kanosena.com');
  expect(page.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(ACCESS_URL);
  expect(page.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(page.querySelector('header a.btn-butter')?.getAttribute('href')).toBe(ACCESS_URL);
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
      'Monday, To do', 'Tuesday, To do', 'Wednesday, To do', 'Thursday, To do', 'Friday, To do',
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
    expect(document.querySelector('#results a')?.getAttribute('href')).toBe(ACCESS_URL);
    expect(document.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(ACCESS_URL);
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
