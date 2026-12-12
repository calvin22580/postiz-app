// @vitest-environment jsdom
// OURS (2026-12-12): switched-business recovery vs transient retry on /captions.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { emptyFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import type { CaptionWeek } from '@gitroom/frontend/ours/captions/captions.hooks';
import {
  type BusinessProfile,
  profileNavigation,
  type ProfileResponse,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';

const request = vi.hoisted(() => vi.fn());
const currentUser = vi.hoisted(() => ({
  value: { orgId: 'org-a' } as { orgId?: string } | undefined,
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => currentUser.value,
}));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', () => ({
  useBrandKit: () => ({}),
}));
vi.mock('@gitroom/frontend/ours/memory/memory.hooks', () => ({
  useBrandMemory: () => ({}),
}));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({
  BrandKitPanel: (): null => null,
}));
vi.mock('@gitroom/frontend/ours/seasonal/uk.dates.panel', () => ({
  UkDatesPanel: (): null => null,
}));
vi.mock('@gitroom/frontend/ours/blog/blog.card', () => ({
  BlogPostsPanel: (): null => null,
}));
vi.mock('@gitroom/frontend/ours/graphics/caption.graphic', () => ({
  CaptionGraphic: (): null => null,
}));
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({
      href,
      children,
      prefetch,
      ...rest
    }: {
      href: string;
      children: ReactNode;
      prefetch?: boolean;
    }) => {
      void prefetch;
      return h('a', { href, ...rest }, children);
    },
  };
});

import { CaptionsPage } from '@gitroom/frontend/ours/captions/captions.page';

const NEXT_WEEK_START = '2026-12-14';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const makeProfile = (over: Partial<BusinessProfile> = {}): BusinessProfile => ({
  websiteUrl: '',
  status: 'READY',
  progress: null,
  errorMessage: null,
  fields: emptyFields(),
  pages: [],
  demo: false,
  updatedAt: '2026-12-12T10:00:00.000Z',
  ...over,
});

const profileResponse = (
  organizationId: string,
  context: string,
  profile: BusinessProfile | null = null
): ProfileResponse => ({
  organizationId,
  context,
  profile,
});

const makeWeek = (over: Partial<CaptionWeek> = {}): CaptionWeek => ({
  id: 'week-1',
  weekStart: NEXT_WEEK_START,
  timezone: 'Europe/London',
  status: 'WRITING',
  errorMessage: null,
  demo: false,
  droppedCount: 0,
  preferences: null,
  demoRewrites: false,
  maxRewrites: 5,
  minLeadMs: 300_000,
  captions: [],
  ...over,
});

const callsFor = (url: string) =>
  request.mock.calls.filter(([calledUrl]) => calledUrl === url).length;

const renderPage = (cache = new Map()) =>
  render(
    createElement(
      SWRConfig,
      { value: { provider: () => cache } },
      createElement(CaptionsPage)
    )
  );

let reloadSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  setUserTimezone('Europe/London');
  request.mockReset();
  currentUser.value = { orgId: 'org-a' };
  reloadSpy = vi.spyOn(profileNavigation, 'reload').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  reloadSpy.mockRestore();
});

