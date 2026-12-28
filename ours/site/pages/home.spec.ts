// @vitest-environment jsdom
// OURS (2026-12-16): exercise the published page and the real standalone script.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { STANDARD_CHANNELS, TIERS } from '../../autumn/catalogue';
import { LOOKED_FOR, notYet, platforms } from './company.mjs';
import { months } from './months.mjs';
import { businesses, exampleWeeks } from './showcase.mjs';
import { trades } from './trades.mjs';

const read = (path: string) => readFileSync(join(__dirname, '..', 'public', path), 'utf8');
const page = (dir = '') => new DOMParser().parseFromString(read(dir + 'index.html'), 'text/html');
const get = (id: string) => document.getElementById(id)!;
const click = (id: string) => get(id).click();
const editor = () => get('caption') as HTMLTextAreaElement;

it('has a complete static sample and limits new connections to supported accounts', () => {
  const home = page();
  expect(home.querySelectorAll('#calendar article')).toHaveLength(3);
  expect(home.querySelector('#calendar')?.textContent).toContain('Cinnamon buns');
  expect(home.querySelector('#calendar')?.textContent).toContain('Fri · 17:00');
  expect(home.querySelector('#try')?.textContent).toContain('Nothing is sent or published');
  expect(home.querySelectorAll('#later article')).toHaveLength(9);
  expect(home.querySelectorAll('#week button')).toHaveLength(7);
  for (const id of ['week', 'add', 'reset']) expect(home.getElementById(id)?.hidden).toBe(true);
  expect(home.querySelector('form, iframe, #chat, #first-request, header [href*="ai-assistants"]')).toBeNull();
  // The one request reads more example months from this site. It sends nothing.
  const scripts = read('demo.js') + read('trade.js') + read('reach.js') + read('marketing.js');
  expect(scripts.replace("fetch('/examples.json')", '')).not.toMatch(
    /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|cookie|innerHTML)\b/,
  );
  const accounts = page('connected-accounts/');
  const icons = Array.from(home.querySelectorAll<HTMLImageElement>('.networks li img'));
  const names = icons.map((icon) => icon.closest('a')!.textContent);
  for (const icon of icons) {
    const target = icon.closest('a')!.getAttribute('href')!;
    const id = target.split('/')[2];
    expect(target).toBe('/channels/' + id + '/');
    expect(accounts.getElementById(id)?.querySelector('a')?.getAttribute('href')).toBe(target);
    const name = icon.closest('a')!.textContent;
    expect(accounts.getElementById(id)?.querySelector('h3')?.textContent).toBe(name);
    expect(icon.getAttribute('src')).toBe('/platforms/large/' + id + '.png');
  }
  expect(names).toEqual(Array.from(accounts.querySelectorAll('#now h3'), (el) => el.textContent));
  expect(names.sort()).toEqual([
    'Bluesky', 'Discord servers', 'Facebook Pages', 'Instagram professional accounts', 'Listmonk', 'Telegram channels and groups', 'Tumblr', 'WordPress', 'X',
  ]);
  // Platforms still waiting for approval are named under the logos, never shown as open.
  const coming = Array.from(home.querySelectorAll('.coming li'), (el) => el.textContent);
  expect(coming).toEqual(['LinkedIn Pages', 'Google Business Profile', 'YouTube', 'TikTok', 'Pinterest', 'Threads']);
  expect(home.querySelector('.coming :is(a, img)')).toBeNull();
  // OURS (2026-12-20): every platform the app shows outside the public list,
  // with those a review still limits last and labelled.
  expect(Array.from(accounts.querySelectorAll('#earlier summary span'), (el) => el.textContent))
    .toEqual(['TikTok', 'Threads']);
  expect(Array.from(accounts.querySelectorAll('#earlier summary small'), (el) => el.textContent))
    .toEqual(['Limited until review', 'Limited until review']);
  for (const name of ['TikTok', 'Threads', 'Bluesky', 'Telegram channels and groups', 'X', 'WordPress', 'Listmonk']) {
    expect(Array.from(accounts.querySelectorAll('#next summary span'), (el) => el.textContent)).not.toContain(name);
  }
  expect(home.querySelector('footer [href="/app/"]')).toBeNull();
  expect(home.querySelector('footer [href="/connected-accounts/"]')?.textContent).toBe('Account eligibility');
  expect(accounts.querySelector('#earlier')?.textContent).toContain('New Kanosena accounts can’t connect these.');
  expect(accounts.querySelector('#now')?.textContent).toContain('Every new Kanosena account can connect these');
  expect(accounts.querySelector('#now')?.textContent).not.toMatch(/Available now|Check workspace/);
});

