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

const TRIAL = 'https://app.kanosena.com/auth/trial?from=ad-chatgpt-a';
const open = async (address: string, { key = 'phc_key', adverts = true } = {}) => {
  vi.resetModules();
  window.history.replaceState({}, '', address);
  document.body.innerHTML = `<a id="trial" href="${TRIAL}">Start</a><a id="go" href="/start/chatgpt/go">Go</a><a id="about" href="/about/">About</a><footer><nav></nav></footer>`;
  vi.stubGlobal('POSTHOG_KEY', key);
  vi.stubGlobal('ADVERTS', adverts);
  vi.stubGlobal('fetch', mock.fetch);
  vi.stubGlobal('GO', { '/start/chatgpt/go': TRIAL });
  await import('./visitors');
};
const box = () => document.querySelector('.cookies');
const press = (text: string) =>
  Array.from(document.querySelectorAll('button')).find(({ textContent }) => textContent === text)!.click();
// where a link leads once it has been pressed
const follow = (id: string) => {
  const link = document.getElementById(id) as HTMLAnchorElement;
  link.addEventListener('click', (event) => event.preventDefault());
  link.click();
  return link.href;
};

beforeEach(() => {
  vi.clearAllMocks();
  mock.fetch.mockResolvedValue({ type: 'opaque' });
  for (const cookie of document.cookie.split('; ')) document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
});

describe('the question', () => {
  it('comes first, and mentions OpenAI only to someone from our ChatGPT advert', async () => {
    await open('/');
    expect(box()?.textContent).toContain('Can we use cookies?');
    expect(box()?.textContent).not.toContain('OpenAI');
    await open('/start/chatgpt/?oppref=click-1');
    expect(box()?.textContent).toContain('OpenAI');
    expect(mock.start).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
  });

  it('starts PostHog and keeps the click only after Allow', async () => {
    await open('/start/chatgpt/?oppref=click-1');
    press('Allow');
    expect(box()).toBeNull();
    expect(mock.start).toHaveBeenCalledWith('phc_key', null);
    expect(document.cookie).toBe('ours_cookie_choice=1.yy; ours_ad_click=click-1');
  });

  it('keeps only the answer after No thanks, and doesn’t ask again', async () => {
    await open('/start/chatgpt/?oppref=click-1');
    press('No thanks');
    expect(document.cookie).toBe('ours_cookie_choice=1.nw');
    expect(mock.fetch).not.toHaveBeenCalled();
    await open('/start/chatgpt/?oppref=click-2');
    expect(box()).toBeNull();
    expect(mock.start).not.toHaveBeenCalled();
    expect(follow('trial')).toBe(TRIAL);
  });

  it('can be answered again from the footer, or from the privacy policy’s link', async () => {
    document.cookie = 'ours_cookie_choice=1.y-; Path=/';
    await open('/', { adverts: false });
    expect(box()).toBeNull();
    press('Cookie settings');
    const [analytics] = Array.from(document.querySelectorAll('input'));
    expect(analytics.checked).toBe(true);
    analytics.click();
    press('Save my choice');
    expect(document.cookie).toBe('ours_cookie_choice=1.n-');
    expect(mock.stop).toHaveBeenCalled();
    await open('/#cookie-settings');
    expect(box()?.textContent).toContain('Cookie settings');
  });
});

it('has our server forget too when they take back their yes to adverts, whatever is on', async () => {
  document.cookie = 'ours_cookie_choice=1.-y; Path=/';
  await open('/#cookie-settings', { key: '' });
  document.querySelector('input')!.click();
  press('Save my choice');
  expect(document.cookie).toBe('ours_cookie_choice=1.-w');
  expect(mock.fetch.mock.calls).toEqual([
    ['https://app.kanosena.com/api/ours/ad-results/forget', { method: 'POST', mode: 'no-cors', credentials: 'include', keepalive: true }],
  ]);
});

it('keeps the click once, not again when they come back to the page after signing up', async () => {
  document.cookie = 'ours_cookie_choice=1.-y; Path=/';
  await open('/start/chatgpt/?oppref=click-1');
  expect(document.cookie).toContain('ours_ad_click=click-1');
  document.cookie = 'ours_ad_click=; Max-Age=0; Path=/';
  window.dispatchEvent(new Event('focus'));
  expect(document.cookie).not.toContain('ours_ad_click');
});

it('takes an unanswered click along to sign-up in the address, and nowhere else', async () => {
  await open('/start/chatgpt/?oppref=a%2Bb');
  expect(follow('trial')).toBe(`${TRIAL}&oppref=a%2Bb`);
  expect(follow('go')).toBe(`${TRIAL}&oppref=a%2Bb`);
  expect(new URL(follow('about')).search).toBe('');
  expect(document.cookie).toBe('');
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

  it('have the script only while something is on, and never on the reviewed pages', () => {
    const on = build('--posthog-key', 'phc_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6');
    const reviewed = ['app', 'data-deletion', 'privacy', 'terms'].map((page) => join(page, 'index.html'));
    const without = pages(on).filter((page) => !readFileSync(join(on, page), 'utf8').includes(SCRIPT));
    expect(without.sort()).toEqual(reviewed);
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
  });
});
