// @vitest-environment jsdom
// OURS (2026-12-28): what PostHog may send, whose events they are, and that
// a no clears it.
import type { CaptureResult, PostHog } from 'posthog-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveChoice } from '@gitroom/helpers/ours/cookie.choice';
import {
  POSTHOG_HOST,
  cleanEvent,
  cleanUrl,
  clearPosthogStorage,
  identifyOwner,
  posthogKey,
  posthogOptions,
  settleVisitor,
  startAnalytics,
} from './posthog';

const APP = 'https://app.kanosena.com';
const KEY = 'phc_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0';

// Node can expose Web Storage globals independently of jsdom.
const memoryStorage = (): Storage => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (i: number) => [...values.keys()][i] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, String(value)),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
  };
};
const keys = (store: Storage) => Array.from({ length: store.length }, (_, i) => store.key(i)).sort();

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('posthogKey', () => {
  it('is off unless a project key is set', () => {
    expect(posthogKey({})).toBe('');
    expect(posthogKey({ OURS_POSTHOG_KEY: '' })).toBe('');
    expect(posthogKey({ OURS_POSTHOG_KEY: 'phx_personal_api_key_1234567890abcd' })).toBe('');
    expect(posthogKey({ OURS_POSTHOG_KEY: 'phc_short' })).toBe('');
    expect(posthogKey({ OURS_POSTHOG_KEY: `${KEY}"><script>` })).toBe('');
    expect(posthogKey({ OURS_POSTHOG_KEY: ` ${KEY}\n` })).toBe(KEY);
  });
});

describe('cleanUrl', () => {
  it('keeps our own paths without query strings, fragments or ids', () => {
    expect(cleanUrl(`${APP}/launches?code=secret&state=x#top`, APP)).toBe(`${APP}/launches`);
    expect(cleanUrl(`${APP}/agents/abc`, APP)).toBe(`${APP}/agents/:id`);
    expect(cleanUrl(`${APP}/sandbox/8f604121-fa54-4b5d-b303-fbc8df01d2fe`, APP)).toBe(`${APP}/sandbox/:id`);
    expect(cleanUrl(`${APP}/auth/forgot/c3VwZXJzZWNyZXQ`, APP)).toBe(`${APP}/auth/forgot/:id`);
    expect(cleanUrl(`${APP}/media/cm4x7k2p90000abcd1234`, APP)).toBe(`${APP}/media/:id`);
    expect(cleanUrl(`${APP}/settings/42`, APP)).toBe(`${APP}/settings/:id`);
    expect(cleanUrl('/integrations/social/instagram-standalone?code=abc', APP)).toBe(
      '/integrations/social/instagram-standalone'
    );
    expect(cleanUrl('/weekly-posts', APP)).toBe('/weekly-posts');
  });

  it('keeps only the origin of anyone else\'s address', () => {
    expect(cleanUrl('https://www.facebook.com/KanosenaPage/posts/123?ref=x', APP)).toBe('https://www.facebook.com');
    expect(cleanUrl('https://kanosena.com/start/chatgpt/?oppref=abc', APP)).toBe('https://kanosena.com/start/chatgpt/');
    expect(cleanUrl(`${APP}/auth/trial?from=ad-chatgpt-a`, 'https://kanosena.com')).toBe(`${APP}/auth/trial`);
    expect(cleanUrl('https://app.kanosena.com.evil.example/launches', APP)).toBe('https://app.kanosena.com.evil.example');
  });

  it("keeps PostHog's no-referrer marker and drops anything else", () => {
    expect(cleanUrl('$direct', APP)).toBe('$direct');
    expect(cleanUrl('javascript:alert(1)', APP)).toBe('');
    expect(cleanUrl('//evil.example/x', APP)).toBe('');
    expect(cleanUrl('Kanosena Bakery', APP)).toBe('');
  });
});