it('says beside each trial button which accounts can’t be connected yet', () => {
  for (const name of LOOKED_FOR) expect(platforms.map((p) => p.name), name).toContain(name);
  const line = `New accounts can’t connect ${notYet.slice(0, -1).join(', ')} or ${notYet.at(-1)}. See every account you can connect.`;
  for (const [dir, near] of [['', '#pricing .plans'], ['start/facebook/', '#pricing .say'], ['start/google/', '#pricing .say']]) {
    const block = page(dir).querySelector(near)!;
    expect(block.querySelector('a[href^="https://app.kanosena.com/auth/trial"]'), dir).toBeTruthy();
    expect(block.textContent, dir).toContain(line);
    expect(block.querySelector('a[href="/connected-accounts/"]'), dir).toBeTruthy();
  }
  for (const guide of ['free-social-media-schedulers', 'hootsuite-and-buffer-alternatives']) {
    for (const name of notYet) expect(page(`guides/${guide}/`).querySelector('.band')!.textContent, guide).toContain(name);
  }
  // no name new customers can connect
  const open = Array.from(page().querySelectorAll('.networks li'), (el) => el.textContent!);
  for (const name of notYet) expect(open.some((account) => account.startsWith(name)), name).toBe(false);
});

it('answers the free question in under 60 words, and links the free guide', () => {
  const answer = (dir: string) => Array.from(page(dir).querySelectorAll('.faq details')).find((item) => item.textContent!.includes('do this for free'))!.querySelector('p')!;
  for (const dir of ['', 'start/facebook/', 'start/google/']) {
    expect(answer(dir).textContent, dir).toMatch(/^Yes\. Meta’s own Business Suite is free, and may be all you need for one Page and one Instagram account/);
    expect(answer(dir).textContent!.split(/\s+/).length, dir).toBeLessThan(60);
  }
  expect(answer('').querySelector('a')!.getAttribute('href')).toBe('/guides/schedule-facebook-and-instagram-posts/');
});

