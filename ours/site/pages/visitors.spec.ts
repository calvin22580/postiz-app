// @vitest-environment jsdom
// OURS (2026-12-28): kanosena.com asks before it stores or sends anything, and
// the pages carry no script at all while both parts are off.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { site } from './site';

const mock = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), fetch: vi.fn() }));
vi.mock('@gitroom/frontend/ours/analytics/posthog', () => ({ startAnalytics: mock.start, stopAnalytics: mock.stop }));

// A new page: the one before no longer listens.
const listening: Parameters<typeof window.addEventListener>[] = [];
const listen = window.addEventListener.bind(window);
window.addEventListener = (...args: Parameters<typeof window.addEventListener>) => {
  listening.push(args);
  listen(...args);
};
const open = async (address: string, { key = 'phc_key', adverts = true } = {}) => {
  for (const args of listening.splice(0)) window.removeEventListener(...args);
  vi.resetModules();
  window.history.replaceState({}, '', address);
  document.body.innerHTML = `<footer><nav></nav></footer>`;
  vi.stubGlobal('POSTHOG_KEY', key);
  vi.stubGlobal('ADVERTS', adverts);
  vi.stubGlobal('fetch', mock.fetch);
  await import('./visitors');
};
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
const box = () => document.querySelector('.cookies');
const press = (text: string) =>
  Array.from(document.querySelectorAll('button')).find(({ textContent }) => textContent === text)!.click();
beforeEach(() => {
  vi.clearAllMocks();
  mock.fetch.mockImplementation(async () => new Response('', { status: 401 }));
  for (const cookie of document.cookie.split('; ')) document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
});

describe('the question', () => {
  it('comes first, the same for everyone, over the page until it is answered', async () => {
    const modal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    for (const address of ['/', '/start/chatgpt/?oppref=click-1']) {
      await open(address);
      expect(box()!.textContent).toMatch(/PostHog.*OpenAI/); // who gets what, before they answer
      expect(Array.from(box()!.querySelectorAll('button'), ({ textContent }) => textContent)).toEqual(['Decline optional', 'Allow all']);
    }
    modal.mockClear();
    const escape = new Event('cancel', { cancelable: true });
    box()!.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    box()!.dispatchEvent(new Event('close'));
    expect(modal).toHaveBeenCalledTimes(1);
    expect(mock.start).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    modal.mockRestore();
  });

  it('starts PostHog and keeps the click only after Allow all', async () => {
    await open('/start/chatgpt/?oppref=click-1');
    press('Allow all');
    expect(box()).toBeNull();
    expect(mock.start).toHaveBeenCalledWith('phc_key', null);
    expect(document.cookie).toBe('ours_cookie_choice=1.yy; ours_ad_click=click-1');
  });

  it('keeps only the answer after Decline optional, and doesn’t ask again', async () => {
    await open('/start/chatgpt/?oppref=click-1');
    press('Decline optional');
    expect(document.cookie).toBe('ours_cookie_choice=1.nw');
    // our server can't tell whose no it is, so the app asks once they sign in
    await vi.waitFor(() => expect(document.cookie).toBe('ours_cookie_choice=1.nu'));
    await open('/start/chatgpt/?oppref=click-2');
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(box()).toBeNull();
    expect(mock.start).not.toHaveBeenCalled();
  });

  it('can be answered again from the footer, or from the privacy policy’s link', async () => {
    document.cookie = 'ours_cookie_choice=1.y-; Path=/';
    await open('/', { adverts: false });
    expect(box()).toBeNull();
    press('Cookie settings');
    const [analytics] = Array.from(document.querySelectorAll('input'));
    expect(analytics.checked).toBe(true);
    analytics.click();
    press('Save my choices');
    expect(document.cookie).toBe('ours_cookie_choice=1.n-');
    expect(mock.stop).toHaveBeenCalled();
    await open('/#cookie-settings');
    expect(box()?.textContent).toContain('Cookie settings');
  });
});

