// @vitest-environment jsdom
// OURS (2026-12-21): a 401 while the editor holds text asks before sign-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { decisionModalEmitter } from '@gitroom/frontend/components/layout/new-modal';
import { MantineWrapper } from '@gitroom/react/helpers/mantine.wrapper';
import { afterSignedOut, unsavedText } from './signed.out';

const channel = (id: string, name = id) => ({ id, name } as any);
const selected = (...ids: string[]) => ids.map((id) => ({ integration: channel(id) }));
const value = (content: string) => ({ id: content, content, delay: 0, media: [] });
// MantineWrapper's DecisionEverywhere: a modal manager is mounted.
const host = () => undefined;

beforeEach(() => {
  decisionModalEmitter.on('open', host);
});
let location: { href: string; pathname: string };
beforeEach(() => {
  location = { href: 'https://app.test/launches?week=51', pathname: '/launches' };
  vi.stubGlobal('location', location);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  decisionModalEmitter.removeListener('open', host);
  useLaunchStore.getState().reset();
});

const unauthorised = new Response(null, { status: 401 });
const signInUrl = '/auth/login?returnUrl=' + encodeURIComponent('https://app.test/launches?week=51');

describe('unsavedText', () => {
  it('turns the editor HTML into plain text, with replies and channel versions', () => {
    expect(unsavedText({
      global: [{ content: '<p>Fresh bread &amp; cakes</p><p>Open 9 till 5</p>' }, { content: '<p></p>' }, { content: '<p>A reply</p>' }],
      internal: [
        { integration: channel('x', 'Bakery on X'), integrationValue: [{ content: '<p>Short <strong>version</strong></p>' }] },
        { integration: channel('empty', 'Empty'), integrationValue: [{ content: '<p></p>' }] },
      ],
      selectedIntegrations: selected('x', 'empty', 'shared'),
    })).toBe('Fresh bread & cakes\nOpen 9 till 5\n\nA reply\n\nBakery on X:\nShort version');
  });

  it('keeps headings on lines of their own', () => {
    const text = (content: string) => unsavedText({ global: [{ content }], internal: [], selectedIntegrations: [] });
    expect(text('<h1>Opening hours</h1><h2>Monday</h2><p>9 till 5</p>')).toBe('Opening hours\nMonday\n9 till 5');
    expect(text('<p>Fresh bread</p><h3>Cakes</h3>')).toBe('Fresh bread\nCakes');
    expect(text('<ul><li><p>Rolls</p></li></ul><h2 class="x">Prices</h2>')).toBe('Rolls\nPrices');
    expect(text('<h1>Only a heading</h1>')).toBe('Only a heading');
  });

  it('shows only what the editor would save', () => {
    const global = [{ content: '<p>Old shared draft</p>' }];
    const internal = [
      { integration: channel('x', 'Bakery on X'), integrationValue: [{ content: '<p>For X</p>' }] },
      { integration: channel('gone', 'Deselected page'), integrationValue: [{ content: '<p>Dropped</p>' }] },
    ];
    // Every selected channel has its own version: the shared text isn't saved.
    expect(unsavedText({ global, internal, selectedIntegrations: selected('x') })).toBe('Bakery on X:\nFor X');
    // A selected channel without its own version uses the shared text.
    expect(unsavedText({ global, internal, selectedIntegrations: selected('x', 'shared') }))
      .toBe('Old shared draft\n\nBakery on X:\nFor X');
    // Before any channel is chosen, the shared text is all there is.
    expect(unsavedText({ global, internal, selectedIntegrations: [] })).toBe('Old shared draft');
  });

  it('is empty for the blank first value and a closed editor', () => {
    expect(unsavedText({ global: [{ content: '' }, { content: '<p> </p>' }], internal: [], selectedIntegrations: [] })).toBe('');
    expect(unsavedText(useLaunchStore.getState())).toBe('');
  });
});

