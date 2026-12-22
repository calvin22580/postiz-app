// @vitest-environment jsdom
// OURS (2026-12-16): exercise the published page and the real standalone script.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path: string) => readFileSync(join(__dirname, '..', 'public', path), 'utf8');
const page = (dir = '') => new DOMParser().parseFromString(read(dir + 'index.html'), 'text/html');
const get = (id: string) => document.getElementById(id)!;
const click = (id: string) => get(id).click();
const editor = () => get('caption') as HTMLTextAreaElement;

it('has a complete static sample and limits new connections to supported accounts', () => {
  const home = page();
  expect(home.querySelectorAll('#calendar article')).toHaveLength(3);
  expect(home.querySelector('#calendar')?.textContent).toContain('cinnamon buns');
  expect(home.querySelector('#calendar')?.textContent).toContain('Fri · 17:00');
  expect(home.querySelector('#try')?.textContent).toContain('Nothing is sent or published');
  expect(home.querySelectorAll('#week button')).toHaveLength(7);
  for (const id of ['week', 'add', 'reset']) expect(home.getElementById(id)?.hidden).toBe(true);
  expect(home.querySelector('form, iframe, #chat, #first-request, header [href*="ai-assistants"]')).toBeNull();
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
    .toEqual(['Older accounts only', 'Older accounts only', 'Older accounts only', 'Limited until review', 'Limited until review']);
  for (const name of ['TikTok', 'Threads', 'Bluesky', 'Telegram channels and groups', 'X']) {
    expect(Array.from(accounts.querySelectorAll('#next h3'), (el) => el.textContent)).not.toContain(name);
  }
  expect(home.querySelector('footer [href="/app/"]')).toBeNull();
  expect(home.querySelector('footer [href="/connected-accounts/"]')?.textContent).toBe('Account eligibility');
  expect(home.querySelector('[href="/connected-accounts/#earlier"]')?.textContent).toBe('Can I connect X?');
  expect(accounts.querySelector('#earlier')?.textContent).toContain('New Kanosena accounts can’t connect these.');
  expect(accounts.querySelector('#now')?.textContent).toContain('Every new Kanosena account can connect these');
  expect(accounts.querySelector('#now')?.textContent).not.toMatch(/Available now|Check workspace/);
});

it('offers optional guidance without implying access or scheduling from chat', () => {
  expect(page().querySelector('.faq a[href="/ai-assistants/"]')?.textContent).toContain('optional');
  const main = page('ai-assistants/').querySelector('main')!;
  expect(main.querySelector('a[href="https://app.kanosena.com/connect-claude"]')).toBeTruthy();
  expect(main.textContent).toContain('Assistant access may be unavailable');
  expect(main.textContent).toContain('Saving a draft from chat won’t publish it');
  const first = main.querySelector('#first-request')!;
  expect(first.textContent).toContain('https://app.kanosena.com/api/connector');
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

describe('calendar preview', () => {
  const edit = () => document.querySelector<HTMLButtonElement>('#calendar button')!;
  const select = (id: string, value: string) => {
    const field = get(id) as HTMLSelectElement;
    field.value = value;
    field.dispatchEvent(new Event('change'));
  };

  async function start(query = '') {
    history.replaceState(null, '', '/' + query);
    document.body.replaceChildren(...Array.from(page().body.children));
    const dialog = get('writer') as HTMLDialogElement;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
    return dialog;
  }

  it('preserves the original on cancellation and requires text and time', async () => {
    const dialog = await start();
    const original = get('calendar').textContent;
    click('start');
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(editor());
    editor().value = '   ';
    click('schedule');
    expect(editor().getAttribute('aria-invalid')).toBe('true');
    editor().value = 'Another post';
    select('time', '');
    click('schedule');
    expect(dialog.open).toBe(true);
    click('cancel');
    expect(dialog.open).toBe(false);
    expect(get('calendar').textContent).toBe(original);
  });

  it('moves the edited card, updates counts and keeps visitor text out of links and markup', async () => {
    await start();
    const links = () => Array.from(document.links, a => a.href);
    const before = links();
    edit().click();
    editor().value = '<b>Fictional post</b>';
    select('channel', 'instagram');
    expect(get('media').hidden).toBe(false);
    select('day', '4');
    select('time', '18:30');
    click('schedule');
    expect(get('feedback').textContent).toContain('Demo only · Instagram post scheduled for Friday at 18:30');
    const last = get('calendar').lastElementChild!;
    expect(last.querySelector('p')?.textContent).toBe('<b>Fictional post</b>');
    expect(last.querySelector('b')).toBeNull();
    expect(last.querySelector('button')).toBe(document.activeElement);
    expect(get('week').querySelectorAll('b')[4].textContent).toBe('2');
    expect(links()).toEqual(before);
    click('reset');
    expect(get('calendar').textContent).not.toContain('Fictional post');
  });

  it('handles an empty week and a new post on a chosen day', async () => {
    await start();
    for (let i = 0; i < 3; i++) {
      edit().click();
      click('remove');
    }
    expect(get('calendar').textContent).toContain('empty');
    expect(document.activeElement).toBe(get('add'));
    get('week').querySelectorAll('button')[6].click();
    expect(editor().value).toBe('');
    editor().value = 'New post';
    select('channel', 'tumblr');
    click('schedule');
    expect(edit().getAttribute('aria-label')).toBe('Edit Sunday 09:00 Tumblr post');
  });

  it('only selects built-in examples and falls back to the bakery', async () => {
    await start('?example=constructor');
    expect(get('business').textContent).toBe('Daily Bread');
    await start('?example=roofers');
    expect(get('calendar').children).toHaveLength(5);
  });

  it.each(['restaurants-and-cafes', 'hair-and-beauty-salons', 'tradespeople', 'estate-agents',
    'accountants', 'dental-practices'])('opens the same three posts as the %s guide', async slug => {
    const guide = page('social-media-for/' + slug + '/');
    const link = guide.querySelector('.hero .ctas a')!;
    expect(link.getAttribute('href')).toBe('/?example=' + slug + '#try');
    await start('?example=' + slug);
    const copy = Array.from(guide.querySelectorAll('.card .cp'), el => el.textContent);
    expect(copy).toHaveLength(3);
    expect(Array.from(get('calendar').querySelectorAll('p'), el => el.textContent)).toEqual(copy);
  });
});
