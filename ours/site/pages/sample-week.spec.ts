// @vitest-environment jsdom
// OURS: run the same static markup and script the owner gets, with no app or network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) => readFileSync(join(__dirname, '..', 'public', file), 'utf8');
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
const pagePaths = (folder = ''): string[] =>
  readdirSync(join(__dirname, '..', 'public', folder), { withFileTypes: true }).flatMap((entry) => {
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return pagePaths(path);
    return entry.isFile() && entry.name === 'index.html' ? [path] : [];
  });
const html = (source: string) => new DOMParser().parseFromString(source, 'text/html');
const get = (id: string) => document.getElementById(id)!;
const click = (id: string) => get(id).click();
const days = () => Array.from(document.querySelectorAll<HTMLButtonElement>('#days button'));
const copy = () => document.querySelector<HTMLElement>('#drafts article:not([hidden]) p')!;
const editor = () => get('editor') as HTMLTextAreaElement;

it('leads with a self-serve trial CTA and keeps the sample secondary on the homepage', () => {
  const home = html(read('index.html'));
  const heroPrimary = home.querySelector('.hero .ctas a.btn-butter');
  expect(heroPrimary?.getAttribute('href')).toBe(TRIAL_URL);
  expect(heroPrimary?.textContent?.trim()).toBe('Start free trial');
  expect(home.querySelector('.hero .ctas a.btn-ghost[href="/sample-week/"]')).toBeTruthy();
  expect(home.querySelector('.hero a[href^="mailto:"]')).toBeNull();
  expect(home.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(home.querySelector('header a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL);
  expect(home.querySelector('header a.btn-butter .hide-xs')?.textContent).toBe('Start free trial');
  expect(home.querySelector('header a.btn-butter .show-xs')?.textContent).toBe('Free trial');

  const howText = home.querySelector('#how')!.textContent || '';
  expect(howText).toContain('doesn’t schedule it or post it');
  expect(howText).toMatch(/verify your email/i);
  expect(howText).toMatch(/website is optional/i);
  expect(howText).toMatch(/supported connected channels/i);

  const pricingText = home.querySelector('#pricing')!.textContent || '';
  expect(pricingText).toContain('£79');
  expect(pricingText).toContain('£149');
  expect(pricingText).toContain('£299');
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
    /we handle the rest|schedules them|sign up now|early access|invite a few/i,
  );
  expect(read('index.html')).not.toContain('· LinkedIn');
});

it('uses plain self-serve trial links and drops early-access invitations across marketing pages', () => {
  const marketingPages = pagePaths().filter((path) => !NON_MARKETING_PAGES.has(path));
  expect(marketingPages).toContain('index.html');
  expect(marketingPages).toContain('sample-week/index.html');
  expect(marketingPages).toContain('social-media-for/tradespeople/index.html');
  for (const path of marketingPages) {
    const source = read(path);
    const page = html(source);
    expect(page.querySelector(`header a[href="${LOGIN_URL}"]`), path).toBeTruthy();
    const headerCta = page.querySelector('header a.btn-butter');
    expect(headerCta?.getAttribute('href'), path).toBe(TRIAL_URL);
    expect(headerCta?.querySelector('.hide-xs')?.textContent, path).toBe('Start free trial');
    expect(headerCta?.querySelector('.show-xs')?.textContent, path).toBe('Free trial');

    const trialLinks = Array.from(page.querySelectorAll<HTMLAnchorElement>('a[href*="/auth/trial"]'));
    expect(trialLinks.length, path).toBeGreaterThanOrEqual(2);
    for (const link of trialLinks) {
      expect(link.getAttribute('href'), path).toBe(TRIAL_URL);
    }

    for (const mailto of Array.from(page.querySelectorAll<HTMLAnchorElement>('a[href^="mailto:"]'))) {
      expect(mailto.getAttribute('href'), path).toBe('mailto:support@kanosena.com');
    }

    expect(source, path).not.toMatch(
      /request early access|request a sample|request your own sample|request my sample|ask for early access|email us your web|email us your website|we invite a few businesses|letting businesses in a few at a time|line about a recent job/i,
    );
    if (path !== 'updates/index.html') {
      expect(source, path).not.toMatch(/early access/i);
    }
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
    expect(page.querySelector('meta[property="og:image"]')?.getAttribute('content'), path)
      .toBe('https://kanosena.com/logo-512.png');
    if (path === 'app/index.html' || path === 'about/index.html' || path.startsWith('social-media-for/') && page.querySelector('#how')) {
      expect(page.body.textContent, path).toContain('Approving a weekly draft doesn’t schedule it');
    }
  }
  const trade = html(read('social-media-for/tradespeople/index.html'));
  expect(trade.querySelector('.hero a[href="/sample-week/"]')).toBeTruthy();
});

it('keeps five readable drafts, plain trial links and support email without JavaScript', () => {
  const page = html(sample);
  expect(page.body.textContent).toContain('fictional UK roofer');
  expect(page.querySelector('#trial')!.textContent).toContain('support@kanosena.com');
  expect(page.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL);
  expect(page.querySelector(`header a[href="${LOGIN_URL}"]`)).toBeTruthy();
  expect(page.querySelector('header a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL);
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
    expect(document.querySelector('#results a')?.getAttribute('href')).toBe(TRIAL_URL);
    expect(document.querySelector('#trial a.btn-butter')?.getAttribute('href')).toBe(TRIAL_URL);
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
