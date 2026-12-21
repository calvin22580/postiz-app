// @vitest-environment jsdom
// OURS (2026-12-14): exercise the published page and the real standalone script.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  expect(home.querySelector('.poster.buns')?.textContent).toMatch(/Cinnamon\s*buns/);
  expect(home.querySelector('#calendar')?.textContent).toContain('Cinnamon buns');
  expect(home.body.textContent).not.toMatch(/cinnamon\s*twists|fresh orange zest/i);
  for (const id of ['tools', 'writer', 'planner', 'choices', 'workflows', 'copy-request']) {
    expect(home.getElementById(id)?.hidden).toBe(true);
  }
  expect(home.querySelector('#chat:not([hidden]) #first-request')?.textContent).toContain('Don’t save, schedule or publish');
  expect(read('demo.js') + read('marketing.js')).not.toMatch(
    /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|cookie|innerHTML)\b/,
  );
  const accounts = page('connected-accounts/');
  const icons = Array.from(home.querySelectorAll<HTMLImageElement>('.networks li img'));
  const names = icons.map((icon) => icon.alt);
  for (const icon of icons) {
    const target = icon.closest('a')!.getAttribute('href')!;
    const id = target.split('/')[2];
    expect(target).toBe('/channels/' + id + '/');
    expect(accounts.getElementById(id)?.querySelector('a')?.getAttribute('href')).toBe(target);
    expect(home.querySelector('#menu a[href="' + target + '"]')?.textContent).toBe(icon.alt);
    expect(accounts.getElementById(id)?.querySelector('h3')?.textContent).toBe(icon.alt);
    expect(icon.getAttribute('src')).toBe('/platforms/' + id + '.png');
    expect(home.querySelector('#channels-menu a[href="' + target + '"]')?.textContent).toBe(icon.alt);
  }
  expect(names).toEqual(Array.from(accounts.querySelectorAll('#now h3'), (el) => el.textContent));
  expect(names.sort()).toEqual(['Discord servers', 'Facebook Pages', 'Instagram professional accounts', 'Tumblr']);
  // OURS (2026-12-20): every platform the app shows outside the public list,
  // with those a review still limits last and labelled.
  expect(Array.from(accounts.querySelectorAll('#earlier h3'), (el) => el.textContent))
    .toEqual(['Bluesky', 'X', 'Telegram channels and groups', 'TikTok', 'Threads']);
  expect(Array.from(accounts.querySelectorAll('#earlier .stk'), (el) => el.textContent))
    .toEqual(['Check access', 'Check access', 'Check access', 'Limited until review', 'Limited until review']);
  for (const name of ['TikTok', 'Threads', 'Bluesky', 'Telegram channels and groups', 'X']) {
    expect(Array.from(accounts.querySelectorAll('#next h3'), (el) => el.textContent)).not.toContain(name);
  }
  expect(home.querySelector('footer [href="/app/"]')).toBeNull();
  expect(home.querySelector('footer [href="/connected-accounts/"]')?.textContent).toBe('Account eligibility');
  expect(home.querySelector('[href="/connected-accounts/#earlier"]')?.textContent).toBe('Can I connect X?');
  expect(accounts.querySelector('#earlier')?.textContent).toContain('Check Add Channel in your calendar');
  const example = home.querySelector('.assistant blockquote')?.textContent;
  expect(example).toContain('Show me the full post in chat for review. Stop there.');
  expect(example).not.toMatch(/after connecting|sav(?:e|ing)/i);
});

it('links to assistant setup and keeps draft review separate from scheduling', () => {
  expect(page().querySelector('main a[href="/ai-assistants/"]')).toBeTruthy();
  const main = page('ai-assistants/').querySelector('main')!;
  expect(main.querySelector('a[href="https://app.kanosena.com/connect-claude"]')).toBeTruthy();
  expect(main.textContent).toContain('Calendar editor');
  expect(main.textContent).toContain('Saving a draft from chat won’t publish it');
  for (const id of ['request', 'review']) {
    expect(page().querySelector('#assistants-menu a[href="/ai-assistants/#' + id + '"]')).toBeTruthy();
    expect(main.querySelector('#' + id)).toBeTruthy();
  }
  const first = main.querySelector('#first-request')!;
  expect(first.textContent).not.toBe(page().getElementById('first-request')!.textContent);
  expect(first.textContent).toContain('https://app.kanosena.com/api/connector');
  expect(page().getElementById('first-request')!.textContent).not.toContain('https://');
  expect(first.compareDocumentPosition(main.querySelector('a[href$="/connect-claude"]')!))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

describe('first request', () => {
  const writeText = vi.fn();
  beforeEach(async () => {
    document.body.replaceChildren(...Array.from(page('ai-assistants/').body.children));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.resetModules();
    const modulePath = '../public/marketing.js';
    await import(modulePath);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    writeText.mockReset();
  });

  it('offers a separate chat-only copy with no connection or saving', async () => {
    click('copy-chat');
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(get('chat-text').textContent);
    expect(get('chat-text').textContent).toContain('Don’t use tools or connect to anything');
    expect(get('chat-status').textContent).toContain('Copied');
    expect(get('copy-status').textContent).toBe('');
  });

  it('copies only the public prompt after an explicit click', async () => {
    expect(writeText).not.toHaveBeenCalled();
    expect(get('copy-request').hidden).toBe(false);
    click('copy-request');
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(get('first-request').textContent);
    expect(get('copy-status').textContent).toContain('Copied');
  });

  it('selects the prompt for manual copying when access is denied', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    click('copy-request');
    await Promise.resolve();
    expect(get('first-request').closest('details')!.open).toBe(true);
    expect(document.activeElement).toBe(get('first-request'));
    expect(window.getSelection()?.toString()).toBe(get('first-request').textContent);
    expect(get('copy-status').textContent).toContain('selected text');
  });
});

describe('bakery preview', () => {
  beforeEach(async () => {
    document.body.replaceChildren(...Array.from(page().body.children));
    get('calendar').scrollIntoView = vi.fn();
    get('try').scrollIntoView = vi.fn();
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
  });

  it('keeps work in progress while switching and returns to drafts from the calendar', () => {
    const [week, chat] = Array.from(get('workflows').querySelectorAll('button'));
    expect(get('chat').hidden).toBe(true);
    click('change');
    editor().value = 'Unsaved changes';
    chat.click();
    expect(chat.getAttribute('aria-pressed')).toBe('true');
    expect(week.getAttribute('aria-pressed')).toBe('false');
    expect(get('chat').hidden).toBe(false);
    expect(get('week').hidden).toBe(true);
    week.click();
    expect(get('writer').hidden).toBe(false);
    expect(editor().value).toBe('Unsaved changes');
    chat.click();
    get('calendar').querySelector('a')!.click();
    expect(get('week').hidden).toBe(false);
    expect(get('chat').hidden).toBe(true);
    expect(week.getAttribute('aria-pressed')).toBe('true');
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
    expect(get('calendar').querySelector('a[href="#week"]')).toBeTruthy();
    expect(get('calendar').querySelector('a[href^="mailto:"]')?.getAttribute('href'))
      .toBe('mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena');
    expect(links()).toEqual(before);
  });
});
