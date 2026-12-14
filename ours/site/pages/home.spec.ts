// @vitest-environment jsdom
// OURS (2026-12-14): exercise the published page and the real standalone script.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(__dirname, '..', 'public', path), 'utf8');
const page = (dir = '') => new DOMParser().parseFromString(read(dir + 'index.html'), 'text/html');
const get = (id: string) => document.getElementById(id)!;
const click = (id: string) => get(id).click();
const activeCopy = () => get('posts').querySelector('article:not([hidden]) p')!.textContent;
const editor = () => get('caption') as HTMLTextAreaElement;

it('has a complete static sample and limits new connections to supported accounts', () => {
  const home = page();
  expect(home.querySelectorAll('#posts article:not([hidden])')).toHaveLength(3);
  for (const id of ['tools', 'writer', 'planner', 'choices']) {
    expect(home.getElementById(id)?.hidden).toBe(true);
  }
  expect(read('demo.js')).not.toMatch(
    /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|cookie|innerHTML)\b/,
  );
  const accounts = page('connected-accounts/');
  const names = Array.from(home.querySelectorAll('.networks li'), (el) => el.textContent);
  expect(names).toEqual(Array.from(accounts.querySelectorAll('#now h3'), (el) => el.textContent));
  expect(names.sort()).toEqual(['Discord servers', 'Facebook Pages', 'Instagram professional accounts', 'Tumblr']);
  expect(accounts.querySelector('#earlier h3')?.textContent).toBe('X');
});

it('links to assistant setup and keeps draft review separate from scheduling', () => {
  expect(page().querySelector('main a[href="/ai-assistants/"]')).toBeTruthy();
  const main = page('ai-assistants/').querySelector('main')!;
  expect(main.querySelector('a[href="https://app.kanosena.com/connect-claude"]')).toBeTruthy();
  expect(main.textContent).toContain('Calendar editor');
  expect(main.textContent).toContain('Saving a draft from chat won’t publish it');
});

describe('bakery preview', () => {
  beforeEach(async () => {
    document.body.replaceChildren(...Array.from(page().body.children));
    get('calendar').scrollIntoView = vi.fn();
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
  });

  it('protects edits and remembers both versions for each weekday', () => {
    const original = activeCopy();
    click('change');
    expect(document.activeElement).toBe(editor());
    const days = Array.from(get('choices').querySelectorAll('button'));
    expect(days.every((b) => b.disabled)).toBe(true);
    editor().value = ' ';
    click('save-copy');
    expect(editor().getAttribute('aria-invalid')).toBe('true');
    click('cancel-copy');
    expect(activeCopy()).toBe(original);
    click('change');
    editor().value = 'My sample wording';
    click('save-copy');
    expect(document.activeElement).toBe(get('change'));
    click('rewrite');
    expect(activeCopy()).not.toBe('My sample wording');
    days[1].click();
    expect(get('rewrite').textContent).toBe('Rewrite');
    days[0].click();
    expect(get('rewrite').textContent).toBe('Undo rewrite');
    click('rewrite');
    expect(activeCopy()).toBe('My sample wording');
  });

  it('previews plain text and the chosen time without changing a link', () => {
    const links = () => Array.from(document.links, (a) => a.href);
    const before = links();
    click('plan');
    click('cancel-plan');
    expect(document.activeElement).toBe(get('plan'));
    click('change');
    editor().value = '<b>Words</b>';
    click('save-copy');
    click('plan');
    (get('slot') as HTMLSelectElement).value = '17:00';
    click('preview');
    expect(document.activeElement).toBe(get('calendar'));
    expect(get('calendar-note').textContent).toBe('Monday at 17:00 previewed. Nothing scheduled.');
    expect(document.querySelector('.previewed p')?.textContent).toBe('<b>Words</b>');
    expect(document.querySelector('.previewed p b')).toBeNull();
    expect(links()).toEqual(before);
  });
});