describe('taking back a yes to adverts', () => {
  const FORGET = ['https://app.kanosena.com/api/ours/ad-results/forget', { method: 'POST', credentials: 'include', keepalive: true }];

  it('has our server forget too, whatever is on', async () => {
    document.cookie = 'ours_cookie_choice=1.-y; Path=/';
    mock.fetch.mockResolvedValue(new Response('{"forgotten":true}'));
    await open('/#cookie-settings', { key: '' });
    document.querySelector('input')!.click();
    press('Save my choices');
    expect(document.cookie).toBe('ours_cookie_choice=1.-w');
    await vi.waitFor(() => expect(document.cookie).toBe('ours_cookie_choice=1.-n'));
    expect(mock.fetch.mock.calls).toEqual([FORGET]);
  });

  it('is asked again on the next page when it didn’t get through', async () => {
    document.cookie = 'ours_cookie_choice=1.-w; Path=/';
    mock.fetch.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(new Response('{"forgotten":true}'));
    await open('/');
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.cookie).toBe('ours_cookie_choice=1.-w');
    await open('/pricing/');
    await vi.waitFor(() => expect(document.cookie).toBe('ours_cookie_choice=1.-n'));
    expect(mock.fetch.mock.calls).toEqual([FORGET, FORGET]);
  });

  it('is asked in one go at a time, and no more after a new yes', async () => {
    vi.useFakeTimers();
    document.cookie = 'ours_cookie_choice=1.-w; Path=/';
    mock.fetch.mockRejectedValue(new TypeError('offline'));
    await open('/', { key: '' });
    for (let i = 0; i < 3; i++) window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect([mock.fetch.mock.calls.length, vi.getTimerCount()]).toEqual([1, 1]);
    press('Cookie settings');
    document.querySelector('input')!.click();
    press('Save my choices');
    expect(vi.getTimerCount()).toBe(0);
    // and a no after that is told straight away
    press('Cookie settings');
    document.querySelector('input')!.click();
    press('Save my choices');
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

it('closes after an answer when the browser blocks cookies, with everything off', async () => {
  const blocked = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
  for (const button of ['Allow all', 'Decline optional']) {
    await open('/start/chatgpt/?oppref=click-1');
    press(button);
    window.dispatchEvent(new Event('focus'));
    expect(box()).toBeNull();
    expect(mock.start).not.toHaveBeenCalled();
  }
  blocked.mockRestore();
});

it('keeps the click once, not again when they come back to the page after signing up', async () => {
  document.cookie = 'ours_cookie_choice=1.-y; Path=/';
  await open('/start/chatgpt/?oppref=click-1');
  expect(document.cookie).toContain('ours_ad_click=click-1');
  document.cookie = 'ours_ad_click=; Max-Age=0; Path=/';
  window.dispatchEvent(new Event('focus'));
  expect(document.cookie).not.toContain('ours_ad_click');
});

it('leaves the box people paste into on an advert’s page out of PostHog', async () => {
  const left = async (address: string) => {
    await open(address);
    document.body.insertAdjacentHTML('beforeend', '<section id="try"></section>');
    vi.resetModules();
    await import('./visitors');
    return document.getElementById('try')!.className;
  };
  expect(await left('/start/chatgpt/')).toBe('ph-no-capture');
  expect(await left('/')).toBe('');
});

describe('the built pages', () => {
  const pages = (folder: string): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.html'));
  const SCRIPT = '<script type="module" src="/visitors/visitors.js"></script>';
  const build = (...options: string[]) => {
    const out = mkdtempSync(join(tmpdir(), 'kanosena-visitors-'));
    afterAll(() => rmSync(out, { recursive: true, force: true }));
    execFileSync(process.execPath, [join(__dirname, '..', 'build-pages.mjs'), '--out', out, ...options], { stdio: 'pipe' });
    return out;
  };

  it('have the script only while something is on, and never on the reviewed pages or the list other websites show', () => {
    const on = build('--posthog-key', 'phc_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6');
    const reviewed = ['app', 'data-deletion', 'privacy', 'terms'].map((page) => join(page, 'index.html'));
    const without = pages(on).filter((page) => !readFileSync(join(on, page), 'utf8').includes(SCRIPT));
    expect(without.sort()).toEqual([...reviewed, join('guides', 'make-a-dates-calendar', 'embed.html')].sort());
    expect(readFileSync(join(on, 'visitors/visitors.js'), 'utf8')).toContain('phc_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6');

    const live = site();
    const switchedOn = !/LIVE_POSTHOG_KEY = '';\nconst LIVE_ADVERT_RESULTS = false;/.test(readFileSync(join(__dirname, '..', 'build-pages.mjs'), 'utf8'));
    expect(pages(live).some((page) => readFileSync(join(live, page), 'utf8').includes(SCRIPT))).toBe(switchedOn);
    expect(existsSync(join(live, 'visitors')), relative(process.cwd(), live)).toBe(switchedOn);
  });

  it('may only talk to us and to PostHog in the EU', () => {
    const headers = readFileSync(join(__dirname, '../public/_headers'), 'utf8');
    expect(headers).toMatch(/connect-src 'self' https:\/\/eu\.i\.posthog\.com https:\/\/app\.kanosena\.com;/);
    expect(headers).toMatch(/script-src 'self'[^;]*;/);
    expect(headers).not.toMatch(/openai/i);
    // A page's own policy can only take away from that one.
    const live = site();
    const asking = pages(live).map((page) => readFileSync(join(live, page), 'utf8')).filter((html) => html.includes(SCRIPT));
    expect(asking.filter((html) => /http-equiv="Content-Security-Policy"[^>]*connect-src/.test(html))).toEqual([]);
  });
});
