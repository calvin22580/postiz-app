// OURS (2026-12-28): how people use our website and app, with PostHog's EU
// Cloud, only after they say yes (ours/docs/visitors.md). Nothing loads, is
// stored or is sent before that. The app (consent.tsx) and kanosena.com
// (ours/site/pages/visitors.ts) both use this file, so what we keep out of
// every event is decided and tested once: no page or button text, no query
// strings or ids in addresses, no page titles.
import type { CaptureResult, PostHog, PostHogConfig, Properties } from 'posthog-js';
import { CLICK_PARAM, readChoice, siteOf } from '@gitroom/helpers/ours/cookie.choice';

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

// Our own addresses, the website's and the app's, keep their path, without
// ids, query or #fragment.
// Anyone else's keep only their origin (a Page's address can name it).
export const cleanUrl = (value: string, appOrigin: string): string => {
  if (value === '$direct') return value; // PostHog's "no referrer"
  if (value.startsWith('/') && !value.startsWith('//')) {
    return cleanPath(value.split(/[?#]/)[0]);
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return siteOf(url.host) === siteOf(new URL(appOrigin).host) ? url.origin + cleanPath(url.pathname) : url.origin;
  } catch {
    return '';
  }
};

const URL_PROPERTY = /(url|href|pathname|referrer)$/i;
// A page title can name a business or a Page; element text is masked anyway.
const DROPPED = /(title|\$el_text|\$elements_chain)$/i;
// Campaign tags, advertising click ids and search terms, and PostHog's copies
// of them ($initial_…, $session_entry_…). save_campaign_params is off as
// well, but PostHog still reads them from the first address of a visit.
const CAMPAIGN = /(?:^|\$|_)(?:utm_[a-z]+|gad_source|mc_cid|gclid|gclsrc|dclid|gbraid|wbraid|fbclid|msclkid|twclid|li_fat_id|igshid|ttclid|rdt_cid|epik|qclid|sccid|oppref|bfcid|irclid|_kx|fbc|fbp|ph_keyword)$/i;

const cleanProperties = (props: Properties | undefined, appOrigin: string) => {
  if (!props) return props;
  const out: Properties = {};
  for (const [key, value] of Object.entries(props)) {
    if (DROPPED.test(key) || CAMPAIGN.test(key)) continue;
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
  // one visit from the website through sign-up to the app
  persistence: 'localStorage+cookie',
  cross_subdomain_cookie: true,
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
  custom_personal_data_properties: ['code', 'state', 'token', 'email', CLICK_PARAM],
  disable_capture_url_hashes: true,
  save_campaign_params: false,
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
  // The saved answer has the last word on every event, so a no given in another
  // tab, or on the other site, counts here at once.
  before_send: (event) => (readChoice().analytics === 'yes' ? cleanEvent(event, appOrigin) : null),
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

// Whose events they are: the signed-in owner's, those of someone who is signed
// out, or null on the website, which can't tell. After signing out, nothing
// more is counted as the owner who was here.
export type Visitor = Owner | 'signed out' | null;
export const settleVisitor = (posthog: Identity, visitor: Visitor) => {
  if (visitor === 'signed out') {
    if (posthog.get_property('$user_state') === 'identified') posthog.reset();
  } else if (visitor) identifyOwner(posthog, visitor);
};

// PostHog's own browser storage: ph_analytics in local storage, its window
// keys in session storage and its opt-out marker (__ph_opt_in_out_<key>).
const OPT_OUT_MARKER = '__ph_opt_in_out_';

const removeStored = (remove: (key: string) => boolean) => {
  for (const store of [local(), session()]) {
    if (!store) continue;
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i) || '');
    for (const key of keys) if (remove(key)) store.removeItem(key);
  }
};

// The opt-out marker stays: without it, a PostHog already loaded here or in
// another tab would count them as opted in again.
export const clearPosthogStorage = () => {
  removeStored((key) => key.startsWith('ph_') || (key.startsWith('__ph_') && !key.startsWith(OPT_OUT_MARKER)));
  if (typeof document === 'undefined') return;
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!name.startsWith('ph_')) continue;
    document.cookie = `${name}=; Max-Age=0; path=/`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=${siteOf(window.location.hostname)}`;
  }
};

let library: Promise<PostHog | null> | null = null;
let instance: PostHog | null = null;
// Who this page wants analytics for right now. Null once they said no.
let wanted: { visitor: Visitor } | null = null;
// Whether this page's PostHog has been told no. Kept here rather than read
// from PostHog, whose opt-out marker is shared with the site's other tabs.
let optedOut = false;

// PostHog's code is fetched only once they have said yes.
const loadPosthog = () =>
  (library ??= import('posthog-js')
    .then(({ default: posthog }) => posthog)
    .catch(() => {
      library = null;
      return null;
    }));

export const startAnalytics = (key: string, visitor: Visitor) => {
  const mine = (wanted = { visitor });
  return loadPosthog().then((posthog) => {
    // A "No thanks", or a later call, came in while the code was loading. The
    // saved answer also knows about a no this page hasn't heard of yet.
    if (!posthog || wanted !== mine || readChoice().analytics !== 'yes') return null;
    if (!instance) {
      // An earlier "No thanks" leaves only PostHog's opt-out marker behind.
      removeStored((key) => key.startsWith(OPT_OUT_MARKER));
      posthog.init(key, {
        ...posthogOptions(window.location.origin),
        loaded: (ph: Identity) => settleVisitor(ph, visitor),
      });
      instance = posthog;
      optedOut = false;
      return posthog;
    }
    if (optedOut) {
      posthog.opt_in_capturing({ captureEventName: false });
      optedOut = false;
    }
    settleVisitor(posthog, visitor);
    return posthog;
  });
};

// A step of signing up that isn't a page of its own. Nothing without a yes.
export const recordStep = (step: 'sign_up_code_sent' | 'sign_up_completed') => {
  if (instance && !optedOut) instance.capture(step);
};

// They said no or changed their mind: stop, forget, and clear storage.
// Synchronous, so the "No thanks" click itself is never recorded (our click
// handler runs before PostHog's page listener), and PostHog still loading is
// never started.
export const stopAnalytics = () => {
  wanted = null;
  if (instance && !optedOut) {
    // reset() also forgets the opt-out, so it must come first
    instance.reset();
    instance.opt_out_capturing();
    optedOut = true;
  }
  clearPosthogStorage();
};
