// OURS (2026-12-27): the "photos in, posts scheduled" homepage stays off the
// live site until the feature it shows is live.
// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC, site } from './site';

const page = (root: string) => new DOMParser().parseFromString(readFileSync(join(root, 'index.html'), 'utf8'), 'text/html');
const words = (element: Element | null) => (element?.textContent || '').replace(/\s+/g, ' ');

describe('the photos story', () => {
  it('is nowhere on the live homepage', () => {
    for (const home of [page(PUBLIC), page(site())]) {
      expect(home.querySelector('.story, .photos, link[href*="photo-story"]')).toBeNull();
      expect(words(home.body)).not.toMatch(/Create and schedule|Photos in/);
    }
  });

  const root = site(undefined, undefined, undefined, 'on');
  const home = page(root);

  it('leads with the photos and keeps the brand, the trial and one main heading', () => {
    expect(home.querySelectorAll('h1')).toHaveLength(1);
    expect(words(home.querySelector('h1'))).toContain('Photos in. Posts scheduled.');
    expect(words(home.querySelector('h1'))).toContain('Kanosena');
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

  it('says on every page that Kanosena can write the posts, and never that owners must', () => {
    const own = /for posts you write yourself|You write your own posts|You write each post once|You bring the words|sends the posts you’ve written|You can still plan your own posts/;
    const pages = ['about', 'connected-accounts', 'start/facebook', 'start/google', 'social-media-for', 'social-media-for/pubs', 'guides/free-social-media-schedulers', 'guides/hootsuite-and-buffer-alternatives', 'guides/social-media-management-cost-uk', 'guides/schedule-facebook-and-instagram-posts', 'updates'];
    for (const path of pages) {
      const main = words(page(join(root, path)).querySelector('main'));
      expect(main, path).not.toMatch(own);
      expect(main, path).toMatch(/photos/);
      expect(words(page(join(PUBLIC, path)).querySelector('main')), path).not.toMatch(/Create and schedule|(Kanosena|it) writes the posts/);
    }
  });

  it('says that AI writes them, who gets the photos and which channels they can go to', () => {
    const answers = words(home.querySelector('.faq'));
    expect(answers).toMatch(/AI does, from your photos.*We send the photos you choose to Anthropic.*It can still get things wrong/);
    expect(answers).toContain('Facebook, Instagram, X, Bluesky, Telegram and Tumblr. For Discord, WordPress and Listmonk, write the post yourself');
    expect(words(home.querySelector('.offers li'))).toContain('Turn photos into scheduled posts');
  });

  it('keeps the calendar to try, with one of each id', () => {
    expect(home.querySelector('#calendar-to-try')).toBeTruthy();
    const ids = [...home.querySelectorAll('[id]')].map(({ id }) => id);
    expect(ids).toEqual([...new Set(ids)]);
  });
});
