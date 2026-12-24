// @vitest-environment jsdom
// OURS (2026-12-16): Check Calendar access with and without a profile.
// OURS: first-week promise, short-week notice and no-destination draft UI on the weekly posts screen.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, Fragment, type ReactNode } from 'react';
import useSWR from 'swr';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import type { Caption, CaptionChannel, CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';

const mocks = vi.hoisted(() => ({
  serverFetch: vi.fn(),
  profile: vi.fn(),
  week: vi.fn(),
  channels: vi.fn(),
  memory: vi.fn(),
  features: vi.fn(),
  featuresError: vi.fn(),
  overview: vi.fn(),
  brandKit: vi.fn(() => ({})),
  graphic: vi.fn((_props: { brandVersion: string | null }): null => null),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.serverFetch }));
// the card's translated words, in English (QA R12-004)
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/ours/captions/captions.hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gitroom/frontend/ours/captions/captions.hooks')>();
  return {
    ...actual,
    useCaptionWeek: () => mocks.week(),
    useCaptionChannels: () => mocks.channels(),
    useChannelChoices: () => ({ isLoading: false }),
  };
});
vi.mock('@gitroom/frontend/ours/profile/business.profile.hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gitroom/frontend/ours/profile/business.profile.hooks')>();
  return {
    ...actual,
    useBusinessProfile: () => mocks.profile(),
  };
});
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({
  BRAND_KIT_KEY: 'ours-brand-kit',
  useBrandKit: () => mocks.brandKit(),
}));
vi.mock('@gitroom/frontend/ours/memory/memory.hooks', () => ({
  useBrandMemory: () => mocks.memory(),
}));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanFeatures: () => ({ data: mocks.features(), error: mocks.featuresError() }),
  usePlanOverview: () => ({ data: mocks.overview() }),
}));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({ BrandKitPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/seasonal/uk.dates.panel', () => ({ UkDatesPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/blog/blog.card', () => ({ BlogPostsPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/photos/photos.panel', () => ({ PhotosPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/graphics/caption.graphic', () => ({
  CaptionGraphic: (props: { brandVersion: string | null }) => mocks.graphic(props),
}));
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
      h('a', { href, ...rest, 'data-prefetch': String(prefetch) }, children),
  };
});

import { CaptionsPage } from '@gitroom/frontend/ours/captions/captions.page';
import { PHOTOS_KEY } from '@gitroom/frontend/ours/photos/photos.hooks';

const NEXT_WEEK_START = '2026-12-14';
const SANDBOX_CHANNEL: CaptionChannel = { id: 'sandbox-1', name: 'Sandbox · Bakery', identifier: 'sandbox', platform: null, choose: null };
const FACEBOOK_CHANNEL: CaptionChannel = { id: 'facebook-1', name: 'Harbour Lane Page', identifier: 'facebook', platform: 'facebook', choose: null };
const setClipboard = (clipboard: unknown) => Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });

const makeCaption = (id: string, platform: Caption['platform'], day: string, over: Partial<Caption> = {}): Caption => ({
  id,
  version: `${id}@2026-12-12T09:00:00.000Z`,
  platform,
  scheduledFor: `${day}T12:30:00.000Z`,
  theme: 'Spotlight: Sourdough loaves',
  text: 'Harbour Lane Bakery bakes fresh sourdough loaves each morning.',
  facts: [{ field: 'businessName', value: 'Harbour Lane Bakery' }],
  status: 'PENDING_APPROVAL',
  channelId: null,
  postId: null,
  calendar: null,
  approvedAt: null,
  editedAt: null,
  rejectedAt: null,
  rejectReason: null,
  rewritesLeft: 5,
  previousText: null,
  maxLength: 2000,
  notInProfile: [],
  graphic: { choice: 'auto', layout: null, size: null, path: null, profileVersion: null, brandVersion: null },
  ...over,
});

