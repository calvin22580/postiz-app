// @vitest-environment jsdom
// OURS: first-week promise and short-week notice on the weekly posts screen.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type ReactNode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import type { Caption, CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';

const mocks = vi.hoisted(() => ({
  serverFetch: vi.fn(),
  profile: vi.fn(),
  week: vi.fn(),
  channels: vi.fn(),
  memory: vi.fn(),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.serverFetch }));
vi.mock('@gitroom/frontend/ours/captions/captions.hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gitroom/frontend/ours/captions/captions.hooks')>();
  return {
    ...actual,
    useCaptionWeek: () => mocks.week(),
    useCaptionChannels: () => mocks.channels(),
    useChannelChoices: () => ({ data: undefined, error: undefined, isLoading: false }),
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
  useBrandKit: () => ({ data: undefined }),
}));
vi.mock('@gitroom/frontend/ours/memory/memory.hooks', () => ({
  useBrandMemory: () => mocks.memory(),
}));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({ BrandKitPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/seasonal/uk.dates.panel', () => ({ UkDatesPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/blog/blog.card', () => ({ BlogPostsPanel: (): null => null }));
vi.mock('@gitroom/frontend/ours/graphics/caption.graphic', () => ({ CaptionGraphic: (): null => null }));
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
      h('a', { href, ...rest }, children),
  };
});

import { CaptionsPage } from '@gitroom/frontend/ours/captions/captions.page';

const NEXT_WEEK_START = '2026-12-14';

const makeCaption = (id: string, platform: Caption['platform'], day: string): Caption => ({
  id,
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
  graphic: { choice: 'auto', layout: null, size: null, path: null, profileVersion: null },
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
  setUserTimezone('Europe/London');
  mocks.serverFetch.mockReset();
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
      channels: [{ id: 'sandbox-1', name: 'Sandbox · Bakery', identifier: 'sandbox', platform: null, choose: null }],
    },
  });
  mocks.memory.mockReturnValue({
    data: { on: false, lastRun: null, lessons: [], switchedOff: [] },
  });
});

afterEach(() => {
  cleanup();
  setUserTimezone(null);
});

describe('CaptionsPage copy', () => {
  it('sets accurate expectations and links to /business-profile before writing the first week', () => {
    render(createElement(CaptionsPage));

    expect(screen.getByTestId('captions-heading').textContent).toBe('Your posts');
    const note = screen.getByTestId('captions-first-week-note');
    expect(note.textContent).toContain('We’ll write posts for up to five weekdays in the week starting Monday 14/12/2026');
    expect(note.textContent).toContain('in a version for each channel your plan includes, starting with the ones you’ve connected');
    expect(note.textContent).toContain('Nothing is posted until you approve it.');
    expect(note.textContent).toContain('fewer available facts can mean fewer days');
    expect(note.textContent).toContain('A shorter finished week still uses one week of your allowance.');
    expect(note.textContent).not.toContain('a post for each weekday');

    const profileLink = screen.getByTestId('captions-review-profile-link');
    const writeButton = screen.getByRole('button', { name: 'Write next week’s posts' });
    expect(profileLink.getAttribute('href')).toBe('/business-profile');
    expect(profileLink.compareDocumentPosition(writeButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mocks.serverFetch).not.toHaveBeenCalled();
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
    expect(notice.textContent).toContain('your profile has fewer facts to draw on or when our checks remove posts');
    expect(notice.textContent).toContain('may give us more to write about next time.');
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

    expect(screen.getByTestId('captions-profile-link').getAttribute('href')).toBe('/business-profile');
    expect(screen.queryByTestId('captions-first-week-note')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
  });
});
