// @vitest-environment jsdom
// OURS (2026-12-28): one answer about cookies for the website and the app, and
// the advert click that is kept only after a yes.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLICK_MAX, clickInAddress, forgetClick, keepClick, parseChoice, readChoice, savedClick, saveChoice, siteOf,
  subscribeChoice, toAsk, toChange, withdrawalTold,
} from './cookie.choice';

beforeEach(() => {
  for (const cookie of document.cookie.split('; ')) document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; Path=/`;
});

describe('the answer', () => {
  it('is unset until given, and asked again when what we ask changes', () => {
    expect(readChoice()).toEqual({ analytics: null, adverts: null });
    saveChoice({ analytics: 'yes' });
    expect(readChoice()).toEqual({ analytics: 'yes', adverts: null });
    saveChoice({ adverts: 'no' });
    expect(readChoice()).toEqual({ analytics: 'yes', adverts: 'withdrawn' });
    for (const other of ['', '0.yy', '1.y', '1.yyy', '1.zz', 'yes']) {
      expect(parseChoice(other)).toEqual({ analytics: null, adverts: null });
    }
  });

  it('is shared by our two sites only, and lasts six months', () => {
    expect(siteOf('app.kanosena.com')).toBe('kanosena.com');
    expect(siteOf('kanosena.com')).toBe('kanosena.com');
    expect(siteOf('localhost')).toBe('localhost');
    const written = vi.spyOn(document, 'cookie', 'set');
    vi.stubGlobal('location', { hostname: 'app.kanosena.com', protocol: 'https:' });
    saveChoice({ analytics: 'no' });
    expect(written.mock.calls).toEqual([
      ['ours_cookie_choice=1.n-; Max-Age=15724800; Path=/; SameSite=Lax; Domain=kanosena.com; Secure'],
    ]);
    vi.unstubAllGlobals();
    written.mockRestore();
  });

  it('tells this page at once, and is read again when they come back to it', () => {
    const heard = vi.fn();
    const stop = subscribeChoice(heard);
    saveChoice({ analytics: 'yes' });
    window.dispatchEvent(new Event('focus'));
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    saveChoice({ analytics: 'no' });
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe('a no to adverts', () => {
  it('stays marked until our server has forgotten too', () => {
    saveChoice({ adverts: 'yes' });
    keepClick('click-1');
    saveChoice({ analytics: 'no', adverts: 'no' });
    expect(readChoice()).toEqual({ analytics: 'no', adverts: 'withdrawn' });
    expect(document.cookie).not.toContain('click-1');
    saveChoice({ adverts: 'no' });
    expect(readChoice().adverts).toBe('withdrawn');
    withdrawalTold();
    expect(readChoice()).toEqual({ analytics: 'no', adverts: 'no' });
  });

  it('is no longer told after a new yes', () => {
    saveChoice({ adverts: 'yes' });
    saveChoice({ adverts: 'no' });
    saveChoice({ adverts: 'yes' });
    withdrawalTold();
    expect(readChoice().adverts).toBe('yes');
  });

  it('is told even without a yes here: they may have said it in another browser', () => {
    saveChoice({ adverts: 'no' });
    expect(readChoice().adverts).toBe('withdrawn');
  });
});

describe('the advert click', () => {
  it('is taken from the address exactly as it came, or not at all', () => {
    expect(clickInAddress('?from=ad-chatgpt-a&oppref=a%2Bb.c_1')).toBe('a+b.c_1');
    expect(clickInAddress(`?oppref=${'x'.repeat(CLICK_MAX)}`)).toHaveLength(CLICK_MAX);
    for (const none of ['', '?oppref=', '?oppref=%20', '?oppref=a&oppref=b', `?oppref=${'x'.repeat(CLICK_MAX + 1)}`]) {
      expect(clickInAddress(none)).toBe('');
    }
  });

  it('is kept only after a yes to adverts, and the newest counts', () => {
    keepClick('a+b');
    saveChoice({ analytics: 'yes', adverts: 'no' });
    keepClick('a+b');
    expect(savedClick()).toBe('');
    expect(document.cookie).not.toContain('ours_ad_click');
    saveChoice({ adverts: 'yes' });
    keepClick('a+b');
    keepClick('');
    expect(savedClick()).toBe('a+b');
    keepClick('c;d');
    expect(savedClick()).toBe('c;d');
    forgetClick();
    expect(savedClick()).toBe('');
  });
});

it('lets them change everything that is on, and nothing else', () => {
  expect(toChange({ analytics: true, adverts: true })).toEqual(['analytics', 'adverts']);
  expect(toChange({ analytics: false, adverts: true })).toEqual(['adverts']);
});

it('asks only about what is on, and about adverts only someone who came from one', () => {
  const none = { analytics: null, adverts: null };
  expect(toAsk(none, { analytics: true, adverts: true }, 'click')).toEqual(['analytics', 'adverts']);
  expect(toAsk(none, { analytics: true, adverts: true }, '')).toEqual(['analytics']);
  expect(toAsk(none, { analytics: false, adverts: false }, 'click')).toEqual([]);
  expect(toAsk({ analytics: 'no', adverts: null }, { analytics: true, adverts: true }, 'click')).toEqual(['adverts']);
  expect(toAsk({ analytics: 'yes', adverts: 'withdrawn' }, { analytics: true, adverts: true }, 'click')).toEqual([]);
});