const makeWeek = (captions: Caption[], over: Partial<CaptionWeek> = {}): CaptionWeek => ({
  id: 'week-1',
  weekStart: NEXT_WEEK_START,
  timezone: 'Europe/London',
  status: 'READY',
  errorMessage: null,
  demo: false,
  droppedCount: 0,
  preferences: null,
  demoRewrites: false,
  maxRewrites: 5,
  minLeadMs: 300_000,
  captions,
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
  setUserTimezone('Europe/London');
  mocks.serverFetch.mockReset();
  mocks.brandKit.mockReset().mockReturnValue({});
  mocks.features.mockReset().mockReturnValue({ weeklyPosts: true });
  mocks.overview.mockReset().mockReturnValue(undefined);
  mocks.featuresError.mockReset();
  mocks.graphic.mockClear();
  mocks.profile.mockReturnValue({
    data: { profile: { status: 'READY' } },
    error: undefined,
    isLoading: false,
    mutate: vi.fn(),
  });
  mocks.week.mockReturnValue({
    data: { week: null, nextWeekStart: NEXT_WEEK_START },
    error: undefined,
    isLoading: false,
    mutate: vi.fn(),
  });
  mocks.channels.mockReturnValue({
    data: {
      sandboxEnabled: true,
      realEnabled: false,
      channels: [SANDBOX_CHANNEL],
    },
  });
  mocks.memory.mockReturnValue({
    data: { on: false, lastRun: null, lessons: [], switchedOff: [] },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setClipboard(undefined);
  setUserTimezone(null);
});

describe('CaptionsPage copy', () => {
  it('sets accurate expectations and links to /business-profile before writing the first week', () => {
    render(createElement(CaptionsPage));

    expect(screen.getByTestId('captions-heading').textContent).toBe('Your posts');
    const note = screen.getByTestId('captions-first-week-note');
    expect(note.textContent).toContain('We’ll write posts for up to five weekdays in the week starting Monday 14/12/2026');
    expect(note.textContent).toContain('in a version for each channel your plan includes, starting with the ones you’ve connected');
    expect(note.textContent).toContain('edit and copy drafts without connecting an account');
    expect(note.textContent).toContain('doesn’t schedule or publish');
    expect(note.textContent).toContain('what to approve');
    expect(note.textContent).toContain('use UK dates for ideas');
    expect(note.textContent).toContain('just one day of drafts');
    expect(note.textContent).toContain('another service or the area you cover');
    expect(note.textContent).toContain('A shorter finished week still uses one week of your allowance.');
    expect(note.textContent).not.toContain('a post for each weekday');

    expect(within(note).getByRole('link', { name: 'Write your own post in Calendar' }).getAttribute('href')).toBe('/launches');
    const profileLink = screen.getByTestId('captions-review-profile-link');
    const writeButton = screen.getByRole('button', { name: 'Write next week’s posts' });
    expect(profileLink.getAttribute('href')).toBe('/business-profile');
    expect(profileLink.compareDocumentPosition(writeButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it.each([true, false, undefined, 'true'])('only labels a confirmed template mode before spending a week (%s)', (hint) => {
    mocks.week.mockReturnValue({
      data: { week: null, nextWeekStart: NEXT_WEEK_START, nextWeekUsesTemplates: hint },
    });
    render(createElement(CaptionsPage));
    const button = screen.getByRole('button', { name: 'Write next week’s posts' });
    if (hint === true) {
      const label = screen.getByTestId('captions-template-hint');
      expect(label.textContent).toContain('currently use templates');
      expect(label.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } else {
      expect(screen.queryByTestId('captions-template-hint')).toBeNull();
      expect(document.body.textContent).not.toMatch(/template|written by AI/i);
    }
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps the saved writer independent when the next writer changes (saved demo %s)', (demo) => {
    const caption = makeCaption('c-1', 'facebook', '2026-12-07', {
      facts: [{ field: 'seasonal', value: 'Christmas Day' }],
    });
    const week = makeWeek([caption], { weekStart: '2026-12-07', demo, demoRewrites: !demo });
    mocks.week.mockReturnValue({
      data: { week, nextWeekStart: NEXT_WEEK_START, nextWeekUsesTemplates: !demo },
    });
    render(createElement(CaptionsPage));
    expect(!!screen.queryByTestId('captions-template-hint')).toBe(!demo);
    expect(!!screen.queryByTestId('caption-written-by-ai')).toBe(!demo);
    const notice = screen.queryByTestId('captions-demo-notice');
    expect(!!notice).toBe(demo);
    if (demo) expect(notice!.textContent).toContain('templates with your profile and UK dates');
  });

  it('keeps the saved template label without a writer hint or a UK date', () => {
    const week = makeWeek([makeCaption('c-1', 'facebook', '2026-12-07')], {
      weekStart: '2026-12-07', demo: true, demoRewrites: true,
    });
    mocks.week.mockReturnValue({ data: { week, nextWeekStart: NEXT_WEEK_START } });
    render(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-demo-notice').textContent).toBe('Drafted from templates with your business profile.');
    expect(screen.getByRole('button', { name: 'Write next week’s posts' })).toBeTruthy();
    expect(screen.queryByTestId('captions-template-hint')).toBeNull();
    expect(screen.queryByTestId('caption-written-by-ai')).toBeNull();
  });

  it('shows the template hint alongside a retry and keeps the failure visible', () => {
    const week = makeWeek([], { status: 'FAILED', errorMessage: 'Writing took too long.' });
    mocks.week.mockReturnValue({
      data: { week, nextWeekStart: NEXT_WEEK_START, nextWeekUsesTemplates: true },
    });
    render(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-template-hint').textContent).toContain('currently use templates');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Writing took too long.');
    expect(screen.queryByTestId('captions-demo-notice')).toBeNull();
  });

  it('omits empty draft instructions and destinations but keeps channel failures visible', () => {
    mocks.week.mockReturnValue({
      data: { week: makeWeek([], { demo: true }), nextWeekStart: NEXT_WEEK_START, nextWeekUsesTemplates: true },
    });
    mocks.channels.mockReturnValue({ error: new Error('unavailable') });
    render(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-summary').textContent).toContain('No drafts saved');
    expect(screen.getByRole('button', { name: 'Retry channels' })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/templates|0 of 5|edit and copy/);
    expect(screen.queryByTestId('captions-review-bar')).toBeNull();
    expect(screen.queryByTestId('captions-channel-note')).toBeNull();
  });

  it('explains a short week without blaming missing facts alone or promising to fill the next week', () => {
    const captions = [
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-14'),
      makeCaption('c-3', 'linkedin', '2026-12-14'),
    ];
    mocks.week.mockReturnValue({
      data: { week: makeWeek(captions), nextWeekStart: NEXT_WEEK_START },
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });

    render(createElement(CaptionsPage));

    expect(screen.getByTestId('captions-heading').textContent).toBe('Your posts for the week of Monday 14/12/2026');
    expect(screen.getByTestId('captions-summary').textContent).toContain('3 of 3 posts are waiting for your approval.');

    const notice = screen.getByTestId('captions-short-week-notice');
    expect(notice.textContent).toContain('This week covers 1 of 5 weekdays.');
    expect(notice.textContent).toContain('Our checks can reduce the total');
    expect(notice.textContent).toContain('For more ideas, add details');
    expect(notice.textContent).not.toContain('Your profile had enough');
    expect(notice.textContent).not.toContain('to fill the week next time');
    expect(within(notice).getByRole('link', { name: 'business profile' }).getAttribute('href')).toBe('/business-profile');
  });

  it('hides the short-week notice when all five weekdays are covered', () => {
    const captions = [
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'facebook', '2026-12-15'),
      makeCaption('c-3', 'facebook', '2026-12-16'),
      makeCaption('c-4', 'facebook', '2026-12-17'),
      makeCaption('c-5', 'facebook', '2026-12-18'),
    ];
    mocks.week.mockReturnValue({
      data: { week: makeWeek(captions), nextWeekStart: NEXT_WEEK_START },
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });

    render(createElement(CaptionsPage));

    expect(screen.queryByTestId('captions-short-week-notice')).toBeNull();
  });

  it('keeps the setup link when the business profile is not ready yet', () => {
    mocks.profile.mockReturnValue({
      data: { profile: null },
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });

    render(createElement(CaptionsPage));

    expect(screen.getByRole('link', { name: 'Open Calendar' }).getAttribute('href')).toBe('/launches');
    expect(screen.getByTestId('captions-profile-link').getAttribute('href')).toBe('/business-profile');
    expect(screen.queryByTestId('captions-first-week-note')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
  });
});

describe('CaptionsPage channel and manual draft states', () => {
  const renderWeek = (captions: Caption[], channels: unknown) => {
    mocks.week.mockReturnValue({ data: { week: makeWeek(captions), nextWeekStart: NEXT_WEEK_START }, error: undefined, isLoading: false, mutate: vi.fn(), loadLatest: vi.fn() });
    mocks.channels.mockReturnValue(channels);
    return render(createElement(CaptionsPage));
  };
  const calendarHref = (root: HTMLElement) => within(root).getByRole('link', { name: 'your calendar' }).getAttribute('href');
  const tabs = () => screen.queryAllByRole('tab').map((el) => el.textContent);
  const absent = (root: HTMLElement | null, ...ids: string[]) =>
    ids.forEach((id) => expect((root ? within(root) : screen).queryByTestId(id)).toBeNull());

  it.each([
    { label: 'loading', channels: { data: undefined, isLoading: true } },
    { label: 'failed', channels: { data: undefined, error: new Error('load failed'), isLoading: false } },
    { label: 'failed refresh with a cached destination', channels: { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] }, error: new Error('refresh failed') } },
    { label: 'flags off', channels: { data: { sandboxEnabled: false, realEnabled: false, channels: [] } } },
    { label: 'flags off with stale channel', channels: { data: { sandboxEnabled: false, realEnabled: false, channels: [SANDBOX_CHANNEL] } } },
    { label: 'sandbox flag on with no channels', channels: { data: { sandboxEnabled: true, realEnabled: false, channels: [] } } },
  ])('lets the owner copy without a calendar or channel when $label', async ({ channels }) => {
    const captions = [makeCaption('c-1', 'facebook', '2026-12-14'), makeCaption('c-2', 'instagram', '2026-12-15'), makeCaption('c-3', 'linkedin', '2026-12-16')];
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    renderWeek(captions, channels);

    const summary = screen.getByTestId('captions-summary').textContent || '';
    expect(summary).toContain('3 drafts saved');
    expect(summary).not.toContain('approval');
    expect(summary).not.toContain('Sandbox');

    const note = screen.getByTestId('captions-channel-note');
    expect(note.textContent).toContain('Copy text');
    expect(note.textContent).toContain('doesn’t schedule or publish');
    expect(note.textContent).not.toContain('Sandbox');
    expect(note.textContent).toContain('your social app');
    expect(within(note).queryByRole('link')).toBeNull();
    expect(tabs()).toEqual(['All 3', 'Saved drafts 3', 'Rejected 0']);
    absent(null, 'captions-progress', 'captions-approve-all', 'caption-approve', 'caption-no-channel');
    expect(screen.getAllByTestId('caption-status').map((el) => el.textContent)).toEqual(['Saved draft', 'Saved draft', 'Saved draft']);

    await act(async () => {
      fireEvent.click(screen.getAllByTestId('caption-copy')[0]);
    });
    expect(writeText).toHaveBeenCalledWith(captions[0].text);
    const copyStatus = screen.getAllByTestId('caption-copy-status')[0];
    expect(copyStatus.textContent).toContain('Copied');
    expect(copyStatus.textContent).not.toContain('calendar');
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('follows a focused Copy text across late channel reads without taking focus back from the owner', () => {
    const { rerender } = renderWeek([makeCaption('c-1', 'facebook', '2026-12-14')], { isLoading: true });
    const linked = { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } };
    const copy = () => screen.getByTestId('caption-copy');
    fireEvent.click(screen.getByTestId('caption-edit'), { detail: 0 });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    cancel.focus();
    fireEvent.click(cancel, { detail: 0 });
    expect(document.activeElement).toBe(copy());

    mocks.channels.mockReturnValue(linked);
    rerender(createElement(CaptionsPage));
    expect(screen.getByTestId('caption-approve')).toBeTruthy();
    expect(document.activeElement).toBe(copy());
    mocks.channels.mockReturnValue({ ...linked, error: new Error('refresh failed') });
    rerender(createElement(CaptionsPage));
    expect(screen.queryByTestId('caption-approve')).toBeNull();
    expect(document.activeElement).toBe(copy());

    const elsewhere = screen.getAllByRole('tab')[0];
    elsewhere.focus();
    mocks.channels.mockReturnValue(linked);
    rerender(createElement(CaptionsPage));
    expect(document.activeElement).toBe(elsewhere);
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('copies the saved edit on a manual week without making an approval request', async () => {
    const writeText = vi.fn(async () => {});
    setClipboard({ writeText });
    const draft = makeCaption('c-1', 'facebook', '2026-12-14');
    const { rerender } = renderWeek([draft], { data: { realEnabled: false, sandboxEnabled: false, channels: [] } });
    const text = 'Sourdough loaves are ready every morning.';
    const week = mocks.week();
    // a post's own change reloads the week without the error screen (QA R13-001)
    week.loadLatest.mockImplementation(async () => {
      mocks.week.mockReturnValue({ ...week, data: { ...week.data, week: makeWeek([{ ...draft, text }]) } });
      rerender(createElement(CaptionsPage));
    });
    mocks.serverFetch.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId('caption-edit'));
    fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: text } });
    absent(null, 'caption-copy', 'caption-approve');
    await act(async () => { fireEvent.click(screen.getByTestId('caption-edit-save')); });
    await act(async () => { fireEvent.click(screen.getByTestId('caption-copy')); });
    expect(writeText).toHaveBeenCalledWith(text);
    expect(mocks.serverFetch).toHaveBeenCalledTimes(1);
    expect(mocks.serverFetch).toHaveBeenCalledWith('/ours/captions/c-1/text', expect.objectContaining({ method: 'PUT' }));
  });

  // QA R08-003: two channels renamed to the same name looked identical. The
  // server works out the suffix over all the organisation's channels, as the
  // Calendar does, so the page shows it as sent rather than renumbering the
  // channels it was given.
  it("shows the server's suffix for two channels of the same name in the picker, the approve button and the Approve all question", () => {
    const captions = [makeCaption('c-1', 'facebook', '2026-12-14'), makeCaption('c-2', 'facebook', '2026-12-15')];
    renderWeek(captions, { data: {
      sandboxEnabled: true, realEnabled: false,
      channels: [
        // '3': a disabled channel of the same name, left out here, is '2'
        { ...SANDBOX_CHANNEL, id: 'sandbox-c', name: 'Fog Blue', suffix: '3' },
        { ...SANDBOX_CHANNEL, id: 'sandbox-a', name: 'Fog Blue', suffix: null },
      ],
    } });
    const picker = screen.getByRole('combobox') as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => [o.value, o.textContent])).toEqual([
      ['sandbox-c', 'Fog Blue (3)'],
      ['sandbox-a', 'Fog Blue'],
    ]);
    expect(screen.getAllByTestId('caption-approve')[0].textContent).toBe('Approve and schedule on Fog Blue (3)');
    fireEvent.change(picker, { target: { value: 'sandbox-a' } });
    expect(screen.getAllByTestId('caption-approve').map((b) => b.textContent)).toEqual([
      'Approve and schedule on Fog Blue', 'Approve and schedule on Fog Blue',
    ]);
    fireEvent.change(picker, { target: { value: 'sandbox-c' } });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    expect(screen.getByTestId('captions-approve-all-confirm').textContent).toContain('Schedule 2 posts on Fog Blue (3)?');
    // routing stays by id
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('names two real channels of the same name by their suffixes, and a Sandbox one in the same brackets as "test only"', () => {
    const captions = [makeCaption('c-1', 'facebook', '2026-12-14')];
    renderWeek(captions, { data: {
      sandboxEnabled: true, realEnabled: true,
      channels: [
        { ...FACEBOOK_CHANNEL, id: 'fb-1', suffix: 'harbourlane' },
        { ...FACEBOOK_CHANNEL, id: 'fb-2', suffix: 'harbourlanecafe' },
        { ...SANDBOX_CHANNEL, id: 'sbx-2', name: 'Fog Blue', suffix: '2' },
        { ...SANDBOX_CHANNEL, id: 'sbx-1', name: 'Harbour Lane Page', suffix: null },
      ],
    } });
    const picker = screen.getByRole('combobox', { name: 'Facebook posts go to' }) as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.textContent)).toEqual([
      'Harbour Lane Page (harbourlane)', 'Harbour Lane Page (harbourlanecafe)',
      'Fog Blue (2, test only)', 'Harbour Lane Page (test only)',
    ]);
    fireEvent.change(picker, { target: { value: 'fb-2' } });
    expect(screen.getByTestId('caption-approve').textContent).toBe('Approve and schedule on Harbour Lane Page (harbourlanecafe)');
    // a Sandbox channel named like a real one stays marked as a test on the approve button
    fireEvent.change(picker, { target: { value: 'sbx-1' } });
    expect(screen.getByTestId('caption-approve').textContent).toBe('Approve and schedule on Harbour Lane Page (test only)');
  });

  it('resets the filter, selected channel and approval summary when a different week loads', async () => {
    const captions = [makeCaption('c-1', 'facebook', '2026-12-14')];
    const { rerender } = renderWeek(captions, { data: {
      sandboxEnabled: true, realEnabled: false,
      channels: [SANDBOX_CHANNEL, { ...SANDBOX_CHANNEL, id: 'second', name: 'Sandbox · Deli' }],
    } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'second' } });
    fireEvent.click(screen.getByTestId('captions-filter-REJECTED'));
    mocks.serverFetch.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('1 post');
    mocks.week.mockReturnValue({ data: { week: makeWeek(captions, { id: 'week-2' }), nextWeekStart: NEXT_WEEK_START } });
    rerender(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-filter-all').getAttribute('aria-selected')).toBe('true');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe(SANDBOX_CHANNEL.id);
    absent(null, 'captions-approve-all-result');
  });

  it('selects the saved words when the browser cannot copy and needs no connected account', async () => {
    const draft = makeCaption('c-1', 'facebook', '2026-12-14');
    setClipboard({ writeText: async () => { throw new Error('denied'); } });
    renderWeek([draft], { data: { sandboxEnabled: true, realEnabled: false, channels: [] } });
    await act(async () => { fireEvent.click(screen.getByTestId('caption-copy')); });
    expect(window.getSelection()?.toString()).toBe(draft.text);
    const status = screen.getByTestId('caption-copy-status');
    expect(status.textContent).toContain('copy them yourself');
    expect(status.textContent).not.toContain('calendar');
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('keeps batch progress and a partial result when the channel refresh fails', async () => {
    const channels = { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } };
    const { rerender } = renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
      makeCaption('c-3', 'linkedin', '2026-12-16'),
    ], channels);
    let completeSecond!: (res: Response) => void;
    const second = new Promise<Response>((resolve) => { completeSecond = resolve; });
    mocks.serverFetch.mockResolvedValueOnce({ ok: true }).mockReturnValueOnce(second);
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);

    mocks.channels.mockReturnValue({ ...channels, error: new Error('refresh failed') });
    rerender(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-approve-all-progress').textContent).toContain('2 of 3');
    absent(null, 'captions-approve-all', 'caption-approve');
    await act(async () => {
      completeSecond(new Response(JSON.stringify({ message: 'Plan limit reached.' }), { status: 403 }));
    });
    expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('scheduled 1 post');
    expect(screen.getByTestId('captions-approve-all-limit').textContent).toContain('Plan limit reached.');
    absent(null, 'captions-approve-all', 'caption-approve');
    mocks.channels.mockReturnValue(channels);
    rerender(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-approve-all-limit').textContent).toContain('2 posts are still waiting');
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
  });

  it('keeps earlier failures and counts every unscheduled post at a plan limit', async () => {
    renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
      makeCaption('c-3', 'linkedin', '2026-12-16'),
    ], { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    mocks.serverFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Shorten this post.' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Plan limit reached.' }), { status: 403 }));
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(screen.getByTestId('captions-approve-all-limit').textContent).toContain('3 posts are still waiting');
    const result = screen.getByTestId('captions-approve-all-result').textContent;
    expect(result).toContain('Shorten this post.');
    expect(result?.match(/Plan limit reached/g)).toHaveLength(1);
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
  });

  // QA R11-003: only a refusal of that one post (400) lets the rest go on
  it.each([404, 409, 401, 429])('stops "Approve all" at a %s refusal and approves nothing more', async (status) => {
    renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
      makeCaption('c-3', 'linkedin', '2026-12-16'),
    ], { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    mocks.serverFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Shorten this post.' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Caption not found' }), { status }))
      .mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
    const result = screen.getByTestId('captions-approve-all-result').textContent;
    expect(result).toContain('Shorten this post.');
    expect(result).toContain('Caption not found');
    expect(result).not.toContain('scheduled');
    expect(screen.getByTestId('captions-approve-all-halted').textContent).toContain('still waiting for you');
  });

  it('says nothing about posts after it when the last post is refused', async () => {
    renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
    ], { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    mocks.serverFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Shorten this post.' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Caption not found' }), { status: 404 }));
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('Caption not found');
    expect(screen.queryByTestId('captions-approve-all-halted')).toBeNull();
  });

  // QA R11-003: a brand kit saved on this page redraws the pictures at once,
  // before the posts' versions reload
  // QA R22-004: focus fell to the page, and Tab reached "Yes, approve all"
  // without the count or the destination
  it('focuses the "Approve all" question, reads it with Yes, and hands focus back on Cancel', () => {
    renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
    ], { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    const question = document.activeElement as HTMLElement;
    expect(question.textContent).toMatch(/^Schedule 2 posts on .+\?/);
    expect(screen.getByTestId('captions-approve-all-yes').getAttribute('aria-describedby')).toBe(question.id);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByTestId('captions-approve-all'));
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it('closes an open "Approve all" confirmation when the brand kit changes', () => {
    const kit = { colour: '#123456', chosen: true, hasLogo: false, updatedAt: '2026-12-01T09:00:00Z' };
    mocks.brandKit.mockReturnValue({ data: kit });
    const { rerender } = renderWeek([
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
    ], { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    expect(screen.getByTestId('captions-approve-all-confirm')).toBeTruthy();
    // the same kit again keeps it open
    mocks.brandKit.mockReturnValue({ data: { ...kit } });
    rerender(createElement(CaptionsPage));
    expect(screen.getByTestId('captions-approve-all-confirm')).toBeTruthy();
    mocks.brandKit.mockReturnValue({ data: { ...kit, colour: '#654321', updatedAt: '2026-12-12T11:59:00Z' } });
    rerender(createElement(CaptionsPage));
    expect(screen.queryByTestId('captions-approve-all-confirm')).toBeNull();
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it.each(['lost channel', 'lost and recovered', 'different channel', 'unmounted'])(
    'finishes only the pending request if the batch changes (%s)',
    async (change) => {
      const channels = { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } };
      const { rerender, unmount } = renderWeek([
        makeCaption('c-1', 'facebook', '2026-12-14'),
        makeCaption('c-2', 'instagram', '2026-12-15'),
        makeCaption('c-3', 'linkedin', '2026-12-16'),
      ], channels);
      const mutate = mocks.week().mutate;
      let finish!: (res: Response) => void;
      const second = new Promise<Response>((resolve) => { finish = resolve; });
      mocks.serverFetch.mockResolvedValueOnce({ ok: true }).mockReturnValueOnce(second).mockResolvedValue({ ok: true });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
      if (change === 'unmounted') {
        unmount();
      } else {
        mocks.channels.mockReturnValue(change === 'different channel'
          ? { data: { ...channels.data, channels: [{ ...SANDBOX_CHANNEL, id: 'replacement' }] } }
          : { ...channels, error: new Error('refresh failed') });
        rerender(createElement(CaptionsPage));
        if (change === 'lost and recovered') {
          mocks.channels.mockReturnValue(channels);
          rerender(createElement(CaptionsPage));
        }
      }
      await act(async () => { finish(new Response()); });
      expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
      expect(mutate).toHaveBeenCalledTimes(change === 'unmounted' ? 0 : 1);
      if (change !== 'unmounted') {
        const message = screen.getByTestId('captions-approve-all-result').textContent;
        expect(message).toContain('scheduled 2 posts');
        expect(message).toContain('stopped');
      }
    }
  );

  it('requires a new confirmation when the channel recovers or the chosen destination changes', () => {
    const channels = { data: { sandboxEnabled: true, realEnabled: false, channels: [
      SANDBOX_CHANNEL, { ...SANDBOX_CHANNEL, id: 'second', name: 'Sandbox · Deli' },
    ] } };
    const { rerender } = renderWeek([makeCaption('c-1', 'facebook', '2026-12-14')], channels);
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    mocks.channels.mockReturnValue({ error: new Error('offline') });
    rerender(createElement(CaptionsPage));
    mocks.channels.mockReturnValue(channels);
    rerender(createElement(CaptionsPage));
    absent(null, 'captions-approve-all-yes');
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'second' } });
    absent(null, 'captions-approve-all-yes');
    expect(mocks.serverFetch).not.toHaveBeenCalled();
  });

  it.each([0, 502, 504])('stops on an uncertain approval response (%i) and refreshes once', async (status) => {
    const mutate = vi.fn().mockResolvedValue(undefined);
    const captions = [
      makeCaption('c-1', 'facebook', '2026-12-14'),
      makeCaption('c-2', 'instagram', '2026-12-15'),
      makeCaption('c-3', 'linkedin', '2026-12-16'),
    ];
    mocks.week.mockReturnValue({ data: { week: makeWeek(captions), nextWeekStart: NEXT_WEEK_START }, mutate });
    mocks.channels.mockReturnValue({ data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    mocks.serverFetch.mockResolvedValueOnce({ ok: true });
    if (status) mocks.serverFetch.mockResolvedValueOnce(new Response(null, { status }));
    else mocks.serverFetch.mockRejectedValueOnce(new Error('offline'));
    mocks.serverFetch.mockResolvedValue({ ok: true });
    render(createElement(CaptionsPage));
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });

    absent(null, 'captions-approve-all-progress', 'captions-approve-all-limit');
    const message = screen.getByTestId('captions-approve-all-result').textContent;
    expect(message).toContain('scheduled 1 post');
    expect(message).toContain('couldn’t confirm');
    expect(message).toContain('Instagram');
    expect(message).toContain('calendar');
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
  });

  it('reloads the photos after "Approve all" too, once the posts are read, so words on one follow the brand kit', async () => {
    let postsRead!: () => void;
    const read = new Promise<void>((resolve) => { postsRead = resolve; });
    const readPhotos = vi.fn(async () => ({ on: false }));
    const Photos = (): null => {
      useSWR(PHOTOS_KEY, readPhotos, { dedupingInterval: 0 });
      return null;
    };
    const captions = [makeCaption('c-1', 'facebook', '2026-12-14'), makeCaption('c-2', 'instagram', '2026-12-15')];
    mocks.week.mockReturnValue({ data: { week: makeWeek(captions), nextWeekStart: NEXT_WEEK_START }, mutate: () => read });
    mocks.channels.mockReturnValue({ data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    mocks.serverFetch.mockResolvedValue({ ok: true });
    render(createElement(Fragment, null, createElement(Photos), createElement(CaptionsPage)));
    await waitFor(() => expect(readPhotos).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(mocks.serverFetch).toHaveBeenCalledTimes(2);
    expect(readPhotos).toHaveBeenCalledTimes(1);
    postsRead();
    await waitFor(() => expect(readPhotos).toHaveBeenCalledTimes(2));
  });

  it('retains linked Sandbox and real-channel approval workflows', () => {
    const captions = [
      makeCaption('c-1', 'facebook', '2026-12-14', { notInProfile: ['20% off'], previousText: 'Earlier draft.' }),
      makeCaption('c-2', 'instagram', '2026-12-15'),
    ];
    renderWeek(captions, { data: { sandboxEnabled: true, realEnabled: false, channels: [SANDBOX_CHANNEL] } });
    expect(screen.getByTestId('captions-summary').textContent).toContain('waiting for your approval');
    expect((within(screen.getByTestId('captions-channel-note')).getByRole('combobox') as HTMLSelectElement).value).toBe('sandbox-1');
    expect(screen.getByTestId('captions-progress').textContent).toContain('0 of 2 approved');
    expect(tabs()).toEqual(['All 2', 'Waiting 2', 'Approved 0', 'Rejected 0']);
    expect(screen.getByTestId('captions-approve-all').textContent).toBe('Approve all 2 waiting');
    expect(screen.getAllByTestId('caption-approve')[0].textContent).toContain('Sandbox · Bakery');
    expect(screen.getByTestId('caption-check-note').textContent).toContain('Check before approving');
    expect(screen.getByTestId('caption-previous').textContent).toContain('Approve it as usual');

    cleanup();
    renderWeek(captions, { data: { sandboxEnabled: false, realEnabled: true, channels: [] } });
    expect(screen.getByTestId('captions-summary').textContent).toContain('2 drafts saved');
    expect(calendarHref(screen.getByTestId('captions-channel-note'))).toBe('/launches');
    expect(tabs()).toEqual(['All 2', 'Saved drafts 2', 'Rejected 0']);
    absent(null, 'captions-approve-all', 'caption-approve');

    cleanup();
    renderWeek(captions, { data: { sandboxEnabled: false, realEnabled: true, channels: [FACEBOOK_CHANNEL] } });
    expect(screen.getByTestId('captions-channel-note').textContent).toContain('Where posts go');
    expect((within(screen.getByTestId('captions-destination-facebook')).getByRole('combobox') as HTMLSelectElement).value).toBe('facebook-1');
    expect(calendarHref(screen.getByTestId('captions-destination-instagram'))).toBe('/launches');
    expect(screen.getByTestId('captions-approve-all').textContent).toBe('Approve all 1 waiting');
    const [fbCard, igCard] = screen.getAllByTestId('caption-card');
    expect((within(fbCard).getByTestId('caption-approve') as HTMLButtonElement).disabled).toBe(false);
    expect(within(fbCard).getByTestId('caption-approve').textContent).toContain('Harbour Lane Page');
    absent(igCard, 'caption-approve');
    expect(within(igCard).getByTestId('caption-no-channel').textContent).toContain('Instagram');
  });

  it('keeps manual card copy, hidden actions and disabled states accurate for mixed statuses', () => {
    renderWeek(
      [
        makeCaption('c-1', 'facebook', '2026-12-14', { notInProfile: ['20% off'], previousText: 'Earlier draft.', rewritesLeft: 0 }),
        makeCaption('c-2', 'instagram', '2026-12-15', { status: 'APPROVED', calendar: { publishDate: '2026-12-15T12:30:00.000Z', state: 'QUEUE', deleted: false, sandbox: true } }),
        makeCaption('c-3', 'linkedin', '2026-12-16', { status: 'REJECTED' }),
      ],
      { data: { sandboxEnabled: true, realEnabled: false, channels: [] } }
    );

    const summary = screen.getByTestId('captions-summary').textContent || '';
    expect(summary).toContain('1 of 3 posts is a saved draft');
    expect(summary).not.toContain('Nothing is');
    expect(screen.getByTestId('captions-channel-note').textContent).toContain('your social app');
    absent(null, 'captions-progress', 'captions-approve-all');
    expect(tabs()).toEqual(['All 3', 'Saved drafts 1', 'Approved 1', 'Rejected 1']);

    const [draftCard, approvedCard, rejectedCard] = screen.getAllByTestId('caption-card');
    expect(within(draftCard).getByTestId('caption-status').textContent).toBe('Saved draft');
    expect((within(draftCard).getByTestId('caption-copy') as HTMLButtonElement).disabled).toBe(false);
    expect((within(draftCard).getByTestId('caption-rewrite') as HTMLButtonElement).disabled).toBe(true);
    expect(within(draftCard).getByTestId('caption-check-note').textContent).toContain('Check before sharing');
    expect(within(draftCard).getByTestId('caption-previous').textContent).toContain('Copy it when you’re ready');
    expect(within(draftCard).getByTestId('caption-previous').textContent).not.toContain('Approve');
    absent(draftCard, 'caption-approve');

    expect(within(approvedCard).getByTestId('caption-status').textContent).toBe('Approved and scheduled');
    expect(within(approvedCard).getByTestId('caption-approved').textContent).toContain('Sandbox channel (test only)');
    absent(approvedCard, 'caption-copy', 'caption-approve', 'caption-edit', 'caption-reject');

    expect(within(rejectedCard).getByTestId('caption-status').textContent).toBe('Rejected');
    expect(rejectedCard.textContent).not.toContain('won’t be scheduled');
    expect((within(rejectedCard).getByTestId('caption-restore') as HTMLButtonElement).disabled).toBe(false);
    absent(rejectedCard, 'caption-copy', 'caption-approve', 'caption-edit', 'caption-rewrite');
  });

  it.each<{ label: string; statuses: Caption['status'][]; summary: string; noteText: string; progress: string | null; expectedTabs: string[] }>([
    { label: 'saved and rejected', statuses: ['PENDING_APPROVAL', 'PENDING_APPROVAL', 'REJECTED'], summary: '2 of 3 posts are saved drafts', noteText: 'Copy text', progress: null, expectedTabs: ['All 3', 'Saved drafts 2', 'Rejected 1'] },
    { label: 'all approved', statuses: ['APPROVED', 'APPROVED'], summary: 'All 2 posts are approved', noteText: 'approved posts', progress: 'All 2 posts approved', expectedTabs: ['All 2', 'Saved drafts 0', 'Approved 2', 'Rejected 0'] },
    { label: 'approved and rejected', statuses: ['APPROVED', 'REJECTED'], summary: '1 of 2 posts is approved', noteText: 'approved post', progress: '1 post approved', expectedTabs: ['All 2', 'Saved drafts 0', 'Approved 1', 'Rejected 1'] },
    { label: 'all rejected', statuses: ['REJECTED', 'REJECTED'], summary: 'All 2 drafts are rejected', noteText: 'Bring back', progress: null, expectedTabs: ['All 2', 'Saved drafts 0', 'Rejected 2'] },
    { label: 'empty week', statuses: [], summary: 'No drafts saved', noteText: '', progress: null, expectedTabs: [] },
  ])('keeps counts and guidance accurate for $label in manual mode', ({ statuses, summary, noteText, progress, expectedTabs }) => {
    const captions = statuses.map((status, i) => makeCaption(`c-${i}`, 'facebook', `2026-12-1${4 + i}`, { status }));
    renderWeek(captions, { data: { sandboxEnabled: false, realEnabled: false, channels: [] } });

    expect(screen.getByTestId('captions-summary').textContent).toContain(summary);
    if (noteText) {
      const note = screen.getByTestId('captions-channel-note');
      expect(note.textContent).toContain(noteText);
      if (statuses.includes('APPROVED')) expect(calendarHref(note)).toBe('/launches');
    } else {
      absent(null, 'captions-channel-note');
    }
    expect(tabs()).toEqual(expectedTabs);
    absent(null, 'captions-approve-all', 'caption-approve');
    if (progress) expect(screen.getByTestId('captions-progress').textContent).toContain(progress);
    else absent(null, 'captions-progress');
    if (statuses.includes('REJECTED')) expect((screen.getAllByTestId('caption-restore')[0] as HTMLButtonElement).disabled).toBe(false);
    if (!captions.length) {
      absent(null, 'captions-filter-empty');
    } else if (!statuses.includes('PENDING_APPROVAL')) {
      absent(null, 'caption-copy');
      fireEvent.click(screen.getByTestId('captions-filter-PENDING_APPROVAL'));
      expect(screen.getByTestId('captions-filter-empty').textContent).toContain('no saved drafts');
    }
  });
});

describe('graphic previews', () => {
  const shown = () => mocks.graphic.mock.calls.map(([props]) => props.brandVersion);
  const withWeek = () =>
    mocks.week.mockReturnValue({
      data: { week: makeWeek([makeCaption('c1', 'facebook', '2026-12-14')]), nextWeekStart: NEXT_WEEK_START },
      error: undefined,
      isLoading: false,
      mutate: vi.fn(),
    });
  const kit = { colour: '#123456', chosen: true, hasLogo: false, updatedAt: '2026-12-01' };

  it('wait for the brand kit, then use it', () => {
    withWeek();
    const view = render(createElement(CaptionsPage));
    expect(shown().length).toBeGreaterThan(0);
    expect(new Set(shown())).toEqual(new Set([null]));
    mocks.graphic.mockClear();
    // a new business's kit has no date yet
    mocks.brandKit.mockReturnValue({ data: { ...kit, colour: '#2F3B45', chosen: false, updatedAt: null } });
    view.rerender(createElement(CaptionsPage));
    expect(new Set(shown())).toEqual(new Set(['#2F3B45-null']));
  });

  it('keep the loaded brand kit when a later refresh fails', () => {
    withWeek();
    mocks.brandKit.mockReturnValue({ data: kit, error: new Error('refresh failed') });
    render(createElement(CaptionsPage));
    expect(shown().length).toBeGreaterThan(0);
    expect(new Set(shown())).toEqual(new Set(['#123456-2026-12-01']));
  });

  it('use the default look when the brand kit cannot be loaded', () => {
    withWeek();
    mocks.brandKit.mockReturnValue({ error: new Error('load failed') });
    render(createElement(CaptionsPage));
    expect(shown().length).toBeGreaterThan(0);
    expect(new Set(shown())).toEqual(new Set(['default']));
  });
});

// OURS (2026-12-23): Standard covers scheduling the owner's own posts
describe('on a plan without weekly posts', () => {
  const show = (week: CaptionWeek | null, features: { weeklyPosts: boolean } | null = { weeklyPosts: false }) => {
    mocks.features.mockReturnValue(features ?? undefined);
    mocks.week.mockReturnValue({
      data: { organizationId: 'org-1', week, nextWeekStart: '2026-12-21' },
      error: undefined, isLoading: false, isValidating: false, mutate: vi.fn(),
    });
    return render(createElement(CaptionsPage));
  };

  it.each([
    ['no week yet', null],
    ['a week that failed', makeWeek([], { status: 'FAILED', errorMessage: 'This plan covers scheduling your own posts only.' })],
  ])('says so and points to Calendar, offering nothing to press (%s)', (_name, week) => {
    show(week);
    expect(screen.getByTestId('captions-not-covered').textContent).toContain('Your plan covers scheduling your own posts');
    expect(screen.getByRole('link', { name: 'Open Calendar' }).getAttribute('href')).toBe('/launches');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  // QA R27-002: a new owner with no plan was told their plan covers scheduling
  it.each(['ended', 'trial-ended'])('says there is no plan yet and points to Plan and usage (%s)', (status) => {
    mocks.overview.mockReturnValue({ plan: { status } });
    show(null);
    const text = screen.getByTestId('captions-not-covered').textContent!;
    expect(text).toContain('You don’t have a plan at the moment, so you can’t schedule posts yet.');
    expect(text).not.toContain('Your plan covers');
    expect(screen.getByRole('link', { name: 'Open Plan and usage' }).getAttribute('href')).toBe('/plan');
    expect(screen.queryByRole('link', { name: 'Open Calendar' })).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('still shows a week written before, without offering the next one or a new version', () => {
    show(makeWeek([makeCaption('c1', 'facebook', '2026-12-14')]));
    expect(screen.getByTestId('captions-heading').textContent).toContain('14/12/2026');
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
    expect(screen.getByTestId('caption-edit')).toBeTruthy();
    expect(screen.queryByTestId('caption-rewrite')).toBeNull();
  });

  it('waits for the plan before offering anything, and hides nothing when that fails', () => {
    const week = makeWeek([makeCaption('c1', 'facebook', '2026-12-07')], { weekStart: '2026-12-07' });
    const view = show(week, null);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    mocks.featuresError.mockReturnValue(new Error('load failed'));
    view.rerender(createElement(CaptionsPage));
    expect(screen.getByRole('button', { name: 'Write next week’s posts' })).toBeTruthy();
    expect(screen.getByTestId('caption-rewrite')).toBeTruthy();
  });
});
