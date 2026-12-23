// @vitest-environment jsdom
// OURS (2026-12-12): switched-business recovery vs transient retry on /captions.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig, type Cache, useSWRConfig } from 'swr';
import { emptyFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import { setUserTimezone } from '@gitroom/frontend/components/layout/set.timezone';
import { captionWeekKey, type CaptionChannel, type CaptionWeek, useCaptionChannels } from '@gitroom/frontend/ours/captions/captions.hooks';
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
// the card's translated words, in English (QA R12-004)
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => currentUser.value,
}));
// QA R11-003: the brand kit is cached like the week, so a test can see it
// reload with the posts
const loadBrandKit = vi.hoisted(() => vi.fn(async () => ({ colour: '#123456', chosen: true, hasLogo: false, updatedAt: null })));
vi.mock('@gitroom/frontend/ours/graphics/graphics.hooks', async () => {
  const { default: useSWR } = await import('swr');
  return {
    BRAND_KIT_KEY: 'ours-brand-kit',
    useBrandKit: () => useSWR('ours-brand-kit', loadBrandKit, { revalidateOnFocus: false }),
    // QA R15-004: a post's graphic, when a test uses the real one
    useCaptionGraphic: () => ({}),
  };
});
vi.mock('@gitroom/frontend/ours/memory/memory.hooks', () => ({
  useBrandMemory: () => ({}),
}));
// review P1 #3: what the page gives the brand kit panel, for a test to save it
const brandKitPanel = vi.hoisted(() => ({ props: null as null | { onSaved?: () => unknown } }));
vi.mock('@gitroom/frontend/ours/graphics/brand.kit.panel', () => ({
  BrandKitPanel: (props: { onSaved?: () => unknown }): null => {
    brandKitPanel.props = props;
    return null;
  },
}));
vi.mock('@gitroom/frontend/ours/seasonal/uk.dates.panel', () => ({
  UkDatesPanel: (): null => null,
}));
vi.mock('@gitroom/frontend/ours/blog/blog.card', () => ({
  BlogPostsPanel: (): null => null,
}));
// QA R15-004: the real graphic (its layout choice) only where a test asks
const realGraphic = vi.hoisted(() => ({ on: false }));
vi.mock('@gitroom/frontend/ours/graphics/caption.graphic', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@gitroom/frontend/ours/graphics/caption.graphic')>();
  const { createElement: h } = await import('react');
  return {
    CaptionGraphic: (props: Parameters<typeof actual.CaptionGraphic>[0]) =>
      realGraphic.on ? h(actual.CaptionGraphic, props) : null,
  };
});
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

// GET /ours/captions and POST /ours/captions/write say which business the
// week belongs to (the signed-in session's)
const weekResponse = (organizationId: string, week: CaptionWeek | null = null) => ({
  week,
  nextWeekStart: NEXT_WEEK_START,
  organizationId,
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
  loadBrandKit.mockClear();
  realGraphic.on = false;
  currentUser.value = { orgId: 'org-a' };
  reloadSpy = vi.spyOn(profileNavigation, 'reload').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  reloadSpy.mockRestore();
});

it('leaves the previous business’s channels behind while the next list loads', async () => {
  const cache = new Map();
  const first: CaptionChannel = { id: 'sandbox-a', name: 'Business A', identifier: 'sandbox', platform: null, choose: null };
  request.mockImplementation(async (path: string) => {
    expect(path).toBe('/ours/captions/channels');
    return jsonResponse({
      organizationId: currentUser.value?.orgId,
      realEnabled: false,
      sandboxEnabled: true,
      channels: currentUser.value?.orgId === 'org-a' ? [first] : [],
    });
  });
  const { result, rerender } = renderHook(() => useCaptionChannels(), {
    wrapper: ({ children }) =>
      createElement(SWRConfig, { value: { provider: () => cache } }, children),
  });
  await waitFor(() => expect(result.current.data?.channels).toEqual([first]));
  currentUser.value = { orgId: 'org-b' };
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data?.channels).toEqual([]));
  currentUser.value = undefined;
  rerender();
  expect(result.current.data).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});

