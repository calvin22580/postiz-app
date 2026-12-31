// @vitest-environment jsdom
// OURS (2026-12-24): the pages our adverts open. sample-week.spec.ts checks the
// price and card beside every trial button, here too.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SIGNUP_SOURCES } from '@gitroom/helpers/ours/signup.source';
import { TRIAL_DAYS } from '../../autumn/catalogue';
import { START_PATH, adverts as every } from './adverts.mjs';
import { advertJobs } from './photo-story.mjs';
import { site } from './site';

// the longer pages, from before photos could become posts
const root = site('open', undefined, undefined, 'off', 'off');
const adverts = every.filter(({ onlyWithPhotos }) => !onlyWithPhotos);
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const html = (path: string) => new DOMParser().parseFromString(read(path + 'index.html'), 'text/html');
const redirects = read('_redirects').split('\n').filter((line) => line.startsWith('/')).map((line) => line.split(' '));
const paths = adverts.map(({ slug }) => `${START_PATH}${slug}/`);

it('sends every trial button on an advert’s page to sign-up with that advert’s label', () => {
  for (const { slug } of adverts) {
    const label = `ad-${slug}-a`;
    const links = [...html(`${START_PATH}${slug}/`).querySelectorAll('a[href*="/auth/"]:not([href$="/auth/login"]), a[href$="/go"]')];
    const app = `https://app.kanosena.com/auth/trial?from=${label}`;
    // its own address when public/_redirects has one, which leads to the same place
    const go = `${START_PATH}${slug}/go`;
    const line = redirects.find(([from]) => from === go);
    if (line) expect(line.slice(1), go).toEqual([app, '302']);
    expect(links.map((link) => link.getAttribute('href')), slug).toEqual(Array(2).fill(line ? go : app));
    expect(SIGNUP_SOURCES).toContain(label);
  }
});

it('counts visits to the ChatGPT page’s trial buttons at an address of their own', () => {
  expect(redirects.map(([from]) => from)).toContain('/start/chatgpt/go');
  expect(read('sitemap.xml')).not.toContain('/start/');
});

it('has a price to read before the trial button, and nothing that leads nowhere', () => {
  for (const path of paths) {
    const page = html(path);
    expect(page.querySelectorAll('h1'), path).toHaveLength(1);
    expect(page.querySelector('.crumbs'), path).toBeNull();
    expect(page.querySelector('.hero .small')!.textContent, path).toMatch(/then (?:from )?£29 a month unless you cancel\. Card needed/);
    for (const link of page.querySelectorAll('header a.btn, .hero a.btn:not(.btn-ghost)')) {
      expect(link.getAttribute('href'), path).toBe('#pricing');
    }
    for (const link of page.querySelectorAll('main a[href^="#"]')) {
      expect(page.getElementById(link.getAttribute('href')!.slice(1)), link.outerHTML).toBeTruthy();
    }
    for (const link of page.querySelectorAll('main a[href^="/"]:not([href$="/go"]), main img')) {
      const file = (link.getAttribute('href') ?? link.getAttribute('src'))!.split('#')[0];
      expect(existsSync(join(root, file.endsWith('/') ? file + 'index.html' : file)), file).toBe(true);
    }
  }
});

it('gives the trial we sell, and the refund and reminder in the homepage’s own words', () => {
  const notForYou = (page: Document, item: string) =>
    [...page.querySelectorAll(`#pricing ${item}`)].map((el) => el.textContent!.replace(/\s+/g, ' ').trim()).find((text) => text.startsWith('Not for you?'))!.replace('Not for you?', '').trim();
  const refund = notForYou(html('/'), '.stops div');
  expect(refund).toContain('Cancel within 14 days of your first payment');
  for (const path of paths) {
    const page = html(path);
    expect(notForYou(page, '.say p'), path).toBe(refund);
    // Every other number of days on the page, and in what Google and chat previews read, is the trial's
    const rest = (page.head.innerHTML + page.body.textContent).replace(/\s+/g, ' ').replace(refund, '');
    const days = [...rest.matchAll(/(\d+)[- ]days?\b/g)].map(([, n]) => Number(n));
    expect(days.length, path).toBeGreaterThan(3);
    expect(new Set(days), path).toEqual(new Set([TRIAL_DAYS]));
  }
});

