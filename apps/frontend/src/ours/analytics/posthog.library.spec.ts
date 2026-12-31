// @vitest-environment jsdom
// OURS (2026-12-28): the real posthog-js with our settings, in a fake browser.
// posthog.spec.ts checks our cleaner on hand-written events; this checks what
// the library actually builds, and that it only ever talks to the EU host.
import type { CaptureResult } from 'posthog-js';
import { expect, it, vi } from 'vitest';
import { saveChoice } from '@gitroom/helpers/ours/cookie.choice';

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
const storedKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));

it('sends page views, clicks and the ids only, and only to the EU host', async () => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      requests.push(String(url));
      return new Response('{"status":1}', { status: 200 });
    })
  );
  // A page whose address, title, referrer and button all hold things that
  // must never reach PostHog.
  window.history.replaceState(
    {},
    '',
    '/p/abc123def456ghi789/preview?code=SECRETCODE&utm_campaign=BakeryCampaign&gclid=CLICKID&oppref=ADVERTCLICK#access_token=TOKENVALUE'
  );
  Object.defineProperty(document, 'referrer', {
    value: 'https://www.google.com/search?q=kanosena+private+search',
    configurable: true,
  });
  document.title = 'Bakery Page Name';
  const button = document.createElement('button');
  button.textContent = 'Post to Bakery Page Name';
  button.setAttribute('aria-label', 'Bakery Page Name');
  button.setAttribute('data-name', 'Bakery Page Name');
  button.className = 'btn-primary';
  document.body.appendChild(button);

  saveChoice({ analytics: 'yes' });
  const { POSTHOG_HOST, clearPosthogStorage, identifyOwner, posthogOptions, settleVisitor } = await import('./posthog');
  const { default: posthog } = await import('posthog-js');
  // Loading the code alone stores and sends nothing.
  expect(storedKeys()).toEqual([]);
  expect(requests).toEqual([]);

  const options = posthogOptions(window.location.origin);
  const sent: CaptureResult[] = [];
  posthog.init(KEY, {
    ...options,
    request_batching: false,
    before_send: (event) => {
      const cleaned = options.before_send && !Array.isArray(options.before_send) ? options.before_send(event) : event;
      if (cleaned) sent.push(cleaned);
      return cleaned;
    },
    loaded: (ph) => identifyOwner(ph, { userId: 'user-1', orgId: 'org-1' }),
  });
  button.click();
  // each of the three on its way, however busy this machine is
  await vi.waitFor(() => {
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(requests.length).toBeGreaterThanOrEqual(sent.length);
  }, 4000);

  const events = sent.map((e) => e.event);
  expect(events).toEqual(expect.arrayContaining(['$identify', '$pageview', '$autocapture']));
  const pageview = sent.find((e) => e.event === '$pageview');
  expect(pageview?.properties).toMatchObject({
    $current_url: `${window.location.origin}/p/:id/preview`,
    $pathname: '/p/:id/preview',
    $referrer: 'https://www.google.com',
    organisation_id: 'org-1',
  });
  expect(sent.every((e) => e.properties.distinct_id === 'user-1')).toBe(true);

  const everything = JSON.stringify(sent);
  for (const secret of ['SECRETCODE', 'abc123def456ghi789', 'TOKENVALUE', 'access_token', 'BakeryCampaign', 'CLICKID', 'ADVERTCLICK', 'Bakery Page Name', 'private']) {
    expect(everything).not.toContain(secret);
  }

  expect(requests.length).toBeGreaterThan(0);
  for (const url of requests) expect(url.startsWith(`${POSTHOG_HOST}/`)).toBe(true);

  // Nor does it keep a code, token or click reference in the browser.
  const kept = document.cookie + storedKeys().map((key) => localStorage.getItem(key!)).join();
  expect(kept).toContain('user-1');
  for (const secret of ['SECRETCODE', 'TOKENVALUE', 'CLICKID', 'ADVERTCLICK', 'Bakery Page Name']) {
    expect(kept).not.toContain(secret);
  }

  // Signed out: the next events carry neither id.
  settleVisitor(posthog, 'signed out');
  sent.length = 0;
  const allowed = requests.length;
  posthog.capture('sign_up_code_sent');
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toMatch(/user-1|org-1/);
  // out before the no, so the counts below hold only what comes after it
  await vi.waitFor(() => expect(requests.length).toBe(allowed + 1), 4000);

  // A no: nothing more is sent, and the stored identity is gone.
  posthog.reset();
  posthog.opt_out_capturing();
  const before = requests.length;
  button.click();
  posthog.capture('anything');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(requests.length).toBe(before);
  expect(storedKeys().filter((key) => key?.startsWith('ph_'))).toEqual([]);

  // Another tab opened after the no: this one still sends nothing, even if
  // PostHog's own marker is gone.
  saveChoice({ analytics: 'no' });
  clearPosthogStorage();
  posthog.capture('anything');
  localStorage.clear();
  posthog.capture('anything');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(requests.length).toBe(before);
});
