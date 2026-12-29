// @vitest-environment jsdom
// OURS: the hands-off month screen, from "Write my month" to one approval.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import type { CaptionChannel } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { Month, MonthIdea, MonthPost, MonthResponse } from '@gitroom/frontend/ours/month/month.hooks';

const mocks = vi.hoisted(() => ({
  serverFetch: vi.fn(),
  profile: vi.fn(),
  month: vi.fn(),
  channels: vi.fn(),
  adding: (_adding: boolean): void => undefined,
  film: vi.fn((_id: string, _version: string | null): { data?: string | null; error?: Error; mutate?: () => void } => ({})),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.serverFetch }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/ours/captions/captions.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/captions/captions.hooks')>()),
  useCaptionChannels: () => mocks.channels(),
  useChannelChoices: () => ({ isLoading: false }),
}));
vi.mock('@gitroom/frontend/ours/month/month.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/month/month.hooks')>()),
  useMonth: () => mocks.month(),
  useMonthVideo: (id: string, version: string | null) => mocks.film(id, version),
}));
vi.mock('@gitroom/frontend/ours/profile/business.profile.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/profile/business.profile.hooks')>()),
  useBusinessProfile: () => mocks.profile(),
}));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({
  BRAND_KIT_KEY: 'ours-brand-kit',
  useBrandKit: () => ({ data: { colour: '#C8553D', updatedAt: 'kit-1' } }),
  useCaptionGraphic: (id: string, version: string | null) => (version ? { data: `blob:${id}` } : {}),
}));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({ BrandKitPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/seasonal/uk.dates.panel', () => ({ UkDatesPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/photos/photos.panel', async () => {
  const { createElement } = await import('react');
  return {
    PhotosPanel: ({ forMonth, onAdding }: { forMonth: string; onAdding: (adding: boolean) => void }) => {
      mocks.adding = onAdding;
      return createElement('p', { 'data-testid': 'photos-panel', 'data-month': forMonth });
    },
  };
});
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
      h('a', { href, ...rest, 'data-prefetch': String(prefetch) }, children),
  };
});

import { BusinessSwitchedError } from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { MonthPage } from '@gitroom/frontend/ours/month/month.page';

const ORG = 'org-1';
const CHANNELS: CaptionChannel[] = [
  { id: 'li-1', name: 'Harbour Lane', identifier: 'linkedin', platform: 'linkedin', choose: null },
  { id: 'ig-1', name: 'harbour.lane', identifier: 'instagram', platform: 'instagram', choose: null },
];

const makePost = (id: string, platform: MonthPost['platform'], date: string, over: Partial<MonthPost> = {}): MonthPost => ({
  id,
  version: `${id}@1`,
  platform,
  scheduledFor: `${date}T12:30:00.000Z`,
  theme: 'Theme',
  text: `Words for ${id}`,
  facts: [],
  status: 'PENDING_APPROVAL',
  channelId: null,
  postId: null,
  calendar: null,
  approvedAt: null,
  editedAt: null,
  rejectedAt: null,
  rejectReason: null,
  rewritesLeft: 0,
  previousText: null,
  maxLength: 2000,
  notInProfile: [],
  graphic: { choice: 'auto', layout: null, size: null, path: null, profileVersion: null, brandVersion: null },
  doubts: [],
  ...over,
});
const makeIdea = (id: string, date: string, over: Partial<MonthIdea> = {}): MonthIdea => ({
  id,
  date,
  kind: 'Product',
  title: `Idea ${id}`,
  format: 'picture',
  prices: [],
  dates: [],
  advice: '',
  added: [],
  doubts: [],
  posts: [makePost(`${id}-li`, 'linkedin', date, { monthIdea: id }), makePost(`${id}-ig`, 'instagram', date, { monthIdea: id })],
  ...over,
});
const makeMonth = (over: Partial<Month> = {}): Month => ({
  id: 'month-1',
  monthStart: '2027-01-04',
  lastDay: '2027-01-31',
  timezone: 'Europe/London',
  status: 'READY',
  errorMessage: null,
  demo: false,
  droppedCount: 0,
  minLeadMs: 300_000,
  held: [],
  questions: [],
  doubts: [],
  ideas: [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')],
  ...over,
});
const TWO: MonthResponse['next']['channels'] = { connected: ['facebook', 'instagram'], chosen: ['facebook', 'instagram'], atMost: 3 };
const next = (start: string, from: string, over: Partial<MonthResponse['next']> = {}) => ({ start, from, canWrite: true, errorMessage: null, channels: TWO, ...over });
const show = (month: Month | null, over: Partial<MonthResponse> = {}, hook: Record<string, unknown> = {}) => {
  const hooks = {
    data: { enabled: true, organizationId: ORG, month, next: next('2027-01-04', '2026-12-20'), usesTemplates: false, ...over },
    error: undefined, isLoading: false, isValidating: false, loaded: 1, nextRead: () => 0,
    mutate: vi.fn(async (): Promise<void> => undefined),
    loadLatest: vi.fn(async (): Promise<void> => undefined),
    markSwitched: vi.fn(),
    ...hook,
  };
  mocks.month.mockReturnValue(hooks);
  const { rerender } = render(createElement(MonthPage));
  return { ...hooks, reread: (changed: Month) => {
    mocks.month.mockReturnValue({ ...hooks, data: { ...hooks.data, month: changed } });
    rerender(createElement(MonthPage));
  } };
};
const later = { next: next('2027-02-01', '2027-01-22') };
const bar = () => screen.getByTestId('month-bar').textContent;
const idea = (id: string) => document.querySelector<HTMLElement>(`[data-idea=${id}]`)!;
const ok = () => ({ ok: true, status: 201, json: async () => ({}), text: async () => '' });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));
  setUserTimezone('Europe/London');
  mocks.serverFetch.mockReset().mockResolvedValue(ok());
  mocks.film.mockReset().mockReturnValue({});
  mocks.profile.mockReturnValue({ data: { profile: { status: 'READY' } }, isLoading: false, mutate: vi.fn() });
  mocks.channels.mockReturnValue({ data: { sandboxEnabled: false, realEnabled: true, channels: CHANNELS } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setUserTimezone(null);
});