it('offers optional guidance without implying access or scheduling from chat', () => {
  expect(page().querySelector('.faq a[href="/ai-assistants/"]')?.textContent).toContain('optional');
  const main = page('ai-assistants/').querySelector('main')!;
  expect(main.querySelector('a[href="https://app.kanosena.com/connect-claude"]')).toBeTruthy();
  expect(main.textContent).toContain('Any Kanosena account can connect');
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
  const tick = (...accounts: string[]) => {
    for (const box of get('channels').querySelectorAll<HTMLInputElement>('input')) {
      if (box.checked !== accounts.includes(box.value)) box.click();
    }
  };

  let trade: (event: { detail: { slug: string; picked: boolean } }) => void;

  async function start(query = '') {
    history.replaceState(null, '', '/' + query);
    document.body.replaceChildren(...Array.from(page().body.children));
    const dialog = get('writer') as HTMLDialogElement;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
    get('error').scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', async (path: string) => ({ json: async () => JSON.parse(read(path.slice(1))) }));
    // only this copy of the script may answer, not the ones from earlier tests
    vi.stubGlobal('addEventListener', (_: 'trade', answer: typeof trade) => { trade = answer; });
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
    await new Promise(done => setTimeout(done));
    return dialog;
  }
  afterEach(() => { vi.unstubAllGlobals(); });

  it('preserves the original on cancellation and requires text and time', async () => {
    const dialog = await start();
    const original = get('calendar').textContent;
    edit().click();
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
    tick('instagram');
    expect(get('media').hidden).toBe(false);
    select('day', '4');
    select('time', '18:30');
    click('schedule');
    expect(get('feedback').textContent).toContain('Demo only · Instagram post scheduled for Friday at 18:30');
    const last = get('calendar').lastElementChild!;
    expect(last.querySelector('p')?.textContent).toBe('<b>Fictional post</b>');
    expect(last.querySelector('b')).toBeNull();
    expect(last.querySelector('button')).toBe(document.activeElement);
    expect(get('week').querySelectorAll('b')[4].textContent).toBe('4');
    expect(links()).toEqual(before);
    click('reset');
    expect(get('calendar').textContent).not.toContain('Fictional post');
  });

  it('moves a post to a later week, and edits it there', async () => {
    await start();
    edit().click();
    editor().value = 'Moved post';
    select('in-week', '2');
    select('day', '6');
    click('schedule');
    expect(get('feedback').textContent).toContain('scheduled for Sunday in week 3 at 08:00');
    expect(get('calendar').children).toHaveLength(2);
    const moved = get('later').querySelectorAll(':scope > div')[1].lastElementChild!;
    expect(moved.querySelector('p')?.textContent).toBe('Moved post');
    const again = moved.querySelector('button')!;
    expect(again.getAttribute('aria-label')).toBe('Edit week 3 Sunday 08:00 Instagram post');
    again.click();
    expect((get('in-week') as HTMLSelectElement).value).toBe('2');
    click('remove');
    expect(get('later').textContent).not.toContain('Moved post');
    click('reset');
    expect(document.querySelectorAll('#calendar article, #later article')).toHaveLength(12);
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
    tick('tumblr');
    click('schedule');
    expect(edit().getAttribute('aria-label')).toBe('Edit Sunday 09:00 Tumblr post');
  });

  it('adds a post for each account that is ticked, and asks for at least one', async () => {
    await start();
    click('add');
    editor().value = 'Closed on Monday';
    tick();
    click('schedule');
    expect((get('writer') as HTMLDialogElement).open).toBe(true);
    expect(get('error').textContent).toBe('Tick at least one account.');
    tick('facebook', 'instagram', 'bluesky');
    expect(get('error').textContent).toBe('');
    click('schedule');
    expect(get('feedback').textContent).toContain('Facebook, Instagram and Bluesky posts scheduled for Monday at 09:00');
    const added = Array.from(get('calendar').querySelectorAll('article')).filter(({ textContent }) => textContent!.includes('Closed on Monday'));
    expect(added.map(card => card.querySelector('h3 span:last-child')!.textContent)).toEqual(['Facebook', 'Instagram', 'Bluesky']);
  });

  it('leaves the month alone while a post is open, then follows the example again', async () => {
    await start();
    edit().click();
    trade({ detail: { slug: 'law-firms', picked: false } });
    expect(get('business').textContent).toBe('Example café');
    editor().value = 'Still the café';
    click('cancel');
    trade({ detail: { slug: 'law-firms', picked: false } });
    expect(get('business').textContent).toBe('Example law firm');
  });

  it('doesn’t replace a business picked while a guide’s example is still loading', async () => {
    await start('?example=garages');
    expect(get('business').textContent).toBe('Example village garage');
    let arrive = (_: unknown) => {};
    vi.stubGlobal('fetch', () => new Promise(done => { arrive = done; }));
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
    trade({ detail: { slug: 'law-firms', picked: true } });
    arrive({ json: async () => JSON.parse(read('examples.json')) });
    await new Promise(done => setTimeout(done));
    expect(get('business').textContent).toBe('Example law firm');
  });

  it('keeps a guide’s month until an open post is closed', async () => {
    await start();
    let arrive = (_: unknown) => {};
    vi.stubGlobal('fetch', () => new Promise(done => { arrive = done; }));
    history.replaceState(null, '', '/?example=garages');
    vi.resetModules();
    const modulePath = '../public/demo.js';
    await import(modulePath);
    edit().click();
    arrive({ json: async () => JSON.parse(read('examples.json')) });
    await new Promise(done => setTimeout(done));
    expect(get('business').textContent).toBe('Example café');
    click('cancel');
    expect(get('business').textContent).toBe('Example village garage');
    expect(document.activeElement).toBe(get('add'));
  });

  it('only selects built-in examples and falls back to the café', async () => {
    await start('?example=constructor');
    expect(get('business').textContent).toBe('Example café');
    await start('?example=roofers');
    expect(get('calendar').children).toHaveLength(5);
  });

  it.each(trades.map(({ slug }) => slug))('opens the same three posts as the %s guide', async slug => {
    const guide = page('social-media-for/' + slug + '/');
    const link = guide.querySelector('.hero .start a')!;
    expect(link.getAttribute('href')).toBe('/?example=' + slug + '#try');
    expect(guide.querySelector('#menu a[href$="#try"]')?.getAttribute('href')).toBe('/?example=' + slug + '#try');
    await start('?example=' + slug);
    const copy = Array.from(guide.querySelectorAll('#example .copy, #ideas .copy'), el => el.textContent);
    expect(copy).toHaveLength(3);
    expect(Array.from(get('calendar').querySelectorAll('p'), el => el.textContent)).toEqual(copy);
    expect(guide.querySelector('.hero .note')?.textContent).toMatch(/a made-up business.*Simulation only/);
  });
});

