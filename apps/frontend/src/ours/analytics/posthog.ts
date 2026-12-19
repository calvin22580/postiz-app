// OURS (2026-12-19): product analytics with PostHog, EU Cloud, only after the
// owner allows it. Nothing loads, is stored or is sent before they say yes.
// The root layout renders <OursAnalytics /> (analytics.tsx), which reads the
// project key (OURS_POSTHOG_KEY): without it there is no banner and no PostHog
// at all. What we keep out of every event is decided here, in before_send, so
// it is tested: no page or button text, no query strings or ids in addresses,
// no page titles.
import type { CaptureResult, PostHog, PostHogConfig, Properties } from 'posthog-js';

type Env = Record<string, string | undefined>;

// PostHog's EU Cloud (Frankfurt). The region belongs to the project and the
// key, so a key from a US project sends nothing useful here.
export const POSTHOG_HOST = 'https://eu.i.posthog.com';

// A project API key is public (it ships in every page), but it is still a
// setting: anything that doesn't look like one leaves analytics off.
const PROJECT_KEY = /^phc_[A-Za-z0-9]{20,64}$/;

export const posthogKey = (env: Env = process.env) => {
  const key = (env.OURS_POSTHOG_KEY || '').trim();
  return PROJECT_KEY.test(key) ? key : '';
};

// ---- The owner's choice, kept in this browser -----------------------------

// Bump the version when what we collect changes, so everyone is asked again.
export const CONSENT_KEY = 'ours_analytics_consent';
const CONSENT_VERSION = 1;
const CONSENT_EVENT = 'ours-analytics-consent';

export type Consent = 'granted' | 'denied' | null;

const local = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

const session = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

export const readConsent = (store: Storage | null = local()): Consent => {
  try {
    const saved = JSON.parse(store?.getItem(CONSENT_KEY) || 'null');
    if (saved?.v !== CONSENT_VERSION) return null;
    return saved.choice === 'granted' || saved.choice === 'denied' ? saved.choice : null;
  } catch {
    return null;
  }
};

export const saveConsent = (choice: 'granted' | 'denied', store: Storage | null = local()) => {
  try {
    store?.setItem(
      CONSENT_KEY,
      JSON.stringify({ v: CONSENT_VERSION, choice, at: new Date().toISOString() })
    );
  } catch {
    // private browsing or full storage: the choice lasts for this page only
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_EVENT));
};

// Changes from this tab and from the app's other tabs.
export const subscribeConsent = (onChange: () => void) => {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === CONSENT_KEY) onChange();
  };
  window.addEventListener(CONSENT_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CONSENT_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
};

// "Cookie settings" in the footer reopens the question.
const SETTINGS_EVENT = 'ours-analytics-settings';
export const openConsentSettings = () => window.dispatchEvent(new Event(SETTINGS_EVENT));
export const subscribeSettings = (onOpen: () => void) => {
  window.addEventListener(SETTINGS_EVENT, onOpen);
  return () => window.removeEventListener(SETTINGS_EVENT, onOpen);
};

// ---- What leaves the browser ----------------------------------------------

// Path segments that hold ids, codes or tokens. The parents are our own
// dynamic routes; anything else id-like (a number, or a long mix of letters
// and digits such as a UUID) is caught by its shape.
const ID_PARENTS = new Set(['p', 'agents', 'sandbox', 'activate', 'forgot', 'connect', 'delete-account', 'review-ask']);
const ID_LIKE = /^(?:\d+|(?=.*\d)[A-Za-z0-9_.~%-]{12,})$/;

const cleanPath = (path: string) =>
  path
    .split('/')
    .map((segment, i, all) =>
      segment && (ID_PARENTS.has(all[i - 1]) || ID_LIKE.test(segment)) ? ':id'
        : segment
    )
    .join('/');