describe('CaptionsPage switched-business recovery vs transient retry', () => {
  const loadReadyWeek = (channels: () => Response) => {
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') return jsonResponse(profileResponse('org-a', 'ctx', makeProfile()));
      if (url === '/ours/captions') return jsonResponse(weekResponse('org-a', approvalWeek()));
      if (url === '/ours/captions/channels') return channels();
      throw new Error('Unexpected request');
    });
    renderPage();
  };

  it('requires a reload if only the channel request reaches another business', async () => {
    vi.useFakeTimers();
    let remoteOrg = 'org-b';
    loadReadyWeek(() => jsonResponse({
      organizationId: remoteOrg, sandboxEnabled: true, realEnabled: false,
      channels: [{ id: 'b', name: 'Other business', platform: null, choose: null, identifier: 'sandbox' }],
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(screen.getByTestId('captions-switched-business')).toBeTruthy();
    remoteOrg = 'org-a';
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(callsFor('/ours/captions')).toBe(1);
    expect(screen.getByTestId('captions-switched-business')).toBeTruthy();
    expect(screen.queryByText('Other business')).toBeNull();
    expect(screen.queryByTestId('captions-review-bar')).toBeNull();
    expect(callsFor('/ours/captions/channels')).toBe(1);
  });

  it.each([
    {},
    { channels: [null] },
    { channels: [], realEnabled: 'true' },
    { channels: [{ id: 'fb', name: 'Page', identifier: 'facebook', platform: 'facebook', choose: null }] },
    { channels: [{ id: 'fb', name: 'Page', identifier: 'facebook', platform: null, choose: null }] },
  ])(
    'offers a channel-only retry when a response is incomplete (%o)',
    async (invalid) => {
      const valid = { organizationId: 'org-a', sandboxEnabled: true, realEnabled: false };
      loadReadyWeek(() => jsonResponse(callsFor('/ours/captions/channels') === 1
        ? { ...valid, ...invalid }
        : { ...valid, channels: [{ id: 'a', name: 'My test', platform: null, choose: null, identifier: 'sandbox' }] }));
      fireEvent.click(await screen.findByRole('button', { name: 'Retry channels' }));
      await screen.findByRole('combobox');
      expect(screen.queryByRole('button', { name: 'Retry channels' })).toBeNull();
      expect(callsFor('/ours/captions/channels')).toBe(2);
      expect(callsFor('/ours/captions')).toBe(1);
      expect(request.mock.calls.every(([, request]) => !request?.method || request.method === 'GET')).toBe(true);
    }
  );

  const approvalWeek = () => makeWeek({
    status: 'READY',
    captions: [1, 2, 3].map((n) => ({
      id: 'c-' + n, version: 'v-' + n, platform: 'facebook', scheduledFor: '2026-12-' + (13 + n) + 'T12:00:00Z',
      theme: 'Bread', text: 'Fresh bread', facts: [], status: 'PENDING_APPROVAL',
      channelId: null, postId: null, calendar: null, approvedAt: null, editedAt: null,
      rejectedAt: null, rejectReason: null, rewritesLeft: 5, previousText: null,
      maxLength: 2000, notInProfile: [],
      graphic: { choice: 'auto', layout: null, size: null, path: null, profileVersion: null, brandVersion: null },
    })),
  });

  describe.each([
    { platform: 'pinterest', list: 'boards', label: 'board' },
    { platform: 'discord', list: 'channels', label: 'Discord channel' },
  ] as const)('$platform destinations', ({ platform, list, label }) => {
    const secondId = '12345678901234567890';
    const options = [{ id: 1, name: 'First' }, { id: secondId, name: 'Second' }];
    const channel = { id: 'linked', identifier: platform, name: 'Shop', platform, choose: { list, label } };
    const picker = () => screen.getByLabelText(`Shop: ${label}`) as HTMLSelectElement;
    const approveAll = () => screen.getByTestId('captions-approve-all');
    const confirm = () => screen.getByTestId('captions-approve-all-yes');
    const choose = () => fireEvent.change(picker(), { target: { value: secondId } });
    const blocked = () => {
      expect(screen.getAllByTestId('caption-copy')).toHaveLength(3);
      expect(screen.getAllByTestId('caption-approve').every((b) => b.hasAttribute('disabled'))).toBe(true);
      expect(screen.queryByTestId('captions-approve-all')).toBeNull();
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
    };

    const open = async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
      const week = approvalWeek();
      week.captions.forEach((post) => { post.platform = platform; });
      const read = vi.fn(async () => jsonResponse(options));
      const approve = vi.fn(async () => jsonResponse({}));
      const channels = vi.fn(async () => [channel]);
      request.mockImplementation(async (url: string) => {
        const org = currentUser.value!.orgId!;
        if (url === '/ours/business-profile') return jsonResponse(profileResponse(org, 'ctx', makeProfile()));
        if (url === '/ours/captions') return jsonResponse(weekResponse(org, week));
        if (url === '/ours/captions/channels') return jsonResponse({
          organizationId: org, sandboxEnabled: false, realEnabled: true, channels: await channels(),
        });
        if (url === '/integrations/function') return read();
        if (url.endsWith('/approve')) return approve();
        throw new Error('Unexpected request');
      });
      const cache = new Map();
      let mutate!: ReturnType<typeof useSWRConfig>['mutate'];
      const Page = () => {
        mutate = useSWRConfig().mutate;
        return createElement(CaptionsPage);
      };
      const page = () => createElement(SWRConfig, { value: { provider: () => cache } }, createElement(Page));
      const view = render(page());
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      blocked();
      choose();
      expect(approveAll().textContent).toContain('3 waiting');
      return {
        read, approve, channels,
        refresh: () => mutate((key) => String(key).startsWith('ours-channel-choices')),
        refreshChannels: () => mutate('ours-caption-channels:org-a'),
        switchBusiness: () => {
          currentUser.value = { orgId: 'org-b' };
          view.rerender(page());
        },
      };
    };

    it('keeps a verified pick across a clean refresh but discards confirmation', async () => {
      const { read, refresh, channels, refreshChannels, approve } = await open();
      fireEvent.click(approveAll());
      let settle!: (response: Response) => void;
      read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
      let pending!: Promise<unknown>;
      await act(async () => { pending = refresh(); });
      blocked();
      await act(async () => { settle(jsonResponse([...options].reverse())); await pending; });
      expect(picker().value).toBe(secondId);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      fireEvent.click(approveAll());
      expect(confirm()).toBeTruthy();
      let finish!: () => void;
      channels.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve([channel]); }));
      await act(async () => { pending = refreshChannels(); });
      blocked();
      await act(async () => { finish(); await pending; });
      expect(picker().value).toBe(secondId);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      expect(approveAll().textContent).toContain('3 waiting');
      expect(approve).not.toHaveBeenCalled();
    });

    it('requires a fresh choice when the destination name changes under the same ID', async () => {
      const { read, refresh } = await open();
      read.mockResolvedValueOnce(jsonResponse([{ id: secondId, name: 'Renamed' }]));
      await act(async () => { await refresh(); });
      expect(picker().value).toBe('');
      blocked();
      await act(async () => { await refresh(); });
      blocked();
    });

    it('blocks both approvals after a failed options refresh despite cached choices', async () => {
      const { read, refresh, approve } = await open();
      fireEvent.click(approveAll());
      read.mockResolvedValueOnce(jsonResponse(false));
      await act(async () => { await refresh(); });
      expect(screen.getByText(/We couldn’t load the/)).toBeTruthy();
      blocked();
      expect(approve).not.toHaveBeenCalled();
    });

    it('drops a missing choice without substituting the first option', async () => {
      const { read, refresh } = await open();
      fireEvent.click(approveAll());
      read.mockResolvedValueOnce(jsonResponse([options[0]]));
      await act(async () => { await refresh(); });
      expect(picker().value).toBe('');
      blocked();
    });

    it('discards a confirmation while a refresh is pending and requires a fresh choice on retry', async () => {
      const { read, refresh, approve } = await open();
      fireEvent.click(approveAll());
      let settle!: (response: Response) => void;
      read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
      let pending!: Promise<unknown>;
      await act(async () => { pending = refresh(); });
      expect(screen.getByText('Loading…')).toBeTruthy();
      blocked();
      await act(async () => { settle(jsonResponse(null, 503)); await pending; });
      blocked();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: `Try again to load the ${label} list for Shop` }));
      });
      expect(picker().value).toBe('');
      expect(picker().options[1].value).toBe('1');
      expect(document.activeElement).toBe(picker());
      blocked();
      choose();
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
      expect(approve).toHaveBeenCalledTimes(1);
      const [, init] = request.mock.calls.find(([url]) => url.endsWith('/approve'))!;
      expect(JSON.parse(init.body)).toEqual({ integrationId: 'linked', choice: secondId, version: 'v-1' });
    });

    it('restores keyboard focus after retry unless the owner has moved on', async () => {
      const { read, refresh } = await open();
      const again = () => screen.getByRole('button', { name: `Try again to load the ${label} list for Shop` });
      read.mockResolvedValueOnce(jsonResponse(null, 503));
      await act(async () => { await refresh(); });
      read.mockResolvedValueOnce(jsonResponse(null, 503));
      await act(async () => { fireEvent.click(again()); });
      expect(document.activeElement).toBe(again());
      let settle!: (response: Response) => void;
      read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
      await act(async () => { fireEvent.click(again()); });
      const copy = screen.getAllByTestId('caption-copy')[0];
      copy.focus();
      await act(async () => { settle(jsonResponse(options)); });
      expect(document.activeElement).toBe(copy);
      blocked();
    });

    it('rejects an empty or malformed list, including ambiguous IDs', async () => {
      const { read, refresh } = await open();
      for (const invalid of [
        [], [null], [{ name: 'Missing ID' }], [{ id: secondId, name: ' ' }],
        [{ id: '1'.repeat(101), name: 'Too long' }],
        ...(platform === 'pinterest' ? [[{ id: 'two', name: 'Board name instead of ID' }]] : []),
        [{ id: 1, name: 'One' }, { id: '1', name: 'Two' }],
      ]) {
        read.mockResolvedValueOnce(jsonResponse(invalid));
        await act(async () => { await refresh(); });
        expect(screen.queryByLabelText(`Shop: ${label}`)).toBeNull();
        blocked();
      }
    });

    it('never replaces a lost account or carries a choice across linked accounts', async () => {
      const { channels, refreshChannels } = await open();
      const other = { ...channel, id: 'other', name: 'Other' };
      const account = () => within(screen.getByTestId(`captions-destination-${platform}`))
        .getAllByRole('combobox')[0] as HTMLSelectElement;
      channels.mockResolvedValue([other, channel]);
      await act(async () => { await refreshChannels(); });
      expect(account().value).toBe('linked');
      choose();
      fireEvent.change(account(), { target: { value: 'other' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      blocked();
      fireEvent.change(account(), { target: { value: 'linked' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(picker().value).toBe('');
      blocked();
      choose();
      fireEvent.click(approveAll());
      channels.mockResolvedValue([other]);
      await act(async () => { await refreshChannels(); });
      expect(account().value).toBe('');
      expect(screen.queryByTestId('caption-approve')).toBeNull();
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      expect(screen.queryByTestId('captions-approve-all')).toBeNull();
      expect(screen.getAllByTestId('caption-copy')).toHaveLength(3);
    });

    it('requires a new choice after channel lookup fails and recovers', async () => {
      const { channels, refreshChannels, approve } = await open();
      fireEvent.click(approveAll());
      let fail!: () => void;
      channels.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error('offline')); }));
      let pending!: Promise<unknown>;
      await act(async () => { pending = refreshChannels(); });
      blocked();
      await act(async () => { fail(); await pending; });
      expect(screen.queryByTestId('caption-approve')).toBeNull();
      expect(screen.getAllByTestId('caption-copy')).toHaveLength(3);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry channels' })); });
      expect(picker().value).toBe('');
      blocked();
      expect(approve).not.toHaveBeenCalled();
    });

    it('isolates late options from another business even for the same channel and list', async () => {
      const { read, refresh, switchBusiness } = await open();
      let settle!: (response: Response) => void;
      read.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
      let pending!: Promise<unknown>;
      await act(async () => { pending = refresh(); });
      read.mockResolvedValueOnce(jsonResponse([{ id: secondId, name: 'New shop' }]));
      switchBusiness();
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getByText('New shop')).toBeTruthy();
      blocked();
      await act(async () => { settle(jsonResponse(options)); await pending; });
      expect(screen.queryByText('Second')).toBeNull();
      expect(picker().value).toBe('');
      blocked();
    });

    it('stops a batch even if the lost options return before the first approval settles', async () => {
      const { read, refresh, approve } = await open();
      let settle!: (response: Response) => void;
      approve.mockImplementationOnce(() => new Promise((resolve) => { settle = resolve; }));
      fireEvent.click(approveAll());
      fireEvent.click(confirm());
      expect(approve).toHaveBeenCalledTimes(1);
      read.mockRejectedValueOnce(new Error('offline'));
      await act(async () => { await refresh(); });
      await act(async () => { await refresh(); });
      choose();
      await act(async () => { settle(jsonResponse({})); });
      expect(approve).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('we stopped');
    });
  });

  // QA R11-003: another tab saved an edit after this page showed the week
  describe('approving only what the owner saw', () => {
    // approve: the answer to each change to a post (its approval, words or graphic)
    const open = async (approve: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
      const week = approvalWeek();
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        const org = currentUser.value!.orgId!;
        if (url === '/ours/business-profile') return jsonResponse(profileResponse(org, 'ctx', makeProfile()));
        if (url === '/ours/captions') return jsonResponse(weekResponse(org, week));
        if (url === '/ours/captions/channels') return jsonResponse({
          organizationId: org, sandboxEnabled: true, realEnabled: false,
          channels: [{ id: 'sandbox', name: 'Test', identifier: 'sandbox', platform: null, choose: null }],
        });
        if (url.startsWith('/ours/captions/c-')) return approve(url, init);
        throw new Error('Unexpected request');
      });
      cache = new Map();
      view = renderPage(cache);
      await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
      return week;
    };
    let view: ReturnType<typeof renderPage>;
    let cache: Map<unknown, unknown>;
    const sent = (url: string) =>
      request.mock.calls.filter(([called]) => called === url).map(([, init]) => JSON.parse(init.body));
    const changed = () => jsonResponse({ statusCode: 409, message: 'changed', changedSinceSeen: true }, 409);

    it('sends each post’s version, with the posts still to come, when nothing has changed', async () => {
      await open(() => jsonResponse({}));
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      expect(sent('/ours/captions/c-1/approve')).toEqual([{
        integrationId: 'sandbox', version: 'v-1',
        // no photo on these posts, so no photo version (photo touch-ups)
        batch: [{ id: 'c-2', version: 'v-2', photoVersion: null }, { id: 'c-3', version: 'v-3', photoVersion: null }],
      }]);
      expect(sent('/ours/captions/c-2/approve')[0].batch).toEqual([{ id: 'c-3', version: 'v-3', photoVersion: null }]);
      expect(sent('/ours/captions/c-3/approve')[0]).toMatchObject({ version: 'v-3', batch: [] });
      expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('scheduled 3 posts');
      expect(screen.queryByTestId('captions-approve-all-changed')).toBeNull();
    });

    it('stops "Approve all" when a post changed, approves nothing more and reloads the posts', async () => {
      const week = await open(changed);
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      // meanwhile, in another tab
      week.captions[0] = { ...week.captions[0], version: 'v-1b', text: 'Internal draft only. Check collection hours before posting.' };
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions/c-1/approve')).toBe(1);
      expect(callsFor('/ours/captions/c-2/approve')).toBe(0);
      expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
      const result = screen.getByTestId('captions-approve-all-result').textContent;
      expect(result).toContain('A post changed after you opened this page');
      expect(result).toContain('Check the changed post before approving');
      expect(result).not.toContain('scheduled');
      expect(callsFor('/ours/captions')).toBe(2);
      // the changed post, as it is now, still waits for the owner
      expect(screen.getByText('Internal draft only. Check collection hours before posting.')).toBeTruthy();
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
    });

    it('refuses one approval of a post that changed, says why and shows the latest version', async () => {
      const week = await open(changed);
      week.captions[0] = { ...week.captions[0], version: 'v-1b', text: 'Hold until the pilot confirms stock.' };
      await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-1/approve')).toEqual([{ integrationId: 'sandbox', version: 'v-1' }]);
      expect(screen.getByTestId('caption-error').textContent).toContain('This post changed after you opened it');
      expect(callsFor('/ours/captions')).toBe(2);
      expect(screen.getByText('Hold until the pilot confirms stock.')).toBeTruthy();
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
    });

    // QA R13-001: the post changed in another tab and the week can't be read
    // now (offline, or a passing server error). The posts stay on screen, so
    // the card can say nothing was saved or approved, and an editor keeps the
    // owner's words.
    const offlineAfter = (refusal: string) => {
      const online = request.getMockImplementation()!;
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') throw new Error('offline');
        if (url === refusal) return changed();
        return online(url, init);
      });
    };

    it('keeps the owner’s edit on screen when a refused save can’t load the latest version', async () => {
      await open(changed);
      const card = screen.getAllByTestId('caption-card')[0];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'My own words' } });
      offlineAfter('/ours/captions/c-1/text');
      await act(async () => { fireEvent.click(within(card).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-1/text')).toEqual([{ text: 'My own words', version: 'v-1' }]);
      expect(callsFor('/ours/captions')).toBe(2);
      expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();
      const still = screen.getAllByTestId('caption-card')[0];
      expect((within(still).getByTestId('caption-edit-text') as HTMLTextAreaElement).value).toBe('My own words');
      const alert = within(still).getByTestId('caption-error').textContent;
      expect(alert).toContain('haven’t saved your changes');
      expect(alert).toContain('Copy your words, then reload this page');
    });

    it('says nothing was approved when a refused approval can’t load the latest version', async () => {
      await open(changed);
      offlineAfter('/ours/captions/c-1/approve');
      await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions')).toBe(2);
      expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();
      const alert = within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-error').textContent;
      expect(alert).toContain('we haven’t approved it');
      expect(alert).toContain('Reload this page to see the latest version');
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
    });

    // the post's version includes the brand kit its graphic is drawn with: a
    // kit changed in another tab reloads with it, for one post or for all
    it.each(['one approval', 'approve all'])('reloads the brand kit with the posts after a refusal (%s)', async (how) => {
      const week = await open(changed);
      expect(loadBrandKit).toHaveBeenCalledTimes(1);
      week.captions[0] = { ...week.captions[0], version: 'v-1b' };
      if (how === 'one approval') {
        await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
      } else {
        fireEvent.click(screen.getByTestId('captions-approve-all'));
        await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions')).toBe(2);
      expect(loadBrandKit).toHaveBeenCalledTimes(2);
    });

    // QA R14-002: an open edit is never lost to "Approve all", which would
    // schedule the last saved wording instead
    const editFirst = (words: string) => {
      const card = screen.getAllByTestId('caption-card')[0];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: words } });
      return card;
    };

    it('holds "Approve all" while a post has an unsaved edit, and says to save or cancel it', async () => {
      await open(() => jsonResponse({}));
      // the confirmation was already open when the owner started typing
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      expect(screen.getByTestId('captions-approve-all-yes')).toBeTruthy();
      const card = editFirst('Closed Friday for repairs');
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      const button = screen.getByTestId('captions-approve-all') as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(screen.getByTestId('captions-approve-all-unsaved').textContent).toBe(
        'A post has words you’ve typed and not saved yet. Finish or cancel them before approving all.'
      );
      fireEvent.click(button);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      expect(request.mock.calls.some(([url]) => String(url).endsWith('/approve'))).toBe(false);
      // the owner's words are still there
      expect((within(card).getByTestId('caption-edit-text') as HTMLTextAreaElement).value).toBe('Closed Friday for repairs');
      // cancelling the edit lets the batch go ahead
      fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByTestId('captions-approve-all-unsaved')).toBeNull();
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(false);
    });

    it('stops "Approve all" when an edit starts while it runs', async () => {
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve') {
          return new Promise<Response>((resolve) => { settle = resolve; }) as unknown as Response;
        }
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions/c-2/approve')).toBe(0);
      expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
      expect(screen.getByTestId('captions-approve-all-stopped-unsaved').textContent).toContain('Finish or cancel them');
      expect((within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-edit-text') as HTMLTextAreaElement).value)
        .toBe('Closed Friday for repairs');
    });

    // QA R15-001: changing the filter never discards the owner's words, nor
    // lets "Approve all" schedule the saved wording over them
    it('keeps a post with unsaved words on screen, and "Approve all" held, across filter changes', async () => {
      await open(() => jsonResponse({}));
      editFirst('Closed for essential repairs. Please collect next week.');
      const words = () => (screen.getByTestId('caption-edit-text') as HTMLTextAreaElement).value;
      fireEvent.click(screen.getByTestId('captions-filter-APPROVED'));
      expect(screen.getAllByTestId('caption-card')).toHaveLength(1);
      expect(words()).toBe('Closed for essential repairs. Please collect next week.');
      fireEvent.click(screen.getByTestId('captions-filter-PENDING_APPROVAL'));
      expect(words()).toBe('Closed for essential repairs. Please collect next week.');
      const all = screen.getByTestId('captions-approve-all') as HTMLButtonElement;
      expect(all.disabled).toBe(true);
      fireEvent.click(all);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      // once cancelled, the post follows the filter again
      fireEvent.click(screen.getByTestId('captions-filter-APPROVED'));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryAllByTestId('caption-card')).toHaveLength(0);
    });

    // QA R15-004: a layout change gives the post a new version. Approving
    // waits for it, then approves the version it saved.
    it('holds a post’s approval and "Approve all" while its graphic layout saves, then approves the saved version', async () => {
      realGraphic.on = true;
      let saved!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/graphic') return new Promise<Response>((resolve) => { saved = resolve; });
        return jsonResponse({});
      });
      // the confirmation was open when the owner changed the layout
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      const first = screen.getAllByTestId('caption-card')[0];
      fireEvent.change(within(first).getByTestId('caption-graphic-layout'), { target: { value: 'none' } });
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      const approve = within(first).getByTestId('caption-approve') as HTMLButtonElement;
      const all = screen.getByTestId('captions-approve-all') as HTMLButtonElement;
      expect(approve.disabled).toBe(true);
      expect(approve.textContent).toBe('Saving…');
      expect(all.disabled).toBe(true);
      expect(all.textContent).toBe('Saving…');
      fireEvent.click(approve);
      fireEvent.click(all);
      expect(callsFor('/ours/captions/c-1/approve')).toBe(0);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      // the server saves the layout, with a new version, and the posts reload
      week.captions[0] = { ...week.captions[0], version: 'v-1b', graphic: { ...week.captions[0].graphic, choice: 'none' } };
      await act(async () => { saved(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      const ready = within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-approve') as HTMLButtonElement;
      expect(ready.disabled).toBe(false);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).textContent).toBe('Approve all 3 waiting');
      await act(async () => { fireEvent.click(ready); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-1/approve')).toEqual([{ integrationId: 'sandbox', version: 'v-1b' }]);
      expect(screen.queryByTestId('caption-error')).toBeNull();
    });

    it('approves all at the versions a layout change saved, once it has saved', async () => {
      realGraphic.on = true;
      let saved!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-2/graphic') return new Promise<Response>((resolve) => { saved = resolve; });
        return jsonResponse({});
      });
      fireEvent.change(within(screen.getAllByTestId('caption-card')[1]).getByTestId('caption-graphic-layout'), { target: { value: 'card' } });
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(true);
      week.captions[1] = { ...week.captions[1], version: 'v-2b' };
      await act(async () => { saved(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-1/approve')[0].batch).toEqual([{ id: 'c-2', version: 'v-2b', photoVersion: null }, { id: 'c-3', version: 'v-3', photoVersion: null }]);
      expect(sent('/ours/captions/c-2/approve')[0].version).toBe('v-2b');
      expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('scheduled 3 posts');
    });

    // review P1 #1: while "Approve all" schedules a post, nothing can change
    // it; and nothing that gives a post a new version can start meanwhile
    it('locks the post being approved, and every change that gives a post a new version, while "Approve all" runs', async () => {
      realGraphic.on = true;
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const cards = screen.getAllByTestId('caption-card');
      expect((within(cards[0]).getByTestId('caption-edit') as HTMLButtonElement).disabled).toBe(true);
      for (const card of cards) {
        expect((within(card).getByTestId('caption-reject') as HTMLButtonElement).disabled).toBe(true);
        expect((within(card).getByTestId('caption-rewrite') as HTMLButtonElement).disabled).toBe(true);
        expect((within(card).getByTestId('caption-graphic-layout') as HTMLSelectElement).disabled).toBe(true);
      }
      // a later post can still be edited, which stops the batch (QA R14-002)
      expect((within(cards[2]).getByTestId('caption-edit') as HTMLButtonElement).disabled).toBe(false);
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('scheduled 3 posts');
    });

    it('stops "Approve all" when an edit is saved while it runs, and says so without asking to save it', async () => {
      let settle!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        if (url === '/ours/captions/c-3/text') {
          week.captions[2] = { ...week.captions[2], version: 'v-3b', text: 'Closed Friday for repairs' };
        }
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      // saved before the first approval answers
      await act(async () => { fireEvent.click(within(card).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-3/text')).toEqual([{ text: 'Closed Friday for repairs', version: 'v-3' }]);
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions/c-2/approve')).toBe(0);
      expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
      const stopped = screen.getByTestId('captions-approve-all-stopped-unsaved').textContent;
      expect(stopped).toContain('you changed a post while approving');
      expect(stopped).not.toContain('Finish or cancel');
      expect(screen.queryByTestId('captions-approve-all-changed')).toBeNull();
    });

    it('stops asking to save an edit once it is cancelled', async () => {
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      const stopped = () => screen.getByTestId('captions-approve-all-stopped-unsaved').textContent;
      expect(stopped()).toContain('Finish or cancel them');
      fireEvent.click(within(screen.getAllByTestId('caption-card')[2]).getByRole('button', { name: 'Cancel' }));
      expect(stopped()).toContain('you changed a post while approving');
      expect(stopped()).not.toContain('Finish or cancel');
    });

    // review P1 #2: the posts can't be read after "Approve all" stops for an
    // unsaved edit. The edit stays, and the page says the posts didn't reload.
    it('keeps an unsaved edit on screen when the posts can’t be reloaded after "Approve all" stops for it', async () => {
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      const online = request.getMockImplementation()!;
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') throw new Error('offline');
        return online(url, init);
      });
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(callsFor('/ours/captions')).toBeGreaterThan(1);
      expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();
      expect((within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-edit-text') as HTMLTextAreaElement).value)
        .toBe('Closed Friday for repairs');
      expect(screen.getByTestId('captions-approve-all-reload-failed').textContent).toContain('Your unsaved words are still here');
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(true);
      // review P1 #1: the approved post still shows as waiting, so it stays
      // locked; the one never sent can be edited
      const cards = screen.getAllByTestId('caption-card');
      expect((within(cards[0]).getByTestId('caption-edit') as HTMLButtonElement).disabled).toBe(true);
      expect((within(cards[1]).getByTestId('caption-edit') as HTMLButtonElement).disabled).toBe(false);
    });

    // review P1: after that failed reload, every change to a post "Approve
    // all" sent stays locked, as does "Approve all", until the posts load
    // again; then everything unlocks
    const stopThenFailReload = async (answer: Response) => {
      realGraphic.on = true;
      let settle!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      const online = request.getMockImplementation()!;
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') throw new Error('offline');
        return online(url, init);
      });
      await act(async () => { settle(answer); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      return { week, online };
    };
    const changesTo = (card: HTMLElement) => [
      within(card).getByTestId('caption-approve'),
      within(card).getByTestId('caption-edit'),
      within(card).getByTestId('caption-rewrite'),
      within(card).getByTestId('caption-reject'),
      within(card).getByTestId('caption-graphic-layout'),
    ].map((control) => (control as HTMLButtonElement).disabled);

    it('keeps a post "Approve all" sent locked after a failed reload, even once typed words are cancelled, and unlocks on "Try again"', async () => {
      const { week, online } = await stopThenFailReload(jsonResponse({}));
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      fireEvent.click(within(screen.getAllByTestId('caption-card')[2]).getByRole('button', { name: 'Cancel' }));
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      const all = screen.getByTestId('captions-approve-all') as HTMLButtonElement;
      expect(all.disabled).toBe(true);
      fireEvent.click(all);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      expect(screen.getByTestId('captions-approve-all-reload-failed').textContent).not.toContain('unsaved words');
      // back online: the post was approved
      approvedNow(week, '/ours/captions/c-1/approve');
      request.mockImplementation(online);
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-retry')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryByTestId('captions-approve-all-reload-failed')).toBeNull();
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
      const next = screen.getAllByTestId('caption-card')[1];
      expect(changesTo(next)).toEqual([false, false, false, false, false]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).textContent).toBe('Approve all 2 waiting');
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(false);
      expect(callsFor('/ours/captions/c-1/approve')).toBe(1);
    });

    it('unlocks a post "Approve all" couldn’t confirm once saving typed words reads the posts again', async () => {
      const { online } = await stopThenFailReload(jsonResponse({}, 502));
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      request.mockImplementation(online);
      const card = screen.getAllByTestId('caption-card')[2];
      await act(async () => { fireEvent.click(within(card).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(sent('/ours/captions/c-3/text')).toEqual([{ text: 'Closed Friday for repairs', version: 'v-3' }]);
      // the read shows it still waiting, so the owner can approve it again
      expect(screen.queryByTestId('captions-approve-all-reload-failed')).toBeNull();
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([false, false, false, false, false]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(false);
    });

    // review P1: the next read of the posts is answered at once, but its
    // answer only arrives when the test says (or it fails, with `fails`)
    const delayNextRead = (fails = false) => {
      const online = request.getMockImplementation()!;
      let finish!: () => void;
      const done = new Promise<void>((resolve) => { finish = resolve; });
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url !== '/ours/captions') return online(url, init);
        request.mockImplementation(online);
        const answer = await online(url, init);
        await done;
        if (fails) throw new Error('offline');
        return answer;
      });
      return { finish, online };
    };
    const offline = (online: (url: string, init?: RequestInit) => unknown) =>
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') throw new Error('offline');
        return online(url, init);
      });
    // "Approve all" sends the first post, then stops for words typed on the third
    const stopForTyping = async () => {
      realGraphic.on = true;
      let settle!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      fireEvent.change(within(card).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      return { week, settle: (answer: Response) => settle(answer) };
    };

    it('keeps a sent post locked when a read that started before the failed reload answers late', async () => {
      const { settle } = await stopForTyping();
      // saving reads the posts before the first approval lands, and that
      // read answers late; every read after it fails
      const early = delayNextRead();
      await act(async () => { fireEvent.click(within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-edit-save')); });
      offline(early.online);
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      await act(async () => { early.finish(); await vi.advanceTimersByTimeAsync(50); });
      // it can't say whether the first post was approved, so it stays locked
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(true);
    });

    it('keeps the posts a newer read showed when the slower reload after "Approve all" then fails', async () => {
      const { week, settle } = await stopForTyping();
      const slow = delayNextRead(true);
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      // the typed words are saved while the reload is on its way, and the
      // read after the save answers first
      approvedNow(week, '/ours/captions/c-1/approve');
      await act(async () => { fireEvent.click(within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
      await act(async () => { slow.finish(); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryByTestId('captions-approve-all-reload-failed')).toBeNull();
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
      expect(changesTo(screen.getAllByTestId('caption-card')[1])).toEqual([false, false, false, false, false]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(false);
    });

    it('keeps a sent post locked when a read for the business this tab left answers late', async () => {
      realGraphic.on = true;
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve' && currentUser.value?.orgId === 'org-b') {
          return new Promise<Response>((resolve) => { settle = resolve; });
        }
        return jsonResponse({});
      });
      // on business A, a saved edit reads the posts, and that read answers late
      const card = () => screen.getAllByTestId('caption-card')[1];
      fireEvent.click(within(card()).getByTestId('caption-edit'));
      fireEvent.change(within(card()).getByTestId('caption-edit-text'), { target: { value: 'Open late Thursday' } });
      const late = delayNextRead();
      await act(async () => { fireEvent.click(within(card()).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      // this tab moves to business B, whose reload after "Approve all" fails
      currentUser.value = { orgId: 'org-b' };
      view.rerender(createElement(SWRConfig, { value: { provider: () => cache } }, createElement(CaptionsPage)));
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      const third = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(third).getByTestId('caption-edit'));
      fireEvent.change(within(third).getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      offline(late.online);
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      await act(async () => { late.finish(); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
    });

    // review P1: SWR drops a check of the posts that overlaps a reload which
    // keeps typed words on screen. A read whose answer isn't shown never counts.
    it('keeps a sent post locked when the connection returns during the reload after "Approve all", and that reload then fails', async () => {
      const { week, settle } = await stopForTyping();
      const slow = delayNextRead(true);
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      // back online: SWR checks the posts again and gets an answer, but drops
      // it because the reload is still on its way
      approvedNow(week, '/ours/captions/c-1/approve');
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(50);
      });
      await act(async () => { slow.finish(); await vi.advanceTimersByTimeAsync(50); });
      // the screen still shows the first post waiting, so it stays locked
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(true);
      // the typed words are still there
      expect((within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-edit-text') as HTMLTextAreaElement).value)
        .toBe('Closed Friday for repairs');
      // "Try again" reads the posts and shows them as they are
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-retry')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryByTestId('captions-approve-all-reload-failed')).toBeNull();
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
    });

    it('keeps a sent post locked when an older read of the posts replaces the answer of the reload after "Approve all"', async () => {
      realGraphic.on = true;
      let settle!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      // saving the third post without changing its words stops the batch, and
      // the read after that save (from before the first approval) answers late
      const card = screen.getAllByTestId('caption-card')[2];
      fireEvent.click(within(card).getByTestId('caption-edit'));
      const early = delayNextRead();
      await act(async () => { fireEvent.click(within(card).getByTestId('caption-edit-save')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      // the first post is approved, and the reload after "Approve all"
      // answers first; SWR keeps the older read's answer instead
      approvedNow(week, '/ours/captions/c-1/approve');
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      await act(async () => { early.finish(); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
      expect(screen.getByTestId('captions-approve-all-reload-failed')).toBeTruthy();
      expect(changesTo(screen.getAllByTestId('caption-card')[0])).toEqual([true, true, true, true, true]);
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-retry')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryByTestId('captions-approve-all-reload-failed')).toBeNull();
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
      expect(callsFor('/ours/captions/c-1/approve')).toBe(1);
    });

    const approvedNow =(week: CaptionWeek, url: string) => {
      const post = week.captions.find((c) => url === `/ours/captions/${c.id}/approve`)!;
      post.status = 'APPROVED';
      post.calendar = { publishDate: post.scheduledFor, state: 'QUEUE', deleted: false, sandbox: true };
    };
    // the next read of the posts waits for the test
    const holdNextRead = () => {
      const online = request.getMockImplementation()!;
      let finish!: () => void;
      const done = new Promise<void>((resolve) => { finish = resolve; });
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') {
          request.mockImplementation(online);
          await done;
        }
        return online(url, init);
      });
      return finish;
    };
    const editOf = (index: number) =>
      within(screen.getAllByTestId('caption-card')[index]).getByTestId('caption-edit') as HTMLButtonElement;

    // review P1 #1: a post "Approve all" has approved still shows as waiting
    // until the posts reload, and can't be changed meanwhile
    it('keeps each post "Approve all" has sent locked until the posts have reloaded', async () => {
      let second!: (response: Response) => void;
      const week = await open((url) => {
        if (url === '/ours/captions/c-2/approve') {
          return new Promise<Response>((resolve) => { second = resolve; }).then((res) => { approvedNow(week, url); return res; });
        }
        if (url.endsWith('/approve')) approvedNow(week, url);
        return jsonResponse({});
      });
      // an editor already open on the first post, with nothing typed
      fireEvent.click(editOf(0));
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getByTestId('captions-approve-all-progress').textContent).toContain('2 of 3');
      // the first is approved, the second on its way, the third not sent yet
      const editor = within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-edit-text') as HTMLTextAreaElement;
      expect(editor.readOnly).toBe(true);
      fireEvent.change(editor, { target: { value: 'Closed Friday for repairs' } });
      expect(editor.value).toBe('Fresh bread');
      expect((within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-edit-save') as HTMLButtonElement).disabled).toBe(true);
      expect(editOf(1).disabled).toBe(true);
      expect(editOf(2).disabled).toBe(false);
      const reloaded = holdNextRead();
      await act(async () => { second(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions/c-3/approve')).toBe(1);
      expect(screen.queryByTestId('captions-approve-all-progress')).toBeNull();
      // reloading: all three still show as waiting, and none can be changed
      expect(screen.queryAllByTestId('caption-approved')).toHaveLength(0);
      expect((within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-edit-text') as HTMLTextAreaElement).readOnly).toBe(true);
      expect(editOf(1).disabled).toBe(true);
      expect(editOf(2).disabled).toBe(true);
      await act(async () => { reloaded(); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(3);
      expect(screen.getByTestId('captions-approve-all-result').textContent).toContain('scheduled 3 posts');
    });

    // review P1 #3: a post not approved by "Approve all" takes no new words
    // while the posts reload after it, which would be lost if the read failed
    it('starts no new words while the posts reload after "Approve all", then lets the owner edit again', async () => {
      const week = await open((url) => {
        if (url === '/ours/captions/c-1/approve') {
          return jsonResponse({ message: '“Sandbox · dusk” is disabled, so this post wasn’t scheduled.' }, 400);
        }
        if (url.endsWith('/approve')) approvedNow(week, url);
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      const reloaded = holdNextRead();
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.queryByTestId('captions-approve-all-progress')).toBeNull();
      expect(editOf(0).disabled).toBe(true);
      await act(async () => { reloaded(); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(2);
      expect(editOf(0).disabled).toBe(false);
    });

    // review P1 #2: a rewrite note is the owner's words too
    it('holds "Approve all" for a typed rewrite note, and stops it when one is typed while it runs', async () => {
      let settle!: (response: Response) => void;
      await open((url) => {
        if (url === '/ours/captions/c-1/approve') return new Promise<Response>((resolve) => { settle = resolve; });
        return jsonResponse({});
      });
      const noteOf = (index: number) =>
        within(screen.getAllByTestId('caption-card')[index]).getByTestId('caption-rewrite-note') as HTMLInputElement;
      fireEvent.click(within(screen.getAllByTestId('caption-card')[0]).getByTestId('caption-rewrite'));
      fireEvent.click(within(screen.getAllByTestId('caption-card')[2]).getByTestId('caption-rewrite'));
      fireEvent.change(noteOf(2), { target: { value: 'mention the van' } });
      const all = screen.getByTestId('captions-approve-all') as HTMLButtonElement;
      expect(all.disabled).toBe(true);
      expect(screen.getByTestId('captions-approve-all-unsaved').textContent).toContain('Finish or cancel them');
      fireEvent.click(all);
      expect(screen.queryByTestId('captions-approve-all-yes')).toBeNull();
      // an empty note holds nothing
      fireEvent.change(noteOf(2), { target: { value: '' } });
      expect((screen.getByTestId('captions-approve-all') as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      // the post being approved takes no note; a later post's note stops the batch
      fireEvent.change(noteOf(0), { target: { value: 'shorter' } });
      expect(noteOf(0).value).toBe('');
      fireEvent.change(noteOf(2), { target: { value: 'mention the van' } });
      await act(async () => { settle(jsonResponse({})); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(callsFor('/ours/captions/c-2/approve')).toBe(0);
      expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
      expect(screen.getByTestId('captions-approve-all-stopped-unsaved').textContent).toContain('Finish or cancel them');
      expect(noteOf(2).value).toBe('mention the van');
    });

    // review P1 #3: a brand kit save reloads the posts the way a change to one
    // post does, so words typed while it reloads survive a failed read
    it('keeps words typed while the posts reload after a brand kit save, if the read fails', async () => {
      await open(() => jsonResponse({}));
      const online = request.getMockImplementation()!;
      let fail!: () => void;
      const failed = new Promise<void>((resolve) => { fail = resolve; });
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/captions') {
          await failed;
          throw new Error('offline');
        }
        return online(url, init);
      });
      let saved!: Promise<unknown>;
      act(() => { saved = Promise.resolve(brandKitPanel.props!.onSaved!()); });
      fireEvent.click(editOf(0));
      fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      fail();
      await act(async () => { await expect(saved).rejects.toThrow(); });
      expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();
      expect((screen.getByTestId('caption-edit-text') as HTMLTextAreaElement).value).toBe('Closed Friday for repairs');
    });

    // photo touch-ups: a photo that changed (here, words on it drawn with the
    // new brand kit) reads the posts again the same way
    it('keeps words typed when a photo changes and the posts can’t be read again', async () => {
      await open(() => jsonResponse({}));
      const online = request.getMockImplementation()!;
      let version = 1;
      let reads = Infinity;
      request.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === '/ours/photos') return jsonResponse({
          on: true, organizationId: currentUser.value?.orgId, demo: false, kinds: [], allowance: { used: 0, limit: 10, resetsOn: null }, words: null,
          photos: [{ id: 'p1', originalPath: '/uploads/p1.jpg', edit: null, useEdited: false, words: null, version }],
        });
        if (url === '/ours/captions' && reads-- <= 0) throw new Error('offline');
        return online(url, init);
      });
      const saveKit = () => act(async () => {
        await brandKitPanel.props!.onSaved!();
        await vi.advanceTimersByTimeAsync(50);
      });
      await saveKit();
      expect(screen.getByTestId('photos-panel')).toBeTruthy();
      fireEvent.click(editOf(0));
      fireEvent.change(screen.getByTestId('caption-edit-text'), { target: { value: 'Closed Friday for repairs' } });
      const before = callsFor('/ours/captions');
      version = 2;
      reads = 1;
      await saveKit();
      expect(callsFor('/ours/captions')).toBe(before + 2);
      expect(screen.queryByText('We couldn’t load your posts just now.')).toBeNull();
      expect((screen.getByTestId('caption-edit-text') as HTMLTextAreaElement).value).toBe('Closed Friday for repairs');
    });

    // QA R14-001: posts approved one by one after a failed "Approve all"
    // leave the list of posts we couldn't schedule
    it('drops a post from "We couldn’t schedule these posts" once it is approved', async () => {
      let refuse = true;
      const week = await open((url) => {
        if (refuse) return jsonResponse({ message: '“Sandbox · dusk” is disabled, so this post wasn’t scheduled.' }, 400);
        const post = week.captions.find((c) => url === `/ours/captions/${c.id}/approve`)!;
        post.status = 'APPROVED';
        post.calendar = { publishDate: post.scheduledFor, state: 'QUEUE', deleted: false, sandbox: true };
        return jsonResponse({});
      });
      fireEvent.click(screen.getByTestId('captions-approve-all'));
      await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      const failed = () => screen.getByTestId('captions-approve-all-result').textContent;
      expect(failed()).toContain('Monday');
      expect(failed()).toContain('Tuesday');
      expect(failed()).toContain('Wednesday');
      expect(failed()).toContain('couldn’t schedule these posts');
      refuse = false;
      await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
      await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(1);
      expect(failed()).not.toContain('Monday');
      expect(failed()).toContain('Tuesday');
      expect(failed()).toContain('Wednesday');
      for (const _ of [0, 1]) {
        await act(async () => { fireEvent.click(screen.getAllByTestId('caption-approve')[0]); });
        await act(async () => { await vi.advanceTimersByTimeAsync(50); });
      }
      expect(screen.getAllByTestId('caption-approved')).toHaveLength(3);
      expect(failed()).not.toContain('couldn’t schedule');
      expect(failed()).not.toContain('disabled');
    });
  });

  const scheduled = (week: CaptionWeek, index: number) => {
    const post = week.captions[index];
    post.status = 'APPROVED';
    post.calendar = { publishDate: post.scheduledFor, state: 'QUEUE', deleted: false, sandbox: true };
  };

  const beginBatch = async (second: () => Promise<Response>, retryProfile?: () => Promise<Response>) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T12:00:00Z'));
    const week = approvalWeek();
    let offline = false;
    const cache = new Map();
    request.mockImplementation(async (url: string) => {
      const org = currentUser.value!.orgId!;
      if (url === '/ours/business-profile') {
        if (offline) throw new Error('offline');
        if (retryProfile && callsFor(url) > 1) return retryProfile();
        return jsonResponse(profileResponse(org, 'ctx', makeProfile()));
      }
      if (url === '/ours/captions/channels') return jsonResponse({
        organizationId: org, sandboxEnabled: true, realEnabled: false,
        channels: [{ id: 'sandbox', name: 'Test', identifier: 'sandbox', platform: null, choose: null }],
      });
      if (url === '/ours/captions/c-1/approve') return jsonResponse({});
      if (url === '/ours/captions/c-2/approve') {
        offline = true;
        return second();
      }
      if (offline) throw new Error('offline');
      if (url === '/ours/captions') return jsonResponse(weekResponse(org, week));
      throw new Error('Unexpected request');
    });
    const view = renderPage(cache);
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    fireEvent.click(screen.getByTestId('captions-approve-all'));
    await act(async () => { fireEvent.click(screen.getByTestId('captions-approve-all-yes')); });
    expect(callsFor('/ours/captions/c-2/approve')).toBe(1);
    return { view, cache, week, recover: () => { offline = false; } };
  };

  it.each(['approval first', 'refresh first'])('keeps the result if both replies are lost (%s)', async (order) => {
    let settle!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => { settle = resolve; });
    const { recover } = await beginBatch(async () => {
      if (order === 'approval first') throw new Error('offline');
      return pending;
    });
    if (order === 'refresh first') {
      expect(screen.getByTestId('captions-approve-all-progress').textContent).toContain('2 of 3');
      await act(async () => {
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(50);
      });
    }
    const retry = screen.getByRole('button', { name: 'Try again' });
    if (order === 'refresh first') {
      await act(async () => { settle(new Response(null, { status: 504 })); });
    }
    const result = () => screen.getByTestId('captions-approve-all-result').textContent;
    expect(result()).toContain('scheduled 1 post');
    expect(result()).toContain('couldn’t confirm');
    expect(result()).toContain('calendar');
    expect(screen.queryByTestId('captions-approve-all')).toBeNull();
    expect(screen.queryByTestId('caption-approve')).toBeNull();
    recover();
    await act(async () => { fireEvent.click(retry); });
    expect(screen.getByTestId('captions-approve-all')).toBeTruthy();
    expect(result()).toContain('calendar');
    expect(callsFor('/ours/captions')).toBe(3);
    expect(callsFor('/ours/captions/c-1/approve')).toBe(1);
    expect(callsFor('/ours/captions/c-2/approve')).toBe(1);
    expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
  });

  it.each([200, 504])('checks the saved week after a retry beats the pending reply (%i)', async (status) => {
    let settle!: (response: Response) => void;
    const { week, recover } = await beginBatch(() => new Promise((resolve) => { settle = resolve; }));
    scheduled(week, 0);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('captions-approve-all-progress').textContent).toContain('2 of 3');
    recover();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    expect(screen.queryByTestId('captions-approve-all')).toBeNull();
    const buttons = screen.getAllByTestId('caption-approve');
    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => button.hasAttribute('disabled'))).toBe(true);
    fireEvent.click(buttons[0]);
    // The server commits after the retry read, even if the reply then times out.
    scheduled(week, 1);
    let finishRead!: (response: Response) => void;
    request.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRead = resolve; }));
    await act(async () => { settle(new Response(null, { status })); });
    expect(screen.getByTestId('captions-approve-all-result').textContent)
      .toContain(status === 200 ? 'scheduled 2 posts' : 'calendar');
    expect(callsFor('/ours/captions')).toBe(4);
    expect(screen.queryByTestId('captions-approve-all')).toBeNull();
    expect(screen.getAllByTestId('caption-approve').every((b) => b.hasAttribute('disabled'))).toBe(true);
    await act(async () => { finishRead(jsonResponse(weekResponse('org-a', week))); });
    expect(screen.getAllByTestId('caption-approved')).toHaveLength(2);
    expect(screen.getByTestId('caption-approve').hasAttribute('disabled')).toBe(false);
    expect(callsFor('/ours/captions')).toBe(4);
    expect(callsFor('/ours/captions/c-2/approve')).toBe(1);
    expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
  });

  it.each([200, 504])('checks the recovered week while the profile retry is still pending (%i)', async (status) => {
    let settle!: (response: Response) => void;
    let finishProfile!: (response: Response) => void;
    const { week, recover } = await beginBatch(
      () => new Promise((resolve) => { settle = resolve; }),
      () => new Promise((resolve) => { finishProfile = resolve; })
    );
    scheduled(week, 0);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(50);
    });
    const retry = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
    await retry(); // Still offline. Both the week and the profile fail.
    recover();
    await retry(); // The week loads before the profile or the approval reply.
    expect(callsFor('/ours/captions')).toBe(4);
    expect(screen.queryByTestId('caption-approve')).toBeNull();
    scheduled(week, 1);
    await act(async () => { settle(new Response(null, { status })); });
    expect(callsFor('/ours/captions')).toBe(5);
    expect(screen.queryByTestId('caption-approve')).toBeNull();
    await act(async () => { finishProfile(jsonResponse(profileResponse('org-a', 'ctx', makeProfile()))); });
    expect(screen.getAllByTestId('caption-approved')).toHaveLength(2);
    expect(screen.getByTestId('caption-approve').hasAttribute('disabled')).toBe(false);
    expect(callsFor('/ours/captions')).toBe(5);
    expect(callsFor('/ours/captions/c-2/approve')).toBe(1);
    expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
  });

  it('ignores a late batch reply after moving to another business in the same tab', async () => {
    let settle!: (response: Response) => void;
    const { view, cache, recover } = await beginBatch(() => new Promise((resolve) => { settle = resolve; }));
    recover();
    currentUser.value = { orgId: 'org-b' };
    view.rerender(createElement(SWRConfig, { value: { provider: () => cache } }, createElement(CaptionsPage)));
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(screen.getByTestId('captions-approve-all')).toBeTruthy();
    const reads = callsFor('/ours/captions');
    await act(async () => { settle(new Response(null, { status: 504 })); });
    expect(callsFor('/ours/captions')).toBe(reads);
    expect(callsFor('/ours/captions/c-3/approve')).toBe(0);
    expect(screen.queryByTestId('captions-approve-all-result')).toBeNull();
  });

  it('shows the switched-business recovery banner with Reload this page on BusinessSwitchedError and suppresses further captions requests', async () => {
    vi.useFakeTimers();
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-b', 'ctx-b', null));
      }
      if (url === '/ours/captions') {
        return jsonResponse(weekResponse('org-b', makeWeek({ status: 'WRITING' })));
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
        return jsonResponse(weekResponse('org-b', makeWeek({ status: 'WRITING' })));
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
        return jsonResponse(weekResponse('org-a', makeWeek({ status: 'WRITING' })));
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
        return jsonResponse(weekResponse('org-a'));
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
        return jsonResponse(weekResponse('org-a'));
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

// OURS (2026-12-12): "Write next week's posts" names the business the page
// showed, and only that business's answer is shown or kept, however late.
describe('CaptionsPage writing next week for the right business', () => {
  // the business the signed-in session is on; GETs answer for it
  const session = { org: 'org-a' };
  const writeCalls = () =>
    request.mock.calls.filter(([url]) => url === '/ours/captions/write') as [string, RequestInit][];
  const sentBody = (call: number) => JSON.parse(String(writeCalls()[call][1].body));
  const serve = (write: () => Promise<Response> | Response) =>
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse(session.org, `ctx-${session.org}`, makeProfile()));
      }
      if (url === '/ours/captions') return jsonResponse(weekResponse(session.org));
      if (url === '/ours/captions/write') return write();
      throw new Error(`unexpected request: ${url}`);
    });
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };
  const writeButton = () => screen.findByRole('button', { name: 'Write next week’s posts' });
  const writeButtonNow = () =>
    screen.getByRole('button', { name: 'Write next week’s posts' }) as HTMLButtonElement;
  // this tab moves on to business B (as after its user is read again)
  const moveTabTo = (view: ReturnType<typeof render>, cache: Cache, org: string) => {
    session.org = org;
    currentUser.value = { orgId: org };
    view.rerender(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(CaptionsPage))
    );
  };
  const cachedWeek = (cache: Map<string, { data?: { week: CaptionWeek | null } }>, org: string) =>
    cache.get(captionWeekKey(org))?.data;

  beforeEach(() => {
    session.org = 'org-a';
  });

  it('names the business it showed and shows the week it started', async () => {
    serve(() => jsonResponse(weekResponse('org-a', makeWeek({ status: 'WRITING' }))));
    renderPage();
    fireEvent.click(await writeButton());

    await screen.findByTestId('captions-writing');
    expect(writeCalls()).toHaveLength(1);
    expect(writeCalls()[0][1].method).toBe('POST');
    expect(sentBody(0)).toEqual({ organizationId: 'org-a' });
  });

  it('asks for a reload, and keeps nothing, when the server says the session is on another business', async () => {
    const cache = new Map();
    serve(() =>
      jsonResponse(
        { statusCode: 409, message: 'You switched to another business in another tab or window.', businessSwitched: true },
        409
      )
    );
    renderPage(cache);
    fireEvent.click(await writeButton());

    const alert = await screen.findByTestId('captions-switched-business');
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(cachedWeek(cache, 'org-a')?.week).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Reload this page' }));
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(writeCalls()).toHaveLength(1);
  });

  it('never keeps a write answer for another business', async () => {
    const cache = new Map();
    serve(() => jsonResponse(weekResponse('org-b', makeWeek({ status: 'WRITING' }))));
    renderPage(cache);
    fireEvent.click(await writeButton());

    await screen.findByTestId('captions-switched-business');
    expect(cachedWeek(cache, 'org-a')?.week).toBeNull();
    expect(cache.has(captionWeekKey('org-b'))).toBe(false);
    expect(screen.queryByTestId('captions-writing')).toBeNull();
  });

  it.each([
    [409, 'This week changed a moment ago. Please check it and try again.'],
    [403, 'You’ve used all the weeks of posts in your plan this month.'],
    [400, 'Next week’s captions are already written.'],
  ])('shows a %i refusal as before, with the button to try again', async (status, message) => {
    serve(() => jsonResponse({ statusCode: status, message }, status));
    renderPage();
    fireEvent.click(await writeButton());

    expect((await screen.findByTestId('captions-error')).textContent).toContain(message);
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    expect(((await writeButton()) as HTMLButtonElement).disabled).toBe(false);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('asks for a reload when the week shown would be another business’s', async () => {
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-a', 'ctx-a', makeProfile()));
      }
      if (url === '/ours/captions') return jsonResponse(weekResponse('org-b', makeWeek({ status: 'READY' })));
      throw new Error(`unexpected request: ${url}`);
    });
    renderPage();

    await screen.findByTestId('captions-switched-business');
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
    expect(screen.queryByTestId('captions-heading')).toBeNull();
  });

  it('shows no week, and offers no write, for an answer that does not say whose week it is', async () => {
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-a', 'ctx-a', makeProfile()));
      }
      if (url === '/ours/captions') return jsonResponse({ week: null, nextWeekStart: NEXT_WEEK_START });
      throw new Error(`unexpected request: ${url}`);
    });
    renderPage();

    await screen.findByText('We couldn’t load your posts just now.');
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
  });

  it('sends one write for a double click', async () => {
    const answer = deferred<Response>();
    serve(() => answer.promise);
    renderPage();
    const button = await writeButton();
    fireEvent.click(button);
    fireEvent.click(button);

    const starting = await screen.findByRole('button', { name: 'Starting…' });
    expect((starting as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(starting);
    expect(writeCalls()).toHaveLength(1);

    await act(async () => {
      answer.resolve(jsonResponse(weekResponse('org-a', makeWeek({ status: 'WRITING' }))));
    });
    await screen.findByTestId('captions-writing');
    expect(writeCalls()).toHaveLength(1);
  });

  it('says it could not confirm a start whose answer never came, then shows the week if it did start', async () => {
    let started = false;
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-a', 'ctx-a', makeProfile()));
      }
      if (url === '/ours/captions') {
        return jsonResponse(weekResponse('org-a', started ? makeWeek({ status: 'WRITING' }) : null));
      }
      if (url === '/ours/captions/write') {
        started = true;
        throw new TypeError('Failed to fetch');
      }
      throw new Error(`unexpected request: ${url}`);
    });
    renderPage();
    fireEvent.click(await writeButton());

    await screen.findByTestId('captions-writing');
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    expect(writeCalls()).toHaveLength(1);
  });

  // The server can still be accepting the request when the first read runs.
  // Reads may confirm the start, but must never start a second week.
  const delayedStart = async (previous: CaptionWeek | null = null) => {
    vi.useFakeTimers();
    let result = weekResponse('org-a', previous);
    request.mockImplementation(async (url: string) => {
      if (url === '/ours/business-profile') {
        return jsonResponse(profileResponse('org-a', 'ctx-a', makeProfile()));
      }
      if (url === '/ours/captions') return jsonResponse(result);
      if (url === '/ours/captions/write') throw new TypeError('Failed to fetch');
      throw new Error(`unexpected request: ${url}`);
    });
    renderPage();
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { fireEvent.click(writeButtonNow()); });
    expect(screen.getByTestId('captions-error').textContent).toContain(
      'We couldn’t confirm whether your posts started.'
    );
    expect(callsFor('/ours/captions')).toBe(2);
    return (week: CaptionWeek, org = 'org-a') => {
      result = weekResponse(org, week);
    };
  };

  it('checks again when a dropped reply precedes the week being claimed', async () => {
    const publish = await delayedStart();
    publish(makeWeek());
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(screen.getByTestId('captions-writing')).toBeTruthy();
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(writeCalls()).toHaveLength(1);
  });

  it('stops automatic checks and lets the owner check again from an old week', async () => {
    const publish = await delayedStart(makeWeek({ status: 'READY', weekStart: '2026-12-07' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(callsFor('/ours/captions')).toBe(4);
    publish(makeWeek({ status: 'READY' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Check for drafts' }));
    });
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Write next week’s posts' })).toBeNull();
    expect(callsFor('/ours/captions')).toBe(5);
    expect(writeCalls()).toHaveLength(1);
  });

  it('stops checking if a delayed check returns a different business', async () => {
    const publish = await delayedStart();
    publish(makeWeek(), 'org-b');
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(screen.getByTestId('captions-switched-business')).toBeTruthy();
    expect(screen.queryByTestId('captions-writing')).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(callsFor('/ours/captions')).toBe(3);
    expect(writeCalls()).toHaveLength(1);
  });

  it('keeps a late write answer for business A under A only, after this tab moved on to business B', async () => {
    const cache = new Map();
    const answer = deferred<Response>();
    serve(() => answer.promise);
    const view = renderPage(cache);
    fireEvent.click(await writeButton());
    expect(sentBody(0)).toEqual({ organizationId: 'org-a' });

    moveTabTo(view, cache, 'org-b');
    await waitFor(() => expect(cachedWeek(cache, 'org-b')).toMatchObject({ organizationId: 'org-b', week: null }));
    await writeButton();

    await act(async () => {
      answer.resolve(jsonResponse(weekResponse('org-a', makeWeek({ status: 'WRITING' }))));
    });
    await waitFor(() => expect(cachedWeek(cache, 'org-a')?.week?.status).toBe('WRITING'));
    expect(cachedWeek(cache, 'org-b')?.week).toBeNull();
    expect(screen.queryByTestId('captions-writing')).toBeNull();
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    await waitFor(() => expect(writeButtonNow().disabled).toBe(false));
  });

  it.each([
    ['a refusal for another business', () => jsonResponse({ statusCode: 409, message: 'switched', businessSwitched: true }, 409)],
    ['a plan refusal', () => jsonResponse({ statusCode: 403, message: 'You’ve used all the weeks of posts in your plan this month.' }, 403)],
    ['a dropped connection', (): Response => { throw new TypeError('Failed to fetch'); }],
  ])('shows nothing from %s for business A on business B', async (_name, late) => {
    const cache = new Map();
    const answer = deferred<void>();
    serve(async () => {
      await answer.promise;
      return late();
    });
    const view = renderPage(cache);
    fireEvent.click(await writeButton());

    moveTabTo(view, cache, 'org-b');
    await waitFor(() => expect(cachedWeek(cache, 'org-b')).toMatchObject({ organizationId: 'org-b' }));
    await act(async () => {
      answer.resolve();
    });
    await waitFor(() => expect(writeButtonNow().disabled).toBe(false));
    expect(screen.queryByTestId('captions-switched-business')).toBeNull();
    expect(screen.queryByTestId('captions-error')).toBeNull();
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it.each(['org-a', 'org-b'])(
    'never shows a late week read (answering for %s) from business A on business B',
    async (answeredFor) => {
      const cache = new Map();
      const lateA = deferred<Response>();
      request.mockImplementation(async (url: string) => {
        if (url === '/ours/business-profile') {
          return jsonResponse(profileResponse(session.org, `ctx-${session.org}`, makeProfile()));
        }
        if (url === '/ours/captions') {
          return session.org === 'org-a' ? lateA.promise : jsonResponse(weekResponse(session.org));
        }
        throw new Error(`unexpected request: ${url}`);
      });
      const view = renderPage(cache);
      await waitFor(() => expect(callsFor('/ours/captions')).toBe(1));

      moveTabTo(view, cache, 'org-b');
      await writeButton();
      await act(async () => {
        lateA.resolve(jsonResponse(weekResponse(answeredFor, makeWeek({ status: 'WRITING' }))));
      });

      expect(screen.queryByTestId('captions-writing')).toBeNull();
      expect(screen.queryByTestId('captions-switched-business')).toBeNull();
      expect(cachedWeek(cache, 'org-b')?.week).toBeNull();
      expect(await writeButton()).toBeTruthy();
    }
  );
});
