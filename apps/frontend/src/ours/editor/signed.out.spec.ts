// @vitest-environment jsdom
// OURS (2026-12-21): a 401 while the editor holds text asks before sign-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { decisionModalEmitter } from '@gitroom/frontend/components/layout/new-modal';
import { stayWithUnsavedText, unsavedText } from './signed.out';

const channel = (id: string, name = id) => ({ id, name } as any);
const selected = (...ids: string[]) => ids.map((id) => ({ integration: channel(id) }));
const value = (content: string) => ({ id: content, content, delay: 0, media: [] });
// MantineWrapper's DecisionEverywhere: a modal manager is mounted.
const host = () => undefined;

beforeEach(() => {
  decisionModalEmitter.on('open', host);
});
afterEach(() => {
  decisionModalEmitter.removeListener('open', host);
  useLaunchStore.getState().reset();
});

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

describe('stayWithUnsavedText', () => {
  it('leaves upstream behaviour alone when the editor holds no text', async () => {
    const open = vi.fn();
    expect(await stayWithUnsavedText(open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the redirect where no modal manager is mounted (the browser extension)', async () => {
    decisionModalEmitter.removeListener('open', host);
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    const open = vi.fn();
    expect(await stayWithUnsavedText(open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('asks once for requests that fail together, then follows the owner’s choice', async () => {
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Half-written post</p>')]);
    let answer: (signIn: boolean) => void = () => undefined;
    const open = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve; }));
    const first = stayWithUnsavedText(open);
    const second = stayWithUnsavedText(open);
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0][0]).toMatchObject({
      title: 'You’ve been signed out', approveLabel: 'Sign in again', cancelLabel: 'Stay on this page',
    });
    expect((open.mock.calls[0][0] as any).description.props.text).toBe('Half-written post');
    answer(true);
    expect(await first).toBe(false);
    expect(await second).toBe(false);

    // Staying (or closing the dialog) keeps the page; a later 401 asks again.
    open.mockImplementationOnce(() => Promise.resolve(false));
    expect(await stayWithUnsavedText(open)).toBe(true);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('never stores the text', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    useLaunchStore.getState().addGlobalValue(0, [value('<p>Private draft</p>')]);
    await stayWithUnsavedText(() => Promise.resolve(true));
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