describe('cleanEvent', () => {
  it('cleans addresses and drops titles in properties, $set and $set_once', () => {
    const event = {
      uuid: '1',
      event: '$pageview',
      properties: {
        $current_url: `${APP}/launches?code=abc`,
        $pathname: '/p/abc123def456/preview',
        $title: 'Kanosena Bakery – Calendar',
        $referrer: 'https://www.facebook.com/KanosenaPage',
        $referring_domain: 'www.facebook.com',
        $browser: 'Firefox',
        organisation_id: 'org-1',
      },
      $set: { $current_url: `${APP}/x?y=1` },
      $set_once: { $initial_current_url: `${APP}/auth/activate/abcdef123456`, $initial_title: 'Kanosena Bakery' },
    } as unknown as CaptureResult;
    expect(cleanEvent(event, APP)).toEqual({
      uuid: '1',
      event: '$pageview',
      properties: {
        $current_url: `${APP}/launches`,
        $pathname: '/p/:id/preview',
        $referrer: 'https://www.facebook.com',
        $referring_domain: 'www.facebook.com',
        $browser: 'Firefox',
        organisation_id: 'org-1',
      },
      $set: { $current_url: `${APP}/x` },
      $set_once: { $initial_current_url: `${APP}/auth/activate/:id` },
    });
  });

  it('keeps no text, labels or data attributes of a clicked element', () => {
    const event = {
      uuid: '2',
      event: '$autocapture',
      properties: {
        $event_type: 'click',
        $el_text: 'Kanosena Bakery',
        $elements_chain: 'a:text="Kanosena Bakery"',
        $external_click_url: 'https://www.facebook.com/KanosenaPage',
        $elements: [
          {
            tag_name: 'a',
            nth_child: 2,
            nth_of_type: 1,
            classes: ['flex', 'gap-[8px]'],
            attr__class: 'flex gap-[8px]',
            attr__id: 'left-menu',
            attr__href: '/agents/abc?token=1',
            $el_text: 'Kanosena Bakery',
            attr__alt: 'Kanosena Bakery',
            'attr__aria-label': 'Open Kanosena Bakery',
            attr__title: 'Kanosena Bakery',
            'attr__data-tooltip-content': 'Kanosena Bakery',
            attr__value: 'secret',
          },
          { tag_name: 'img', attr__src: 'https://cdn.example/avatar.png', attr__alt: 'A Page' },
        ],
      },
    } as unknown as CaptureResult;
    expect(cleanEvent(event, APP)?.properties).toEqual({
      $event_type: 'click',
      $external_click_url: 'https://www.facebook.com',
      $elements: [
        {
          tag_name: 'a',
          nth_child: 2,
          nth_of_type: 1,
          classes: ['flex', 'gap-[8px]'],
          attr__class: 'flex gap-[8px]',
          attr__id: 'left-menu',
          attr__href: '/agents/:id',
        },
        { tag_name: 'img' },
      ],
    });
  });

  it('drops campaign tags, advertising click ids and search terms', () => {
    const event = {
      uuid: '4',
      event: '$pageview',
      properties: {
        $current_url: `${APP}/launches`,
        utm_source: 'newsletter',
        utm_campaign: 'kanosena-bakery',
        gclid: 'abc',
        fbclid: 'def',
        oppref: 'ghi',
        $fbc: 'fb.1.2.def',
        ph_keyword: 'kanosena bakery login',
        $session_entry_utm_campaign: 'kanosena-bakery',
        $session_entry_gclid: '<masked>',
        $session_entry_ph_keyword: 'kanosena bakery login',
        $search_engine: 'google',
      },
      $set_once: { $initial_utm_source: 'newsletter', $initial_gclid: 'abc', $initial_ph_keyword: 'x', $initial_os: 'Mac OS X' },
    } as unknown as CaptureResult;
    const cleaned = cleanEvent(event, APP);
    expect(cleaned?.properties).toEqual({ $current_url: `${APP}/launches`, $search_engine: 'google' });
    expect(cleaned?.$set_once).toEqual({ $initial_os: 'Mac OS X' });
  });

  it('passes a dropped event on', () => {
    expect(cleanEvent(null, APP)).toBeNull();
  });
});

describe('posthogOptions', () => {
  it('sends events to the EU only, with replay, scripts, flags and text off', () => {
    const options = posthogOptions(APP);
    expect(options).toMatchObject({
      api_host: POSTHOG_HOST,
      persistence: 'localStorage+cookie',
      cross_subdomain_cookie: true,
      opt_out_persistence_by_default: true,
      person_profiles: 'identified_only',
      autocapture: { dom_event_allowlist: ['click'], capture_copied_text: false },
      mask_all_text: true,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      capture_exceptions: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      save_campaign_params: false,
    });
    expect(POSTHOG_HOST).toBe('https://eu.i.posthog.com');
    const send = () => (options.before_send as (e: CaptureResult) => CaptureResult | null)({
      uuid: '3',
      event: '$pageview',
      properties: { $current_url: `${APP}/launches?code=abc`, $title: 'x' },
    } as unknown as CaptureResult);
    // only while the saved answer is a yes, whichever tab or site it was given in
    expect(send()).toBeNull();
    saveChoice({ analytics: 'yes' });
    const sent = send();
    saveChoice({ analytics: 'no' });
    expect(send()).toBeNull();
    expect(sent?.properties).toEqual({ $current_url: `${APP}/launches` });
  });
});

