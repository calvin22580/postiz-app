// @vitest-environment jsdom
// OURS: "Copy text" on a waiting post (12/12/2026). Approving onto real
// channels is off, so the owner copies a draft's words into the calendar. The
// copy touches only the clipboard and never reports a copy of other words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Caption } from '@gitroom/frontend/ours/captions/captions.hooks';

const serverFetch = vi.hoisted(() => vi.fn());
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => serverFetch }));
// the card's translated words, in English (QA R12-004)
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
// the graphic loads its own preview from the server; it isn't part of this
vi.mock('@gitroom/frontend/ours/graphics/caption.graphic', () => ({
  CaptionGraphic: () => createElement('div', { 'data-testid': 'graphic' }),
}));
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
      h('a', { href, ...rest, 'data-prefetch': String(prefetch) }, children),
  };
});

import { CaptionCard } from '@gitroom/frontend/ours/captions/caption.card';

// what the owner sees, line breaks and emoji included
const TEXT = 'Fresh sourdough this Saturday 🥖\n\nOpen 8am to 2pm.\nSee you there! 👋🏽';
const NEW_TEXT = 'A new version 🍞\nwith different words.';

const caption = (over: Partial<Caption> = {}): Caption => ({
  id: 'caption-1',
  version: '2026-12-12T09:00:00.000Z',
  platform: 'facebook',
  scheduledFor: '2026-12-14T08:30:00.000Z',
  theme: 'Weekend bakes',
  text: TEXT,
  facts: [],
  status: 'PENDING_APPROVAL',
  channelId: null,
  postId: null,
  calendar: null,
  approvedAt: null,
  editedAt: null,
  rejectedAt: null,
  rejectReason: null,
  rewritesLeft: 2,
  previousText: null,
  maxLength: 63206,
  notInProfile: [],
  graphic: { choice: 'auto', layout: null, size: null, path: null, profileVersion: null, brandVersion: null },
  ...over,
});

const SANDBOX = { channelId: 'sandbox-1', channelName: 'Sandbox · Bakery', real: false };
const OWN = { channelId: 'facebook-1', channelName: 'Bakery Facebook Page', real: true };

type Props = ComponentProps<typeof CaptionCard>;
const props = (over: Partial<Props> = {}): Props => ({
  caption: caption(),
  week: { demo: false, demoRewrites: false },
  destination: SANDBOX,
  canConnect: false,
  brandVersion: 'default',
  onChanged: vi.fn(),
  latestCopy: { current: null },
  ...over,
});
const card = (p: Props) => createElement(CaptionCard, p);
const manual: Partial<Props> = { manualOnly: true, destination: null };

const setClipboard = (clipboard: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });

const status = () => screen.getByTestId('caption-copy-status');

// a clipboard write the test finishes when it chooses
const pendingWrite = () => {
  let finish = () => {};
  const writeText = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  return { writeText, finish: () => finish() };
};

const network = vi.fn();

beforeEach(() => {
  serverFetch.mockReset();
  network.mockReset();
  vi.stubGlobal('fetch', network);
});

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
  setClipboard(undefined);
});

