// @vitest-environment jsdom
// OURS: the hands-off month screen, from "Write my month" to one approval.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import type { CaptionChannel } from '@gitroom/frontend/ours/captions/captions.hooks';
import type { Month, MonthIdea, MonthNews, MonthPost, MonthResponse, NewsChange } from '@gitroom/frontend/ours/month/month.hooks';

const mocks = vi.hoisted(() => ({
  serverFetch: vi.fn(),
  profile: vi.fn(),
  month: vi.fn(),
  channels: vi.fn(),
  asked: '',
  toast: vi.fn(),
  adding: (_adding: boolean): void => undefined,
  photos: vi.fn((): { data?: unknown; mutate: () => Promise<void> } => ({ data: { on: false }, mutate: async () => undefined })),
  addPhoto: null as null | { onBusy: (busy: string | null) => void; onDone: (next: unknown, count: number, finished: boolean) => void; disabled?: boolean },
  features: vi.fn(() => ({ data: { websiteReads: true } })),
  film: vi.fn((_id: string, _version: string | null): { data?: string | null; error?: Error; mutate?: () => void } => ({})),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.serverFetch }));
vi.mock('@gitroom/react/toaster/toaster', () => ({ useToaster: () => ({ show: mocks.toast }) }));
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
  useMonth: (_enabled: boolean, monthId?: string) => mocks.month(monthId),
  useMonthVideo: (id: string, version: string | null) => mocks.film(id, version),
}));
vi.mock('@gitroom/frontend/ours/profile/business.profile.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/profile/business.profile.hooks')>()),
  useBusinessProfile: () => mocks.profile(),
}));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/plans/plans.hooks')>()),
  usePlanFeatures: () => mocks.features(),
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
    AddPhoto: (props: NonNullable<typeof mocks.addPhoto>): null => {
      mocks.addPhoto = props;
      return null;
    },
  };
});
vi.mock('@gitroom/frontend/ours/photos/photos.hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gitroom/frontend/ours/photos/photos.hooks')>()),
  usePhotos: () => mocks.photos(),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mocks.asked ? { month: mocks.asked } : {}) }));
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
  madeWrong: [],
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
  approveTo: null,
  held: [],
  questions: [],
  doubts: [],
  ideas: [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')],
  news: [],
  newsChanged: [],
  canAddNews: true,
  newsFull: false,
  ...over,
});
const TWO: MonthResponse['next']['channels'] = { connected: ['facebook', 'instagram'], chosen: ['facebook', 'instagram'], atMost: 3 };
const next = (start: string, from: string, over: Partial<MonthResponse['next']> = {}) => ({ start, from, canWrite: true, errorMessage: null, channels: TWO, ...over });
const show = (month: Month | null, over: Partial<MonthResponse> = {}, hook: Record<string, unknown> = {}) => {
  const hooks = {
    data: { enabled: true, organizationId: ORG, month, others: [], next: next('2027-01-04', '2026-12-20'), usesTemplates: false, afterTrial: false, ...over },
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
  mocks.asked = '';
  mocks.toast.mockReset();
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
    expect(screen.getByTestId('month-not-yet').textContent).toContain('Your website’s address is enough to start.');
    cleanup();
    // their plan doesn't read websites, so they aren't told that it does
    mocks.features.mockReturnValueOnce({ data: { websiteReads: false } });
    show(null);
    expect(screen.getByTestId('month-not-yet').textContent).not.toContain('website');
  });

  it('says that a free trial’s month waits for the paid plan', () => {
    show(null, { afterTrial: true });
    expect(screen.getByTestId('month-after-trial').textContent).toContain('once your free trial has become a paid plan');
    expect(screen.getByRole('link', { name: 'Open the calendar' }).getAttribute('href')).toBe('/launches');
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

describe('One of the owner’s own photos on a post', () => {
  const photo = (id: string) => ({ id, createdAt: '2026-12-20T09:00:00.000Z', originalPath: `/uploads/${id}.jpg`, useEdited: false, edit: null as null, version: 1, leftOut: id === 'p1' ? 'it’s too dark.' : null });
  const on = (...ids: string[]) => ({ on: true, organizationId: ORG, photos: ids.map(photo) });
  const use = (data: unknown) => mocks.photos.mockReturnValue({ data, mutate: async () => undefined });
  const button = (id: string) => within(idea(id)).queryByTestId('month-idea-photo');
  const withPhoto = (p: MonthPost): MonthPost => ({ ...p, graphic: { ...p.graphic, choice: 'photo', photo: { id: 'p1', edited: false, demo: false, version: 1 } } });
  afterEach(() => { use({ on: false }); });

  it('isn’t offered while photos are off, or once a post has its yes', () => {
    show(makeMonth(), later);
    expect(button('i01')).toBeNull();
    cleanup();
    use(on('p1'));
    const said = makeIdea('i01', '2027-01-05');
    show(makeMonth({ ideas: [{ ...said, posts: [{ ...said.posts[0], status: 'APPROVED' }, { ...said.posts[1], approvedAhead: '2026-12-23T11:00:00.000Z' }] }, makeIdea('i02', '2027-01-14')] }), later);
    expect(button('i01')).toBeNull();
    expect(button('i02')!.textContent).toBe('Use your own photo');
  });

  it('goes on every channel, and off again', async () => {
    use(on('p2', 'p1'));
    const film = makeIdea('i01', '2027-01-05', { format: 'video' });
    const { reread, loadLatest } = show(makeMonth({ ideas: [film] }), later);
    fireEvent.click(button('i01')!);
    const picker = within(screen.getByTestId('month-photo-picker'));
    expect(picker.queryByTestId('month-photo-clear')).toBeNull();
    await act(async () => { fireEvent.click(picker.getAllByTestId('month-photo-option')[1]); });
    const sent = { method: 'PUT', body: JSON.stringify({ photoId: 'p1' }) };
    expect(mocks.serverFetch.mock.calls).toEqual([['/ours/captions/i01-li/photo', sent], ['/ours/captions/i01-ig/photo', sent]]);
    expect(loadLatest).toHaveBeenCalled();

    reread(makeMonth({ ideas: [{ ...film, posts: film.posts.map(withPhoto) }] }));
    // a photo has nothing to play
    expect(screen.getByTestId('month-summary').textContent).not.toContain('short video');
    expect(within(idea('i01')).queryByRole('button', { name: /^Play the video/ })).toBeNull();
    expect(screen.getByTestId('month-photo-left-out').textContent).toContain('because it’s too dark. It’s up to you.');
    mocks.serverFetch.mockClear();
    await act(async () => { fireEvent.click(screen.getByTestId('month-photo-clear')); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
    expect(mocks.serverFetch).toHaveBeenLastCalledWith('/ours/captions/i01-ig/photo', { method: 'PUT', body: JSON.stringify({ photoId: null }) });
  });

  it('puts the one photo added here on the post, and approves nothing meanwhile', async () => {
    use(on());
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05', { format: 'text' })] }), later);
    expect(button('i01')!.textContent).toBe('Add a photo');
    fireEvent.click(button('i01')!);
    act(() => mocks.addPhoto!.onBusy('Adding…'));
    expect((screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((button('i01') as HTMLButtonElement).disabled).toBe(true);
    act(() => mocks.addPhoto!.onBusy(null));
    await act(async () => { mocks.addPhoto!.onDone(on('p9', 'p1'), 1, true); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
    expect(mocks.serverFetch).toHaveBeenLastCalledWith('/ours/captions/i01-ig/photo', { method: 'PUT', body: JSON.stringify({ photoId: 'p9' }) });
    // several at once: which one is for the owner to say
    mocks.serverFetch.mockClear();
    await act(async () => { mocks.addPhoto!.onDone(on('p11', 'p10', 'p9'), 2, true); });
    // two chosen, and one couldn't be added
    await act(async () => { mocks.addPhoto!.onDone(on('p12', 'p9'), 1, false); });
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('keeps a photo on its way and words being typed apart, with the posts open', () => {
    use(on('p1'));
    show(makeMonth({ ideas: [makeIdea('i01', '2027-01-05')] }), later);
    fireEvent.click(button('i01')!);
    act(() => mocks.addPhoto!.onBusy('Adding…'));
    // opening the posts meanwhile doesn't let any of them be approved
    fireEvent.click(within(idea('i01')).getByTestId('month-idea-open'));
    expect((screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true);
    for (const b of screen.getAllByRole('button', { name: /^Approve and schedule/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
    act(() => mocks.addPhoto!.onBusy(null));

    // typed words are kept, and no photo can be added until they're saved
    fireEvent.click(within(idea('i01')).getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(within(idea('i01')).getByRole('textbox'), { target: { value: 'My own words' } });
    expect(mocks.addPhoto!.disabled).toBe(true);
    expect((within(idea('i01')).getByTestId('month-idea-open') as HTMLButtonElement).disabled).toBe(true);
    expect((within(idea('i01')).getAllByTestId('month-photo-option')[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows what was attached once it is approved, whatever became of the photo', () => {
    const film = makeIdea('i01', '2027-01-05', { format: 'video' });
    const sent = (path: string) => ({ ...film, posts: film.posts.map((p) => ({ ...p, status: 'APPROVED' as const, graphic: { ...p.graphic, path } })) });
    show(makeMonth({ ideas: [sent('/uploads/photo.jpg')] }), later);
    expect(idea('i01').querySelector('img[src="/uploads/photo.jpg"]')).toBeTruthy();
    expect(within(idea('i01')).queryByRole('button', { name: /^Play the video/ })).toBeNull();
    cleanup();
    show(makeMonth({ ideas: [sent('/uploads/film.mp4')] }), later);
    expect(within(idea('i01')).getByRole('button', { name: /^Play the video/ })).toBeTruthy();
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
    expect(bar()).toContain('2 posts ready');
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

  it('approves the whole month in a free trial, and says what waits for the paid plan', () => {
    const { reread } = show(makeMonth({ approveTo: '2027-01-10' }));
    // the week may be after the trial's last day, so it only says when it goes on the calendar
    expect(screen.getByTestId('month-trial').textContent).toContain('The first week, up to 10/01/2027, goes on your calendar straight away.');
    expect(screen.getByTestId('month-trial').textContent).toContain('If you cancel before then, the rest doesn’t go out.');
    expect(bar()).toContain('4 posts ready');
    fireEvent.click(screen.getByRole('button', { name: 'Approve the month' }));
    expect(screen.getByTestId('captions-approve-all-confirm').textContent).toContain('2 of them go on your calendar once your paid plan has started.');
    // each post says so on its own card too
    fireEvent.click(within(idea('i01')).getByTestId('month-idea-open'));
    expect(within(idea('i01')).queryByTestId('caption-after-trial')).toBeNull();
    fireEvent.click(within(idea('i02')).getByTestId('month-idea-open'));
    expect(within(idea('i02')).getAllByTestId('caption-approve')[0].textContent).toBe('Approve for Harbour Lane');
    expect(within(idea('i02')).getAllByTestId('caption-after-trial')[0].textContent).toContain('once your paid plan has started');
    // approved: two on the calendar, two waiting for the plan
    const [first, second] = [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')];
    first.posts = first.posts.map((p) => ({ ...p, status: 'APPROVED' as const }));
    second.posts = second.posts.map((p) => ({ ...p, status: 'APPROVED' as const, approvedAhead: '2027-01-02T10:00:00.000Z' }));
    reread(makeMonth({ approveTo: '2027-01-10', ideas: [first, second] }));
    expect(bar()).toContain('That’s your month. 4 posts approved.');
    expect(within(idea('i01')).queryByTestId('month-idea-ahead')).toBeNull();
    expect(within(idea('i02')).getAllByTestId('caption-status')[0].textContent).toBe('Approved for your paid plan');
    const line = within(idea('i02')).getAllByTestId('caption-approved')[0].textContent;
    expect(line).toContain('Not on your calendar yet');
    expect(line).toContain('once your paid plan has started');
    expect(line).not.toContain('Reload this page');
    // paid
    reread(makeMonth({ ideas: [first, { ...second, posts: second.posts.map((p) => ({ ...p, approvedAhead: null })) }] }));
    expect(screen.queryByTestId('month-trial')).toBeNull();
    expect(screen.queryByTestId('month-idea-ahead')).toBeNull();
  });

  it('counts only the posts that have somewhere to go when it says what waits for the plan', () => {
    mocks.channels.mockReturnValue({ data: { sandboxEnabled: false, realEnabled: true, channels: CHANNELS.slice(0, 1) } });
    show(makeMonth({ approveTo: '2027-01-10' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2 posts' }));
    const confirm = screen.getByTestId('captions-approve-all-confirm').textContent;
    expect(confirm).toContain('Schedule 2 posts');
    expect(confirm).toContain('1 of them goes on your calendar once your paid plan has started.');
    expect(confirm).toContain('2 posts have nowhere to go yet');
  });

  it('takes back a yes that waits for the paid plan, on every channel of the idea', async () => {
    const ahead = makeIdea('i02', '2027-01-14');
    ahead.posts = ahead.posts.map((p) => ({ ...p, status: 'APPROVED' as const, approvedAhead: '2027-01-02T10:00:00.000Z' }));
    show(makeMonth({ approveTo: '2027-01-10', ideas: [makeIdea('i01', '2027-01-05'), ahead] }));
    fireEvent.click(within(idea('i02')).getByRole('button', { name: 'Take back your yes to change it' }));
    await waitFor(() => expect(mocks.serverFetch.mock.calls.map(([path]) => path)).toEqual(['/ours/captions/i02-li/take-back', '/ours/captions/i02-ig/take-back']));
  });

  it('says when a post needs their yes again', () => {
    const [first, second] = [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')];
    second.posts[0].askAgain = true;
    show(makeMonth({ approveTo: '2027-01-10', ideas: [first, second] }));
    expect(screen.getByTestId('month-ask-again').textContent).toContain('1 post needs your yes again');
  });

  it('leaves out what we weren’t sure about until the owner says it is right', async () => {
    show(unsure(), later);
    expect(within(screen.getByTestId('month-unsure')).getByText(/12 mugs/)).toBeTruthy();
    expect(bar()).toContain('2 posts ready · 1 idea needs a yes from you');
    fireEvent.click(screen.getByRole('button', { name: 'Approve 2 posts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByTestId('month-idea-right'));
    // it stays where it is, so nothing moves under the owner
    expect(within(screen.getByTestId('month-unsure')).getByText('You’ve looked at these')).toBeTruthy();
    expect(bar()).toContain('4 posts ready');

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
    expect(bar()).toBe('4 posts readyApprove the month');
    const changed = unsure();
    changed.ideas[1].posts[0].version = 'i02-li@2';
    reread(changed);
    expect(bar()).toContain('2 posts ready · 1 idea needs a yes from you');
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

  it('never asks for a channel the owner has when posts can’t go onto real ones yet', () => {
    mocks.channels.mockReturnValue({ data: { sandboxEnabled: true, realEnabled: false, channels: [] } });
    show(makeMonth(), later);
    expect(screen.getByTestId('month-cant-schedule').textContent).toContain('You can’t schedule these from here yet');
    expect(screen.queryByRole('link', { name: 'Connect your channels to schedule them' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
  });

  it('leaves out posts whose time has passed, and says so', () => {
    vi.setSystemTime(new Date('2027-01-08T12:00:00.000Z'));
    show(makeMonth(), later);
    expect(screen.getByTestId('month-late').textContent).toBe('2 posts have passed their time, so they won’t go out.');
    expect(screen.getByRole('button', { name: 'Approve 2 posts' })).toBeTruthy();
    expect(within(idea('i01')).queryByTestId('month-idea-no')).toBeNull();
    expect(within(idea('i02')).getByTestId('month-idea-no')).toBeTruthy();
  });

  it('keeps this month on screen when the next one couldn’t be written', () => {
    const failed = (canWrite: boolean) => ({ next: next('2027-02-01', '2026-12-20', { canWrite, errorMessage: 'It stopped halfway.' }) });
    show(makeMonth(), failed(true));
    expect(screen.getByTestId('month-next-failed').textContent).toBe('Your next month stopped partway. It stopped halfway.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(bar()).toContain('4 posts ready');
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

describe('What the owner tells us since', () => {
  const news = (over: Partial<MonthNews> = {}): MonthNews => ({
    id: 'n01', text: 'We’re closed on Thursday', at: '2026-12-22T09:00:00.000Z', status: 'READY', errorMessage: null, needs: '', forUs: false, closure: false, ...over,
  });
  const change = (over: Partial<NewsChange> = {}): NewsChange => ({
    monthId: 'month-1', id: 'i02', title: 'Idea i02', date: '2027-01-14', why: ['You’re closed that day.'], off: false, goingOut: false, gone: false, kept: false, ...over,
  });
  const before = { id: 'month-0', monthStart: '2026-12-07', lastDay: '2027-01-03', writing: false, checking: false };
  const latest = () => screen.getByTestId('month-news-latest');
  const box = () => screen.getByLabelText(/^One line is enough/) as HTMLTextAreaElement;
  const tell = async (text: string) => {
    fireEvent.change(box(), { target: { value: text } });
    await act(async () => { fireEvent.click(screen.getByTestId('month-news-send')); });
  };
  // a post of i02's that is approved: on the calendar, or back in its drafts
  const wrong = (off: boolean) => (p: MonthPost): MonthPost => ({
    ...p, status: 'APPROVED', postId: `post-${p.id}`, madeWrong: ['You’re closed that day.'], calendar: { state: off ? 'DRAFT' : 'QUEUE', publishDate: p.scheduledFor, deleted: false, edited: false, text: p.text },
  });

  it('sends one line for the month on screen, once, and keeps it when it can’t be sent', async () => {
    const { loadLatest } = show(makeMonth(), later);
    expect((screen.getByTestId('month-news-send') as HTMLButtonElement).disabled).toBe(true);
    mocks.serverFetch.mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ message: 'We’re still working on the last thing.' }), clone() { return this; } });
    await tell('Closed on Thursday');
    expect(within(screen.getByTestId('month-news')).getByRole('alert').textContent).toContain('still working on the last thing');
    expect(box().value).toBe('Closed on Thursday');
    // what went wrong was about the last one
    fireEvent.change(box(), { target: { value: 'Closed on Thursda' } });
    expect(within(screen.getByTestId('month-news')).queryByRole('alert')).toBeNull();
    mocks.serverFetch.mockRejectedValueOnce(new Error('offline'));
    await tell('Closed on Thursday');
    expect(within(screen.getByTestId('month-news')).getByRole('alert').textContent).toContain('Reload this page to check');
    fireEvent.change(box(), { target: { value: 'Closed on Thursda' } });
    expect(within(screen.getByTestId('month-news')).getByRole('alert').textContent).toContain('Reload this page to check');
    await tell('Closed on Thursday');
    expect(box().value).toBe('');
    expect(loadLatest).toHaveBeenCalled();
    expect(mocks.serverFetch.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual(
      Array(3).fill(['/ours/month/news', { organizationId: ORG, monthId: 'month-1', text: 'Closed on Thursday' }])
    );
  });

  it('holds the approval while posts are checked against it, and reads again until that is done', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-12-23T12:00:00.000Z'));
    const { loadLatest, reread } = show(makeMonth({ news: [news({ status: 'WRITING' })] }), later);
    expect(latest().textContent).toContain('Writing about it and checking your other posts');
    expect(screen.queryByTestId('month-news-send')).toBeNull();
    expect(bar()).toContain('4 posts ready');
    expect(bar()).toContain('Checking them against what you told us');
    fireEvent.click(within(idea('i01')).getByTestId('month-idea-open'));
    expect(within(idea('i01')).getAllByTestId('caption-approve-later')[0].textContent).toContain('You can approve it in a minute or two');
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    // one that fails leaves the page as it is
    loadLatest.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { vi.advanceTimersByTime(5000); });
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(loadLatest).toHaveBeenCalledTimes(2);
    expect(idea('i01')).toBeTruthy();
    reread(makeMonth({ news: [news()] }));
    expect(screen.getByRole('button', { name: 'Approve the month' })).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(20_000); });
    expect(loadLatest).toHaveBeenCalledTimes(2);
  });

  it('shows the post about it, or what it needs first', () => {
    const own = makeIdea('n01', '2027-01-05', { title: 'Closed on Thursday' });
    const { reread } = show(makeMonth({ news: [news()], ideas: [own, makeIdea('i02', '2027-01-14')] }), later);
    expect(latest().textContent).toContain('You told us on Tue 22/12');
    expect(latest().textContent).toContain('We’ve written a post about it, waiting for your yes');
    expect(within(latest()).getByRole('link', { name: /Closed on Thursday/ }).getAttribute('href')).toBe('#month-n01');
    expect(latest().textContent).toContain('None of the other posts we’ve written needs to change.');
    reread(makeMonth({ news: [news()], ideas: [{ ...own, posts: own.posts.map((p) => ({ ...p, status: 'APPROVED' as const })) }] }));
    expect(latest().textContent).toContain('Your post about it');
    reread(makeMonth({ news: [news()], ideas: [{ ...own, posts: own.posts.map((p) => ({ ...p, status: 'REJECTED' as const })) }] }));
    expect(latest().textContent).toContain('You turned down the post about it.');
    reread(makeMonth({ news: [news({ needs: 'What is the offer?' })] }));
    expect(latest().textContent).toContain('tell us one more thing: What is the offer?');
    reread(makeMonth({ news: [news()] }));
    expect(latest().textContent).toContain('We didn’t write a post about this one');
    reread(makeMonth({ news: [news({ forUs: true })] }));
    expect(latest().textContent).toContain('This one stays between us, so there’s no post about it.');
    reread(makeMonth({ news: [news({ forUs: true, needs: 'Would you like nothing to go out for a few days?' })] }));
    expect(latest().textContent).toContain('Would you like nothing to go out for a few days? This one stays between us, so there’s no post about it.');
    expect(latest().textContent).not.toContain('Before we can post about it');
  });

  it('doesn’t hide what came of their own news behind a closure told on another screen', () => {
    const own = news({ needs: 'What’s the offer?' });
    const closure = news({ id: 'n02', text: 'Closed over Easter', closure: true, status: 'FAILED', errorMessage: 'That broke off.' });
    show(makeMonth({ canAddNews: false, newsFull: true, news: [closure, own] }), later);
    expect(latest().textContent).toContain('tell us one more thing: What’s the offer?');
    expect(latest().textContent).toContain('Closed over Easter');
    // sent again even when a month's own news is used up
    expect(within(latest()).getByRole('button', { name: 'Send it again' })).toBeTruthy();
  });

  it('still says that their own news broke off, and sends that again, once a closure has been checked', async () => {
    const own = news({ status: 'FAILED', errorMessage: 'We couldn’t finish that.' });
    const closure = { id: 'n02', text: 'Closed over Easter', closure: true };
    const { reread } = show(makeMonth({ news: [news({ ...closure, status: 'WRITING' }), own] }), later);
    const again = () => within(latest()).getByRole('button', { name: 'Send it again' }) as HTMLButtonElement;
    expect(latest().textContent).toContain('We couldn’t finish that.');
    expect(again().disabled).toBe(true);
    reread(makeMonth({ news: [news(closure), own] }));
    await act(async () => { fireEvent.click(again()); });
    expect(JSON.parse(mocks.serverFetch.mock.calls[0][1].body).text).toBe('We’re closed on Thursday');
  });

  it('says of every post it makes wrong whether it still goes out', () => {
    const { reread } = show(makeMonth({
      news: [news()],
      newsChanged: [
        change({ off: true }), change({ id: 'i03', title: 'Stuck', goingOut: true }), change({ id: 'i04', title: 'Out', gone: true }), change({ id: 'i05', title: 'Waiting' }),
        change({ id: 'i06', title: 'Moved', kept: true }),
      ],
      ideas: [makeIdea('i02', '2027-01-14')].map((x) => ({ ...x, posts: x.posts.map(wrong(true)) })),
    }), later);
    expect(screen.getByTestId('month-news-changed').textContent).toContain('5 posts need another look because of it');
    expect(Array.from(screen.getByTestId('month-news-changed').querySelectorAll('li'), (li) => li.textContent)).toEqual([
      'Idea i02You’re closed that day. Off your calendar until you’ve looked.Thu 14/01',
      'StuckYou’re closed that day. It’s still going out, because we couldn’t take it off your calendar.Thu 14/01',
      'OutYou’re closed that day. It had already gone out.Thu 14/01',
      'WaitingYou’re closed that day.Thu 14/01',
      'MovedYou’re closed that day. You changed it while we were checking, so it’s still on your calendar.Thu 14/01',
    ]);
    expect(idea('i02').textContent).toContain('We took this off your calendar');
    expect(bar()).toBe('Nothing is waiting for you. 1 idea off your calendar');
    // one channel's came off and the other's didn't
    const half = makeIdea('i02', '2027-01-14');
    half.posts = [wrong(true)(half.posts[0]), wrong(false)(half.posts[1])];
    reread(makeMonth({ news: [news()], newsChanged: [change({ off: true, goingOut: true })], ideas: [half] }));
    expect(idea('i02').textContent).toContain('it’s still going out on Instagram');
    expect(idea('i02').textContent).toContain('We couldn’t take it off for you.');
  });

  it('counts no post as approved that was deleted in the calendar or didn’t go out', () => {
    const inCalendar = (over: Record<string, unknown>) => (p: MonthPost): MonthPost => ({
      ...p, status: 'APPROVED', postId: `c-${p.id}`,
      calendar: { publishDate: p.scheduledFor, state: 'QUEUE', deleted: false, sandbox: false, ...(p.platform === 'instagram' ? over : {}) },
    });
    const ideasWith = (over: Record<string, unknown>) =>
      makeMonth({ ideas: makeMonth().ideas.map((x) => ({ ...x, posts: x.posts.map(inCalendar(over)) })) });
    const { reread } = show(ideasWith({ deleted: true }), later);
    expect(bar()).toContain('2 posts approved');
    expect(bar()).toContain('2 ideas off your calendar');
    expect(idea('i01').textContent).toContain('1 of 2 off your calendar');
    expect(idea('i01').textContent).toContain('Deleted in your calendarIt won’t go out.');
    reread(ideasWith({ state: 'ERROR' }));
    expect(bar()).toContain('2 posts approved');
    expect(bar()).toContain('2 ideas didn’t go out');
    expect(idea('i01').textContent).toContain('1 of 2 didn’t go out');
    expect(idea('i01').textContent).toContain('Something went wrong when it was due. Open it in your calendar');
  });

  it('doesn’t read the month again while it is being approved, which would stop that', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    let answer = (): void => undefined;
    mocks.serverFetch.mockImplementation(() => new Promise((resolve) => { answer = () => resolve(ok()); }));
    const { loadLatest } = show(makeMonth({ news: [news()], newsChanged: [change({ monthId: 'month-2' })] }), { others: [{ id: 'month-2', monthStart: '2027-02-01', lastDay: '2027-02-28', writing: true, checking: false }] });
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(loadLatest).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    await act(async () => { vi.advanceTimersByTime(30_000); });
    expect(loadLatest).toHaveBeenCalledTimes(1);
    // nor opens the other month, for the same reason
    fireEvent.click(within(screen.getByTestId('month-news-changed')).getByRole('button', { name: /Idea i02/ }));
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('still approving your posts'), 'warning');
    expect(mocks.month).not.toHaveBeenCalledWith('month-2');
    await act(async () => { answer(); });
  });

  it('reads the next month again while this month’s news is checked against it, and lets nothing leave it meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    mocks.serverFetch.mockImplementation(() => new Promise(() => undefined));
    const { loadLatest } = show(makeMonth({ canAddNews: false }), { ...later, others: [{ ...before, checking: true }] });
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(loadLatest).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('month-news-later')).toBeNull();
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect((screen.getByRole('button', { name: 'Open the month going out now' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps words being typed when their news makes the idea need a yes, or they open another month', async () => {
    const wrongSince = makeMonth({ news: [news()], ideas: [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')].map((x) =>
      x.id === 'i02' ? { ...x, posts: x.posts.map((p) => ({ ...p, madeWrong: ['You’re closed that day.'] })) } : x) });
    const { reread } = show(makeMonth(), { ...later, others: [before] });
    const card = () => within(idea('i02'));
    fireEvent.click(card().getByRole('button', { name: 'See or edit both' }));
    fireEvent.click(card().getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(card().getByRole('textbox'), { target: { value: 'My own words' } });
    reread(wrongSince);
    expect((card().getByRole('textbox') as HTMLTextAreaElement).value).toBe('My own words');
    expect(screen.queryByTestId('month-unsure')).toBeNull();
    expect(bar()).toMatch(/1 (idea )?needs a yes from you/);

    mocks.month.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Open that month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open the month going out now' }));
    expect(mocks.toast.mock.calls).toEqual(Array(2).fill([expect.stringContaining('not saved it yet'), 'warning']));
    expect(mocks.month).not.toHaveBeenCalledWith('month-0');
    expect((card().getByRole('textbox') as HTMLTextAreaElement).value).toBe('My own words');

    fireEvent.click(card().getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('month-unsure').contains(idea('i02'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Open that month' }));
    expect(mocks.month).toHaveBeenLastCalledWith('month-0');
  });

  it('asks for a yes to a waiting post it makes wrong, again when there is more of it', () => {
    const waiting = (...why: string[]) => makeMonth({ news: [news()], ideas: [makeIdea('i01', '2027-01-05'), makeIdea('i02', '2027-01-14')].map((x) =>
      x.id === 'i02' ? { ...x, posts: x.posts.map((p) => ({ ...p, madeWrong: why })) } : x) });
    const { reread } = show(waiting('You’re closed that day.'), later);
    expect(bar()).toContain('2 posts ready · 1 idea needs a yes from you');
    fireEvent.click(screen.getByTestId('month-idea-right'));
    expect(bar()).toContain('4 posts ready');
    reread(waiting('You’re closed that day.', 'The price went up.'));
    expect(bar()).toContain('2 posts ready · 1 idea needs a yes from you');
  });

  it('offers to send it again after a failure, and stops at a month’s worth', async () => {
    const failed = news({ status: 'FAILED', errorMessage: 'We couldn’t finish that.' });
    show(makeMonth({ news: [failed] }), later);
    expect(screen.getByTestId('month-news-failed').textContent).toContain('We couldn’t finish that.');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send it again' })); });
    expect(JSON.parse(mocks.serverFetch.mock.calls[0][1].body).text).toBe('We’re closed on Thursday');
    cleanup();
    show(makeMonth({ canAddNews: false, newsFull: true, news: Array.from({ length: 12 }, (_, i) => news({ id: `n${i}` })) }), later);
    expect(screen.getByTestId('month-news').textContent).toContain('all the news one month can take');
    expect(screen.queryByTestId('month-news-send')).toBeNull();
  });

  it('opens the month an email is about', () => {
    mocks.asked = 'month-0';
    show(makeMonth(), later);
    expect(mocks.month).toHaveBeenLastCalledWith('month-0');
  });

  it('goes between this month and the next while both are there', () => {
    show(makeMonth({ canAddNews: false }), { ...later, others: [before] });
    expect(screen.getByTestId('month-other').textContent).toContain('Posts from 07/12/2026 to 03/01/2027 are still going out.');
    // news is for the month going out now
    expect(screen.queryByTestId('month-news')).toBeNull();
    fireEvent.click(within(screen.getByTestId('month-news-now')).getByRole('button', { name: 'Open the month going out now' }));
    expect(mocks.month).toHaveBeenLastCalledWith('month-0');
    cleanup();
    show(makeMonth({ id: 'month-0', monthStart: before.monthStart, lastDay: before.lastDay, news: [news()], newsChanged: [change({ monthId: 'month-1' })] }), {
      ...later, others: [{ id: 'month-1', monthStart: '2027-01-04', lastDay: '2027-01-31', writing: true, checking: false }],
    });
    expect(screen.getByTestId('month-other').textContent).toContain('Your next month, from 04/01/2027, is being written.');
    expect(screen.getByTestId('month-news-later').textContent).toContain('Tell us once it’s ready');
    // a post it makes wrong in the next month opens that month
    fireEvent.click(within(screen.getByTestId('month-news-changed')).getByRole('button', { name: /Idea i02/ }));
    expect(mocks.month).toHaveBeenLastCalledWith('month-1');
  });
});