describe('your business', () => {
  const word = () => get('word').textContent;
  const chip = (name: string) => Array.from(get('pick').children)
    .find(button => button.textContent === name) as HTMLButtonElement;

  let loading: Promise<unknown> = Promise.resolve();
  async function start(query = '', calm = false) {
    history.replaceState(null, '', '/' + query);
    document.body.replaceChildren(...Array.from(page().body.children));
    const dialog = get('writer') as HTMLDialogElement;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    vi.stubGlobal('matchMedia', () => ({ matches: calm, addEventListener: vi.fn() }));
    vi.stubGlobal('Image', class { decode = () => loading; });
    vi.useFakeTimers();
    vi.resetModules();
    for (const path of ['../public/trade.js', '../public/demo.js']) await import(path);
  }
  afterEach(() => {
    loading = Promise.resolve();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('has three example posts with pictures, and three more weeks, for each business and guide', () => {
    for (const { business, ideas, posts } of exampleWeeks) {
      expect(business).toMatch(/^Example /);
      expect(ideas).toHaveLength(6);
      expect(posts).toHaveLength(3);
      for (const { photo, alt } of posts) {
        expect(alt).toBeTruthy();
        expect(existsSync(join(__dirname, '..', 'public', 'photos', photo + '.webp')), photo).toBe(true);
      }
    }
  });

  it('links every industry to its own guide, and shows nine of them with a post', () => {
    const home = page();
    const every = Array.from(home.querySelectorAll('.every a'), link => link.getAttribute('href'));
    expect(every.pop()).toBe('/social-media-for/');
    expect([...every].sort()).toEqual([...trades.map(({ slug }) => slug), 'roofers'].map(slug => `/social-media-for/${slug}/`).sort());
    expect(home.querySelector('#industries .intro')?.textContent).toContain(`${every.length} industries`);
    const cards = Array.from(home.querySelectorAll('.cards a'));
    expect(cards).toHaveLength(9);
    for (const card of cards) {
      expect(every).toContain(card.getAttribute('href'));
      const { word, posts } = businesses.find(({ slug }) => card.getAttribute('href') === `/social-media-for/${slug}/`)!;
      expect(card.querySelector('h3')?.textContent).toBe('For ' + word);
      const post = posts.find(({ copy }) => copy === card.querySelector('p + p')?.textContent)!;
      expect(card.querySelector('img')?.getAttribute('src')).toBe(`/photos/${post.photo}.webp`);
    }
  });

  it('fills the rest of the month with real posts for every business on the homepage', () => {
    expect(Object.keys(months)).toEqual(businesses.map(({ slug }) => slug));
    for (const { slug, posts } of businesses) {
      expect(months[slug]).toHaveLength(9);
      const photos = [...posts.map(({ photo }) => photo), ...months[slug].map(([, photo]) => photo).filter(Boolean)];
      expect(new Set(photos).size, slug).toBe(photos.length);
      for (const photo of photos) expect(existsSync(join(__dirname, '..', 'public', 'photos', photo + '.webp')), photo).toBe(true);
    }
  });

  it('shows the visitor’s own post as it would look', async () => {
    await start();
    click('add');
    editor().value = 'My own words';
    click('schedule');
    expect(document.querySelector('.opened .copy')!.textContent).toBe('My own words');
    expect(document.querySelector('.opened .slot')!.textContent).toBe('Monday 09:00');
    expect(document.querySelector<HTMLImageElement>('.opened .photo')!.hidden).toBe(true);
    expect(get('reset').hidden).toBe(false);
  });

  it('moves the preview on when its post is removed, and says so when none is left', async () => {
    await start();
    const card = Array.from(document.querySelectorAll('#calendar article')).find(({ textContent }) => textContent!.includes('We have tables free'))!;
    card.querySelector('button')!.click();
    click('remove');
    const shown = () => document.querySelector('.opened .copy')!.textContent!;
    expect(shown()).toBe(businesses[0].posts[0].words);
    while (document.querySelector('.planner article button')) {
      document.querySelector<HTMLButtonElement>('.planner article button')!.click();
      click('remove');
    }
    expect(shown()).toBe('Add a post to see it here.');
    click('reset');
    expect(shown()).toBe(businesses[0].posts[1].words);
  });

  it('keeps an edited month and its preview for later', async () => {
    await start();
    click('add');
    editor().value = 'My own words';
    click('schedule');
    chip('Shops').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(get('calendar').textContent).not.toContain('My own words');
    expect(get('reset').hidden).toBe(true);
    chip('Cafés').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(get('calendar').textContent).toContain('My own words');
    expect(document.querySelector('.opened .copy')!.textContent).toBe('My own words');
    click('reset');
    expect(get('calendar').textContent).not.toContain('My own words');
  });

  it('gives a property for sale or to let its price and EPC rating wherever it appears', () => {
    const { copy, words } = businesses.find(({ slug }) => slug === 'estate-agents')!.posts[0];
    for (const post of [copy, words]) expect(post).toMatch(/£325,000, freehold, EPC rating C, council tax band C/);
    const [toLet] = exampleWeeks.find(({ slug }) => slug === 'letting-agents')!.posts;
    expect(toLet.words).toMatch(/£950 a month, deposit £1,095, EPC rating C, council tax band B/);
  });

  it('keeps the regulated professions clear of offers and promised results', () => {
    const regulated = businesses.filter(({ slug }) => ['banks', 'financial-advisers', 'law-firms'].includes(slug));
    expect(regulated).toHaveLength(3);
    const said = regulated.map(({ business, ideas, posts }) => ({ business, ideas, posts }));
    expect(JSON.stringify([said, regulated.map(({ slug }) => months[slug])])).not.toMatch(/£|%|\b(rates?|returns?|invest\w*|loans?|mortgages?|savings?|interest|guarantee\w*|win|won|compensation)\b/i);
  });

  it('reads as one plain headline, for everyone until they pick their work', () => {
    const heading = page().querySelector('h1')!;
    for (const job of heading.querySelectorAll('.job')) job.remove();
    expect(heading.textContent!.replace(/\s+/g, ' ').trim()).toBe(
      'Kanosena Photos in. Posts scheduled. Made for small businesses');
  });

  it('changes the headline, posts, previews, guide and calendar to the trade picked, then stays there', async () => {
    await start();
    chip('Dog groomers').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(word()).toBe('dog groomers');
    expect(get('face').getAttribute('src')).toBe('/photos/groom.webp');
    expect(chip('Dog groomers').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Cafés').getAttribute('aria-pressed')).toBe('false');
    const { posts } = businesses.find(({ slug }) => slug === 'pet-businesses')!;
    expect(document.querySelector('.opened .copy')!.textContent).toBe(posts[1].words);
    expect(Array.from(document.querySelectorAll('.mock .copy'), el => el.textContent)).toEqual([posts[0].copy, posts[0].copy]);
    expect(Array.from(document.querySelectorAll('.mock .business'), el => el.textContent))
      .toEqual(['Example dog groomer', 'Example dog groomer']);
    expect(get('guide').getAttribute('href')).toBe('/social-media-for/pet-businesses/');
    expect(get('business').textContent).toBe('Example dog groomer');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(word()).toBe('dog groomers');
  });

  it('keeps the later businesses behind More, unless a guide links to one', async () => {
    await start();
    expect(get('pick').classList.contains('all')).toBe(false);
    click('more');
    expect(get('pick').classList.contains('all')).toBe(true);
    expect(get('more').hidden).toBe(true);
    expect(document.activeElement).toBe(get('pick').children[9]);
    await start('?example=recruiters');
    expect(get('pick').classList.contains('all')).toBe(true);
    expect(chip('Recruiters').getAttribute('aria-pressed')).toBe('true');
  });

  it('lets a pick finish once, and never over an edit made after it', async () => {
    await start();
    chip('Shops').click();
    expect(get('try').inert).toBe(true);
    chip('Shops').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(get('try').inert).toBe(false);
    document.querySelector<HTMLButtonElement>('#calendar button')!.click();
    editor().value = 'My own words';
    click('schedule');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(get('business').textContent).toBe('Example gift shop');
    expect(get('calendar').textContent).toContain('My own words');
  });

  it('calls off a change on its way when somebody reaches for the calendar', async () => {
    await start();
    loading = new Promise(() => {});
    await vi.advanceTimersByTimeAsync(5_050);
    expect(chip('Law firms').getAttribute('aria-pressed')).toBe('true');
    get('calendar').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(chip('Cafés').getAttribute('aria-pressed')).toBe('true');
    expect(word()).toBe('cafés');
    expect(get('business').textContent).toBe('Example café');
  });

  it('shows one post of a guide that has no button of its own', async () => {
    vi.stubGlobal('fetch', async (path: string) => ({ json: async () => JSON.parse(read(path.slice(1))) }));
    await start('?example=garages');
    await vi.advanceTimersByTimeAsync(10);
    expect(get('business').textContent).toBe('Example village garage');
    expect(word()).toBe('your business');
    expect(get('face').hidden).toBe(true);
    expect(get('pick').querySelector('[aria-pressed=true]')).toBeNull();
    expect(get('calendar').textContent).toContain(document.querySelector('.opened .copy')!.textContent);
    expect(get('guide').getAttribute('href')).toBe('/social-media-for/garages/');
  });

  it('links a profession to its own guide', async () => {
    await start();
    chip('Recruiters').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(get('business').textContent).toBe('Example recruitment agency');
    expect(get('later').textContent).toContain('Employers: reply to everyone who applies.');
    expect(get('guide').getAttribute('href')).toBe('/social-media-for/recruiters/');
    expect(get('guide').textContent).toBe('Read the guide for recruiters');
    chip('Shops').click();
    await vi.advanceTimersByTimeAsync(300);
    expect(get('guide').textContent).toBe('Read the guide for shops');
  });

  it('moves through the businesses until it is paused', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(5_500);
    expect(word()).toBe('law firms');
    click('pause');
    expect(get('pause').textContent).toBe('Play examples');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(word()).toBe('law firms');
  });

  it('stops by itself after five, or as soon as somebody touches the top of the page', async () => {
    await start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(word()).toBe('salons');
    expect(get('pause').textContent).toBe('Play examples');
    await start();
    get('pick').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(word()).toBe('cafés');
  });

  it('waits until its part of the page is in view', async () => {
    await start();
    const area = get('word').closest('.hero, section')!;
    const place = vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ top: innerHeight + 1, bottom: innerHeight + 900 } as DOMRect);
    await vi.advanceTimersByTimeAsync(10_500);
    expect(word()).toBe('cafés');
    place.mockRestore();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(word()).toBe('law firms');
  });

  it('stays still for a visitor who asked for less motion', async () => {
    await start('', true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(word()).toBe('cafés');
    expect(get('pause').textContent).toBe('Play examples');
  });

  it('keeps the headline and the calendar together when the examples play past an edited month', async () => {
    await start();
    document.querySelector<HTMLButtonElement>('#calendar button')!.click();
    editor().value = 'My own words';
    click('schedule');
    click('pause');
    await vi.advanceTimersByTimeAsync(5_500);
    expect(word()).toBe('law firms');
    expect(get('business').textContent).toBe('Example law firm');
    expect(get('calendar').textContent).not.toContain('My own words');
    await vi.advanceTimersByTimeAsync(5_000 * (businesses.length - 1));
    expect(word()).toBe('cafés');
    expect(get('business').textContent).toBe('Example café');
    expect(get('calendar').textContent).toContain('My own words');
  });

  it('opens on the trade a guide links to', async () => {
    await start('?example=gyms-and-studios');
    expect(word()).toBe('gyms');
    expect(get('business').textContent).toBe('Example fitness studio');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(word()).toBe('gyms');
  });
});

it('counts posts written and posts shown, up to the accounts the plan allows', async () => {
  document.body.innerHTML = page().body.innerHTML;
  const reach = get('reach');
  const pick = (name: string, value: number) =>
    reach.querySelector<HTMLInputElement>(`[name=${name}][value="${value}"]`)!.click();
  const sum = () => reach.querySelector('h2')!.textContent;
  const lit = () => reach.querySelectorAll('.grid > div:not(.off)').length;
  expect(sum()).toBe('Write 20 posts. Show up 100 times.');
  const choices = Array.from(reach.querySelectorAll<HTMLInputElement>('[name=places]'), ({ value }) => Number(value));
  expect(choices.slice(0, STANDARD_CHANNELS)).toEqual([1, 2, 3, 4, 5]);
  // Any more than that is what one of the bigger plans connects.
  const limits = TIERS.map(([, channels]) => channels);
  for (const places of choices.slice(STANDARD_CHANNELS)) expect(limits).toContain(places);
  expect(reach.querySelectorAll('.grid > div')).toHaveLength(STANDARD_CHANNELS);
  vi.resetModules();
  const modulePath = '../public/reach.js';
  await import(modulePath);
  expect(sum()).toBe('Write 20 posts. Show up 100 times.');
  pick('pace', 14);
  expect(sum()).toBe('Write 56 posts. Show up 280 times.');
  pick('places', 2);
  expect(sum()).toBe('Write 56 posts. Show up 112 times.');
  expect(lit()).toBe(2);
  expect(reach.querySelector<HTMLElement>('.grid')!.dataset.pace).toBe('14');
  // Back to the page: the browser puts the choices back without a change event.
  reach.querySelector<HTMLInputElement>('[name=places][value="4"]')!.checked = true;
  dispatchEvent(new Event('pageshow'));
  expect(sum()).toBe('Write 56 posts. Show up 224 times.');
  pick('places', 30);
  expect(sum()).toBe('Write 56 posts. Show up 1,680 times.');
  expect(get('further').textContent).toBe('and 25 more accounts');
  expect(get('further').hidden).toBe(false);
  pick('places', 5);
  expect(get('further').hidden).toBe(true);
  // It counts posts, so it must never read as a promise of views or sales.
  expect(reach.textContent).toContain('This counts posts, not views');
  expect(reach.textContent).toContain('not sales');
});
