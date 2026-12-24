// @vitest-environment jsdom
// OURS (2026-12-16): Check both profile entry points.
// OURS (2026-12-12): browser-side business pinning, failed-read recovery,
// transient network handling, and 409 stale-form retry lockout for /business-profile.
import { createElement, type ReactNode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SWRConfig } from 'swr';
import { emptyFields, type ProfileFields } from '@gitroom/nestjs-libraries/ours/profile/business.profile.fields';
import {
  type BusinessProfile,
  profileNavigation,
  type ProfileResponse,
  useBusinessProfile,
} from '@gitroom/frontend/ours/profile/business.profile.hooks';
import { BusinessProfilePage } from '@gitroom/frontend/ours/profile/business.profile.page';

const request = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const currentUser = vi.hoisted(() => ({
  value: { orgId: 'org-a' } as { orgId?: string } | undefined,
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({
  useUser: () => currentUser.value,
}));
const features = vi.hoisted(() => ({
  value: undefined as { weeklyPosts: boolean; websiteReads: boolean } | undefined,
  error: undefined as Error | undefined,
}));
const overview = vi.hoisted(() => ({ value: undefined as { plan: { status: string } } | undefined }));
vi.mock('@gitroom/frontend/ours/plans/plans.hooks', () => ({
  usePlanFeatures: () => ({ data: features.value, error: features.error }),
  usePlanOverview: () => ({ data: overview.value }),
}));
vi.mock('@gitroom/react/toaster/toaster', () => ({
  useToaster: () => ({ show: toast }),
}));
vi.mock('next/link', async () => {
  const { createElement: h } = await import('react');
  return {
    default: ({
      href,
      children,
      ...rest
    }: {
      href: string;
      children: ReactNode;
    }) => h('a', { href, ...rest }, children),
  };
});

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

const withFields = (patch: Partial<ProfileFields>): ProfileFields => ({
  ...emptyFields(),
  ...patch,
});

const responseFor = (
  organizationId: string,
  context: string,
  profile: BusinessProfile | null = null
): ProfileResponse => ({
  organizationId,
  context,
  profile,
});

const page = (cache = new Map()) =>
  createElement(
    SWRConfig,
    { value: { provider: () => cache } },
    createElement(BusinessProfilePage)
  );
const renderPage = (cache = new Map()) => render(page(cache));

let reloadSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  request.mockReset();
  toast.mockReset();
  currentUser.value = { orgId: 'org-a' };
  features.value = { weeklyPosts: true, websiteReads: true };
  features.error = undefined;
  overview.value = undefined;
  sessionStorage.clear();
  reloadSpy = vi.spyOn(profileNavigation, 'reload').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  reloadSpy.mockRestore();
});

it.each([false, true])('offers Calendar without changing the profile (saved = %s)', async (saved) => {
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', saved ? makeProfile() : null)));
  renderPage();
  const link = await screen.findByRole('link', { name: /Write your own post in Calendar/ });
  expect(link.getAttribute('href')).toBe('/launches');
  if (saved) {
    expect(screen.getByRole('link', { name: 'Go to your weekly posts' }).getAttribute('href')).toBe('/captions');
  } else {
    expect(screen.getByTestId('profile-start')).toBeTruthy();
  }
  expect(request).toHaveBeenCalledOnce();
});

// OURS (2026-12-23): Standard covers scheduling the owner's own posts
it.each([
  ['no profile yet', null],
  ['a website that could not be read', makeProfile({ status: 'FAILED', websiteUrl: 'https://shop.example.invalid', errorMessage: 'This plan covers scheduling your own posts only.' })],
  ['a saved profile', makeProfile()],
  ['a profile read from a website', makeProfile({ pages: [{ url: 'https://shop.example.invalid', title: 'Shop' }] as BusinessProfile['pages'] })],
])('offers neither weekly posts nor a website read when the plan covers neither (%s)', async (_name, profile) => {
  features.value = { weeklyPosts: false, websiteReads: false };
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', profile)));
  renderPage();
  await screen.findByRole('link', { name: /Write your own post in Calendar/ });
  expect(document.body.textContent).not.toMatch(/weekly|read (my|your) website again|add my website|we can write about/i);
  expect(document.querySelector('a[href="/captions"]')).toBeNull();
  expect(screen.queryByTestId('profile-start')).toBeNull();
  // the owner's own details are then the way to start, without another click
  expect(!!screen.queryByTestId('profile-owner-form')).toBe(profile?.status !== 'READY');
  expect(request).toHaveBeenCalledOnce();
});

it('offers no start until the plan is known', async () => {
  features.value = undefined;
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
  const view = renderPage();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  await act(async () => {});
  expect(screen.queryByTestId('profile-start')).toBeNull();
  features.value = { weeklyPosts: true, websiteReads: true };
  view.rerender(page());
  expect(screen.getByTestId('profile-start')).toBeTruthy();
});

it('takes the website form away when the plan stops covering it', async () => {
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', makeProfile())));
  const view = renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Add my website' }));
  expect(screen.getByTestId('profile-start')).toBeTruthy();
  features.value = { weeklyPosts: false, websiteReads: false };
  view.rerender(page());
  expect(screen.queryByTestId('profile-start')).toBeNull();
});

it('keeps what the owner is typing when the plan changes to one that reads websites', async () => {
  features.value = { weeklyPosts: false, websiteReads: false };
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
  const view = renderPage();
  fireEvent.change(await screen.findByLabelText('Business name'), { target: { value: 'Ferry Lane Bakery' } });
  features.value = { weeklyPosts: true, websiteReads: true };
  view.rerender(page());
  expect(screen.getByTestId('profile-start')).toBeTruthy();
  expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe('Ferry Lane Bakery');
});