describe('Copy text', () => {
  it('puts one manual action and its live result in the header, with no automatic copy', async () => {
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    render(card(props({ ...manual, caption: caption({ editedAt: '2026-12-15T09:00:00Z' }) })));
    const copy = screen.getByRole('button', { name: 'Copy text' });
    const result = screen.getByRole('status');
    expect(copy.nextElementSibling).toBe(result);
    expect(result.textContent).toBe('');
    const slot = result.className;
    expect(result.classList.contains('sr-only')).toBe(false);
    expect(result.compareDocumentPosition(screen.getByTestId('caption-text')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('caption-status').textContent).toBe('Saved draft');
    expect(screen.getByTestId('caption-written-by-ai').textContent).toContain('Written by AI');
    expect(screen.getByTestId('caption-edited').textContent).toContain('Edited by you');
    expect(writeText).not.toHaveBeenCalled();
    copy.focus();
    await act(async () => fireEvent.click(copy));
    expect(document.activeElement).toBe(copy);
    expect(screen.getByRole('button', { name: 'Copy text' })).toBe(copy);
    expect(screen.getByTestId('caption-status').textContent).toBe('Saved draft');
    expect(screen.getByRole('status')).toBe(result);
    expect(result.className).toBe(slot);
    expect(screen.getAllByText('Copied.')).toEqual([result]);
    expect(result.textContent).toBe('Copied.');
    expect(writeText.mock.calls).toEqual([[TEXT]]);
    expect(serverFetch).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('keeps one live result and the selected draft on refusal, then reuses the original slot', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValueOnce(new Error('Denied')).mockResolvedValue(undefined) });
    render(card(props(manual)));
    const copy = screen.getByRole('button', { name: 'Copy text' });
    const result = screen.getByRole('status');
    const slot = result.className;
    await act(async () => fireEvent.click(copy));
    expect(screen.getByRole('status')).toBe(result);
    expect(result.textContent).toContain('copy them yourself');
    expect(window.getSelection()?.toString()).toBe(TEXT);
    await act(async () => fireEvent.click(copy));
    expect(screen.getByRole('status')).toBe(result);
    expect(result.className).toBe(slot);
    expect(result.textContent).toBe('Copied.');
  });

  it('keeps a manual check before copying and selects only the current words on refusal', async () => {
    setClipboard(undefined);
    render(card(props({ ...manual, caption: caption({ previousText: NEW_TEXT, notInProfile: ['20% off'] }) })));
    const copy = screen.getByRole('button', { name: 'Copy text' });
    const check = screen.getByTestId('caption-check-note');
    expect(check.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(copy.compareDocumentPosition(screen.getByTestId('graphic')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => fireEvent.click(copy));
    expect(window.getSelection()?.toString()).toBe(TEXT);
    expect(copy.nextElementSibling).toBe(screen.getByRole('status'));
    expect(status().textContent).toContain('copy them yourself');
    expect(status().textContent).not.toMatch(/above|below|calendar|Copied/);
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it('copies the saved words exactly as shown and touches nothing else', async () => {
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    const p = props();
    const before = window.location.href;
    render(card(p));
    expect(status().textContent).toBe('');

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(screen.getByTestId('caption-text').textContent).toBe(TEXT);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(TEXT);
    // no server, no saving, approving or scheduling, no page change
    expect(serverFetch).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(p.onChanged).not.toHaveBeenCalled();
    expect(window.location.href).toBe(before);
    expect(screen.getByTestId('caption-card').getAttribute('data-status')).toBe('PENDING_APPROVAL');
  });

  it('says where to schedule it when approving only goes to a Sandbox channel', async () => {
    setClipboard({ writeText: vi.fn(async () => {}) });
    render(card(props()));

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(status().getAttribute('role')).toBe('status');
    expect(within(status()).getByRole('link').getAttribute('data-prefetch')).toBe('false');
    expect(status().getAttribute('data-outcome')).toBe('copied');
    expect(status().textContent).toBe(
      'Copied. To share it, paste it into a new post in your calendar, then choose an account and a time.'
    );
    expect(within(status()).getByRole('link', { name: 'your calendar' }).getAttribute('href')).toBe('/launches');
  });

  it('says where to schedule it when there is no channel to approve onto', async () => {
    setClipboard({ writeText: vi.fn(async () => {}) });
    render(card(props({ destination: null })));
    expect(screen.queryByTestId('caption-approve')).toBeNull();

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(within(status()).getByRole('link', { name: 'your calendar' }).getAttribute('href')).toBe('/launches');
  });

  it('just confirms the copy when approving schedules it on the owner’s own account', async () => {
    setClipboard({ writeText: vi.fn(async () => {}) });
    render(card(props({ destination: OWN })));

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(status().textContent).toBe('Copied.');
    expect(within(status()).queryByRole('link')).toBeNull();
  });

  it('selects the words and explains copying them by hand when the browser refuses', async () => {
    const writeText = vi.fn(async () => {
      throw new DOMException('Write permission denied.', 'NotAllowedError');
    });
    setClipboard({ writeText });
    render(card(props()));

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(writeText).toHaveBeenCalledWith(TEXT);
    expect(status().getAttribute('data-outcome')).toBe('manual');
    expect(status().textContent).toBe(
      'Your browser didn’t let us copy it. Select the words above and copy them yourself, then paste them into a new post in your calendar.'
    );
    expect(status().textContent).not.toContain('Copied');
    const selection = window.getSelection()!;
    expect(selection.rangeCount).toBe(1);
    expect(selection.getRangeAt(0).toString()).toBe(TEXT);
    expect(serverFetch).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('explains copying by hand when there is no clipboard at all', async () => {
    setClipboard(undefined);
    render(card(props({ destination: OWN })));

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    expect(status().textContent).toBe('Your browser didn’t let us copy it. Select the words above and copy them yourself.');
    expect(window.getSelection()!.getRangeAt(0).toString()).toBe(TEXT);
  });

  it('drops the confirmation once the post has new words', async () => {
    setClipboard({ writeText: vi.fn(async () => {}) });
    const p = props();
    const { rerender } = render(card(p));
    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));
    expect(status().textContent).toContain('Copied.');

    rerender(card({ ...p, caption: caption({ text: NEW_TEXT, previousText: TEXT }) }));

    expect(screen.getByTestId('caption-text').textContent).toBe(NEW_TEXT);
    expect(status().textContent).toBe('');
  });

  it('never confirms a copy that finishes after the words changed', async () => {
    const clipboard = pendingWrite();
    setClipboard({ writeText: clipboard.writeText });
    const p = props();
    const { rerender } = render(card(p));
    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    rerender(card({ ...p, caption: caption({ text: NEW_TEXT, previousText: TEXT }) }));
    await act(async () => clipboard.finish());

    expect(status().textContent).toBe('');
  });

  it('reports the latest click when an earlier one finishes last', async () => {
    let refuseFirst = () => {};
    const writeText = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((_, reject) => (refuseFirst = () => reject(new Error('denied')))))
      .mockImplementationOnce(async () => {});
    setClipboard({ writeText });
    render(card(props()));

    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));
    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));
    await act(async () => refuseFirst());

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(status().getAttribute('data-outcome')).toBe('copied');
    expect(window.getSelection()!.rangeCount).toBe(0);
  });

  it('keeps only the latest result across days, including a late refusal', async () => {
    let refuse = () => {};
    const writeText = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise<void>((_, reject) => (refuse = () => reject(new Error('refused')))))
      .mockResolvedValueOnce(undefined);
    setClipboard({ writeText });
    const p = props();
    render(card(p));
    render(card({ ...p, caption: caption({ id: 'another', text: NEW_TEXT }) }));
    const [first, second] = screen.getAllByTestId('caption-copy');
    const [a, b] = screen.getAllByTestId('caption-copy-status');
    await act(async () => fireEvent.click(first));
    expect(a.textContent).toContain('Copied.');
    await act(async () => fireEvent.click(second));
    expect(a.textContent).toBe('');
    expect(b.textContent).toContain('Copied.');
    await act(async () => fireEvent.click(first));
    expect(b.textContent).toBe('');
    await act(async () => fireEvent.click(second));
    await act(async () => refuse());
    expect(a.textContent).toBe('');
    expect(b.textContent).toContain('Copied.');
    expect(window.getSelection()!.rangeCount).toBe(0);
    expect(writeText.mock.calls.map(([text]) => text)).toEqual([TEXT, NEW_TEXT, TEXT, NEW_TEXT]);
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it.each([
    { demo: true, options: manual },
    { demo: false, options: manual },
    { demo: true, options: { destination: SANDBOX } },
    { demo: false, options: { destination: OWN } },
  ])('keeps keyboard focus through repeated panel changes with $options and templates $demo', ({ demo, options }) => {
    render(card(props({ ...options, week: { demo, demoRewrites: demo } })));
    for (const action of ['edit', 'rewrite', 'edit']) {
      const trigger = screen.getByTestId('caption-' + action);
      trigger.focus();
      fireEvent.click(trigger, { detail: 0 });
      const target = action === 'edit' ? 'edit-text' : demo ? 'rewrite-go' : 'rewrite-note';
      expect(document.activeElement).toBe(screen.getByTestId('caption-' + target));
      const cancel = screen.getByRole('button', { name: 'Cancel' });
      cancel.focus();
      fireEvent.click(cancel, { detail: 0 });
      expect(document.activeElement).toBe(screen.getByTestId('caption-copy'));
    }
    expect(serverFetch).not.toHaveBeenCalled();
  });

  it('leaves keyboard focus elsewhere when the owner moves on while saving', async () => {
    let finish = () => {};
    const onChanged = () => new Promise<void>((resolve) => (finish = resolve));
    serverFetch.mockResolvedValueOnce({ ok: true });
    render(createElement('div', null, card(props({ ...manual, onChanged })), createElement('button', null, 'Elsewhere')));
    fireEvent.click(screen.getByTestId('caption-edit'));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    const elsewhere = screen.getByText('Elsewhere');
    elsewhere.focus();
    await act(async () => finish());
    expect(screen.getByTestId('caption-copy')).toBeTruthy();
    expect(document.activeElement).toBe(elsewhere);
  });

  it.each([false, true])('waits for the saved edit before offering Copy text again (manual only %s)', async (manualOnly) => {
    let finish = () => {};
    const onChanged = () => new Promise<void>((resolve) => (finish = resolve));
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    serverFetch.mockResolvedValueOnce({ ok: true });
    const p = props({ onChanged, ...(manualOnly ? manual : {}) });
    const { rerender } = render(card(p));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: NEW_TEXT } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(screen.queryByTestId('caption-copy')).toBeNull();
    rerender(card({ ...p, caption: caption({ text: NEW_TEXT }) }));
    await act(async () => finish());
    expect(document.activeElement).toBe(screen.getByTestId('caption-copy'));
    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));
    expect(writeText).toHaveBeenCalledWith(NEW_TEXT);
    expect(serverFetch).toHaveBeenCalledTimes(1);
  });

  it('never confirms a copy that finishes after the owner started editing', async () => {
    const clipboard = pendingWrite();
    setClipboard({ writeText: clipboard.writeText });
    render(card(props()));
    await act(async () => fireEvent.click(screen.getByTestId('caption-copy')));

    fireEvent.click(screen.getByTestId('caption-edit'));
    await act(async () => clipboard.finish());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(status().textContent).toBe('');
  });

  it.each([false, true])('isn’t offered while editing or rewriting (manual only %s)', (manualOnly) => {
    setClipboard({ writeText: vi.fn(async () => {}) });
    render(card(props(manualOnly ? manual : {})));

    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: 'Words not saved yet' } });
    expect(screen.queryByTestId('caption-copy')).toBeNull();
    expect(screen.queryByTestId('caption-copy-status')).toBeNull();
    if (manualOnly) expect(screen.getByTestId('caption-status').textContent).toBe('Draft');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByTestId('caption-rewrite'));
    expect(screen.getByTestId('caption-rewrite-panel')).toBeTruthy();
    expect(screen.queryByTestId('caption-copy')).toBeNull();
    expect(screen.queryByTestId('caption-copy-status')).toBeNull();
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('disables manual copying during rejection and clears the result when the draft returns', async () => {
    let finish = () => {};
    const onChanged = () => new Promise<void>((resolve) => (finish = resolve));
    serverFetch.mockResolvedValue({ ok: true });
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    const p = props({ ...manual, onChanged });
    const { rerender } = render(card(p));
    const copy = screen.getByTestId('caption-copy') as HTMLButtonElement;
    await act(async () => fireEvent.click(copy));
    await act(async () => fireEvent.click(screen.getByTestId('caption-reject')));
    expect(copy.disabled).toBe(true);
    fireEvent.click(copy);
    rerender(card({ ...p, caption: caption({ status: 'REJECTED' }) }));
    await act(async () => finish());
    expect(screen.queryByTestId('caption-copy')).toBeNull();
    expect(screen.queryByTestId('caption-copy-status')).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId('caption-restore')));
    rerender(card(p));
    await act(async () => finish());
    expect(status().textContent).toBe('');
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it('blocks a previously opened rewrite panel when a refresh removes the allowance', () => {
    const p = props();
    const { rerender } = render(card(p));
    fireEvent.click(screen.getByTestId('caption-rewrite'));
    const go = screen.getByTestId('caption-rewrite-go') as HTMLButtonElement;
    expect(go.disabled).toBe(false);
    rerender(card({ ...p, caption: caption({ rewritesLeft: 0 }) }));
    expect(go.disabled).toBe(true);
    expect((screen.getByTestId('caption-rewrite-note') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(go);
    expect(serverFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((screen.getByTestId('caption-rewrite') as HTMLButtonElement).disabled).toBe(true);
  });

  it('is only on waiting posts', () => {
    for (const status of ['APPROVED', 'REJECTED'] as const) {
      render(card(props({ caption: caption({ status }) })));
      expect(screen.getByTestId('caption-card').getAttribute('data-status')).toBe(status);
      expect(screen.queryByTestId('caption-copy')).toBeNull();
      cleanup();
    }
  });

  it('puts copying first for the Sandbox and approval first for a real destination', () => {
    const p = props();
    const { rerender } = render(card(p));
    expect(screen.getAllByRole('button')[0]).toBe(screen.getByTestId('caption-copy'));
    rerender(card({ ...p, destination: OWN }));
    expect(screen.getAllByRole('button')[0]).toBe(screen.getByTestId('caption-approve'));
  });

  it('keeps an unconfirmed edit on screen and avoids a second write', async () => {
    const onChanged = vi.fn(async () => { throw new Error('offline'); });
    serverFetch.mockResolvedValueOnce({ ok: true });
    render(card(props({ onChanged })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: NEW_TEXT } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(screen.queryByTestId('caption-copy')).toBeNull();
    expect((screen.getByTestId('caption-edit-text') as HTMLTextAreaElement).value).toBe(NEW_TEXT);
    expect(screen.getByRole('alert').textContent).toContain('Reload this page');
    expect(serverFetch).toHaveBeenCalledTimes(1);
  });

  it('approves with the photo version the owner saw', async () => {
    serverFetch.mockResolvedValueOnce({ ok: true });
    const photo = { id: 'photo-1', edited: true, demo: false, version: 4 };
    render(card(props({ destination: OWN, caption: caption({ graphic: { ...caption().graphic, choice: 'photo', photo } }) })));
    await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
    expect(serverFetch).toHaveBeenCalledTimes(1);
    const [url, init] = serverFetch.mock.calls[0];
    expect(url).toBe('/ours/captions/caption-1/approve');
    expect(JSON.parse(init.body)).toEqual({ integrationId: 'facebook-1', version: caption().version, photoVersion: 4 });
  });

  it('keeps the Sandbox approve button and the check before approving', () => {
    render(card(props({ caption: caption({ notInProfile: ['20% off'] }) })));

    expect(screen.getByTestId('caption-approve').textContent).toBe('Approve and schedule on Sandbox · Bakery');
    expect(screen.getByTestId('caption-check-note').textContent).toContain('Check before approving');
    expect(screen.getByTestId('caption-copy').textContent).toBe('Copy text');
  });
});

// QA R12-004: edited in Calendar after approval, the card went on showing
// the approved words as "Approved and scheduled", with the calendar's date.
describe('an approved post edited in the calendar', () => {
  const EDITED = 'Kite collection cancelled. Please stay home.';
  const approved = (calendar: Partial<NonNullable<Caption['calendar']>>) =>
    caption({
      status: 'APPROVED', text: 'Last card updated. Confirm dates. Kite', postId: 'post-1', channelId: 'sandbox-1',
      calendar: { publishDate: '2026-12-31T18:30:00.000Z', state: 'QUEUE', deleted: false, sandbox: true, ...calendar },
    });

  it('shows the wording in the calendar now and says it was changed there', () => {
    render(card(props({ caption: approved({ text: EDITED, edited: true }) })));
    expect(screen.getByTestId('caption-text').textContent).toBe(EDITED);
    expect(screen.getByTestId('caption-status').textContent).toBe('Edited in your calendar');
    expect(screen.getByTestId('caption-calendar-wording').textContent).toBe(
      'This is the wording in your calendar now. It was changed there after you approved it.'
    );
    expect(screen.getByTestId('caption-approved').getAttribute('data-state')).toBe('edited');
    expect(screen.getByTestId('caption-goes-out').textContent).toMatch(/^Goes out Thu 31\/12\/2026/);
    // still labelled as a Sandbox test
    expect(screen.getByTestId('caption-approved').textContent).toContain('Sandbox channel (test only)');
  });

  it('calls the profile facts the original idea once the calendar has other words', () => {
    const facts = [{ field: 'products', value: 'Sourdough' }] as never;
    render(card(props({ caption: { ...approved({ text: EDITED, edited: true }), facts } })));
    expect(screen.getByText(/Original idea from your profile:/)).toBeTruthy();
    expect(screen.queryByText(/Based on your profile:/)).toBeNull();
  });

  it('keeps the approved words and sticker when the calendar has the same ones', () => {
    render(card(props({ caption: approved({ text: 'Last card updated. Confirm dates. Kite', edited: false }) })));
    expect(screen.getByTestId('caption-text').textContent).toBe('Last card updated. Confirm dates. Kite');
    expect(screen.getByTestId('caption-status').textContent).toBe('Approved and scheduled');
    expect(screen.queryByTestId('caption-calendar-wording')).toBeNull();
  });

  it('says what became of it when it was edited and then sent or deleted', () => {
    render(card(props({ caption: approved({ text: EDITED, edited: true, state: 'PUBLISHED' }) })));
    expect(screen.getByTestId('caption-text').textContent).toBe(EDITED);
    expect(screen.getByTestId('caption-status').textContent).toBe('Gone out');
    cleanup();
    render(card(props({ caption: approved({ text: EDITED, edited: true, deleted: true }) })));
    expect(screen.getByTestId('caption-status').textContent).toBe('Deleted in your calendar');
    expect(screen.getByTestId('caption-text').textContent).toBe('Last card updated. Confirm dates. Kite');
    expect(screen.queryByTestId('caption-calendar-wording')).toBeNull();
  });
});

// QA R11-003: the post changed after this card showed it
describe('approving a post that changed since it was shown', () => {
  const changed = () => ({
    ok: false,
    status: 409,
    clone() { return this; },
    json: async () => ({ statusCode: 409, message: 'changed', changedSinceSeen: true }),
  });

  it('still says nothing was approved when the latest version can’t be loaded', async () => {
    const onChanged = vi.fn(async () => { throw new Error('offline'); });
    serverFetch.mockResolvedValueOnce(changed());
    render(card(props({ onChanged })));
    await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
    expect(onChanged).toHaveBeenCalledTimes(1);
    const alert = screen.getByTestId('caption-error').textContent;
    expect(alert).toContain('we haven’t approved it');
    expect(alert).toContain('Reload this page to see the latest version');
    expect(alert).not.toContain('couldn’t confirm');
  });

  it('drops the notice once the post reloads as approved or rejected in another tab', async () => {
    serverFetch.mockResolvedValueOnce(changed());
    const view = render(card(props()));
    await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
    expect(screen.getByTestId('caption-error').textContent).toContain('Check it before approving');
    view.rerender(card(props({ caption: caption({ status: 'APPROVED', approvedAt: '2026-12-12T10:00:00Z', channelId: 'sandbox-1', postId: 'p-1' }) })));
    expect(screen.queryByTestId('caption-error')).toBeNull();
    expect(screen.queryByText(/Check it before approving/)).toBeNull();
    view.rerender(card(props({ caption: caption({ status: 'REJECTED', rejectedAt: '2026-12-12T10:00:00Z' }) })));
    expect(screen.queryByText(/Check it before approving/)).toBeNull();
  });

  it('doesn’t bring the notice back when the post is restored, or keep it while editing or rewriting', async () => {
    serverFetch.mockResolvedValue(changed());
    const view = render(card(props()));
    await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
    view.rerender(card(props({ caption: caption({ status: 'REJECTED', rejectedAt: '2026-12-12T10:00:00Z' }) })));
    // restored in another tab: the owner hasn't just tried to approve it
    view.rerender(card(props()));
    expect(screen.queryByText(/Check it before approving/)).toBeNull();
    for (const action of ['caption-edit', 'caption-rewrite']) {
      await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
      expect(screen.getByTestId('caption-error').textContent).toContain('Check it before approving');
      fireEvent.click(screen.getByTestId(action));
      expect(screen.queryByText(/Check it before approving/)).toBeNull();
      view.rerender(card(props({ caption: caption({ status: 'REJECTED', rejectedAt: '2026-12-12T10:00:00Z' }) })));
      view.rerender(card(props()));
    }
  });
});

// QA R13-001: two tabs edit the same post. The older editor's save must not
// silently replace the newer correction.
describe('saving an edit after the post changed elsewhere', () => {
  const OPENED = '2026-12-12T09:00:00.000Z';
  const NEWER = '2026-12-12T09:05:00.000Z';
  const CORRECTION = 'Reed Tuesday closed for repairs';
  const MINE = 'Reed Tuesday open until noon';
  const changed = () => ({
    ok: false,
    status: 409,
    clone() { return this; },
    json: async () => ({ statusCode: 409, message: 'changed', changedSinceSeen: true }),
  });
  const sent = (call: number) => JSON.parse(serverFetch.mock.calls[call][1].body);
  const textarea = () => screen.getByTestId('caption-edit-text') as HTMLTextAreaElement;

  it('sends the version the editor opened, keeps the owner’s words and shows the post as it is now', async () => {
    serverFetch.mockResolvedValueOnce(changed());
    const p = props({ caption: caption({ version: OPENED }) });
    const view = render(card(p));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    // the week reloads in the background with the other tab's correction
    view.rerender(card({ ...p, caption: caption({ version: NEWER, text: CORRECTION }) }));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));

    expect(serverFetch).toHaveBeenCalledWith('/ours/captions/caption-1/text', expect.objectContaining({ method: 'PUT' }));
    expect(sent(0)).toEqual({ text: MINE, version: OPENED });
    expect(p.onChanged).toHaveBeenCalledTimes(1);
    // still editing, with the owner's words, told plainly, and shown the current wording
    expect(textarea().value).toBe(MINE);
    expect(screen.getByTestId('caption-edit-changed').textContent).toContain('changed somewhere else');
    expect(screen.getByTestId('caption-edit-changed').textContent).toContain('haven’t saved your changes');
    expect(screen.getByTestId('caption-edit-current').textContent).toBe(CORRECTION);
    expect(screen.queryByTestId('caption-text')).toBeNull();

    // choosing to save their words now is over the version they were shown
    serverFetch.mockResolvedValueOnce({ ok: true });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(sent(1)).toEqual({ text: MINE, version: NEWER });
    expect(screen.queryByTestId('caption-edit-text')).toBeNull();
  });

  it('saves twice in a row, each time over the version the editor opened', async () => {
    serverFetch.mockResolvedValue({ ok: true });
    const p = props({ caption: caption({ version: OPENED }) });
    const view = render(card(p));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: CORRECTION } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    // the reloaded week carries the first save's version
    view.rerender(card({ ...p, caption: caption({ version: NEWER, text: CORRECTION }) }));
    fireEvent.click(screen.getByTestId('caption-edit'));
    expect(textarea().value).toBe(CORRECTION);
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));

    expect(sent(0)).toEqual({ text: CORRECTION, version: OPENED });
    expect(sent(1)).toEqual({ text: MINE, version: NEWER });
    expect(screen.queryByTestId('caption-edit-changed')).toBeNull();
    expect(screen.queryByTestId('caption-error')).toBeNull();
  });

  it('keeps the owner’s words and says to reload when the latest version can’t be loaded', async () => {
    const onChanged = vi.fn(async () => { throw new Error('offline'); });
    serverFetch.mockResolvedValueOnce(changed());
    render(card(props({ onChanged })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(textarea().value).toBe(MINE);
    const alert = screen.getByTestId('caption-error').textContent;
    expect(alert).toContain('haven’t saved your changes');
    expect(alert).toContain('reload this page');
    expect(alert).not.toContain('approved');
    // the old wording isn't offered as the current one
    expect(screen.queryByTestId('caption-edit-changed')).toBeNull();
  });

  const THIRD = 'Reed Tuesday closed all day';
  const LATEST = '2026-12-12T09:10:00.000Z';
  // what the week reload answers with: this post as it is now
  const reloaded = (post: Partial<Caption>) => ({
    week: { captions: [caption(post)] },
    nextWeekStart: '2026-12-14',
    organizationId: 'org-1',
  });

  it('keeps saving over the wording it showed after a refusal, even when a background reload brings a newer one', async () => {
    const onChanged = vi.fn(async () => reloaded({ version: NEWER, text: CORRECTION }));
    serverFetch.mockResolvedValue(changed());
    const p = props({ caption: caption({ version: OPENED }), onChanged });
    const view = render(card(p));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(screen.getByTestId('caption-edit-current').textContent).toBe(CORRECTION);

    // another tab saves a third wording, and the week reloads in the background
    view.rerender(card({ ...p, caption: caption({ version: LATEST, text: THIRD }) }));
    // the box still shows the wording the next save replaces
    expect(screen.getByTestId('caption-edit-current').textContent).toBe(CORRECTION);
    onChanged.mockResolvedValueOnce(reloaded({ version: LATEST, text: THIRD }));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    // over the version shown, so the third wording is refused, not replaced
    expect(sent(1)).toEqual({ text: MINE, version: NEWER });
    expect(screen.getByTestId('caption-edit-current').textContent).toBe(THIRD);
    expect(textarea().value).toBe(MINE);
  });

  it('drops the wording it offered when a second refusal can’t load the latest version', async () => {
    const onChanged = vi.fn(async (): Promise<unknown> => reloaded({ version: NEWER, text: CORRECTION }));
    serverFetch.mockResolvedValue(changed());
    render(card(props({ caption: caption({ version: OPENED }), onChanged })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(screen.getByTestId('caption-edit-changed')).toBeTruthy();
    onChanged.mockRejectedValueOnce(new Error('offline'));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(textarea().value).toBe(MINE);
    expect(screen.queryByTestId('caption-edit-changed')).toBeNull();
    expect(screen.getByTestId('caption-error').textContent).toContain('reload this page');
  });

  it.each([
    ['the week the reload returns', true],
    ['the week as shown once reloaded', false],
  ])('saves the owner’s words when only the post’s graphic changed meanwhile (%s)', async (_how, returnsWeek) => {
    // the layout changed in this tab or another: a new version, the same words
    const onChanged = vi.fn(async () => (returnsWeek ? reloaded({ version: NEWER }) : undefined));
    serverFetch.mockResolvedValueOnce(changed()).mockResolvedValueOnce({ ok: true });
    const p = props({ caption: caption({ version: OPENED }), onChanged });
    const view = render(card(p));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    if (!returnsWeek) view.rerender(card({ ...p, caption: caption({ version: NEWER }) }));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(sent(0)).toEqual({ text: MINE, version: OPENED });
    expect(sent(1)).toEqual({ text: MINE, version: NEWER });
    expect(screen.queryByTestId('caption-edit-text')).toBeNull();
    expect(screen.queryByTestId('caption-edit-changed')).toBeNull();
    expect(screen.queryByTestId('caption-error')).toBeNull();
  });

  it('still refuses when the words changed too, after saving once more over a graphic change', async () => {
    const onChanged = vi.fn(async () => reloaded({ version: NEWER }));
    serverFetch.mockResolvedValue(changed());
    render(card(props({ caption: caption({ version: OPENED }), onChanged })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    onChanged.mockResolvedValueOnce(reloaded({ version: NEWER })).mockResolvedValueOnce(reloaded({ version: LATEST, text: THIRD }));
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(serverFetch).toHaveBeenCalledTimes(2);
    expect(sent(1)).toEqual({ text: MINE, version: NEWER });
    expect(screen.getByTestId('caption-edit-current').textContent).toBe(THIRD);
    expect(textarea().value).toBe(MINE);
  });

  it('clears what it said about the refused save when the owner cancels', async () => {
    const onChanged = vi.fn(async () => { throw new Error('offline'); });
    serverFetch.mockResolvedValueOnce(changed());
    render(card(props({ onChanged })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(screen.getByTestId('caption-error')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('caption-edit-text')).toBeNull();
    expect(screen.queryByTestId('caption-error')).toBeNull();
  });

  it('says nothing about checking a refused approval once the reload shows the post rejected elsewhere', async () => {
    const rejectedElsewhere = { status: 'REJECTED' as const, rejectedAt: '2026-12-12T10:00:00Z' };
    // the reloaded week reaches the card before the reload's answer does
    const onChanged = vi.fn(async () => {
      view.rerender(card({ ...p, caption: caption(rejectedElsewhere) }));
      return reloaded(rejectedElsewhere);
    });
    serverFetch.mockResolvedValueOnce(changed());
    const p = props({ onChanged });
    const view = render(card(p));
    await act(async () => fireEvent.click(screen.getByTestId('caption-approve')));
    // brought back in that tab later
    view.rerender(card(p));
    expect(screen.queryByText(/Check it before approving/)).toBeNull();
  });
});

// QA R15-003: more words typed while a save is on its way were lost when the
// editor closed. The words being saved are the only ones on screen.
describe('while a change is saving', () => {
  const MINE = 'elm workshop open until dusk';
  const LATER = 'elm workshop closed for repairs until January';
  const textarea = () => screen.getByTestId('caption-edit-text') as HTMLTextAreaElement;
  const pending = () => {
    let finish: (value: unknown) => void = () => {};
    serverFetch.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    return (value: unknown) => finish(value);
  };

  it('takes no more words in the editor until the save is done, so none are lost when it closes', async () => {
    const finish = pending();
    render(card(props()));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(textarea().readOnly).toBe(true);
    fireEvent.change(textarea(), { target: { value: LATER } });
    expect(textarea().value).toBe(MINE);
    expect(JSON.parse(serverFetch.mock.calls[0][1].body).text).toBe(MINE);
    await act(async () => finish({ ok: true }));
    expect(screen.queryByTestId('caption-edit-text')).toBeNull();
  });

  it('takes the editor’s words again when a save fails', async () => {
    const finish = pending();
    render(card(props()));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    await act(async () => finish({ ok: false, status: 400, clone() { return this; }, json: async () => ({}) }));
    expect(textarea().readOnly).toBe(false);
    fireEvent.change(textarea(), { target: { value: LATER } });
    expect(textarea().value).toBe(LATER);
  });

  it('takes no more words in a rewrite note while the new version is being written', async () => {
    const finish = pending();
    render(card(props()));
    fireEvent.click(screen.getByTestId('caption-rewrite'));
    const note = () => screen.getByTestId('caption-rewrite-note') as HTMLInputElement;
    fireEvent.change(note(), { target: { value: 'shorter' } });
    await act(async () => fireEvent.click(screen.getByTestId('caption-rewrite-go')));
    expect(note().readOnly).toBe(true);
    fireEvent.change(note(), { target: { value: 'shorter, and mention the van' } });
    expect(note().value).toBe('shorter');
    await act(async () => finish({ ok: true }));
  });

  // review P1: a locked post ("Approve all" has sent it) takes no new words,
  // in the editor or a rewrite note, which its reload would throw away
  it('takes no words in an open editor or rewrite note while the post is locked', () => {
    const view = render(card(props()));
    fireEvent.click(screen.getByTestId('caption-rewrite'));
    view.rerender(card(props({ locked: true })));
    const note = () => screen.getByTestId('caption-rewrite-note') as HTMLInputElement;
    expect(note().readOnly).toBe(true);
    fireEvent.change(note(), { target: { value: 'shorter' } });
    expect(note().value).toBe('');
    view.rerender(card(props()));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByTestId('caption-edit'));
    view.rerender(card(props({ locked: true })));
    expect(textarea().readOnly).toBe(true);
    fireEvent.change(textarea(), { target: { value: MINE } });
    expect(textarea().value).toBe(TEXT);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((screen.getByTestId('caption-edit') as HTMLButtonElement).disabled).toBe(true);
  });

  it('reports a typed rewrite note as typed words', () => {
    const onActivity = vi.fn();
    render(card(props({ onActivity })));
    fireEvent.click(screen.getByTestId('caption-rewrite'));
    fireEvent.change(screen.getByTestId('caption-rewrite-note'), { target: { value: 'shorter' } });
    expect(onActivity).toHaveBeenLastCalledWith('caption-1', { saving: false, typed: true });
  });

  // QA R15-004: a change to the brand kit gives this post a new version
  it('holds approval, shown as saving, while the brand kit saves', () => {
    const view = render(card(props({ held: true })));
    const approve = screen.getByTestId('caption-approve') as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    expect(approve.textContent).toBe('Saving…');
    view.rerender(card(props({ held: false })));
    expect(approve.disabled).toBe(false);
    expect(approve.textContent).toBe('Approve and schedule on Sandbox · Bakery');
  });

  it('tells the page what it is doing, until it is done', async () => {
    const onActivity = vi.fn();
    const finish = pending();
    render(card(props({ onActivity })));
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(textarea(), { target: { value: MINE } });
    expect(onActivity).toHaveBeenLastCalledWith('caption-1', { saving: false, typed: true });
    await act(async () => fireEvent.click(screen.getByTestId('caption-edit-save')));
    expect(onActivity).toHaveBeenLastCalledWith('caption-1', { saving: true, typed: true });
    await act(async () => finish({ ok: true }));
    expect(onActivity).toHaveBeenLastCalledWith('caption-1', null);
  });
});
