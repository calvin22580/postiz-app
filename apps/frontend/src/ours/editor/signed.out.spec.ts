// @vitest-environment jsdom
// OURS (2026-12-21): a 401 while the editor holds text asks before sign-in.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { stayWithUnsavedText, unsavedText } from './signed.out';

const channel = (name: string) => ({ name } as any);
const value = (content: string) => ({ id: content, content, delay: 0, media: [] });

afterEach(() => {
  useLaunchStore.getState().reset();
});

describe('unsavedText', () => {
  it('turns the editor HTML into plain text, with replies and channel versions', () => {
    expect(unsavedText({
      global: [{ content: '<p>Fresh bread &amp; cakes</p><p>Open 9 till 5</p>' }, { content: '<p></p>' }, { content: '<p>A reply</p>' }],
      internal: [
        { integration: channel('Bakery on X'), integrationValue: [{ content: '<p>Short <strong>version</strong></p>' }] },
        { integration: channel('Empty'), integrationValue: [{ content: '<p></p>' }] },
      ],
    })).toBe('Fresh bread & cakes\nOpen 9 till 5\n\nA reply\n\nBakery on X:\nShort version');
  });

  it('is empty for the blank first value and a closed editor', () => {
    expect(unsavedText({ global: [{ content: '' }, { content: '<p> </p>' }], internal: [] })).toBe('');
    expect(unsavedText(useLaunchStore.getState())).toBe('');
  });
});

describe('stayWithUnsavedText', () => {
  it('leaves upstream behaviour alone when the editor holds no text', async () => {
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