// the first read of the plan failed, and a later one says what it covers
it('keeps what the owner is typing when the plan is known only afterwards', async () => {
  features.value = undefined;
  features.error = new Error('load failed');
  request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
  const view = renderPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Enter my details instead' }));
  fireEvent.change(screen.getByLabelText('Business name'), { target: { value: 'Ferry Lane Bakery' } });
  features.value = { weeklyPosts: false, websiteReads: false };
  view.rerender(page());
  expect(screen.queryByTestId('profile-start')).toBeNull();
  expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe('Ferry Lane Bakery');
});

// QA R27-001: without a plan Save is refused, and Back from Plan and usage
// found both boxes empty
describe('without a plan', () => {
  const refused = () =>
    jsonResponse({ message: 'You don’t have a plan at the moment. Start one on Plan and usage to schedule posts and connect channels.' }, 403);

  it.each(['ended', 'trial-ended'])('says saving needs a plan before the owner types (%s)', async (status) => {
    features.value = { weeklyPosts: false, websiteReads: false };
    overview.value = { plan: { status } };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    renderPage();
    const notice = await screen.findByTestId('profile-needs-plan');
    expect(notice.textContent).toContain('Saving your details needs a plan. If you haven’t started your free trial yet');
    expect(within(notice).getByRole('link', { name: 'Plan and usage' }).getAttribute('href')).toBe('/plan');
    expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe('');
  });

  it.each(['trial', 'active'])('says nothing about plans on a %s plan', async (status) => {
    overview.value = { plan: { status } };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    renderPage();
    await screen.findByTestId('profile-start');
    expect(screen.queryByTestId('profile-needs-plan')).toBeNull();
  });

  it('keeps both answers after a refused save, when the owner comes back to the page', async () => {
    features.value = { weeklyPosts: false, websiteReads: false };
    overview.value = { plan: { status: 'ended' } };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    request.mockResolvedValueOnce(refused());
    const first = renderPage();
    fireEvent.change(await screen.findByLabelText('Business name'), { target: { value: 'Ferry Lane Bakery' } });
    fireEvent.change(screen.getByLabelText('One thing you do or sell'), { target: { value: 'Sourdough loaves' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my details' }));
    await screen.findByTestId('profile-owner-error');
    // off to Plan and usage, then Back: a new page
    first.unmount();
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    renderPage();
    expect(((await screen.findByLabelText('Business name')) as HTMLInputElement).value).toBe('Ferry Lane Bakery');
    expect((screen.getByLabelText('One thing you do or sell') as HTMLInputElement).value).toBe('Sourdough loaves');
  });

  it('forgets the kept answers once they are saved', async () => {
    features.value = { weeklyPosts: false, websiteReads: false };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-2', makeProfile())));
    renderPage();
    fireEvent.change(await screen.findByLabelText('Business name'), { target: { value: 'Ferry Lane Bakery' } });
    fireEvent.change(screen.getByLabelText('One thing you do or sell'), { target: { value: 'Sourdough loaves' } });
    expect(sessionStorage.getItem('kanosena.profileDraft')).toContain('Ferry Lane Bakery');
    fireEvent.click(screen.getByRole('button', { name: 'Save my details' }));
    await waitFor(() => expect(screen.queryByTestId('profile-owner-form')).toBeNull());
    expect(sessionStorage.getItem('kanosena.profileDraft')).toBeNull();
  });

  it('keeps the answers only for the business they were typed for', async () => {
    features.value = { weeklyPosts: false, websiteReads: false };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx', null)));
    const first = renderPage();
    fireEvent.change(await screen.findByLabelText('Business name'), { target: { value: 'Ferry Lane Bakery' } });
    first.unmount();
    currentUser.value = { orgId: 'org-b' };
    request.mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b', null)));
    renderPage();
    expect(((await screen.findByLabelText('Business name')) as HTMLInputElement).value).toBe('');
  });
});

describe('business-switch isolation (fail closed)', () => {
  it('refuses to render or arm Business B on mount when UserContext is still Business A', async () => {
    request.mockResolvedValueOnce(
      jsonResponse(responseFor('org-b', 'ctx-b-empty', null))
    );

    renderPage();

    const banner = await screen.findByTestId('profile-switched-business');
    expect(banner.textContent).toContain('switched to another business');
    expect(screen.queryByTestId('profile-start')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enter my details instead' })).toBeNull();

    fireEvent.click(within(banner).getByRole('button', { name: 'Reload this page' }));
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('fails closed without fetching when UserContext has no orgId', () => {
    currentUser.value = undefined;
    renderPage();
    expect(screen.getByTestId('profile-switched-business')).toBeTruthy();
    expect(request).not.toHaveBeenCalled();

    cleanup();
    currentUser.value = { orgId: '' };
    renderPage();
    expect(screen.getByTestId('profile-switched-business')).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it('reloads and never arms Business B on "Show the latest version" after a 409', async () => {
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-1', null)))
      .mockResolvedValueOnce(
        jsonResponse(
          { message: 'You switched to another business, so nothing was saved.' },
          409
        )
      )
      .mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b-empty', null)));

    renderPage();
    await screen.findByTestId('profile-start');

    fireEvent.click(screen.getByRole('button', { name: 'Enter my details instead' }));
    fireEvent.change(screen.getByLabelText('Business name'), {
      target: { value: 'Business A Roofing' },
    });
    fireEvent.change(screen.getByLabelText('One thing you do or sell'), {
      target: { value: 'Slate repairs' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save my details' }));

    const alert = await screen.findByTestId('profile-owner-error');
    fireEvent.click(within(alert).getByTestId('profile-show-latest'));

    await screen.findByTestId('profile-switched-business');
    expect(reloadSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('profile-owner-form')).toBeNull();
    expect(screen.queryByTestId('profile-start')).toBeNull();
  });

  it('fails closed and stops polling if a build poll returns another business', async () => {
    vi.useFakeTimers();
    const crawling = makeProfile({
      status: 'CRAWLING',
      websiteUrl: 'https://site-a.example/',
      progress: { stage: 'reading', done: 1, total: 4 },
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-crawl', crawling)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b-empty', null)));

    renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('profile-progress')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1700);
    });
    expect(screen.getByTestId('profile-switched-business')).toBeTruthy();
    expect(screen.queryByTestId('profile-start')).toBeNull();
    expect(request).toHaveBeenCalledTimes(2);

    // polling must not keep firing once a business switch is detected
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('keeps Progress mounted when a background poll fails transiently', async () => {
    vi.useFakeTimers();
    const crawling = makeProfile({
      status: 'CRAWLING',
      websiteUrl: 'https://site-a.example/',
      progress: { stage: 'reading', done: 1, total: 4 },
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-crawl', crawling)))
      .mockRejectedValueOnce(new Error('transient network blip'));

    renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('profile-progress')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1700);
    });
    expect(screen.getByTestId('profile-progress')).toBeTruthy();
    expect(screen.queryByTestId('profile-switched-business')).toBeNull();
  });

  it('pins "Read my website again" to opened context + own saves and targets pages[0].url', async () => {
    const fields = withFields({
      businessName: {
        claims: [{ value: 'Harbour Bakery', origin: 'website', sources: [] }],
      },
      phone: { claims: [] },
    });
    const initial = makeProfile({
      status: 'READY',
      // mismatched websiteUrl vs displayed source page to verify pages[0].url wins
      websiteUrl: 'https://wrong-old-target.example/',
      pages: [{ url: 'https://harbour.example/', title: 'Harbour Bakery' }],
      fields,
    });
    const afterPhone = makeProfile({
      ...initial,
      fields: {
        ...fields,
        phone: {
          claims: [{ value: '01234 567890', origin: 'owner', sources: [] }],
          ownerEdited: true,
        },
      },
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-1', initial)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-2', afterPhone)))
      .mockResolvedValueOnce(
        jsonResponse({ message: 'Your business profile changed in another tab.' }, 409)
      );

    renderPage();
    await screen.findByTestId('profile-summary');

    // own field save moves the pinned context from ctx-1 -> ctx-2
    const phoneCard = screen.getByTestId('profile-field-phone');
    fireEvent.click(within(phoneCard).getByRole('button', { name: 'Add' }));
    fireEvent.change(within(phoneCard).getByLabelText('Phone'), {
      target: { value: '01234 567890' },
    });
    fireEvent.click(within(phoneCard).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(phoneCard.textContent).toContain('01234 567890'));

    const rebuildBtn = screen.getByRole('button', { name: 'Read my website again' });
    fireEvent.click(rebuildBtn);

    const err = await screen.findByTestId('profile-rebuild-error');
    expect(err.textContent).toContain('changed in another tab');
    const buildCall = request.mock.calls.find(([url]) => url === '/ours/business-profile/build');
    expect(JSON.parse(buildCall![1].body)).toEqual({
      url: 'https://harbour.example/',
      context: 'ctx-2',
    });

    // stale rebuild button stays disabled until explicitly refreshed
    expect((rebuildBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(rebuildBtn);
    expect(
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/build')
    ).toHaveLength(1);
  });
});

describe('failed-read recovery vs clean manual start', () => {
  it('offers only KeepSaved + website retry (no manual replacement) when partial saved details exist', async () => {
    const partial = makeProfile({
      status: 'FAILED',
      websiteUrl: 'https://mistyped.example/',
      errorMessage: 'We could not reach your website.',
      pages: [{ url: 'https://original.example/', title: 'Original' }],
      fields: withFields({
        email: {
          claims: [
            {
              value: 'hello@original.example',
              origin: 'website',
              sources: [{ url: 'https://original.example/', quote: 'hello@original.example' }],
            },
          ],
        },
      }),
    });
    const restored = makeProfile({
      ...partial,
      status: 'READY',
      websiteUrl: 'https://original.example/',
      errorMessage: null,
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-failed', partial)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-restored', restored)));

    renderPage();
    const keepSection = await screen.findByTestId('profile-keep');
    expect(screen.queryByRole('button', { name: 'Enter my details instead' })).toBeNull();

    fireEvent.click(
      within(keepSection).getByRole('button', { name: 'Keep my saved details' })
    );
    await screen.findByTestId('profile-summary');
    expect(screen.getByTestId('profile-summary').textContent).toContain('original.example');
    expect(screen.getByTestId('profile-field-email').textContent).toContain(
      'hello@original.example'
    );
  });

  it('offers manual start (and no KeepSaved) on an empty failed initial site read', async () => {
    const emptyFailed = makeProfile({
      status: 'FAILED',
      websiteUrl: 'https://broken.example/',
      errorMessage: 'We could not reach your website.',
      pages: [],
      fields: emptyFields(),
    });
    request.mockResolvedValueOnce(
      jsonResponse(responseFor('org-a', 'ctx-empty-failed', emptyFailed))
    );

    renderPage();
    await screen.findByTestId('profile-start');
    expect(screen.queryByTestId('profile-keep')).toBeNull();
    expect(screen.getByRole('button', { name: 'Enter my details instead' })).toBeTruthy();
  });
});

describe('network resilience, stale mount cache, and 409 stale-form lockout', () => {
  it('waits for fresh load after navigating from another route with stale SWR cache', async () => {
    const cache = new Map();
    const OtherRoute = () => {
      const { data } = useBusinessProfile();
      return createElement('div', { 'data-testid': 'other-loaded' }, data?.context || 'loading');
    };
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-stale-from-captions', null)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-fresh-on-profile', null)))
      .mockResolvedValueOnce(
        jsonResponse(
          responseFor(
            'org-a',
            'ctx-after-build',
            makeProfile({ status: 'CRAWLING', websiteUrl: 'https://fresh.example/' })
          )
        )
      );

    // populate shared SWR cache via useBusinessProfile() as /captions does
    const first = render(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(OtherRoute))
    );
    await waitFor(() =>
      expect(screen.getByTestId('other-loaded').textContent).toBe('ctx-stale-from-captions')
    );
    first.unmount();

    // navigate to /business-profile: must not pin ctx-stale-from-captions
    renderPage(cache);
    await screen.findByTestId('profile-start');
    fireEvent.change(screen.getByLabelText('Your website address'), {
      target: { value: 'https://fresh.example/' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Read my website' }));

    await screen.findByTestId('profile-progress');
    const buildCall = request.mock.calls.find(([url]) => url === '/ours/business-profile/build');
    expect(JSON.parse(buildCall![1].body).context).toBe('ctx-fresh-on-profile');
  });

  it('does not revalidate or wipe typed form input on reconnect after an offline save error', async () => {
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-1', null)))
      .mockRejectedValueOnce(new Error('offline'));

    renderPage();
    await screen.findByTestId('profile-start');
    fireEvent.click(screen.getByRole('button', { name: 'Enter my details instead' }));

    const name = screen.getByLabelText('Business name') as HTMLInputElement;
    const service = screen.getByLabelText('One thing you do or sell') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Holloway Plumbing' } });
    fireEvent.change(service, { target: { value: 'Boiler servicing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my details' }));

    await screen.findByTestId('profile-owner-error');
    const callsBeforeOnline = request.mock.calls.length;

    await act(async () => {
      window.dispatchEvent(new Event('online'));
      // SWR schedules reconnect revalidation on the next timer.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // revalidateOnReconnect is off: no background GET and typed text stays intact
    expect(request.mock.calls.length).toBe(callsBeforeOnline);
    expect(name.value).toBe('Holloway Plumbing');
    expect(service.value).toBe('Boiler servicing');
    // transient network error keeps Save enabled for retry
    expect(
      (screen.getByRole('button', { name: 'Save my details' }) as HTMLButtonElement).disabled
    ).toBe(false);
  });

  it('disables OwnerForm retries (click and Enter/submit) at 409 and handles transient Show-latest failure without unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const latestProfile = makeProfile({
        status: 'READY',
        fields: withFields({
          businessName: {
            claims: [{ value: 'Holloway Heating', origin: 'owner', sources: [] }],
            ownerEdited: true,
          },
          services: {
            claims: [{ value: 'Boiler repairs', origin: 'owner', sources: [] }],
            ownerEdited: true,
          },
        }),
      });
      request
        .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-1', null)))
        .mockResolvedValueOnce(
          jsonResponse({ message: 'Your business profile changed in another tab.' }, 409)
        )
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-2', latestProfile)));

      renderPage();
      await screen.findByTestId('profile-start');
      fireEvent.click(screen.getByRole('button', { name: 'Enter my details instead' }));

      const name = screen.getByLabelText('Business name') as HTMLInputElement;
      const service = screen.getByLabelText('One thing you do or sell') as HTMLInputElement;
      const save = screen.getByRole('button', { name: 'Save my details' }) as HTMLButtonElement;
      fireEvent.change(name, { target: { value: 'Holloway Plumbing' } });
      fireEvent.change(service, { target: { value: 'Boiler servicing' } });
      fireEvent.click(save);

      const alert = await screen.findByTestId('profile-owner-error');
      expect(alert.textContent).toContain('changed in another tab');
      expect(save.disabled).toBe(true);
      expect(name.value).toBe('Holloway Plumbing');
      expect(service.value).toBe('Boiler servicing');

      // retries via click, Enter key, and form submit are all blocked while stale
      const countManual = () =>
        request.mock.calls.filter(([url]) => url === '/ours/business-profile/manual').length;
      expect(countManual()).toBe(1);
      fireEvent.click(save);
      fireEvent.keyDown(name, { key: 'Enter' });
      fireEvent.keyDown(service, { key: 'Enter' });
      fireEvent.submit(screen.getByTestId('profile-owner-form'));
      expect(countManual()).toBe(1);

      // transient failure on "Show the latest version" keeps typed form & shows inline error
      const showLatest = within(alert).getByTestId('profile-show-latest');
      fireEvent.click(showLatest);
      const refreshErr = await screen.findByTestId('profile-refresh-error');
      expect(refreshErr.textContent).toContain('couldn’t load the latest version');
      expect(name.value).toBe('Holloway Plumbing');
      expect(save.disabled).toBe(true);
      expect(unhandled).toEqual([]);

      // once connection returns, clicking "Show the latest version" loads the latest profile
      fireEvent.click(showLatest);
      await screen.findByTestId('profile-summary');
      expect(screen.getByTestId('profile-field-businessName').textContent).toContain(
        'Holloway Heating'
      );
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('disables StartForm, KeepSaved, and ProfileFieldCard retries (incl. Enter) at 409', async () => {
    // 1) StartForm + KeepSaved on a failed profile with prior details
    const failedSaved = makeProfile({
      status: 'FAILED',
      websiteUrl: 'https://site.example/',
      errorMessage: 'Could not reach site.',
      pages: [{ url: 'https://site.example/', title: 'Site' }],
      fields: withFields({
        businessName: {
          claims: [{ value: 'Site Co', origin: 'website', sources: [] }],
        },
      }),
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-f1', failedSaved)))
      .mockResolvedValueOnce(jsonResponse({ message: 'Changed elsewhere.' }, 409))
      .mockResolvedValueOnce(jsonResponse({ message: 'Changed elsewhere.' }, 409));

    renderPage();
    await screen.findByTestId('profile-keep');

    const readBtn = screen.getByRole('button', { name: 'Read my website' }) as HTMLButtonElement;
    const urlInput = screen.getByLabelText('Your website address');
    fireEvent.click(readBtn);
    await screen.findByTestId('profile-error');
    expect(readBtn.disabled).toBe(true);
    fireEvent.keyDown(urlInput, { key: 'Enter' });
    fireEvent.submit(screen.getByTestId('profile-start'));
    expect(
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/build')
    ).toHaveLength(1);

    const keepBtn = screen.getByRole('button', {
      name: 'Keep my saved details',
    }) as HTMLButtonElement;
    fireEvent.click(keepBtn);
    await screen.findByTestId('profile-keep-error');
    expect(keepBtn.disabled).toBe(true);
    fireEvent.click(keepBtn);
    expect(
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/keep')
    ).toHaveLength(1);

    // 2) ProfileFieldCard at 409
    cleanup();
    request.mockReset();
    const ready = makeProfile({
      status: 'READY',
      fields: withFields({
        businessName: {
          claims: [{ value: 'Site Co', origin: 'owner', sources: [] }],
          ownerEdited: true,
        },
        phone: { claims: [] },
      }),
    });
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-r1', ready)))
      .mockResolvedValueOnce(jsonResponse({ message: 'Changed elsewhere.' }, 409));

    renderPage();
    await screen.findByTestId('profile-summary');
    const phoneCard = screen.getByTestId('profile-field-phone');
    fireEvent.click(within(phoneCard).getByRole('button', { name: 'Add' }));
    const input = within(phoneCard).getByLabelText('Phone');
    fireEvent.change(input, { target: { value: '01234 000000' } });
    const fieldSave = within(phoneCard).getByRole('button', {
      name: 'Save',
    }) as HTMLButtonElement;
    fireEvent.click(fieldSave);
    await within(phoneCard).findByTestId('profile-show-latest');
    expect(fieldSave.disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(fieldSave);
    expect(
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/fields/phone')
    ).toHaveLength(1);
  });
});

describe('pending responses and open edits', () => {
  const named = (org: string, name: string) =>
    jsonResponse(
      responseFor(org, name, makeProfile({
        fields: withFields({
          businessName: {
            claims: [{ value: name, origin: 'owner', sources: [] }],
            ownerEdited: true,
          },
        }),
      }))
    );
  const conflict = () => jsonResponse({ message: 'Changed elsewhere.' }, 409);
  const holdResponse = () => {
    let respond!: (answer: Response) => void;
    const pending = new Promise<Response>((resolve) => { respond = resolve; });
    return {
      pending,
      finish: (answer: Response) => act(async () => {
        respond(answer);
        await pending;
      }),
    };
  };
  const add = (key: 'phone' | 'email' = 'phone') => {
    const card = within(screen.getByTestId(`profile-field-${key}`));
    fireEvent.click(card.getByRole('button', { name: 'Add' }));
    fireEvent.change(card.getByRole('textbox'), { target: { value: 'Example' } });
    fireEvent.click(card.getByRole('button', { name: 'Save' }));
    return card;
  };

  it.each(['save', 'refresh'])(
    'keeps the new business and cache intact after a late %s',
    async (source) => {
      const late = holdResponse();
      const cache = new Map();
      const page = () =>
        createElement(SWRConfig, { value: { provider: () => cache } }, createElement(BusinessProfilePage));
      request.mockResolvedValueOnce(named('org-a', 'First workshop'));
      if (source === 'refresh') request.mockResolvedValueOnce(conflict());
      request.mockReturnValueOnce(late.pending).mockImplementation(async (url) => {
        expect(url).toBe('/ours/business-profile');
        return named('org-b', 'Second workshop');
      });

      const view = render(page());
      await screen.findByText('First workshop');
      const card = add();
      if (source === 'refresh') fireEvent.click(await card.findByTestId('profile-show-latest'));
      expect(request).toHaveBeenCalledTimes(source === 'refresh' ? 3 : 2);
      currentUser.value = { orgId: 'org-b' };
      view.rerender(page());
      await screen.findByText('Second workshop');
      await late.finish(named('org-a', 'Late reply'));

      expect(cache.get('ours-business-profile:org-b')?.data).toMatchObject({
        organizationId: 'org-b',
        context: 'Second workshop',
      });
      expect(screen.getByText('Second workshop')).toBeTruthy();
      expect(screen.queryByText('Late reply')).toBeNull();
      expect(reloadSpy).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
    }
  );

  it('waits for completed text before saving and locks that edit until its reply', async () => {
    const late = holdResponse();
    request
      .mockResolvedValueOnce(named('org-a', 'First workshop'))
      .mockReturnValueOnce(late.pending);
    renderPage();
    await screen.findByText('First workshop');
    const card = within(screen.getByTestId('profile-field-phone'));
    fireEvent.click(card.getByRole('button', { name: 'Add' }));
    const field = card.getByRole('textbox') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Example' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    expect(request).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(request).toHaveBeenCalledTimes(2);
    const cancel = card.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    expect(field.disabled).toBe(true);
    fireEvent.click(cancel);
    await late.finish(conflict());
    expect(card.getByRole('textbox')).toBe(field);
    expect(field.value).toBe('Example');
    expect(field.disabled).toBe(false);
    expect(cancel.disabled).toBe(false);
    expect(card.getByTestId('profile-show-latest')).toBeTruthy();
  });

  it('keeps the edit when an apparent success cannot be displayed safely', async () => {
    const bad: Record<string, unknown>[] = [
      { fields: {} },
      { pages: null },
      { pages: [{ url: 5 }] },
      { status: 'unexpected' },
      { fields: { ...emptyFields(), phone: { claims: [null] } } },
      { fields: { ...emptyFields(), services: { claims: [{ value: 'A', origin: 'website', sources: [{}] }] } } },
    ];
    request.mockResolvedValueOnce(named('org-a', 'First workshop'));
    for (const partial of bad) {
      request.mockResolvedValueOnce(jsonResponse({
        organizationId: 'org-a',
        context: 'invalid',
        profile: { ...makeProfile(), ...partial },
      }));
    }
    renderPage();
    await screen.findByText('First workshop');
    const card = add();
    for (let i = 0; i < bad.length; i++) {
      if (i > 0) fireEvent.click(card.getByRole('button', { name: 'Save' }));
      expect((await card.findByRole('alert')).textContent).toContain('couldn’t confirm');
      expect((card.getByRole('textbox') as HTMLInputElement).value).toBe('Example');
      expect(toast).not.toHaveBeenCalled();
    }
    expect(request).toHaveBeenCalledTimes(bad.length + 1);
  });

  it('explains how to refresh if another save finishes during Show latest', async () => {
    const save = holdResponse();
    const refresh = holdResponse();
    request
      .mockResolvedValueOnce(named('org-a', 'First workshop'))
      .mockReturnValueOnce(save.pending)
      .mockResolvedValueOnce(conflict())
      .mockReturnValueOnce(refresh.pending)
      .mockResolvedValueOnce(named('org-a', 'Latest version'));
    renderPage();
    await screen.findByText('First workshop');
    add();
    const other = add('email');
    fireEvent.click(await other.findByTestId('profile-show-latest'));
    await save.finish(named('org-a', 'Saved version'));
    await refresh.finish(named('org-a', 'Older version'));
    expect(screen.getByText('Saved version')).toBeTruthy();
    expect(screen.queryByText('Older version')).toBeNull();
    expect((other.getByRole('textbox') as HTMLInputElement).value).toBe('Example');
    expect((await other.findByTestId('profile-refresh-error')).textContent).toContain('try again');
    fireEvent.click(other.getByTestId('profile-show-latest'));
    await screen.findByText('Latest version');
    expect(screen.queryByTestId('profile-show-latest')).toBeNull();
    expect(request).toHaveBeenCalledTimes(5);
  });

  it('keeps an unfinished website address when another field saves', async () => {
    request
      .mockResolvedValueOnce(named('org-a', 'First workshop'))
      .mockResolvedValueOnce(named('org-a', 'Updated workshop'));
    renderPage();
    await screen.findByText('First workshop');
    fireEvent.click(screen.getByRole('button', { name: 'Add my website' }));
    const address = screen.getByLabelText('Your website address');
    fireEvent.change(address, { target: { value: 'workshop.example' } });
    add();
    await screen.findByText('Updated workshop');
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).value)
      .toBe('workshop.example');
  });

  it('keeps a conflicted edit locked across Cancel and Add until refreshed', async () => {
    request.mockResolvedValueOnce(named('org-a', 'First workshop')).mockImplementation(async () => conflict());
    renderPage();
    await screen.findByText('First workshop');
    const card = add();
    await card.findByTestId('profile-show-latest');
    fireEvent.click(card.getByRole('button', { name: 'Cancel' }));
    add();
    fireEvent.keyDown(card.getByRole('textbox'), { key: 'Enter' });
    expect(request).toHaveBeenCalledTimes(2);
    expect((card.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(card.getByRole('alert').textContent).toContain('all unsaved changes on this page');
  });

  it.each(['org-a', 'org-b'])(
    'keeps the newest refresh even if a late reply belongs to %s',
    async (org) => {
      const late = holdResponse();
      const cache = new Map();
      request
        .mockResolvedValueOnce(named('org-a', 'First workshop'))
        .mockResolvedValueOnce(conflict())
        .mockResolvedValueOnce(conflict())
        .mockReturnValueOnce(late.pending)
        .mockResolvedValueOnce(named('org-a', 'Latest version'));
      renderPage(cache);
      await screen.findByText('First workshop');
      const phone = add();
      const email = add('email');
      fireEvent.click(await phone.findByTestId('profile-show-latest'));
      fireEvent.click(await email.findByTestId('profile-show-latest'));
      await screen.findByText('Latest version');
      await late.finish(named(org, 'Previous version'));
      expect(cache.get('ours-business-profile:org-a')?.data.context).toBe('Latest version');
      expect(screen.getByText('Latest version')).toBeTruthy();
      expect(screen.queryByTestId('profile-switched-business')).toBeNull();
      expect(reloadSpy).not.toHaveBeenCalled();
    }
  );
});

describe('collapsible forms preserve state, busy guards, and 409 locks', () => {
  const holdResponse = () => {
    let respond!: (answer: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    return {
      pending,
      finish: (answer: Response) =>
        act(async () => {
          respond(answer);
          await pending;
        }),
    };
  };

  it('preserves OwnerForm typing, busy guard, and 409 lock across collapse/reopen until refreshed or switched', async () => {
    const pending = holdResponse();
    const orgBEmptyFailed = makeProfile({
      status: 'FAILED',
      websiteUrl: 'https://org-b.example/',
      errorMessage: 'Org B site could not be reached.',
      pages: [],
      fields: emptyFields(),
    });
    const cache = new Map();
    const page = () =>
      createElement(
        SWRConfig,
        { value: { provider: () => cache } },
        createElement(BusinessProfilePage)
      );
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-1', null)))
      .mockReturnValueOnce(pending.pending)
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-2', null)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b-1', orgBEmptyFailed)));

    const view = render(page());
    await screen.findByTestId('profile-start');

    const toggle = screen.getByRole('button', { name: 'Enter my details instead' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('profile-owner-form')).toBeNull();

    // open, type, collapse, verify hidden wrapper (not flex) and no accessible controls, then reopen
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText('Business name'), {
      target: { value: 'Holloway Plumbing' },
    });
    fireEvent.change(screen.getByLabelText('One thing you do or sell'), {
      target: { value: 'Boiler servicing' },
    });

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const form = screen.getByTestId('profile-owner-form');
    const wrapper = form.parentElement!;
    expect(wrapper.hidden).toBe(true);
    expect(wrapper.className).toContain('hidden');
    expect(wrapper.className).not.toContain('flex');
    expect(screen.queryByRole('button', { name: 'Save my details' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Business name' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(wrapper.hidden).toBe(false);
    expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe(
      'Holloway Plumbing'
    );
    expect(
      (screen.getByLabelText('One thing you do or sell') as HTMLInputElement).value
    ).toBe('Boiler servicing');

    // submit, collapse & reopen while busy: duplicate submit via click/Enter/submit stays blocked
    fireEvent.click(screen.getByRole('button', { name: 'Save my details' }));
    const countManual = () =>
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/manual').length;
    expect(countManual()).toBe(1);

    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(false);
    const savingBtn = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement;
    expect(savingBtn.disabled).toBe(true);
    expect((screen.getByLabelText('Business name') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('One thing you do or sell') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(savingBtn);
    fireEvent.keyDown(screen.getByLabelText('Business name'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByLabelText('One thing you do or sell'), { key: 'Enter' });
    fireEvent.submit(form);
    expect(countManual()).toBe(1);

    // collapse again and let a 409 arrive while collapsed: state & lockout survive reopen
    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(true);
    await pending.finish(
      jsonResponse({ message: 'Your business profile changed in another tab.' }, 409)
    );
    await waitFor(() => expect(screen.getByTestId('profile-owner-error')).toBeTruthy());
    expect(wrapper.hidden).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(false);
    expect((screen.getByLabelText('Business name') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('One thing you do or sell') as HTMLInputElement).disabled).toBe(false);
    const alert = screen.getByTestId('profile-owner-error');
    expect(alert.textContent).toContain('changed in another tab');
    const saveBtn = screen.getByRole('button', { name: 'Save my details' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe(
      'Holloway Plumbing'
    );
    expect(
      (screen.getByLabelText('One thing you do or sell') as HTMLInputElement).value
    ).toBe('Boiler servicing');
    fireEvent.click(saveBtn);
    fireEvent.keyDown(screen.getByLabelText('Business name'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByLabelText('One thing you do or sell'), { key: 'Enter' });
    fireEvent.submit(form);
    expect(countManual()).toBe(1);

    // explicit fresh latest resets OwnerStart cleanly
    fireEvent.click(within(alert).getByTestId('profile-show-latest'));
    await waitFor(() => expect(screen.queryByTestId('profile-owner-form')).toBeNull());
    const resetToggle = screen.getByRole('button', { name: 'Enter my details instead' });
    expect(resetToggle.getAttribute('aria-expanded')).toBe('false');

    // genuine business switch also resets an opened form cleanly
    fireEvent.click(resetToggle);
    fireEvent.change(screen.getByLabelText('Business name'), {
      target: { value: 'Org A Draft' },
    });
    currentUser.value = { orgId: 'org-b' };
    view.rerender(page());
    await screen.findByText('Org B site could not be reached.');
    expect(screen.queryByTestId('profile-owner-form')).toBeNull();
    const orgBToggle = screen.getByRole('button', { name: 'Enter my details instead' });
    expect(orgBToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(orgBToggle);
    expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe('');
  });

  it('preserves ReadyView "Add my website" typing, busy guard, and 409 lock across collapse/reopen until refreshed or switched', async () => {
    const pending = holdResponse();
    const readyA = makeProfile({
      status: 'READY',
      pages: [],
      fields: withFields({
        businessName: {
          claims: [{ value: 'Org A Plumbing', origin: 'owner', sources: [] }],
          ownerEdited: true,
        },
      }),
    });
    const readyB = makeProfile({
      status: 'READY',
      pages: [],
      fields: withFields({
        businessName: {
          claims: [{ value: 'Org B Heating', origin: 'owner', sources: [] }],
          ownerEdited: true,
        },
      }),
    });
    const cache = new Map();
    const page = () =>
      createElement(
        SWRConfig,
        { value: { provider: () => cache } },
        createElement(BusinessProfilePage)
      );
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-1', readyA)))
      .mockReturnValueOnce(pending.pending)
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-a-2', readyA)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b-1', readyB)));

    const view = render(page());
    await screen.findByText('Org A Plumbing');

    const toggle = screen.getByRole('button', { name: 'Add my website' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('profile-start')).toBeNull();

    // open, type, collapse, verify hidden wrapper (not flex) and no accessible controls, then reopen
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.change(screen.getByLabelText('Your website address'), {
      target: { value: 'https://org-a.example' },
    });

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const form = screen.getByTestId('profile-start');
    const wrapper = form.parentElement!;
    expect(wrapper.hidden).toBe(true);
    expect(wrapper.className).toContain('hidden');
    expect(wrapper.className).not.toContain('flex');
    expect(screen.queryByRole('button', { name: 'Read my website' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Your website address' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(wrapper.hidden).toBe(false);
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).value).toBe(
      'https://org-a.example'
    );

    // submit, collapse & reopen while busy: duplicate submit via click/Enter/submit stays blocked
    fireEvent.click(screen.getByRole('button', { name: 'Read my website' }));
    const countBuild = () =>
      request.mock.calls.filter(([url]) => url === '/ours/business-profile/build').length;
    expect(countBuild()).toBe(1);

    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(false);
    const startingBtn = screen.getByRole('button', { name: 'Starting…' }) as HTMLButtonElement;
    expect(startingBtn.disabled).toBe(true);
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(startingBtn);
    fireEvent.keyDown(screen.getByLabelText('Your website address'), { key: 'Enter' });
    fireEvent.submit(form);
    expect(countBuild()).toBe(1);

    // collapse again and let a 409 arrive while collapsed: state & lockout survive reopen
    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(true);
    await pending.finish(
      jsonResponse({ message: 'Your business profile changed in another tab.' }, 409)
    );
    await waitFor(() => expect(screen.getByTestId('profile-error')).toBeTruthy());
    expect(wrapper.hidden).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(toggle);
    expect(wrapper.hidden).toBe(false);
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).disabled).toBe(false);
    const alert = screen.getByTestId('profile-error');
    expect(alert.textContent).toContain('changed in another tab');
    const readBtn = screen.getByRole('button', { name: 'Read my website' }) as HTMLButtonElement;
    expect(readBtn.disabled).toBe(true);
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).value).toBe(
      'https://org-a.example'
    );
    fireEvent.click(readBtn);
    fireEvent.keyDown(screen.getByLabelText('Your website address'), { key: 'Enter' });
    fireEvent.submit(form);
    expect(countBuild()).toBe(1);

    // explicit fresh latest resets ReadyView's Add my website form cleanly
    fireEvent.click(within(alert).getByTestId('profile-show-latest'));
    await waitFor(() => expect(screen.queryByTestId('profile-start')).toBeNull());
    const resetToggle = screen.getByRole('button', { name: 'Add my website' });
    expect(resetToggle.getAttribute('aria-expanded')).toBe('false');

    // genuine business switch also resets an opened form cleanly
    fireEvent.click(resetToggle);
    fireEvent.change(screen.getByLabelText('Your website address'), {
      target: { value: 'https://stay-in-org-a.example' },
    });
    currentUser.value = { orgId: 'org-b' };
    view.rerender(page());
    await screen.findByText('Org B Heating');
    expect(screen.queryByTestId('profile-start')).toBeNull();
    const orgBToggle = screen.getByRole('button', { name: 'Add my website' });
    expect(orgBToggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(orgBToggle);
    expect((screen.getByLabelText('Your website address') as HTMLInputElement).value).toBe('');
  });
});

describe('stale shared cache gating on /business-profile', () => {
  const holdResponse = () => {
    let respond!: (answer: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      respond = resolve;
    });
    return {
      pending,
      finish: (answer: Response) =>
        act(async () => {
          respond(answer);
          await pending;
        }),
    };
  };

  it('does not poll stale cached CRAWLING behind a failed fresh load and resumes polling after a fresh CRAWLING load succeeds', async () => {
    vi.useFakeTimers();
    const cache = new Map();
    const crawling = makeProfile({
      status: 'CRAWLING',
      websiteUrl: 'https://site-a.example/',
      progress: { stage: 'reading', done: 1, total: 4 },
    });
    const OtherRoute = () => {
      const { data } = useBusinessProfile();
      return createElement('div', { 'data-testid': 'other-loaded' }, data?.context || 'loading');
    };
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-stale-crawl', crawling)))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-fresh-crawl', crawling)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-done', makeProfile({ status: 'READY' }))));

    const first = render(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(OtherRoute))
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('other-loaded').textContent).toBe('ctx-stale-crawl');
    first.unmount();

    renderPage(cache);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByText('We couldn’t load your profile just now.')).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);

    // stale cached CRAWLING must not trigger background polls behind a failed fresh load
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(screen.getByText('We couldn’t load your profile just now.')).toBeTruthy();

    // once fresh load succeeds with CRAWLING for this org, normal polling resumes
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('profile-progress')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1700);
    });
    expect(request).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId('profile-summary')).toBeTruthy();
  });

  it('does not poll stale cached CRAWLING behind a switched-business error on fresh load', async () => {
    vi.useFakeTimers();
    const cache = new Map();
    const crawling = makeProfile({
      status: 'CRAWLING',
      websiteUrl: 'https://site-a.example/',
      progress: { stage: 'reading', done: 1, total: 4 },
    });
    const OtherRoute = () => {
      const { data } = useBusinessProfile();
      return createElement('div', { 'data-testid': 'other-loaded' }, data?.context || 'loading');
    };
    request
      .mockResolvedValueOnce(jsonResponse(responseFor('org-a', 'ctx-stale-crawl', crawling)))
      .mockResolvedValueOnce(jsonResponse(responseFor('org-b', 'ctx-b-empty', null)));

    const first = render(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(OtherRoute))
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('other-loaded').textContent).toBe('ctx-stale-crawl');
    first.unmount();

    renderPage(cache);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('profile-switched-business')).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('profile-switched-business')).toBeTruthy();
  });

  it('does not flash a stale cached error from another route before fresh load finishes', async () => {
    const cache = new Map();
    const fresh = holdResponse();
    const OtherRoute = () => {
      const { error } = useBusinessProfile();
      return createElement('div', { 'data-testid': 'other-state' }, error ? 'errored' : 'loading');
    };
    request
      .mockRejectedValueOnce(new Error('earlier outage'))
      .mockReturnValueOnce(fresh.pending);

    const first = render(
      createElement(SWRConfig, { value: { provider: () => cache } }, createElement(OtherRoute))
    );
    await waitFor(() => expect(screen.getByTestId('other-state').textContent).toBe('errored'));
    first.unmount();

    renderPage(cache);
    expect(screen.queryByText('We couldn’t load your profile just now.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();

    await fresh.finish(jsonResponse(responseFor('org-a', 'ctx-fresh', null)));
    await screen.findByTestId('profile-start');
    expect(screen.queryByText('We couldn’t load your profile just now.')).toBeNull();
  });
});