describe('CaptionsPage switched-business recovery vs transient retry', () => {
  it('shows the switched-business recovery banner with Reload this page on BusinessSwitchedError and suppresses further captions requests', async () => {
    vi.useFakeTimers();
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-b', 'ctx-b', null));
      }
      if (url === '/ours/captions') {
        return jsonResponse({
          week: makeWeek({ status: 'WRITING' }),
          nextWeekStart: NEXT_WEEK_START,
        });
      }
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const alert = screen.getByTestId('captions-switched-business');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain(
      'You switched to another business in another tab or window.'
    );
    expect(alert.textContent).toContain(
      'Reload this page before making any changes, so everything goes onto the right business.'
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();

    const profileCalls = callsFor('/ours/business-profile');
    const captionsCalls = callsFor('/ours/captions');
    expect(profileCalls).toBe(1);

    fireEvent.click(within(alert).getByRole('button', { name: 'Reload this page' }));
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(callsFor('/ours/business-profile')).toBe(profileCalls);
    expect(callsFor('/ours/captions')).toBe(captionsCalls);

    // no further captions polling or reconnect revalidation while switched
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(callsFor('/ours/business-profile')).toBe(profileCalls);
    expect(callsFor('/ours/captions')).toBe(captionsCalls);
  });

  it('does not fetch captions when the shared profile cache already holds a BusinessSwitchedError', async () => {
    vi.useFakeTimers();
    const cache = new Map();
    const OtherRoute = () => {
      const { error } = useBusinessProfile();
      return createElement('div', { 'data-testid': 'other-err' }, error ? 'switched' : 'loading');
    };
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-b', 'ctx-b', null));
      }
      if (url === '/ours/captions') {
        return jsonResponse({
          week: makeWeek({ status: 'WRITING' }),
          nextWeekStart: NEXT_WEEK_START,
        });
      }
      throw new Error(`unexpected request: ${url}`);
    });

    const first = render(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(OtherRoute))
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('other-err').textContent).toBe('switched');
    first.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    renderPage(cache);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByTestId('captions-switched-business')).toBeTruthy();
    expect(callsFor('/ours/captions')).toBe(0);
    expect(callsFor('/ours/business-profile')).toBe(2);
  });

  it('stops both profile and captions polling when a background profile poll detects a business switch', async () => {
    vi.useFakeTimers();
    let profileFetches = 0;
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        profileFetches += 1;
        if (profileFetches === 1) {
          return jsonResponse(
            profileResponse('org-a', 'ctx-a-crawl', makeProfile({ status: 'CRAWLING' }))
          );
        }
        return jsonResponse(profileResponse('org-b', 'ctx-b', null));
      }
      if (url === '/ours/captions') {
        return jsonResponse({
          week: makeWeek({ status: 'WRITING' }),
          nextWeekStart: NEXT_WEEK_START,
        });
      }
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('captions-writing')).toBeTruthy();
    expect(callsFor('/ours/business-profile')).toBe(1);
    expect(callsFor('/ours/captions')).toBe(1);

    // past SWR's 2000ms dedupe window, the next 1500ms poll runs and detects org-b
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3200);
    });
    expect(screen.getByTestId('captions-switched-business')).toBeTruthy();
    const profileAfterSwitch = callsFor('/ours/business-profile');
    const captionsAfterSwitch = callsFor('/ours/captions');
    expect(profileAfterSwitch).toBe(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(callsFor('/ours/business-profile')).toBe(profileAfterSwitch);
    expect(callsFor('/ours/captions')).toBe(captionsAfterSwitch);
  });

  it('preserves generic error and Try again retry on a genuine profile network failure', async () => {
    let failProfile = true;
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        if (failProfile) throw new Error('offline');
        return jsonResponse(
          profileResponse('org-a', 'ctx-a-ready', makeProfile({ status: 'READY' }))
        );
      }
      if (url === '/ours/captions') {
        return jsonResponse({ week: null, nextWeekStart: NEXT_WEEK_START });
      }
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();
    await screen.findByText('We couldn’t load your posts just now.');
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload this page' })).toBeNull();

    failProfile = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await screen.findByRole('button', { name: 'Write next week’s posts' });
    expect(reloadSpy).not.toHaveBeenCalled();
    expect(callsFor('/ours/business-profile')).toBeGreaterThanOrEqual(2);
  });

  it('preserves generic error and Try again retry on a genuine captions network failure', async () => {
    let failCaptions = true;
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(
          profileResponse('org-a', 'ctx-a-ready', makeProfile({ status: 'READY' }))
        );
      }
      if (url === '/ours/captions') {
        if (failCaptions) return new Response('server error', { status: 500 });
        return jsonResponse({ week: null, nextWeekStart: NEXT_WEEK_START });
      }
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();
    await screen.findByText('We couldn’t load your posts just now.');
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload this page' })).toBeNull();

    failCaptions = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await screen.findByRole('button', { name: 'Write next week’s posts' });
    expect(reloadSpy).not.toHaveBeenCalled();
    expect(callsFor('/ours/captions')).toBeGreaterThanOrEqual(2);
  });
});
