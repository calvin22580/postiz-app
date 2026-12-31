// OURS (2026-12-28): the "photos in, posts scheduled" homepage is the live one,
// and LIVE_PHOTOS in build-pages.mjs still takes it off every page.
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHOTO_CHANNELS } from './photo-story.mjs';
import { PUBLIC, site } from './site';

const page = (root: string) => new DOMParser().parseFromString(readFileSync(join(root, 'index.html'), 'utf8'), 'text/html');
const words = (element: Element | null) => (element?.textContent || '').replace(/\s+/g, ' ');

describe('the photos story', () => {
  const root = site();
  const home = page(root);
  const off = site(undefined, undefined, undefined, 'off');

  it('is on the live homepage, and nowhere on it once switched off', () => {
    for (const live of [page(PUBLIC), home]) {
      expect(live.querySelectorAll('.story, .photos, link[href*="photo-story"]')).toHaveLength(3);
      expect(words(live.body)).toMatch(/Photos in.*Create and schedule/);
    }
    expect(page(off).querySelector('.story, .photos, link[href*="photo-story"]')).toBeNull();
    expect(words(page(off).body)).not.toMatch(/Create and schedule|Photos in/);
  });

  it('leads with the photos and keeps the brand, the trial and one main heading', () => {
    expect(home.querySelectorAll('h1')).toHaveLength(1);
    expect(words(home.querySelector('h1'))).toContain('Photos in. Posts scheduled.');
    expect(words(home.querySelector('h1'))).toContain('Kanosena');
    // for everyone until they pick their work: people in other trades took "plumbers" as not for them
    expect(words(home.querySelector('h1 .everyone'))).toBe('small businesses');
    expect(words(home.querySelector('.hero .lede'))).toMatch(/Facebook and Instagram posts/);
    expect(home.querySelector('.hero a.btn')?.getAttribute('href')).toBe('#pricing');
    expect(words(home.querySelector('.hero .small'))).toMatch(/unless you cancel/);
  });

  it('shows every trade five photos, four scheduled posts and the one it asks about', () => {
    const desks = [...home.querySelectorAll('.story .desk')];
    expect(desks).toHaveLength(home.querySelectorAll('.story input[type="radio"]').length);
    for (const desk of desks) {
      expect(desk.querySelectorAll('.pile img')).toHaveLength(5);
      expect(desk.querySelectorAll('.lined li')).toHaveLength(4);
      expect(words(desk.querySelector('.held'))).toContain('Needs you');
    }
    expect(words(home.querySelector('.story'))).toContain('Made-up businesses and posts.');
  });

  it('has every photo it shows, and says nothing about a phone app', () => {
    const shown = home.querySelectorAll('.story img, .photos img, h1 img');
    for (const img of shown) expect(existsSync(join(root, img.getAttribute('src')!)), img.getAttribute('src')!).toBe(true);
    expect(`${words(home.querySelector('.hero'))} ${words(home.querySelector('.photos'))}`).not.toMatch(/\bapps?\b|App Store|Google Play/i);
  });

  it('says the same all the way down the page', () => {
    expect(words(home.body)).not.toMatch(/You write the posts yourself|Bring the copy/);
    expect(home.querySelector('header a[href="#how"]')).toBeTruthy();
    expect(home.querySelector('#how .taps')).toBeTruthy();
    expect(home.querySelector('meta[name="description"]')?.getAttribute('content')).toMatch(/^Choose photos/);
    for (const link of home.querySelectorAll('.pile a')) expect(home.querySelector(link.getAttribute('href')!)?.classList.contains('lined')).toBe(true);
  });

  // A line of the photos version on each page, which leaves it once switched off.
  it.each([
    ['about', 'it writes the posts and puts them in your calendar'],
    ['connected-accounts', 'AI writes the posts from your photos'],
    ['updates', 'Choose your photos, and Kanosena writes the posts'],
    ['start/facebook', 'Kanosena writes the posts and puts them on your Facebook Page'],
    ['start/google', 'Kanosena writes the posts and puts them on your Facebook Page'],
    ['start/chatgpt', 'from photos of your work'],
    ['social-media-for', 'choose photos of your work and press Create and schedule'],
    ['social-media-for/pubs', 'Kanosena can write posts from your photos'],
    ['guides/free-social-media-schedulers', 'writes posts from your photos'],
    ['guides/hootsuite-and-buffer-alternatives', 'You have photos of your work and no time to write'],
    ['guides/social-media-management-cost-uk', 'it writes the posts and schedules them'],
    ['guides/schedule-facebook-and-instagram-posts', 'It can also write the posts for you'],
  ])('says on %s that Kanosena can write the posts, and never that owners must', (path, line) => {
    const main = words(page(join(root, path)).querySelector('main'));
    expect(main).toContain(line);
    expect(main).not.toMatch(/for posts you write yourself|You write your own posts|You write each post once|You bring the words|sends the posts you’ve written|You can still plan your own posts/);
    expect(words(page(join(PUBLIC, path)).querySelector('main'))).toContain(line);
    expect(words(page(join(off, path)).querySelector('main'))).not.toContain(line);
  });

  it('never asks for photos in the guides that say to keep people’s photos out of AI tools', () => {
    for (const path of ['nurseries-and-childminders', 'childrens-classes', 'care-homes']) {
      expect(words(page(join(root, 'social-media-for', path)).querySelector('main'))).not.toMatch(/Kanosena writes|your photos into scheduled posts|write posts from your photos/);
    }
  });

  it('says that AI writes them, who gets the photos and which channels they can go to', () => {
    const answers = words(home.querySelector('.faq'));
    expect(answers).toMatch(/AI does, from your photos.*including every photo you choose, to Anthropic.*It can still get things wrong/);
    // the box's own label in the app (photo.posts.page.tsx, pull request 327)
    for (const said of [answers, words(home.querySelector('.sure')), words(page(join(root, 'start/facebook')).querySelector('main'))]) expect(said).toContain('“Ask me before every post”');
    expect(answers).toContain(PHOTO_CHANNELS + '. For Discord, WordPress and Listmonk, write the post yourself');
    expect(words(home.querySelector('.offers li'))).toContain('Turn photos into scheduled posts');
  });

  it('gives the price and who we are straight after the three steps, and has the older order once switched off', () => {
    const order = (html: Document) => [...html.querySelectorAll('main > section[id]')].map((section) => section.id);
    for (const live of [page(PUBLIC), home]) expect(order(live)).toEqual(['how', 'pricing', 'control', 'industries', 'calendar-to-try', 'by-hand', 'reach', 'questions', 'google']);
    expect(order(page(off))).toEqual(['industries', 'reach', 'how', 'control', 'pricing', 'questions', 'google']);
  });

  // The app's own page for it (pull request 308) has to be live first.
  it('links to trying it with your own photos only once that is switched on', () => {
    for (const off of [PUBLIC, root, site('invitation', undefined, undefined, undefined, undefined, 'on'), site(undefined, undefined, undefined, 'off', undefined, 'on')]) {
      for (const path of ['', 'social-media-for', 'social-media-for/pubs']) expect(page(join(off, path)).querySelector('a[href*="three-posts"]')).toBeNull();
    }
    const on = site(undefined, undefined, undefined, undefined, undefined, 'on');
    const links = (path: string) => [...page(join(on, path)).querySelectorAll('a[href*="three-posts"]')].map((link) => link.getAttribute('href'));
    expect(links('')).toEqual(Array(3).fill('https://app.kanosena.com/three-posts?from=home'));
    expect(links('social-media-for')).toEqual(['https://app.kanosena.com/three-posts?from=trades']);
    expect(links('social-media-for/pubs')).toEqual(['https://app.kanosena.com/three-posts?from=trade-pubs']);
    for (const path of ['nurseries-and-childminders', 'childrens-classes', 'tutors', 'care-homes', 'therapists-and-counsellors']) expect(links(join('social-media-for', path))).toEqual([]);
    // the price still follows the trial button, and only the try is called free of a card
    expect(words(page(on).querySelector('.hero .small'))).toBe('After the trial, from £29 a month (about £1 a day), charged automatically unless you cancel. Trying your own photos is free, with no sign-up and no card.');
    expect(words(page(on).querySelector('.faq'))).toMatch(/photos go to Anthropic.*try again another day/);
    expect(readFileSync(join(on, 'index.html'), 'utf8')).not.toMatch(/<!-- \/?(no )?free try|<!-- try link/);
  });

  it('keeps the calendar to try, with one of each id', () => {
    expect(home.querySelector('#calendar-to-try')).toBeTruthy();
    const ids = [...home.querySelectorAll('[id]')].map(({ id }) => id);
    expect(ids).toEqual([...new Set(ids)]);
  });
});