describe('clearPosthogStorage', () => {
  it("clears PostHog's storage and cookies and nothing else", () => {
    localStorage.setItem('ph_analytics', '{}');
    localStorage.setItem(`__ph_opt_in_out_${KEY}`, '0');
    sessionStorage.setItem('ph_analytics_window_id', 'x');
    localStorage.setItem('returnUrl', '/launches');
    document.cookie = 'ph_analytics=x; path=/';
    document.cookie = 'mode=dark; path=/';
    localStorage.setItem('__ph_other', 'x');
    clearPosthogStorage();
    // the marker stays, for a tab whose PostHog is still loaded
    expect(keys(localStorage)).toEqual([`__ph_opt_in_out_${KEY}`, 'returnUrl']);
    expect(keys(sessionStorage)).toEqual([]);
    expect(document.cookie).not.toContain('ph_');
    expect(document.cookie).toContain('mode=dark');
  });
});

describe('identifyOwner', () => {
  const fake = (distinctId: string, state: string) => ({
    get_distinct_id: vi.fn(() => distinctId),
    get_property: vi.fn(() => state),
    reset: vi.fn(),
    identify: vi.fn(),
    register: vi.fn(),
  });

  it('uses only our user and organisation ids', () => {
    const posthog = fake('anon-1', 'anonymous');
    identifyOwner(posthog as unknown as PostHog, { userId: 'user-1', orgId: 'org-1' });
    expect(posthog.reset).not.toHaveBeenCalled();
    expect(posthog.identify.mock.calls).toEqual([['user-1']]);
    expect(posthog.register.mock.calls).toEqual([[{ organisation_id: 'org-1' }]]);
  });

  it('starts afresh when a different user signs in on the same browser', () => {
    const posthog = fake('user-0', 'identified');
    identifyOwner(posthog as unknown as PostHog, { userId: 'user-1', orgId: 'org-1' });
    expect(posthog.reset).toHaveBeenCalledOnce();
    expect(posthog.identify.mock.calls).toEqual([['user-1']]);
  });

  it('leaves the same user alone', () => {
    const posthog = fake('user-1', 'identified');
    identifyOwner(posthog as unknown as PostHog, { userId: 'user-1', orgId: 'org-2' });
    expect(posthog.reset).not.toHaveBeenCalled();
    expect(posthog.identify).not.toHaveBeenCalled();
    expect(posthog.register.mock.calls).toEqual([[{ organisation_id: 'org-2' }]]);
  });

  it('counts nothing as theirs once they have signed out', () => {
    const owner = fake('user-1', 'identified');
    settleVisitor(owner as unknown as PostHog, 'signed out');
    expect(owner.reset).toHaveBeenCalledOnce();
    // someone new keeps the visit they began on the website, which can't tell who is signed in
    for (const [posthog, visitor] of [[fake('anon-1', 'anonymous'), 'signed out'], [fake('user-1', 'identified'), null]] as const) {
      settleVisitor(posthog as unknown as PostHog, visitor);
      expect(posthog.reset).not.toHaveBeenCalled();
    }
  });
});

describe('startAnalytics', () => {
  it('stays off when the answer became a no elsewhere while the code was loading', async () => {
    const init = vi.fn();
    vi.doMock('posthog-js', () => ({ default: { init } }));
    saveChoice({ analytics: 'yes' });
    const late = startAnalytics(KEY, null);
    saveChoice({ analytics: 'no' }); // this page hasn't heard yet: nothing called stopAnalytics
    expect(await late).toBeNull();
    expect(init).not.toHaveBeenCalled();

    saveChoice({ analytics: 'yes' });
    expect(await startAnalytics(KEY, null)).not.toBeNull();
    expect(init).toHaveBeenCalledOnce();
    vi.doUnmock('posthog-js');
  });
});
