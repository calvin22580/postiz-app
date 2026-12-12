// @vitest-environment jsdom
// OURS: run the same static markup and script the owner gets, with no app or network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) => readFileSync(join(__dirname, '..', 'public', file), 'utf8');
const sample = read('sample-week/index.html');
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

it('offers a sample from the homepage and explains what approval does', () => {
  const home = html(read('index.html'));
  expect(home.querySelector('.hero a[href="/sample-week/"]')).toBeTruthy();
  expect(home.querySelector('.hero a[href^="mailto:support@kanosena.com"]')).toBeTruthy();
  expect(home.querySelector('#how')!.textContent).toContain('doesn’t schedule it or post it');
  expect(home.head.innerHTML + home.querySelector('.hero')!.textContent).not.toMatch(
    /we handle the rest|schedules them|sign up now/i,
  );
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

it('keeps five readable drafts and a plain email address without JavaScript', () => {
  const page = html(sample);
  expect(page.body.textContent).toContain('fictional UK roofer');
  expect(page.querySelector('#request')!.textContent).toContain('support@kanosena.com');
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

  it('keeps edits as plain text, reopens decisions and never includes edits in email', () => {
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
    expect(document.querySelector('#request a')?.getAttribute('href')).toBe(
      'mailto:support@kanosena.com?subject=A%20sample%20week%20for%20my%20business',
    );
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
