// @vitest-environment jsdom
// OURS (2026-12-27): the editor of a post that has gone out says so, leads to
// the post, how it did and using it again, and closes without a question when
// nothing was changed. The test's modal stands in for upstream's editor
// (components/new-launch/manage.modal.tsx), opened the way calendar.tsx opens it.
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';

const dialog = vi.hoisted(() => ({ answer: false, asked: [] as string[] }));
vi.mock('@gitroom/react/helpers/delete.dialog', () => ({
  deleteDialog: async (question: string) => {
    dialog.asked.push(question);
    return dialog.answer;
  },
}));
vi.mock('@gitroom/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({
    data: [
      { id: 'page', name: 'Ferry Lane Bakery', identifier: 'facebook' },
      { id: 'insta', name: 'Ferry Lane Bakery', identifier: 'instagram' },
    ],
  }),
}));

import { ModalManager, useModals } from '@gitroom/frontend/components/layout/new-modal';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import {
  ExistingDataContextProvider,
  useExistingData,
} from '@gitroom/frontend/components/launches/helpers/use.existing.data';
import { useLaunchStore } from '@gitroom/frontend/components/new-launch/store';
import { SentPostNotice, useSentPost } from './sent.post';

const post = (change: Record<string, unknown> = {}) => ({
  state: 'PUBLISHED', publishDate: '2026-12-27T09:00:00.000Z', publishedAt: '2026-12-27T09:00:21.000Z' as string | null, intervalInDays: null as number | null,
  releaseURL: 'https://example.com/p/1', releaseId: '1', ...change,
});
const group = (integration: string, change?: Record<string, unknown>) => ({ integration, posts: [post(change)] });
const card = () => ({ see: vi.fn(), results: vi.fn(), connect: vi.fn(), again: vi.fn(async () => undefined) });
const strip = (opened: object, actions: ReturnType<typeof card> | (Omit<ReturnType<typeof card>, 'results'> & { results?: undefined }) = card()) =>
  render(h(ExistingDataContextProvider, { value: { ...opened, cardActions: actions }, children: h(SentPostNotice) }));
const said = () => screen.getByRole('status').textContent;
const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent);

beforeEach(() => {
  setUserTimezone('Europe/London');
  dialog.answer = false;
  dialog.asked = [];
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  setUserTimezone(null);
  useLaunchStore.getState().reset();
});

