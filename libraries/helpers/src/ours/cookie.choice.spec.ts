// @vitest-environment jsdom
// OURS (2026-12-28): one answer about cookies for the website and the app, and
// the advert click that is kept only after a yes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLICK_MAX, clickInAddress, forgetClick, keepClick, parseChoice, readChoice, savedClick, saveChoice, siteOf,
  savedChoice, subscribeChoice, mustAsk, tellWithdrawal, toChange,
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
    expect(siteOf('www.kanosena.com')).toBe('kanosena.com');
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
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const reply = (status: number, body: object = {}) => new Response(JSON.stringify(body), { status });
  const heard = async () => reply(200, { forgotten: true });

  it('stays marked until our server has forgotten too', async () => {
    saveChoice({ adverts: 'yes' });
    keepClick('click-1');
    saveChoice({ analytics: 'no', adverts: 'no' });
    expect(readChoice()).toEqual({ analytics: 'no', adverts: 'withdrawn' });
    expect(document.cookie).not.toContain('click-1');
    saveChoice({ adverts: 'no' });
    expect(readChoice().adverts).toBe('withdrawn');
    tellWithdrawal(heard);
    await settle();
    expect(readChoice()).toEqual({ analytics: 'no', adverts: 'no' });
  });

  it('is told again, less and less often, until our server answers', async () => {
    saveChoice({ adverts: 'no' });
    const send = vi.fn(heard).mockRejectedValueOnce(new TypeError('offline'));
    for (const status of [503, 403, 500, 502, 503, 503, 503]) send.mockResolvedValueOnce(reply(status));
    tellWithdrawal(send);
    await settle();
    // never more than 5 minutes apart
    for (const [times, seconds] of [5, 10, 20, 40, 80, 160, 300, 300].entries()) {
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(send).toHaveBeenCalledTimes(times + 1);
      expect(readChoice().adverts).toBe('withdrawn');
      await vi.advanceTimersByTimeAsync(1);
      expect(send).toHaveBeenCalledTimes(times + 2);
    }
    expect(readChoice().adverts).toBe('no');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for the owner to sign in when our server can’t tell whose it is', async () => {
    for (const answer of [reply(401), reply(200, { forgotten: false })]) {
      saveChoice({ analytics: 'no', adverts: 'no' });
      const send = vi.fn().mockResolvedValue(answer);
      tellWithdrawal(send);
      await settle();
      expect(document.cookie).toBe('ours_cookie_choice=1.nu');
      expect(vi.getTimerCount()).toBe(0);
    }
    saveChoice({ analytics: 'yes' });
    expect(readChoice()).toEqual({ analytics: 'yes', adverts: 'unmatched' });
    tellWithdrawal(heard);
    await settle();
    expect(readChoice().adverts).toBe('no');
  });

  it('is no longer told once stopped, or after a new yes in another tab', async () => {
    saveChoice({ adverts: 'no' });
    const send = vi.fn().mockResolvedValue(reply(503));
    const inFlight = tellWithdrawal(send);
    inFlight();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    tellWithdrawal(send);
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    // no event reaches this page from another tab
    document.cookie = 'ours_cookie_choice=1.-y; Path=/';
    const follow = vi.fn();
    const stop = subscribeChoice(follow);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(follow).toHaveBeenCalledTimes(1);
    stop();
  });

  it('doesn’t replace a new yes given while it was on its way', async () => {
    saveChoice({ adverts: 'no' });
    tellWithdrawal(heard);
    saveChoice({ adverts: 'yes' });
    await settle();
    expect(readChoice().adverts).toBe('yes');
  });

  it('is told again when our server takes the request but never answers', async () => {
    saveChoice({ adverts: 'no' });
    const send = vi.fn(heard).mockReturnValueOnce(new Promise(() => {}));
    tellWithdrawal(send);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(send).toHaveBeenCalledTimes(1);
    expect(readChoice().adverts).toBe('withdrawn');
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(readChoice().adverts).toBe('no');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is heard only for the owner who gave it, when another says no in the same browser', async () => {
    let answerFirst!: (response: Response) => void;
    const first = () => new Promise<Response>((resolve) => (answerFirst = resolve));
    saveChoice({ adverts: 'no' });
    const signOut = tellWithdrawal(first);
    signOut();
    saveChoice({ adverts: 'no' });
    const second = vi.fn(heard).mockRejectedValueOnce(new TypeError('offline'));
    tellWithdrawal(second);
    await settle();
    answerFirst(reply(200, { forgotten: true }));
    await settle();
    expect(readChoice().adverts).toBe('withdrawn');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(second).toHaveBeenCalledTimes(2);
    expect(readChoice().adverts).toBe('no');
  });

  it('is asked about again when they said no once more before the answer', async () => {
    let answerFirst!: (response: Response) => void;
    saveChoice({ adverts: 'no' });
    const send = vi.fn(heard).mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    tellWithdrawal(send);
    saveChoice({ adverts: 'no' });
    send.mockResolvedValueOnce(reply(503));
    answerFirst(reply(200, { forgotten: true }));
    await settle();
    expect(send).toHaveBeenCalledTimes(2);
    expect(readChoice().adverts).toBe('withdrawn');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(readChoice().adverts).toBe('no');
  });

  it('is told even without a yes here: they may have said it in another browser', () => {
    saveChoice({ adverts: 'no' });
    expect(readChoice().adverts).toBe('withdrawn');
  });
});

it('is kept for the open page, and never as a yes, when the browser blocks cookies', () => {
  const blocked = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
  const asked = () => mustAsk(readChoice(), { analytics: true, adverts: true });
  expect(asked()).toBe(true);
  saveChoice({ analytics: 'yes', adverts: 'yes' });
  expect(asked()).toBe(false);
  expect(readChoice()).toEqual({ analytics: 'no', adverts: 'no' });
  keepClick('click-1');
  expect(savedClick()).toBe('');
  saveChoice({ analytics: 'no', adverts: 'no' });
  expect(readChoice()).toEqual({ analytics: 'no', adverts: 'withdrawn' });
  blocked.mockRestore();
  // once it takes them again, the cookie counts
  saveChoice({ analytics: 'yes', adverts: 'yes' });
  expect(document.cookie).toBe(`ours_cookie_choice=${savedChoice()}`);
  expect(readChoice()).toEqual({ analytics: 'yes', adverts: 'yes' });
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

it('asks until everything that is on has an answer', () => {
  const both = { analytics: true, adverts: true };
  expect(mustAsk({ analytics: null, adverts: null }, both)).toBe(true);
  expect(mustAsk({ analytics: 'no', adverts: null }, both)).toBe(true);
  expect(mustAsk({ analytics: 'no', adverts: null }, { analytics: true, adverts: false })).toBe(false);
  expect(mustAsk({ analytics: 'yes', adverts: 'withdrawn' }, both)).toBe(false);
  expect(mustAsk({ analytics: null, adverts: null }, { analytics: false, adverts: false })).toBe(false);
});