describe('afterSignedOut', () => {
  it('leaves upstream behaviour alone when the editor holds no text', async () => {
    const open = vi.fn();
    expect(await afterSignedOut(unauthorised, open)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves a deliberate sign-out alone (200 with the logout header)', async () => {
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn();
    expect(await afterSignedOut({ status: 200 } as Response, open)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the redirect where no modal manager is mounted', async () => {
    decisionModalEmitter.removeListener('open', host);
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn();
    expect(await afterSignedOut(unauthorised, open)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the redirect in the browser extension’s editor, which has a modal manager', async () => {
    location.pathname = '/modal/dark/x';
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn();
    expect(await afterSignedOut(unauthorised, open)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('knows a modal manager is gone once it unmounts', async () => {
    decisionModalEmitter.removeListener('open', host);
    const before = decisionModalEmitter.listenerCount('open');
    const { unmount } = render(createElement(MantineWrapper, null, 'Page'));
    expect(decisionModalEmitter.listenerCount('open')).toBe(before + 1);
    unmount();
    expect(decisionModalEmitter.listenerCount('open')).toBe(before);
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn();
    expect(await afterSignedOut(unauthorised, open)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('asks once for requests that fail together; Sign in again goes to the sign-in page', async () => {
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    let answer: (signIn: boolean) => void = () => undefined;
    const open = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const first = afterSignedOut(unauthorised, open);
    const second = afterSignedOut(unauthorised, open);
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][0]).toMatchObject({
      title: 'You’ve been signed out', approveLabel: 'Sign in again', cancelLabel: 'Stay on this page',
    });
    expect((open.mock.calls[0][0] as any).description.props.text).toBe('Half-written post');
    answer(true);
    // Both requests wait while the browser goes to sign-in, back to this page after.
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(location.href).toBe(signInUrl);
  });

  it('stays on the page when the owner asks, and asks again on a later 401', async () => {
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn(() => Promise.resolve(false));
    expect(await afterSignedOut(unauthorised, open)).toBe(true);
    expect(await afterSignedOut(unauthorised, open)).toBe(true);
    expect(open).toHaveBeenCalledTimes(2);
    expect(location.href).toBe('https://app.test/launches?week=51');
  });

  it('never stores the text', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Private draft</p>')]);
    await afterSignedOut(unauthorised, () => Promise.resolve(true));
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  // The first answer clears the session, so later ones don't say why.
  it.each(['', '<p>Half-written post</p>'])('tells someone in no business so, once any text is copied (%s)', async (text) => {
    vi.resetModules();
    const fresh = await import('./signed.out');
    const { useLaunchStore: editor } = await import('@gitroom/frontend/components/new-launch/store');
    const { decisionModalEmitter: modals } = await import('@gitroom/frontend/components/layout/new-modal');
    modals.on('open', host);
    if (text) editor.getState().addGlobalValue(0, [value(text)]);
    const open = vi.fn(() => Promise.resolve(false));
    expect(await fresh.afterSignedOut(Response.json({ noBusiness: true }, { status: 401 }), open)).toBe(!!text);
    expect(open).toHaveBeenCalledTimes(text ? 1 : 0);
    editor.getState().reset();
    expect(await fresh.afterSignedOut(unauthorised, open)).toBe(false);
    expect(location.href).toBe('/no-business.html');
  });

  it('waits for an earlier answer that may say so', async () => {
    vi.resetModules();
    const fresh = await import('./signed.out');
    let tell!: () => void;
    const slow = new Response(
      new ReadableStream({
        start: (body) => {
          tell = () => {
            body.enqueue(new TextEncoder().encode('{"noBusiness":true}'));
            body.close();
          };
        },
      }),
      { status: 401 }
    );
    const open = vi.fn(() => Promise.resolve(false));
    const answers = [fresh.afterSignedOut(slow, open), fresh.afterSignedOut(unauthorised, open)];
    await new Promise((resolve) => setTimeout(resolve));
    tell();
    expect(await Promise.all(answers)).toEqual([false, false]);
    expect(location.href).toBe('/no-business.html');
  });
});