describe('Before there is a month', () => {
  it('sends an owner without a profile to tell us about their business', () => {
    mocks.profile.mockReturnValue({ data: { profile: null }, isLoading: false, mutate: vi.fn() });
    show(null);
    expect(screen.getByRole('link', { name: 'Tell us about your business' }).getAttribute('href')).toBe('/business-profile');
    expect(screen.queryByRole('button', { name: 'Write my month' })).toBeNull();
  });

  it('offers the calendar while the switch is off', () => {
    show(null, { enabled: false, next: null });
    expect(screen.getByRole('link', { name: 'Open the calendar' }).getAttribute('href')).toBe('/launches');
    expect(screen.queryByRole('button', { name: 'Write my month' })).toBeNull();
  });

  it('says when the month would start and writes it once, even from a double click', async () => {
    show(null);
    expect(screen.getByTestId('month-start').textContent).toContain('It would start on Monday 04/01/2027.');
    const button = screen.getByRole('button', { name: 'Write my month' });
    // their own photos are asked for before it is written
    expect(screen.getByTestId('photos-panel').compareDocumentPosition(button)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await act(async () => { fireEvent.click(button); fireEvent.click(button); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(1);
    expect(mocks.serverFetch).toHaveBeenCalledWith('/ours/month/write', { method: 'POST', body: JSON.stringify({ organizationId: ORG, platforms: ['facebook', 'instagram'] }) });
  });

  it('waits for photos on their way, so the month is written with them', () => {
    const written = makeMonth();
    written.ideas = written.ideas.map((x) => ({ ...x, posts: x.posts.map((p) => ({ ...p, status: 'APPROVED' as const })) }));
    [
      { month: null, over: {}, name: 'Write my month', photosFor: 'this' },
      { month: written, over: { next: next('2027-02-01', '2026-12-20') }, name: 'Write the next month', photosFor: 'next' },
    ].forEach(({ month, over, name, photosFor }) => {
      show(month, over);
      expect(screen.getByTestId('photos-panel').getAttribute('data-month')).toBe(photosFor);
      act(() => mocks.adding(true));
      expect((screen.getByRole('button', { name: 'Adding your photos…' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole('button', { name })).toBeNull();
      act(() => mocks.adding(false));
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false);
      cleanup();
    });
  });

  it('says which channels it is for, and lets the owner pick when there are more than a month covers', async () => {
    show(null);
    expect(screen.getByTestId('month-for').textContent).toBe('It will be for Facebook and Instagram.');
    cleanup();
    show(null, { next: next('2027-01-04', '2026-12-20', { channels: { ...TWO, connected: [] } }) });
    expect(within(screen.getByTestId('month-for')).getByRole('link', { name: 'connect your channels' }).getAttribute('href')).toBe('/launches');
    cleanup();

    show(null, { next: next('2027-01-04', '2026-12-20', { channels: { connected: ['facebook', 'instagram', 'linkedin', 'bluesky'], chosen: ['facebook', 'instagram', 'linkedin'], atMost: 3 } }) });
    const pill = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
    const press = (name: string) => fireEvent.click(pill(name));
    expect(pill('Bluesky').disabled).toBe(true);
    ['Facebook', 'Instagram', 'LinkedIn'].forEach(press);
    expect(pill('Write my month').disabled).toBe(true);
    expect(screen.getByTestId('month-for').textContent).toContain('Pick at least one.');
    ['Bluesky', 'Facebook'].forEach(press);
    expect(pill('Bluesky').getAttribute('aria-pressed')).toBe('true');
    await act(async () => press('Write my month'));
    expect(mocks.serverFetch).toHaveBeenLastCalledWith('/ours/month/write', { method: 'POST', body: JSON.stringify({ organizationId: ORG, platforms: ['facebook', 'bluesky'] }) });
  });

  it('forgets a choice of channels once there is nothing left to choose', async () => {
    const channels = (connected: MonthResponse['next']['channels']['connected'], chosen = connected) =>
      ({ next: next('2027-01-04', '2026-12-20', { channels: { connected, chosen, atMost: 3 } }) });
    show(null, channels(['facebook', 'instagram', 'linkedin', 'bluesky'], ['facebook', 'instagram', 'linkedin']));
    ['Instagram', 'LinkedIn'].forEach((name) => fireEvent.click(screen.getByRole('button', { name })));
    const { data } = mocks.month();
    mocks.month.mockReturnValue({ ...mocks.month(), data: { ...data, ...channels(['facebook', 'instagram', 'linkedin']) } });
    // anything that draws the page again
    act(() => mocks.adding(true));
    act(() => mocks.adding(false));
    expect(screen.getByTestId('month-for').textContent).toBe('It will be for Facebook, Instagram and LinkedIn.');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Write my month' })); });
    expect(JSON.parse(mocks.serverFetch.mock.lastCall![1].body).platforms).toEqual(['facebook', 'instagram', 'linkedin']);
  });

  it('shows why a month was refused', async () => {
    mocks.serverFetch.mockResolvedValue({
      ok: false, status: 400, json: async () => ({ message: 'Add a price first.' }), text: async () => JSON.stringify({ message: 'Add a price first.' }),
      clone() { return this; },
    });
    show(null);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Write my month' })); });
    expect(screen.getByTestId('month-start-error').textContent).toBe('Add a price first.');
  });

  it('waits while it is written, with nothing to press', () => {
    show(makeMonth({ status: 'WRITING', ideas: [] }), later);
    expect(screen.getByTestId('month-writing').textContent).toContain('You can leave this page');
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('offers another go after a failure, until the goes are used up', () => {
    const failed = makeMonth({ status: 'FAILED', ideas: [], errorMessage: 'It stopped halfway.' });
    show(failed);
    expect(screen.getByTestId('month-failed').textContent).toBe('It stopped halfway.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    cleanup();
    show(failed, { next: next('2027-01-04', '2026-12-20', { canWrite: false }) });
    expect(screen.getByTestId('month-failed').textContent).toContain('please get in touch');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('asks for a reload after switching business in another tab', () => {
    show(makeMonth(), later, { error: new BusinessSwitchedError() });
    expect(screen.getByTestId('month-switched').textContent).toContain('You switched to another business');
    expect(screen.queryByTestId('month-bar')).toBeNull();
  });
});

describe('Looking through a month', () => {
  it('puts prices, dates, added facts and advice on one list, and says what was held back and why', () => {
    show(makeMonth({
      droppedCount: 2,
      held: [{ what: 'Bringing the dog in', needs: 'Are dogs welcome inside?' }],
      questions: ['When is a cake ready to cut?'],
      ideas: [
        makeIdea('i01', '2027-01-05', { prices: ['Tart, £3.90.'], advice: 'Keep it in the fridge.', added: ['Treacle tart has no treacle in it.'] }),
        makeIdea('i02', '2027-01-14', { dates: ['Idea i02'], format: 'video' }),
      ],
    }), later);
    expect(screen.getByTestId('month-summary').textContent).toBe(
      '2 ideas for LinkedIn and Instagram, 4 posts in all, 1 with a short video. Nothing goes out until you approve it.'
    );
    const check = within(screen.getByTestId('month-quick-check'));
    expect(check.getByText('Tart, £3.90.').closest('a')!.getAttribute('href')).toBe('#month-i01');
    expect(check.getByText('Idea i02').closest('a')!.getAttribute('href')).toBe('#month-i02');
    expect(check.getByText('Keep it in the fridge.')).toBeTruthy();
    expect(check.getByText('Treacle tart has no treacle in it.').closest('div')!.textContent).toContain('Facts we added');
    const held = screen.getByTestId('month-held').textContent;
    expect(held).toContain('Are dogs welcome inside?');
    expect(held).toContain('We also left out 2 posts');
    expect(held).toContain('When is a cake ready to cut?');
    expect(screen.getByTestId('month-next-later').textContent).toContain('22/01/2027');
    // the choice of channel is made already, so it comes after the posts
    expect(screen.getByTestId('captions-channel-note').compareDocumentPosition(idea('i01'))).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  it('plays a video only when asked', async () => {
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05', { format: 'video' })] }), later);
    expect(mocks.film.mock.calls.every(([, version]) => version === null)).toBe(true);
    mocks.film.mockImplementation((_id, version) => (version ? { data: 'blob:film' } : {}));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Play the video/ })); });
    expect(idea('i01').querySelector('video')!.getAttribute('src')).toBe('blob:film');
    fireEvent.click(screen.getByRole('button', { name: 'Make it smaller' }));
    expect(idea('i01').querySelector('video')).toBeNull();
  });

  it('makes a video again when asked, after it couldn’t be made', async () => {
    const again = vi.fn();
    mocks.film.mockImplementation((_id, version) => (version ? { error: new Error('load failed'), mutate: again } : {}));
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05', { format: 'video' })] }), later);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Play the video/ })); });
    expect(idea('i01').textContent).toContain('Press play to try again.');
    expect(again).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Play the video/ })); });
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('shows two ideas that share a day', () => {
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-05')] }), later);
    const glance = within(screen.getByTestId('month-at-a-glance'));
    expect(glance.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#month-i01', '#month-i02']);
  });

  it('opens each channel’s own version, without a rewrite button', () => {
    show(makeMonth(), later);
    const card = within(idea('i01'));
    expect(card.getByTestId('month-idea-text').textContent).toBe('Words for i01-li');
    fireEvent.click(card.getByRole('button', { name: 'See or edit both' }));
    expect(card.queryByTestId('month-idea-text')).toBeNull();
    expect(card.getByText('Words for i01-li')).toBeTruthy();
    expect(card.getByText('Words for i01-ig')).toBeTruthy();
    expect(card.queryByRole('button', { name: /rewrite/i })).toBeNull();
  });

  it('turns an idea down on every channel, and brings it back', async () => {
    const hooks = show(makeMonth(), later);
    await act(async () => { fireEvent.click(within(idea('i02')).getByTestId('month-idea-no')); });
    expect(mocks.serverFetch.mock.calls.map(([path]) => path)).toEqual([
      '/ours/captions/i02-li/reject', '/ours/captions/i02-ig/reject',
    ]);
    expect(hooks.loadLatest).toHaveBeenCalled();
    cleanup();
    mocks.serverFetch.mockClear();
    const rejected = makeIdea('i02', '2027-01-14');
    rejected.posts = rejected.posts.map((p) => ({ ...p, status: 'REJECTED' }));
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05'), rejected] }), later);
    expect(bar()).toContain('2 ready');
    await act(async () => { fireEvent.click(within(screen.getByTestId('month-turned-down')).getByRole('button', { name: 'Not true' })); });
    await act(async () => { fireEvent.click(screen.getByTestId('month-idea-back')); });
    expect(mocks.serverFetch.mock.calls.map(([path]) => path)).toEqual([
      '/ours/captions/i02-li/reject-reason', '/ours/captions/i02-ig/reject-reason',
      '/ours/captions/i02-li/restore', '/ours/captions/i02-ig/restore',
    ]);
  });

  it('still says what went wrong when only some of its posts came back', async () => {
    const down = makeIdea('i02', '2027-01-14');
    down.posts = down.posts.map((p) => ({ ...p, status: 'REJECTED' as const }));
    const { reread } = show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05'), down] }), later);
    mocks.serverFetch.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new Error('offline'));
    await act(async () => { fireEvent.click(screen.getByTestId('month-idea-back')); });
    reread(makeMonth({ ideas: [makeIdea('i01', '2027-01-05'), { ...down, posts: [{ ...down.posts[0], status: 'PENDING_APPROVAL' }, down.posts[1]] }] }));
    expect(screen.queryByTestId('month-turned-down')).toBeNull();
    expect(within(idea('i02')).getByRole('alert').textContent).toContain('We couldn’t confirm the change.');
  });

  it('keeps the month on screen when only the business profile can’t be read', () => {
    // it is tried again on its own, and loading meanwhile
    for (const isLoading of [true, false]) {
      mocks.profile.mockReturnValue({ data: undefined, error: new Error('offline'), isLoading, mutate: vi.fn() });
      show(makeMonth(), later);
      expect(screen.queryByTestId('month-error')).toBeNull();
      expect(idea('i01')).toBeTruthy();
      cleanup();
    }
    show(null);
    expect(screen.getByTestId('month-error')).toBeTruthy();
  });
});

describe('One approval', () => {
  it('waits while an idea is being turned down', async () => {
    let answer: (res: unknown) => void = () => undefined;
    mocks.serverFetch.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    show(makeMonth(), later);
    const approve = () => screen.getByTestId('captions-approve-all') as HTMLButtonElement;
    expect(approve().disabled).toBe(false);
    await act(async () => { fireEvent.click(within(idea('i02')).getByTestId('month-idea-no')); });
    expect(approve().disabled).toBe(true);
    await act(async () => { answer(ok()); });
    expect(approve().disabled).toBe(true);
    await act(async () => { answer(ok()); });
    expect(approve().disabled).toBe(false);
  });

  it('shows the words it wasn’t sure about, and whose they are', () => {
    const month = makeMonth({ ideas: [makeIdea('i01', '2027-01-05')] });
    month.ideas[0].posts[1].doubts = ['We couldn’t find this: "12 mugs".'];
    show(month, later);
    expect(within(idea('i01')).getByTestId('month-idea-text').textContent).toBe('Words for i01-ig');
    expect(idea('i01').textContent).toContain('Instagram’s version');
    expect(screen.getByTestId('month-idea-doubts').textContent).toContain('Instagram: We couldn’t find this');
  });

  it('keeps typed words where they are when the idea no longer needs a yes', async () => {
    const { reread } = show(unsure(), later);
    const card = () => within(idea('i02'));
    fireEvent.click(card().getByRole('button', { name: 'See or edit both' }));
    fireEvent.click(card().getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(card().getByRole('textbox'), { target: { value: 'My own words' } });
    const saved = unsure();
    saved.ideas[1].doubts = [];
    saved.ideas[1].posts[1].version = 'i02-ig@2';
    reread(saved);
    expect((card().getByRole('textbox') as HTMLTextAreaElement).value).toBe('My own words');
  });

  it('says when it can’t check the channels, instead of asking to connect them', () => {
    const mutate = vi.fn();
    mocks.channels.mockReturnValue({ error: new Error('load failed'), mutate });
    show(makeMonth(), later);
    expect(screen.queryByRole('link', { name: /^Connect your channels/ })).toBeNull();
    expect(screen.queryByTestId('captions-channel-note')).toBeNull();
    fireEvent.click(within(screen.getByTestId('month-channels-error')).getByRole('button', { name: 'Retry channels' }));
    expect(mutate).toHaveBeenCalled();
    cleanup();
    // nor while they are still being read
    mocks.channels.mockReturnValue({ isLoading: true });
    show(makeMonth(), later);
    expect(screen.queryByRole('link', { name: /^Connect your channels/ })).toBeNull();
  });

  const unsure = () => makeMonth({
    ideas: [
      makeIdea('i01', '2027-01-05'),
      makeIdea('i02', '2027-01-14', { doubts: ['We couldn’t find this in your profile: "12 mugs".'] }),
    ],
  });

  it('leaves out what we weren’t sure about until the owner says it is right', async () => {
    show(unsure(), later);
    expect(within(screen.getByTestId('month-unsure')).getByText(/12 mugs/)).toBeTruthy();
    expect(bar()).toContain('2 ready · 1 needs a yes from you');
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2 posts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByTestId('month-idea-right'));
    // it stays where it is, so nothing moves under the owner
    expect(within(screen.getByTestId('month-unsure')).getByText('You’ve looked at these')).toBeTruthy();
    expect(bar()).toContain('4 ready');

    fireEvent.click(screen.getByRole('button', { name: 'Approve the month' }));
    expect(screen.getByTestId('captions-approve-all-confirm').textContent).toContain('Schedule 4 posts on Harbour Lane and harbour.lane?');
    expect(mocks.serverFetch).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(mocks.serverFetch.mock.calls.map(([path, init]) => [path, JSON.parse(init.body).version, JSON.parse(init.body).integrationId])).toEqual([
      ['/ours/captions/i01-li/approve', 'i01-li@1', 'li-1'],
      ['/ours/captions/i01-ig/approve', 'i01-ig@1', 'ig-1'],
      ['/ours/captions/i02-li/approve', 'i02-li@1', 'li-1'],
      ['/ours/captions/i02-ig/approve', 'i02-ig@1', 'ig-1'],
    ]);
    expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('Approved and scheduled 4 posts.');
  });

  it('asks again when the words have changed since', () => {
    const { reread } = show(unsure(), later);
    fireEvent.click(screen.getByTestId('month-idea-right'));
    // the same words read again keep the owner's yes
    reread(unsure());
    expect(bar()).toBe('4 readyApprove the month');
    const changed = unsure();
    changed.ideas[1].posts[0].version = 'i02-li@2';
    reread(changed);
    expect(bar()).toContain('2 ready · 1 needs a yes from you');
  });

  it('says once that a channel refused its posts', async () => {
    mocks.serverFetch.mockImplementation(async (path: string) => path.includes('-ig/') ? ok() : {
      ok: false, status: 400, json: async () => ({ message: 'We couldn’t schedule this caption.' }), clone() { return this; },
    });
    show(makeMonth(), later);
    fireEvent.click(screen.getByRole('button', { name: 'Approve the month' }));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(Array.from(screen.getByTestId('captions-approve-all-failed').children, (li) => li.textContent)).toEqual([
      'Tue 05/01 and Thu 14/01 LinkedIn: We couldn’t schedule this caption.',
    ]);
  });

  it('asks for a channel first when there is none to post to', () => {
    mocks.channels.mockReturnValue({ data: { sandboxEnabled: false, realEnabled: true, channels: [] } });
    show(makeMonth(), later);
    expect(screen.getByRole('link', { name: 'Connect your channels to schedule them' }).getAttribute('href')).toBe('/launches');
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.getByTestId('captions-channel-note').compareDocumentPosition(idea('i01'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('leaves out posts whose time has passed, and says so', () => {
    vi.setSystemTime(new Date('2027-01-08T12:00:00.000Z'));
    show(makeMonth(), later);
    expect(screen.getByTestId('month-late').textContent).toBe('2 posts have passed their time without a yes, so they won’t go out.');
    expect(screen.getByRole('button', { name: 'Approve 2 posts' })).toBeTruthy();
    expect(within(idea('i01')).queryByTestId('month-idea-no')).toBeNull();
    expect(within(idea('i02')).getByTestId('month-idea-no')).toBeTruthy();
  });

  it('keeps this month on screen when the next one couldn’t be written', () => {
    const failed = (canWrite: boolean) => ({ next: next('2027-02-01', '2026-12-20', { canWrite, errorMessage: 'It stopped halfway.' }) });
    show(makeMonth(), failed(true));
    expect(screen.getByTestId('month-next-failed').textContent).toBe('Your next month stopped partway. It stopped halfway.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(bar()).toContain('4 ready');
    cleanup();
    show(makeMonth(), failed(false));
    expect(screen.getByTestId('month-next-failed').textContent).toContain('please get in touch');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('ends with the calendar, and offers the next month once it is open', () => {
    const month = makeMonth();
    month.ideas = month.ideas.map((x) => ({ ...x, posts: x.posts.map((p) => ({ ...p, status: 'APPROVED' as const })) }));
    show(month, { next: next('2027-02-01', '2026-12-20') });
    expect(bar()).toContain('That’s your month. 4 posts approved.');
    expect(screen.getByRole('link', { name: 'See them in your calendar' }).getAttribute('href')).toBe('/launches');
    expect(screen.getByRole('button', { name: 'Write the next month' })).toBeTruthy();
  });
});