// Our own addresses keep their path, without ids, query or #fragment.
// Anyone else's keep only their origin (a Page's address can name it).
export const cleanUrl = (value: string, appOrigin: string): string => {
  if (value === '$direct') return value; // PostHog's "no referrer"
  if (value.startsWith('/') && !value.startsWith('//')) {
    return cleanPath(value.split(/[?#]/)[0]);
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin === appOrigin ? url.origin + cleanPath(url.pathname) : url.origin;
  } catch {
    return '';
  }
};

const URL_PROPERTY = /(url|href|pathname|referrer)$/i;
// A page title can name a business or a Page; element text is masked anyway.
const DROPPED = /(title|\$el_text|\$elements_chain)$/i;

const cleanProperties = (props: Properties | undefined, appOrigin: string) => {
  if (!props) return props;
  const out: Properties = {};
  for (const [key, value] of Object.entries(props)) {
    if (DROPPED.test(key)) continue;
    out[key] = typeof value === 'string' && URL_PROPERTY.test(key) ? cleanUrl(value, appOrigin) : value;
  }
  return out;
};

// What a click may say about the element: its tag, position, classes, id and
// role, and where a link goes (cleaned). Never its text, alt, title, label,
// value or data attributes, which can hold a Page name or a post.
const ELEMENT_KEYS = new Set(['tag_name', 'nth_child', 'nth_of_type', 'classes', 'attr__class', 'attr__id', 'attr__role', 'attr__type']);

const cleanElement = (element: Properties, appOrigin: string) => {
  const out: Properties = {};
  for (const [key, value] of Object.entries(element || {})) {
    if (ELEMENT_KEYS.has(key)) out[key] = value;
    else if (key === 'attr__href' && typeof value === 'string') out[key] = cleanUrl(value, appOrigin);
  }
  return out;
};

export const cleanEvent = (event: CaptureResult | null, appOrigin: string): CaptureResult | null => {
  if (!event) return event;
  const properties = cleanProperties(event.properties, appOrigin) || {};
  if (Array.isArray(event.properties?.$elements)) {
    properties.$elements = event.properties.$elements.map((el: Properties) => cleanElement(el, appOrigin));
  }
  return {
    ...event,
    properties,
    ...(event.$set ? { $set: cleanProperties(event.$set, appOrigin) } : {}),
    ...(event.$set_once ? { $set_once: cleanProperties(event.$set_once, appOrigin) } : {}),
  };
};

// ---- PostHog itself -------------------------------------------------------

export type Owner = { userId: string; orgId: string };

// Everything that records more than page views and clicks is off, and
// nothing is fetched from PostHog: no remote settings, flags, surveys,
// replay or other scripts. Only events go to the EU host.
export const posthogOptions = (appOrigin: string): Partial<PostHogConfig> => ({
  api_host: POSTHOG_HOST,
  persistence: 'localStorage',
  persistence_name: 'analytics',
  opt_out_persistence_by_default: true,
  person_profiles: 'identified_only',
  capture_pageview: 'history_change',
  capture_pageleave: true,
  autocapture: { dom_event_allowlist: ['click'], capture_copied_text: false },
  rageclick: true,
  mask_all_text: true,
  mask_all_element_attributes: false,
  mask_personal_data_properties: true,
  disable_capture_url_hashes: true,
  capture_dead_clicks: false,
  capture_heatmaps: false,
  capture_exceptions: false,
  capture_performance: false,
  disable_session_recording: true,
  disable_surveys: true,
  disable_conversations: true,
  disable_product_tours: true,
  disable_web_experiments: true,
  disable_external_dependency_loading: true,
  advanced_disable_flags: true,
  opt_in_site_apps: false,
  before_send: (event) => cleanEvent(event, appOrigin),
});

// Events belong to the signed-in user's id and their organisation's id, never
// their name or email. A different user in the same browser starts afresh.
type Identity = Pick<PostHog, 'get_distinct_id' | 'get_property' | 'reset' | 'identify' | 'register'>;

export const identifyOwner = (posthog: Identity, owner: Owner) => {
  if (posthog.get_distinct_id() !== owner.userId) {
    if (posthog.get_property('$user_state') === 'identified') posthog.reset();
    posthog.identify(owner.userId);
  }
  posthog.register({ organisation_id: owner.orgId });
};

// PostHog's own browser storage: ph_analytics in local storage, its window
// keys in session storage and its opt-out marker (__ph_opt_in_out_<key>).
// While PostHog is loaded the marker must stay: without it, the loaded copy
// would count the owner as opted in again.
export const clearPosthogStorage = (keepOptOut = false) => {
  for (const store of [local(), session()]) {
    if (!store) continue;
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i) || '');
    for (const key of keys) {
      if (key.startsWith('ph_') || (key.startsWith('__ph_') && !keepOptOut)) store.removeItem(key);
    }
  }
  if (typeof document === 'undefined') return;
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (name.startsWith('ph_')) document.cookie = `${name}=; Max-Age=0; path=/`;
  }
};

let running: Promise<PostHog | null> | null = null;
let instance: PostHog | null = null;
let current: Owner | null = null;

// Loads PostHog (its code too) only now, after the owner said yes.
export const startAnalytics = (key: string, owner: Owner) => {
  current = owner;
  if (!running) {
    running = import('posthog-js')
      .then(({ default: posthog }) => {
        clearPosthogStorage(); // an opt-out left from an earlier "No thanks"
        posthog.init(key, {
          ...posthogOptions(window.location.origin),
          loaded: (ph) => current && identifyOwner(ph, current),
        });
        instance = posthog;
        return posthog;
      })
      .catch(() => {
        running = null;
        return null;
      });
    return running;
  }
  return running.then((posthog) => {
    if (!posthog) return null;
    if (posthog.has_opted_out_capturing()) {
      identifyOwner(posthog, owner);
      posthog.opt_in_capturing({ captureEventName: false });
    } else {
      identifyOwner(posthog, owner);
    }
    return posthog;
  });
};

// The owner said no or changed their mind: stop, forget, and clear storage.
// Synchronous once PostHog is loaded, so the "No thanks" click itself is
// never recorded (our click handler runs before PostHog's page listener).
export const stopAnalytics = () => {
  const stop = (posthog: PostHog | null) => {
    if (posthog && !posthog.has_opted_out_capturing()) {
      // reset() also forgets the opt-out, so it must come first
      posthog.reset();
      posthog.opt_out_capturing();
    }
    clearPosthogStorage(!!posthog);
  };
  if (instance || !running) stop(instance);
  else running.then(stop);
};
