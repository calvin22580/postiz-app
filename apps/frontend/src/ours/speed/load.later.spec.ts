// @vitest-environment jsdom
// OURS: parts of the app that are downloaded when they are needed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';

vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

import { ASKED, DidNotLoad, part, siteAnswers, whenQuiet, windowPart } from '@gitroom/frontend/ours/speed/load.later';
import { tryAgain } from '@gitroom/frontend/ours/speed/try.again';
import { isHiddenPath } from '../../../../../ours/deploy/cloudflare/src/hidden.paths';

const lost = () => Promise.reject(new Error('Failed to load chunk'));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('tryAgain', () => {
  it('fetches once when that works', async () => {
    const load = vi.fn(async () => 'code');
    await expect(tryAgain(load)).resolves.toBe('code');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('carries on after a connection that drops for a moment', async () => {
    const load = vi.fn(async () => 'code').mockImplementationOnce(lost).mockImplementationOnce(lost);
    const got = tryAgain(load);
    await vi.runAllTimersAsync();
    await expect(got).resolves.toBe('code');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('gives up after the third try', async () => {
    const load = vi.fn(lost);
    const got = expect(tryAgain(load)).rejects.toThrow('Failed to load chunk');
    await vi.runAllTimersAsync();
    await got;
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe('part', () => {
  it('is the named component', async () => {
    const Editor = () => null;
    await expect(part(async () => ({ Editor, Other: 1 }), 'Editor')).resolves.toBe(Editor);
  });

  it('is a message with a way out when it never arrives', async () => {
    vi.stubGlobal('fetch', vi.fn(lost));
    const got = part(lost as () => Promise<{ Editor: () => null }>, 'Editor');
    await vi.runAllTimersAsync();
    expect(await got).toBe(DidNotLoad);
    await act(async () => void render(h(DidNotLoad)));
    expect(screen.getByRole('alert').textContent).toContain('didn’t load');
    expect(screen.getByRole('button').textContent).toBe('Refresh the page');
  });
});

describe('windowPart', () => {
  it('tries again each time it is opened, until it arrives', async () => {
    const real = async () => ({ Editor: ({ words }: { words: string }) => h('p', null, words) });
    const load = vi.fn(real);
    [1, 2, 3].forEach(() => load.mockImplementationOnce(lost));
    const Editor = windowPart(load, 'Editor', ({ words }) => h('p', null, `no window for ${words}`));
    const open = () => render(h(Editor, { words: 'Friday' }));

    open();
    await act(async () => void (await vi.runAllTimersAsync()));
    expect(screen.getByText('no window for Friday')).toBeTruthy();
    cleanup();

    open();
    await act(async () => void (await vi.runAllTimersAsync()));
    expect(screen.getByText('Friday')).toBeTruthy();
    cleanup();

    open(); // there at once from now on
    expect(screen.getByText('Friday')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(4);
  });
});

describe('siteAnswers', () => {
  it('asks for something the Worker answers without the app', () => {
    expect(isHiddenPath(new Request(`https://app.example.com${ASKED}`, { method: 'HEAD' }))).toBe(true);
  });

  it('takes no answer in five seconds for no connection', async () => {
    vi.useRealTimers();
    const limit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => signal!.throwIfAborted()));
    await expect(siteAnswers()).resolves.toBe(false);
    expect(limit).toHaveBeenCalledWith(5000);
    limit.mockRestore();
  });
});

describe('DidNotLoad', () => {
  it('says it is our side when our site answers, even with an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 502 })));
    await act(async () => void render(h(DidNotLoad)));
    expect(screen.getByRole('alert').textContent).toContain('a problem on our side');
    expect(screen.getByRole('alert').textContent).not.toContain('connection');
  });

  it('asks to check the connection when nothing answers', async () => {
    vi.stubGlobal('fetch', vi.fn(lost));
    await act(async () => void render(h(DidNotLoad)));
    expect(screen.getByRole('alert').textContent).toContain('Check your connection');
    expect(screen.getByRole('alert').textContent).not.toContain('our side');
  });

  it('says nothing about the cause until it knows', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    await act(async () => void render(h(DidNotLoad)));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('whenQuiet', () => {
  it('waits until after the page, and a failure is silent', async () => {
    const load = vi.fn(lost);
    whenQuiet(load);
    await vi.advanceTimersByTimeAsync(2000);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(12000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('fetches nothing for someone saving data', async () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    const load = vi.fn(async () => undefined);
    whenQuiet(load);
    await vi.runAllTimersAsync();
    expect(load).not.toHaveBeenCalled();
  });
});