describe('the strip', () => {
  it('says when the post went out, and that a change here stays here', () => {
    strip(group('page'));
    expect(said()).toBe('This post went out on 27/12/2026 at 09:00.Changing it here won’t change the published post.');
    expect(buttons()).toEqual(['See the post', 'How it did', 'Use it again']);
  });

  it("follows the owner's time zone and date format", () => {
    setUserTimezone('America/New_York');
    localStorage.setItem('isUS', 'US');
    strip(group('page'));
    expect(said()).toMatch(/^This post went out on 12\/27\/2026 at 04:00 AM\./);
  });

  it('names the channel while another is still to go out', () => {
    strip({ ...group('page'), siblings: [group('insta', { state: 'QUEUE' })] });
    expect(said()).toMatch(/^This post went out to Facebook \(Ferry Lane Bakery\) on 27\/12\/2026 at 09:00\./);
    cleanup();
    strip({ ...group('page'), siblings: [group('insta')] });
    expect(said()).toMatch(/^This post went out on 27/);
  });

  it.each(['2026-12-20T09:00:00.000Z', '2027-02-01T09:00:00.000Z'])('says when it really went out, or no date, once its date was moved to %s', (publishDate) => {
    strip(group('page', { publishDate }));
    expect(said()).toMatch(publishDate < '2026-12-27' ? /^This post has already gone out\./ : /^This post went out on 27\/12\/2026 at 09:00\./);
  });

  it('gives no date when nothing says when it went out', () => {
    strip(group('page', { publishedAt: null }));
    expect(said()).toMatch(/^This post has already gone out\./);
  });

  it('never says a Sandbox post went out', () => {
    const sandbox = { integration: { providerIdentifier: 'sandbox' } };
    strip(group('page', { ...sandbox, publishDate: '2027-02-01T09:00:00.000Z' }));
    expect(said()).toBe('This was a test on 27/12/2026 at 09:00. Nothing was published.');
    cleanup();
    strip(group('page', { ...sandbox, publishedAt: null }));
    expect(said()).toBe('This was a test. Nothing was published.');
  });

  it('is left out for a failed, waiting or repeating post, a draft and a new post', () => {
    for (const change of [{ state: 'ERROR' }, { state: 'QUEUE' }, { state: 'DRAFT' }, { intervalInDays: 7 }]) {
      strip(group('page', change));
      expect(screen.queryByRole('status')).toBeNull();
      cleanup();
    }
    render(h(SentPostNotice));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('offers only what the post has', () => {
    strip(group('page', { releaseURL: null, releaseId: null }));
    expect(buttons()).toEqual(['Use it again']);
    cleanup();
    // statistics switched off for its platform
    strip(group('page'), { ...card(), results: undefined });
    expect(buttons()).toEqual(['See the post', 'Use it again']);
    cleanup();
    render(h(ExistingDataContextProvider, { value: group('page'), children: h(SentPostNotice) }));
    expect(buttons()).toEqual([]);
  });

  it("does what the card's icons do", () => {
    const actions = card();
    strip(group('page'), actions);
    act(() => screen.getByText('See the post').click());
    act(() => screen.getByText('How it did').click());
    expect([actions.see, actions.results, actions.connect].map((run) => run.mock.calls.length)).toEqual([1, 1, 0]);
  });
});

describe('leaving', () => {
  let modals: ReturnType<typeof useModals>;
  let values = [{ id: 'page', settings: {} as Record<string, unknown>, values: [{ content: 'Fresh bread' }] }];
  const Grab = () => {
    modals = useModals();
    return null;
  };
  const Editor = () => {
    const sent = useSentPost(useExistingData(), async () => values);
    return h('div', { id: 'editor', 'data-sent': sent }, h(SentPostNotice));
  };
  const open = async (opened: object, actions = card()) => {
    render(h(ModalManager, null, h(Grab)));
    await act(async () =>
      modals.openModal({
        id: 'add-edit-modal', askClose: true, removeLayout: true, fullScreen: true,
        children: h(ExistingDataContextProvider, { value: { ...opened, cardActions: actions }, children: h(Editor) }),
      })
    );
    return actions;
  };
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  const escape = async () => {
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })));
    await settle();
  };
  const touch = () => act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  const editor = () => document.getElementById('editor');
  const asked = () => !!document.body.textContent?.includes('Are you sure');

  beforeEach(() => {
    values = [{ id: 'page', settings: {}, values: [{ content: 'Fresh bread' }] }];
  });
  afterEach(() => act(() => modals.closeAll()));

  it('asks nothing after only looking, also when a setting loads late', async () => {
    await open(group('page'));
    expect(editor()?.dataset.sent).toBe('true');
    touch();
    await settle();
    values = [{ ...values[0], settings: { 'plug--late': false } }];
    await escape();
    expect(asked()).toBe(false);
    expect(editor()).toBeNull();
  });

  it('asks nothing when a plug that is off loads late', async () => {
    await open(group('page'));
    touch();
    await settle();
    values = [{ ...values[0], settings: { 'plug--like--integrations': [], 'plug--like--delay': 0, 'plug--like--text': '' } }];
    await escape();
    expect(editor()).toBeNull();
  });

  it.each([
    ['a tick', { made_with_ai: true }],
    ['a choice', { audio: { id: '7' } }],
    ['a plug switched on', { 'plug--like--active': true }],
    ['a waiting time', { 'plug--like--delay': '3600000' }],
  ])('asks after %s in a setting the post never had', async (_what, settings) => {
    await open(group('page'));
    touch();
    await settle();
    values = [{ ...values[0], settings }];
    await escape();
    expect(asked()).toBe(true);
    expect(editor()).not.toBeNull();
  });

  it('asks while a picture is still uploading', async () => {
    await open(group('page'));
    act(() => useLaunchStore.getState().setLocked(true));
    await escape();
    expect(asked()).toBe(true);
    expect(editor()).not.toBeNull();
  });

  it.each(['click', 'beforeinput', 'input'])('notices a change that starts with %s alone', async (type) => {
    await open(group('page'));
    act(() => void document.body.dispatchEvent(new Event(type, { bubbles: true })));
    values = [{ ...values[0], values: [{ content: 'Fresh rolls' }] }];
    await escape();
    expect(asked()).toBe(true);
  });

  it.each([
    ['the words', () => { values = [{ ...values[0], values: [{ content: 'Fresh rolls' }] }]; }],
    ['the date', () => useLaunchStore.getState().setDate(dayjs('2027-01-04'))],
    ['a tag', () => useLaunchStore.getState().setTags([{ label: 'Offers', value: 'Offers' }])],
  ])('still asks once %s changed', async (_what, change) => {
    await open(group('page'));
    touch();
    await settle();
    act(() => change());
    await escape();
    expect(asked()).toBe(true);
    expect(editor()).not.toBeNull();
  });

  it('keeps every button while another channel is not out, and closes as quietly', async () => {
    await open({ ...group('page'), siblings: [group('insta', { state: 'QUEUE' })] });
    expect(editor()?.dataset.sent).toBe('false');
    await escape();
    expect(asked()).toBe(false);
    expect(editor()).toBeNull();
  });

  it.each([{ state: 'ERROR' }, { state: 'QUEUE' }, { intervalInDays: 7 }])('asks as before for %o', async (change) => {
    await open(group('page', change));
    expect(editor()?.dataset.sent).toBe('false');
    await escape();
    expect(asked()).toBe(true);
  });

  it('asks as before once that editor has closed', async () => {
    await open(group('page'));
    await escape();
    await act(async () => modals.openModal({ id: 'add-edit-modal', askClose: true, removeLayout: true, children: 'A new post' }));
    await escape();
    expect(asked()).toBe(true);
  });

  // Connect Post closes every modal under it, so it is asked before it opens
  it.each([
    ['Use it again', 'again', {}],
    ['How it did', 'connect', { releaseId: 'missing' }],
  ] as const)('opens "%s" in place of this editor, asking first if it was changed', async (name, action, change) => {
    let actions = await open(group('page', change));
    await act(async () => screen.getByText(name).click());
    await settle();
    expect(actions[action]).toHaveBeenCalledTimes(1);
    expect(dialog.asked).toEqual([]);
    expect(editor()).toBeNull();

    cleanup();
    actions = await open(group('page', change));
    touch();
    await settle();
    values = [{ ...values[0], values: [{ content: 'Fresh rolls' }] }];
    await act(async () => screen.getByText(name).click());
    await settle();
    expect(dialog.asked).toHaveLength(1);
    expect(actions[action]).not.toHaveBeenCalled();
    expect(editor()).not.toBeNull();
  });
});

// Upstream's editor takes the whole composer to render: check it leaves out the
// two buttons, on phones and computers, and asks nothing on its own close button.
describe("upstream's editor", () => {
  const modal = readFileSync(join(__dirname, '../../components/new-launch/manage.modal.tsx'), 'utf8');

  it('keeps only Update for a post that has gone out', () => {
    expect(modal).toMatch(/onClick: schedule\('draft'\),\s+},\s+\]\.slice\(0, sent \? 1 : undefined\)/);
    expect(modal).toMatch(/\{!addEditSets && !sent && \([^]{0,220}onClick=\{schedule\('draft'\)\}/);
    expect(modal).toContain("sent && '[&_.arrow-change]:hidden [&>button+button]:!hidden'");
    expect(modal).toMatch(/arrow-change"[^]{0,600}<\/button>\s+\{!dummy && \([^]{0,20}<button\s+onClick=\{schedule\('now'\)\}/);
  });

  it('closes a post nobody changed without a question', () => {
    expect(modal).toMatch(/\(await nothingToLose\(\)\) \|\|[^\n]*\n\s+await deleteDialog\(/);
  });
});