it('keeps to what the places we advertise allow', () => {
  for (const path of paths) {
    const source = read(path + 'index.html');
    // OpenAI turns down pages that link to Instagram or straight to a chat or group
    expect(source, path).not.toMatch(/href="[^"]*(?:instagram\.com|wa\.me|whatsapp|t\.me|m\.me|messenger|discord\.(?:gg|com))/i);
    // the only scripts are our own: the page's, and the one that asks before it records anything (visitors.ts)
    const scripts = (source.match(/<script(?! type="application\/ld\+json")[^>]*>/g) ?? []).filter((tag) => !tag.includes('src="/visitors/visitors.js"'));
    expect(scripts, path).toEqual(adverts.find(({ slug }) => path.endsWith(`/${slug}/`))!.paste ? ['<script defer src="/start.js">'] : []);
    expect(source, path).not.toContain('<iframe');
  }
  expect(read(START_PATH + 'chatgpt/index.html')).toContain('It isn’t part of ChatGPT or connected with OpenAI.');
});

it('puts a visitor’s own post in the week, and keeps their words on the page', async () => {
  // Their words are never stored or sent, as the page says
  expect(read('start.js')).not.toMatch(/fetch|XMLHttp|sendBeacon|Storage|cookie|location|innerHTML|new Image/);
  const page = html(START_PATH + 'chatgpt/');
  document.body.innerHTML = page.body.innerHTML;
  const get = (id: string) => document.getElementById(id)!;
  const words = get('words') as HTMLTextAreaElement;
  const time = get('time') as HTMLInputElement;
  const day = (at: number) => get('week').children[at].querySelectorAll('li');
  vi.resetModules();
  // @ts-expect-error a page script, with nothing to export
  await import('../public/start.js');

  get('put').click();
  expect(get('said').textContent).toBe('Add some text for your post.');
  expect(words.getAttribute('aria-invalid')).toBe('true');

  words.dispatchEvent(new Event('input'));
  expect(get('said').textContent).toBe('');
  // the box takes one post, and so does the app until it takes a whole list
  for (const week of ['Here’s a week:\n\n**Monday:** Buns\n\n**Tuesday:** Soup', '1. Buns\n\n2. Soup', '10. Buns\n11. Soup', 'Mon: Buns\nTue: Soup', 'Caption 1: Buns\nCaption 2: Soup']) {
    words.value = week;
    get('put').click();
    expect(get('said').textContent, week).toContain('one at a time');
  }
  words.value = 'a'.repeat(2201);
  get('put').click();
  expect(get('said').textContent).toContain('over 2,200 characters');
  words.value = 'Soup';
  time.value = '';
  get('put').click();
  expect(day(1)).toHaveLength(0);
  expect(get('next').hidden).toBe(true);
  time.value = '12:00';

  words.value = '  <b>Soup</b> is on from today  ';
  get('put').click();
  expect(day(1)).toHaveLength(1);
  expect(day(1)[0].textContent).toBe('12:00  <b>Soup</b> is on from today');
  expect(day(1)[0].querySelector('.photo')).toBeNull();
  expect(get('said').textContent).toContain('Added to Tuesday at 12:00.');
  expect(words.value).toBe('');
  expect(get('next').hidden).toBe(false);

  // the next one is offered the next free day, and a full day stays in order
  const next = () => document.querySelector<HTMLInputElement>('[name=day]:checked')!.value;
  expect(next()).toBe('2');
  for (const then of ['3', '5', '6', '0']) {
    words.value = 'Open until 5pm';
    get('put').click();
    expect(next()).toBe(then);
  }
  document.querySelectorAll<HTMLInputElement>('[name=day]')[4].checked = true;
  for (const at of ['18:30', '09:00']) {
    words.value = 'At ' + at;
    time.value = at;
    get('put').click();
    document.querySelectorAll<HTMLInputElement>('[name=day]')[4].checked = true;
  }
  expect([...day(4)].map((post) => post.textContent!.trim().slice(0, 5))).toEqual(['09:00', '17:00', '18:30']);

  // one post can look like several, so a second press adds it
  words.value = 'Monday to Friday, 9 to 5\n\nSaturday, 9 to 1';
  get('put').click();
  expect(day(4)).toHaveLength(3);
  get('put').click();
  expect(day(4)).toHaveLength(4);
  expect(words.hasAttribute('aria-invalid')).toBe(false);
  // and the same words again are asked about again
  words.value = 'Monday to Friday, 9 to 5\n\nSaturday, 9 to 1';
  get('put').click();
  expect(day(4)).toHaveLength(4);
});

it('is complete without its script, and says early who can use it', () => {
  const page = html(START_PATH + 'chatgpt/');
  expect(page.querySelector('.words')!.hasAttribute('hidden')).toBe(true);
  for (const part of ['.hero .top', '#pricing']) expect(page.querySelector(part)!.textContent!.toLowerCase(), part).toContain('you need a facebook page');
  expect(page.querySelectorAll('#pricing tbody tr')).toHaveLength(4);
  // the trial buttons at the top jump past "Is it right for you?", so the price says it too
  expect(page.querySelector('#pricing')!.textContent).toContain('can’t connect LinkedIn');
});

it('keeps them out of search, the sitemap and our other pages', () => {
  expect(read('sitemap.xml')).not.toContain(START_PATH);
  for (const path of paths) {
    expect(html(path).querySelector('meta[name=robots]')?.getAttribute('content'), path).toContain('noindex');
  }
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.html') && !file.startsWith(START_PATH.slice(1))) expect(read(file), file).not.toContain(`href="${START_PATH}`);
  }
});

it('leaves them out while accounts are by invitation', () => {
  const invitation = site('invitation');
  for (const path of paths) expect(existsSync(join(invitation, path, 'index.html')), path).toBe(false);
});

// The short pages, once photos can become posts (--photos on)
describe('with photos on', () => {
  const photos = site('open', undefined, undefined, 'on', 'on');
  const page = (slug: string) => new DOMParser().parseFromString(readFileSync(join(photos, START_PATH, slug, 'index.html'), 'utf8'), 'text/html');
  const words = (el: Element | null) => el!.textContent!.replace(/\s+/g, ' ').trim();
  const labels: Record<string, string> = { facebook: 'ad-facebook-a', google: 'ad-google-a', chatgpt: 'ad-chatgpt-a', 'chatgpt-photos': 'ad-chatgpt-b' };

  it('has a page for each advert, and the second ChatGPT one only here', () => {
    expect(every.map(({ slug }) => slug)).toEqual(Object.keys(labels));
    expect(existsSync(join(root, START_PATH, 'chatgpt-photos'))).toBe(false);
  });

  it.each(Object.entries(labels))('sends /start/%s/ to sign-up as %s, with the terms beside every trial button', (slug, label) => {
    expect(SIGNUP_SOURCES).toContain(label);
    const html = page(slug);
    const app = `https://app.kanosena.com/auth/trial?from=${label}`;
    const go = `${START_PATH}${slug}/go`;
    const line = redirects.find(([from]) => from === go);
    if (line) expect(line.slice(1)).toEqual([app, '302']);
    const buttons = [...html.querySelectorAll('main a[href*="/auth/trial"], main a[href$="/go"], .hero a[href*="/auth/trial"], .hero a[href$="/go"]')];
    expect(buttons.length).toBe(2);
    for (const button of buttons) {
      expect(button.getAttribute('href')).toBe(line ? go : app);
      const beside = words(button.closest('section, .hero'));
      for (const term of [`${TRIAL_DAYS}-day free trial`, '£29 a month', 'charged automatically']) expect(beside).toContain(term);
      expect(beside).toMatch(/Card needed|add a card/);
      expect(beside).toMatch(/[Cc]ancel.*Plan and usage page/);
    }
    // the button in the bar at the top is a long way from the terms, so it goes to them
    expect(html.querySelector('header a.btn-butter')!.getAttribute('href')).toBe('#pricing');
    expect(words(html.querySelector('#pricing'))).toContain('Cancel within 14 days of your first payment and we refund it in full.');
    expect(html.querySelector('meta[name=robots]')!.getAttribute('content')).toContain('noindex');
    expect(html.querySelectorAll('h1')).toHaveLength(1);
  });

  it.each(Object.keys(labels))('shows every trade its own example on /start/%s/, and nothing that is missing', (slug) => {
    const html = page(slug);
    const trades = [...html.querySelectorAll<HTMLInputElement>('[name=job]')].map(({ value }) => value);
    expect(trades).toEqual(advertJobs.map(({ word }: { word: string }) => word));
    expect(html.querySelectorAll('#how .for')).toHaveLength(trades.length);
    // start.css has one line for each trade
    const css = readFileSync(join(photos, 'start.css'), 'utf8');
    expect(css).toContain(`label:nth-of-type(${trades.length}) :checked) .for:nth-child(${trades.length})`);
    for (const el of html.querySelectorAll('main a[href^="/"]:not([href$="/go"]):not([href$="/try"]), .hero img, main img')) {
      const file = (el.getAttribute('href') ?? el.getAttribute('src'))!.split('#')[0];
      expect(existsSync(join(photos, file.endsWith('/') ? file + 'index.html' : file)), file).toBe(true);
    }
  });

  it.each(Object.keys(labels))('keeps the guides’ styles off the example on /start/%s/', (slug) => {
    // both load pages.css, where a tool's .stage once laid these pictures over the words and the button
    const html = page(slug);
    const style = document.createElement('style');
    style.textContent = readFileSync(join(photos, 'pages.css'), 'utf8');
    document.head.replaceChildren(style);
    document.body.innerHTML = html.body.innerHTML;
    for (const el of document.querySelectorAll('.stage, .stage img')) expect(getComputedStyle(el).position, el.outerHTML.slice(0, 80)).not.toMatch(/absolute|relative/);
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it.each(Object.keys(labels))('loads nothing on /start/%s/ that an ad blocker stops for its name', (slug) => {
    // EasyList blocks /advert.css and /adverts.css on every website, so the page would lose its layout
    const files = [...page(slug).querySelectorAll('link[rel=stylesheet], script[src], img')].map((el) => (el.getAttribute('href') ?? el.getAttribute('src'))!);
    expect(files.length).toBeGreaterThan(5);
    expect(files.filter((file) => /(?:^|[/_-])(?:ads?|adverts?|advertis\w*|banners?|sponsor\w*)(?=[./_-])/i.test(file))).toEqual([]);
  });

  it('keeps to OpenAI’s rules, says it isn’t OpenAI’s, and says who reads the photos', () => {
    for (const slug of Object.keys(labels)) {
      const source = readFileSync(join(photos, START_PATH, slug, 'index.html'), 'utf8');
      expect(source).not.toMatch(/href="[^"]*(?:instagram\.com|wa\.me|whatsapp|t\.me|m\.me|messenger|discord\.(?:gg|com))/i);
      const scripts = source.match(/<script(?! type="application\/(?:ld\+)?json")[^>]*>/g) ?? [];
      expect(scripts).toEqual([...(slug === 'chatgpt' ? ['<script defer src="/start-list.js">'] : []), '<script defer src="/start-trade.js">']);
      expect(words(page(slug).querySelector('main'))).toContain('We send every photo you choose to Anthropic');
      if (slug.startsWith('chatgpt')) expect(words(page(slug).querySelector('main'))).toContain('It isn’t part of ChatGPT or connected with OpenAI.');
    }
  });

  it('reads a pasted list as the app does, and keeps it on the page', () => {
    const script = readFileSync(join(photos, 'start-list.js'), 'utf8');
    const fresh = join(photos, 'fresh-start-list.js');
    execFileSync(process.execPath, [join(__dirname, '../build-start-list.mjs'), fresh]);
    expect(script).toBe(readFileSync(fresh, 'utf8'));
    expect(readFileSync(join(__dirname, 'start-list.ts'), 'utf8')).not.toMatch(/fetch|XMLHttp|sendBeacon|Storage|cookie|location|innerHTML|new Image/);

    vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00'), toFake: ['Date'] });
    document.body.innerHTML = page('chatgpt').body.innerHTML;
    Element.prototype.scrollIntoView = vi.fn();
    // eslint-disable-next-line no-new-func
    new Function(script)();
    const get = (id: string) => document.getElementById(id)!;
    const box = get('words') as HTMLTextAreaElement;
    const rows = () => [...get('queue').children].map((li) => words(li.querySelector('p')));
    const paste = (text: string) => {
      box.value = text;
      get('put').click();
    };
    expect(box.readOnly).toBe(false);

    // another trade's example, until there's a list of their own in the box
    const salons = document.querySelector<HTMLInputElement>('[name=job][value=salons]')!;
    salons.checked = true;
    salons.dispatchEvent(new Event('change'));
    expect(box.value).toMatch(/^Monday: Red at the top/);
    expect(rows()[0]).toContain('Red at the top');

    // each post goes only where the list says it does
    paste('Platform | Post\nInstagram | Buns\nFacebook | Soup'.replaceAll(' | ', '\t'));
    expect([...get('queue').querySelectorAll('li')].map((li) => [...li.querySelectorAll('span img')].map((img) => img.getAttribute('alt')))).toEqual([['Instagram'], ['Facebook']]);

    paste('');
    expect(words(get('said'))).toBe('Paste a few posts first.');
    paste('Here’s a week of posts for your café:\n\n**Monday:** <b>Buns</b>\n\n**Tuesday:** Soup');
    expect(words(get('said'))).toBe('2 posts, ready to look through');
    expect(rows()).toEqual(['Mon 4 Jan 09:20 <b>Buns</b>', 'Tue 5 Jan 09:20 Soup']);
    paste('| Date | Post |\n|---|---|\n| 5 January | Pie night |\n| 7 January | Quiz |');
    expect(rows().map((row) => row.slice(0, 9))).toEqual(['Tue 5 Jan', 'Thu 7 Jan']);
    // a day with a time can be when it goes out or when the quiz is, so the app asks
    paste('Monday 9am: Soup is on\n\nTuesday 5pm: Buns are out\n\nFriday 7pm: Quiz night');
    expect(rows()[0]).toBe('Monday 9am? Monday 9am: Soup is on');
    expect(words(get('cap'))).toContain('Kanosena asks if those days are when your posts go out.');
    paste('Friday night is curry night\n\nNew mugs are in');
    expect(rows().some((row) => row.startsWith('Friday night?'))).toBe(true);
    paste('Monday - Pie\nTuesday - Soup');
    expect(rows()).toEqual(['Tue 29 Dec 09:20 Soup', 'Mon 4 Jan 09:20 Pie']);
    // 2 January 2027 is a Saturday
    paste('Friday 2 January: Term starts\n\nMonday 4 January: First lesson');
    expect(rows().some((row) => row.startsWith('Check the date'))).toBe(true);
    // a post without a day takes one the list leaves free, and a past day is said
    paste('Date | Post\n30/12/2026 | One\n | Two\n31/12/2026 | Three\n01/12/2026 | Four'.replaceAll(' | ', '\t'));
    expect(rows()).toEqual(['This day has passed: Tue 1 Dec Four', 'Tue 29 Dec 09:20 Two', 'Wed 30 Dec 09:20 One', 'Thu 31 Dec 09:20 Three']);
    paste('Date | Platform | Post\n30/12/2026 | FB | One\n31/12/2026 | Facebook, IG | Two\n01/01/2027 | All | Three'.replaceAll(' | ', '\t'));
    expect([...get('queue').children].map((li) => li.querySelectorAll('span img').length)).toEqual([1, 2, 2]);
    paste('**Tuesday – Behind the Scenes**\nWe start at five.\n\n**Thursday – New Stock**\nMugs are in.');
    expect(words(get('cap'))).toContain('Words left out of 2 posts: “Behind the Scenes”');
    paste(Array.from({ length: 40 }, (_, i) => `${i + 1}. Buns, tray ${i + 1}`).join('\n\n'));
    expect(words(get('said'))).toBe('40 posts, ready to look through');
    expect(words(get('cap'))).toMatch(/^These are the first 31\./);

    salons.dispatchEvent(new Event('change'));
    expect(box.value).toContain('Buns, tray 40');
    vi.useRealTimers();
  });

  it('shows a photo and its post at the top of the ChatGPT photos page on a phone, for the trade picked', () => {
    const html = page('chatgpt-photos');
    const peek = html.querySelector('.hero h1 + .peek')!;
    expect(peek.getAttribute('aria-hidden')).toBe('true');
    const shown = [...peek.querySelectorAll('.for')];
    expect(shown).toHaveLength(advertJobs.length);
    shown.forEach((el, i) => {
      const [photo, , copy] = advertJobs[i].posts[0];
      expect(el.querySelector('img')!.getAttribute('src')).toBe(`/photos/${photo}.webp`);
      expect(words(el)).toBe(`Example post ${copy}`);
    });
    // pages.css is on every guide, so a name it uses would move this card
    expect(readFileSync(join(photos, 'pages.css'), 'utf8')).not.toMatch(/\.peek\b/);
  });

  // The app's own page for it (pull request 308) has to be live first.
  it('puts trying your own photos before the trial on the ChatGPT photos page alone, once that is switched on', () => {
    const on = site(undefined, undefined, undefined, undefined, undefined, 'on');
    for (const slug of ['facebook', 'google', 'chatgpt']) expect(readFileSync(join(on, START_PATH, slug, 'index.html'), 'utf8')).not.toContain('three-posts');
    expect(readFileSync(join(photos, START_PATH, 'chatgpt-photos/index.html'), 'utf8')).not.toMatch(/three-posts|before I pay/);
    const html = new DOMParser().parseFromString(readFileSync(join(on, START_PATH, 'chatgpt-photos/index.html'), 'utf8'), 'text/html');
    // the advert's label goes along, so a trial that starts there still counts for it
    expect([...html.querySelectorAll('.hero .ctas a')].map((link) => link.getAttribute('href'))).toEqual(['/start/chatgpt-photos/try']);
    expect(redirects.find(([from]) => from === '/start/chatgpt-photos/try')).toEqual(['/start/chatgpt-photos/try', 'https://app.kanosena.com/three-posts?from=ad-chatgpt-b', '302']);
    expect([...html.querySelectorAll('.hero .small')].map(words)).toEqual([
      'See the posts it would write from up to 3 photos. Free, with no sign-up and no card.',
      `Or start a ${TRIAL_DAYS}-day free trial, then from £29 a month unless you cancel. Card needed.`,
      'After the trial your card is charged automatically. Cancel any time on the Plan and usage page.',
    ]);
    expect([...html.querySelectorAll('main a[href$="/go"]')]).toHaveLength(2);
    expect(words(html.querySelector('.faq details')!)).toMatch(/^Can I see my own posts before I pay\?.*go to Anthropic.*try again another day/);
  });

  it('promises to take a whole list only once the app does', () => {
    const without = site('open', undefined, undefined, 'on', 'off');
    const [off, on] = [without, site('open', undefined, undefined, 'off', 'on')].map((from) => (slug: string) => readFileSync(join(from, START_PATH, slug, 'index.html'), 'utf8'));
    for (const text of [off('chatgpt'), off('chatgpt-photos'), read(START_PATH + 'chatgpt/index.html')]) expect(text).not.toMatch(/whole list|Paste those in|paste a week/i);
    expect(off('chatgpt')).toContain('src="/start.js"');
    expect(off('chatgpt')).toContain('No, you add one post at a time.');
    expect(on('chatgpt')).toContain('Got a whole list?');
  });

  it('is only a picture of a list until its script runs', () => {
    const box = page('chatgpt').querySelector('#try')!;
    expect(box.querySelector('textarea')!.hasAttribute('readonly')).toBe(true);
    expect(box.querySelector('#put')!.hasAttribute('hidden')).toBe(true);
    expect(box.textContent).not.toContain('Try your own');
  });

  it.each([['guest%20houses', 'guest houses'], ['spies', 'plumbers'], ['', 'plumbers']])('opens on the advert’s own trade: ?for=%s', (asked, shown) => {
    document.body.innerHTML = page('facebook').body.innerHTML;
    window.history.replaceState(null, '', `/start/facebook/?for=${asked}`);
    // eslint-disable-next-line no-new-func
    new Function(readFileSync(join(photos, 'start-trade.js'), 'utf8'))();
    expect(document.querySelector<HTMLInputElement>('[name=job]:checked')!.value).toBe(shown);
    window.history.replaceState(null, '', '/');
  });
});
