// @vitest-environment jsdom
// OURS: our hosted app leaves "Continue with Google" out of upstream's sign-in
// and sign-up forms until an operator switches it on, and then drops the
// "Continue With" heading and the "or" divider when nothing is offered. Every
// other deployment, and every other option, keeps upstream's behaviour.
// All addresses, IDs and secrets below are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ComponentProps, type FC } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { VariableContextComponent } from '@gitroom/react/helpers/variable.context';
import { Login } from '@gitroom/frontend/components/auth/login';
import { RegisterAfter } from '@gitroom/frontend/components/auth/register';
import {
  googleSignInHidden,
  parseTrialTestUntil,
  publicTrialsEnabled,
  registrationClosed,
  trialPageEnabled,
} from '@gitroom/frontend/ours/sign-in/sign.in.config';

// The forms and the Google, Apple, GitHub and generic OAuth buttons are
// upstream's real components. Only what needs a wallet or the network is
// replaced.
const mock = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@gitroom/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mock.fetch }));
vi.mock('@gitroom/helpers/utils/use.fire.events', () => ({ useFireEvents: () => vi.fn() }));
vi.mock('@gitroom/react/helpers/use.track', () => ({
  usePixelEvent: () => vi.fn(),
  usePixelsEnabled: () => false,
}));
vi.mock('@gitroom/frontend/components/auth/attribution.component', () => ({
  useAttribution: () => () => ({}),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@gitroom/frontend/components/auth/providers/wallet.provider', () => ({
  default: () => 'Wallet',
}));
vi.mock('next/dynamic', () => ({ default: () => () => 'Wallet' }));
vi.mock('@gitroom/frontend/components/auth/providers/farcaster.provider', () => ({
  FarcasterProvider: () => 'Farcaster',
}));

type Env = Record<string, string | undefined>;
type Vars = Partial<ComponentProps<typeof VariableContextComponent>>;

const hosted = 'https://app.kanosena.com';
// A Google channel under test: the pair upstream's Google sign-in also uses.
const googleChannel: Env = {
  YOUTUBE_CLIENT_ID: 'made-up-client-id',
  YOUTUBE_CLIENT_SECRET: 'made-up-client-secret',
};
// What (app)/layout.tsx hands the sign-in screens for a deployment.
const signInVars = (env: Env): Vars => ({
  googleLoginHidden: googleSignInHidden(env),
  registrationClosed: registrationClosed(env),
  publicTrials: publicTrialsEnabled(env),
});

const SignUp: FC = () => createElement(RegisterAfter, { token: '', provider: 'LOCAL' });
const screens: [string, FC][] = [
  ['sign-in', Login],
  ['sign-up', SignUp],
];
const withVars = (screen: FC, vars: Vars) =>
  createElement(
    VariableContextComponent,
    { isGeneral: true, ...vars } as ComponentProps<typeof VariableContextComponent>,
    createElement(screen)
  );
const draw = (screen: FC, vars: Vars) => renderToStaticMarkup(withVars(screen, vars));

const heading = 'Continue With';
const divider = '>or<';
const google = '>Google<';
const gap = 'h-[32px]';

describe('googleSignInHidden', () => {
  it.each([
    hosted,
    `${hosted}/`,
    `${hosted}/auth/login`,
    'https://APP.KANOSENA.COM',
    'https://app.kanosena.com:443',
  ])('leaves Google out on our hosted app (%s)', (FRONTEND_URL) => {
    expect(googleSignInHidden({ FRONTEND_URL })).toBe(true);
  });

  it('leaves it out there with a Google channel set up, and never reads that channel', () => {
    const read: string[] = [];
    const env = new Proxy<Env>(
      { FRONTEND_URL: hosted, ...googleChannel },
      { get: (values, key: string) => (read.push(key), values[key]) }
    );
    expect(googleSignInHidden(env)).toBe(true);
    expect(registrationClosed(env)).toBe(false);
    expect(read.sort()).toEqual(['DISABLE_REGISTRATION', 'FRONTEND_URL', 'OURS_GOOGLE_SIGN_IN']);
  });

  it('offers it there only once an operator switches it on', () => {
    for (const OURS_GOOGLE_SIGN_IN of ['', 'false', '1', 'yes', 'TRUE']) {
      expect(googleSignInHidden({ FRONTEND_URL: hosted, OURS_GOOGLE_SIGN_IN })).toBe(true);
    }
    expect(googleSignInHidden({ FRONTEND_URL: hosted, OURS_GOOGLE_SIGN_IN: 'true' })).toBe(false);
    expect(googleSignInHidden({ FRONTEND_URL: hosted, OURS_GOOGLE_SIGN_IN: 'true', ...googleChannel })).toBe(false);
  });

  it.each([
    'https://social.example.test',
    'http://localhost:4200',
    'https://kanosena.com',
    'https://staging.app.kanosena.com',
    'https://app.kanosena.com.example.test',
    'https://example.test/app.kanosena.com',
    'https://app.kanosena.com:8443',
    'app.kanosena.com',
    '',
    undefined,
  ])('keeps upstream\'s Google button on any other deployment (%s)', (FRONTEND_URL) => {
    expect(googleSignInHidden({ FRONTEND_URL })).toBe(false);
    expect(googleSignInHidden({ FRONTEND_URL, ...googleChannel })).toBe(false);
    expect(googleSignInHidden({ FRONTEND_URL, OURS_GOOGLE_SIGN_IN: 'false' })).toBe(false);
  });
});

describe('registrationClosed', () => {
  it('reads the setting upstream reads', () => {
    expect(registrationClosed({})).toBe(false);
    expect(registrationClosed({ DISABLE_REGISTRATION: 'false' })).toBe(false);
    expect(registrationClosed({ DISABLE_REGISTRATION: 'true' })).toBe(true);
  });
});

describe('publicTrialsEnabled', () => {
  it('is on only when all three server flags are strictly true and OURS_TRIAL_TEST_UNTIL is absent, and never reads secrets', () => {
    const read: string[] = [];
    const env = new Proxy<Env>(
      {
        OURS_PUBLIC_TRIALS: 'true',
        OURS_TRIAL_ONLY: 'true',
        DISABLE_REGISTRATION: 'true',
        OURS_TRIAL_TEST_EMAIL_SHA256: 'a'.repeat(64),
        ...googleChannel,
      },
      { get: (values, key: string) => (read.push(key), values[key]) }
    );
    expect(publicTrialsEnabled(env)).toBe(true);
    expect(read.sort()).toEqual([
      'DISABLE_REGISTRATION',
      'OURS_PUBLIC_TRIALS',
      'OURS_PUBLIC_TRIAL_CAP',
      'OURS_TRIAL_ONLY',
      'OURS_TRIAL_PILOT_APPROVED',
      'OURS_TRIAL_TEST_UNTIL',
    ]);

    const allOn: Env = {
      OURS_PUBLIC_TRIALS: 'true',
      OURS_TRIAL_ONLY: 'true',
      DISABLE_REGISTRATION: 'true',
    };
    for (const flag of ['OURS_PUBLIC_TRIALS', 'OURS_TRIAL_ONLY', 'DISABLE_REGISTRATION']) {
      for (const value of [undefined, '', 'false', '1', 'yes', 'TRUE']) {
        expect(publicTrialsEnabled({ ...allOn, [flag]: value })).toBe(false);
      }
    }
    for (const until of ['2030-05-21T11:15:00Z', '2020-01-01T00:00:00Z', '', 'invalid']) {
      expect(
        publicTrialsEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until })
      ).toBe(false);
    }
  });

  // OURS (2026-12-19): hosted Standard sales need OURS_TRIAL_ONLY=false.
  it('stays on with exactly one hosted Standard sales switch in place of trial-only', () => {
    const selling: Env = { OURS_PUBLIC_TRIALS: 'true', OURS_TRIAL_ONLY: 'false', DISABLE_REGISTRATION: 'true',
      OURS_PUBLIC_TRIAL_CAP: '6' };
    expect(publicTrialsEnabled(selling)).toBe(false);
    for (const flag of ['OURS_STANDARD_TEST_SALES', 'OURS_STANDARD_LIVE_SALES']) {
      expect(publicTrialsEnabled({ ...selling, [flag]: 'true' })).toBe(true);
      expect(trialPageEnabled({ ...selling, [flag]: 'true' })).toBe(true);
      for (const value of [undefined, '', 'false', 'TRUE', '1']) {
        expect(publicTrialsEnabled({ ...selling, [flag]: value })).toBe(false);
      }
      for (const key of ['OURS_PUBLIC_TRIALS', 'DISABLE_REGISTRATION']) {
        expect(publicTrialsEnabled({ ...selling, [flag]: 'true', [key]: 'false' })).toBe(false);
      }
    }
    const both = { ...selling, OURS_STANDARD_TEST_SALES: 'true', OURS_STANDARD_LIVE_SALES: 'true' };
    expect(publicTrialsEnabled(both)).toBe(false);
    expect(trialPageEnabled(both)).toBe(false);
  });
});

describe('trialPageEnabled', () => {
  const until = '2030-05-21T11:15:00Z';
  const untilMs = Date.UTC(2030, 4, 21, 11, 15, 0, 0);
  const allOn: Env = {
    OURS_PUBLIC_TRIALS: 'true',
    OURS_TRIAL_ONLY: 'true',
    DISABLE_REGISTRATION: 'true',
  };

  // OURS (2026-12-17): the secret address check stays on the API.
  it('keeps cap 2 private and gates only its direct form until the deadline', () => {
    const pilot = { ...allOn, OURS_PUBLIC_TRIAL_CAP: '2', OURS_TRIAL_TEST_UNTIL: until,
      OURS_HOSTED_TRIAL_GUARD: 'true', OURS_TRIAL_PILOT_APPROVED: 'true', OURS_TRIAL_CODE_CAP: '8' };
    expect(publicTrialsEnabled(pilot)).toBe(false);
    expect(trialPageEnabled(pilot, untilMs - 1)).toBe(true);
    expect(trialPageEnabled(pilot, untilMs)).toBe(false);
    for (const key of Object.keys(pilot)) {
      const missing: Env = { ...pilot, [key]: undefined };
      expect(publicTrialsEnabled(missing)).toBe(false);
      expect(trialPageEnabled(missing, untilMs - 1)).toBe(false);
    }
    for (const value of ['0', '01', '2147483648', '']) {
      expect(trialPageEnabled({ ...pilot, OURS_TRIAL_CODE_CAP: value }, untilMs - 1)).toBe(false);
    }
    expect(publicTrialsEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '2' })).toBe(false);
    expect(trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '2' })).toBe(false);
  });

  it('keeps default behaviour when OURS_TRIAL_TEST_UNTIL is absent and never reads secrets', () => {
    const read: string[] = [];
    const env = new Proxy<Env>(
      {
        ...allOn,
        OURS_TRIAL_TEST_EMAIL_SHA256: 'b'.repeat(64),
        ...googleChannel,
      },
      { get: (values, key: string) => (read.push(key), values[key]) }
    );
    expect(trialPageEnabled(env, untilMs - 1000)).toBe(true);
    expect(read.sort()).toEqual([
      'DISABLE_REGISTRATION',
      'OURS_PUBLIC_TRIALS',
      'OURS_PUBLIC_TRIAL_CAP',
      'OURS_TRIAL_ONLY',
      'OURS_TRIAL_PILOT_APPROVED',
      'OURS_TRIAL_TEST_UNTIL',
    ]);
    for (const cap of [undefined, '0', '1', '5']) {
      expect(trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: cap }, untilMs - 1000)).toBe(true);
    }
  });

  it('requires triple + cap 1 + valid unexpired UTC timestamp when OURS_TRIAL_TEST_UNTIL is defined, without reading secrets', () => {
    const read: string[] = [];
    const env = new Proxy<Env>(
      {
        ...allOn,
        OURS_PUBLIC_TRIAL_CAP: '1',
        OURS_TRIAL_TEST_UNTIL: until,
        OURS_TRIAL_TEST_EMAIL_SHA256: 'c'.repeat(64),
        ...googleChannel,
      },
      { get: (values, key: string) => (read.push(key), values[key]) }
    );
    expect(trialPageEnabled(env, untilMs - 1)).toBe(true);
    expect(read.sort()).toEqual([
      'DISABLE_REGISTRATION',
      'OURS_PUBLIC_TRIALS',
      'OURS_PUBLIC_TRIAL_CAP',
      'OURS_TRIAL_ONLY',
      'OURS_TRIAL_PILOT_APPROVED',
      'OURS_TRIAL_TEST_UNTIL',
    ]);

    expect(trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until }, untilMs)).toBe(false);
    expect(trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until }, untilMs + 1)).toBe(false);

    expect(parseTrialTestUntil('2030-05-21T11:15:00.000Z')).toBe(untilMs);
    for (const badUntil of [
      '', ' ', '2030-05-21', '2030-05-21T11:15:00+00:00', '2030-05-21T11:15:00z',
      '2030-02-29T11:15:00Z', ' 2030-05-21T11:15:00Z', 'invalid',
    ]) {
      expect(parseTrialTestUntil(badUntil)).toBeNull();
      expect(
        trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: badUntil }, untilMs - 1000)
      ).toBe(false);
    }

    for (const badCap of [undefined, '', '0', '2', '10', '01', ' 1 ', 'bad']) {
      expect(
        trialPageEnabled({ ...allOn, OURS_PUBLIC_TRIAL_CAP: badCap, OURS_TRIAL_TEST_UNTIL: until }, untilMs - 1000)
      ).toBe(false);
    }

    for (const flag of ['OURS_PUBLIC_TRIALS', 'OURS_TRIAL_ONLY', 'DISABLE_REGISTRATION']) {
      expect(
        trialPageEnabled({ ...allOn, [flag]: 'false', OURS_PUBLIC_TRIAL_CAP: '1', OURS_TRIAL_TEST_UNTIL: until }, untilMs - 1000)
      ).toBe(false);
    }
  });
});

describe('what the server hands the sign-in screens', () => {
  it('is three yes/no answers, with nothing of the Google channel in the page', () => {
    const env = { FRONTEND_URL: 'https://social.example.test', ...googleChannel };
    expect(signInVars(env)).toEqual({
      googleLoginHidden: false,
      registrationClosed: false,
      publicTrials: false,
    });
    expect(signInVars({ ...env, FRONTEND_URL: hosted, DISABLE_REGISTRATION: 'true' })).toEqual({
      googleLoginHidden: true,
      registrationClosed: true,
      publicTrials: false,
    });
    expect(
      signInVars({
        ...env,
        FRONTEND_URL: hosted,
        DISABLE_REGISTRATION: 'true',
        OURS_PUBLIC_TRIALS: 'true',
        OURS_TRIAL_ONLY: 'true',
      })
    ).toEqual({
      googleLoginHidden: true,
      registrationClosed: true,
      publicTrials: true,
    });
    for (const [, screen] of screens) {
      const html = draw(screen, signInVars(env));
      expect(html).toContain(google);
      expect(html).not.toMatch(/made-up-client/);
    }
  });
});

describe.each(screens)('the %s form', (_name, screen) => {
  it.each<[string, Env]>([
    ['a self-hosted install', { FRONTEND_URL: 'https://social.example.test' }],
    ['a frontend that runs apart from the backend, with no Google values of its own', { FRONTEND_URL: 'https://social.example.test', NEXT_PUBLIC_BACKEND_URL: 'https://api.example.test' }],
    ['local development', { FRONTEND_URL: 'http://localhost:4200' }],
    ['a layout that says nothing about Google', {}],
  ])('is upstream\'s on %s: Google under the heading, then the email form', (_deployment, env) => {
    const html = draw(screen, Object.keys(env).length ? signInVars(env) : {});
    expect(html).toContain(google);
    expect(html).toContain(heading);
    expect(html).toContain(divider);
    expect(html).not.toContain(gap);
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain('type="submit"');
  });

  it.each<[string, Env]>([
    ['with no Google channel', {}],
    ['with a Google channel under test', googleChannel],
  ])('has no Google, heading or divider on our hosted app %s, and keeps the email form', (_case, channel) => {
    const html = draw(screen, signInVars({ FRONTEND_URL: hosted, ...channel }));
    expect(html).not.toContain(google);
    expect(html).not.toContain(heading);
    expect(html).not.toContain(divider);
    expect(html).toContain(gap);
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain('type="submit"');
  });

  it('offers Google on our hosted app once it is switched on', () => {
    const html = draw(screen, signInVars({ FRONTEND_URL: hosted, OURS_GOOGLE_SIGN_IN: 'true' }));
    expect(html).toContain(google);
    expect(html).toContain(heading);
    expect(html).toContain(divider);
    expect(html).not.toContain(gap);
  });

  it.each<[string, Vars, string]>([
    ['Apple', { appleClientId: 'apple' }, '>Apple<'],
    ['Farcaster', { neynarClientId: 'neynar' }, 'Farcaster'],
    ['a wallet', { billingEnabled: true }, 'Wallet'],
  ])('keeps %s, without Google, on our hosted app', (_option, vars, button) => {
    const html = draw(screen, { ...signInVars({ FRONTEND_URL: hosted }), ...vars });
    expect(html).toContain(button);
    expect(html).not.toContain(google);
    expect(html).toContain(heading);
    expect(html).toContain(divider);
    expect(html).not.toContain(gap);
  });

  it('offers Google beside the other options when all are set up', () => {
    const html = draw(screen, {
      appleClientId: 'apple',
      neynarClientId: 'neynar',
      billingEnabled: true,
    });
    for (const button of [google, '>Apple<', 'Farcaster', 'Wallet']) {
      expect(html).toContain(button);
    }
  });

  it.each([false, true])('keeps GitHub alone in upstream\'s legacy Gitroom mode (Google left out: %s)', (googleLoginHidden) => {
    const html = draw(screen, { isGeneral: false, googleLoginHidden });
    expect(html).toContain('Sign in with GitHub');
    expect(html).not.toContain(google);
    expect(html).toContain(heading);
    expect(html).toContain(divider);
  });

  it.each([false, true])('keeps the generic OAuth button in place of Google (Google left out: %s)', (googleLoginHidden) => {
    const html = draw(screen, { genericOauth: true, oauthDisplayName: 'Works login', googleLoginHidden });
    expect(html).toContain('Works login');
    expect(html).not.toContain(google);
    expect(html).toContain(heading);
    expect(html).toContain(divider);
  });
});

describe('the sign-up form after choosing a provider', () => {
  it('still asks only for the company, as upstream does', () => {
    const html = renderToStaticMarkup(
      createElement(
        VariableContextComponent,
        { isGeneral: true } as ComponentProps<typeof VariableContextComponent>,
        createElement(RegisterAfter, { token: 'token', provider: 'GOOGLE' })
      )
    );
    expect(html).not.toContain(google);
    expect(html).not.toContain(divider);
    expect(html).not.toContain('type="email"');
    expect(html).toContain('name="company"');
  });
});

describe('the link under the sign-in form', () => {
  it('says "Sign Up" while sign-up is open', () => {
    const html = draw(Login, signInVars({ FRONTEND_URL: hosted }));
    expect(html).toMatch(/<a [^>]*href="\/auth"[^>]*>Sign Up<\/a>/);
    expect(html).not.toContain('early access');
  });

  it.each([hosted, 'https://social.example.test'])('leads to the early access page while sign-up is closed (%s)', (FRONTEND_URL) => {
    const html = draw(Login, signInVars({ FRONTEND_URL, DISABLE_REGISTRATION: 'true' }));
    expect(html).toMatch(/<a [^>]*href="\/auth"[^>]*>Ask for early access<\/a>/);
    expect(html).not.toContain('>Sign Up<');
    expect(html).not.toMatch(/\/auth\/register|mailto:/);
    expect(html).toContain('href="/auth/forgot"');
  });

  it.each([hosted, 'https://social.example.test'])('reads "Start a free trial" when public trials are on, and never mentions early access (%s)', (FRONTEND_URL) => {
    const html = draw(
      Login,
      signInVars({
        FRONTEND_URL,
        DISABLE_REGISTRATION: 'true',
        OURS_PUBLIC_TRIALS: 'true',
        OURS_TRIAL_ONLY: 'true',
      })
    );
    expect(html).toMatch(/<a [^>]*href="\/auth"[^>]*>Start a free trial<\/a>/);
    expect(html.toLowerCase()).not.toContain('early access');
    expect(html).not.toContain('>Sign Up<');
    expect(html).not.toMatch(/\/auth\/register|mailto:/);
    expect(html).toContain('href="/auth/forgot"');
  });

  it('keeps "Ask for early access" if only part of the public-trial flag set is enabled', () => {
    const onlyPublic = draw(
      Login,
      signInVars({
        FRONTEND_URL: hosted,
        DISABLE_REGISTRATION: 'true',
        OURS_PUBLIC_TRIALS: 'true',
      })
    );
    const onlyTrialOnly = draw(
      Login,
      signInVars({
        FRONTEND_URL: hosted,
        DISABLE_REGISTRATION: 'true',
        OURS_TRIAL_ONLY: 'true',
      })
    );
    for (const html of [onlyPublic, onlyTrialOnly]) {
      expect(html).toMatch(/<a [^>]*href="\/auth"[^>]*>Ask for early access<\/a>/);
      expect(html).not.toContain('Start a free trial');
    }
  });

  it('keeps "Ask for early access" during a controlled rehearsal window when OURS_TRIAL_TEST_UNTIL is defined', () => {
    const html = draw(
      Login,
      signInVars({
        FRONTEND_URL: hosted,
        DISABLE_REGISTRATION: 'true',
        OURS_PUBLIC_TRIALS: 'true',
        OURS_TRIAL_ONLY: 'true',
        OURS_PUBLIC_TRIAL_CAP: '1',
        OURS_TRIAL_TEST_UNTIL: '2030-05-21T11:15:00Z',
      })
    );
    expect(html).toMatch(/<a [^>]*href="\/auth"[^>]*>Ask for early access<\/a>/);
    expect(html).not.toContain('Start a free trial');
    expect(html).toContain('href="/auth/forgot"');
  });
});

describe('using the forms', () => {
  let view: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    view = createRoot(document.body.appendChild(document.createElement('div')));
  });
  afterEach(() => {
    act(() => view.unmount());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  const googleButton = () =>
    Array.from(document.querySelectorAll<HTMLElement>('div.cursor-pointer')).find((button) => button.textContent === 'Google');
  const type = (name: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it.each(screens)('Google on the %s form of another deployment still asks the backend for its link', async (_name, screen) => {
    mock.fetch.mockResolvedValue({ text: async () => '#google' });
    act(() => view.render(withVars(screen, signInVars({ FRONTEND_URL: 'https://social.example.test' }))));
    await act(async () => { googleButton()!.click(); });
    expect(mock.fetch.mock.calls).toEqual([['/auth/oauth/GOOGLE']]);
  });

  it('offers a private trial link only while public trials are on', () => {
    const target = window.location.origin + '/oauth/authorize-connector?state=fixture';
    const path = '/auth/login?returnUrl=' + encodeURIComponent(target);
    try {
      for (const publicTrials of [false, true]) {
        window.history.replaceState(null, '', path);
        act(() => view.render(withVars(Login, { publicTrials, registrationClosed: true })));
        const link = document.querySelector<HTMLAnchorElement>('a[href^="/auth"]:not([href="/auth/forgot"])')!;
        if (publicTrials) {
          expect(link.getAttribute('href')).toMatch(/^\/auth\?resume=[a-f0-9-]{36}$/);
          expect(link.rel).toBe('noreferrer');
        } else {
          expect(link.getAttribute('href')).toBe('/auth');
        }
        act(() => view.render(null));
      }
    } finally {
      sessionStorage.removeItem('kanosena.authReturn');
      window.history.replaceState(null, '', '/');
    }
  });

  it('email sign-in works on our hosted app, where there is no Google to press', async () => {
    mock.fetch.mockResolvedValue({ status: 200 });
    act(() => view.render(withVars(Login, signInVars({ FRONTEND_URL: hosted, ...googleChannel }))));
    expect(googleButton()).toBeUndefined();
    const values = { email: 'owner@example.invalid', password: crypto.randomUUID() };
    await act(async () => {
      type('email', values.email);
      type('password', values.password);
    });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await vi.waitFor(() => expect(mock.fetch).toHaveBeenCalledTimes(1));
    expect(mock.fetch.mock.calls[0][0]).toBe('/auth/login');
    expect(JSON.parse(mock.fetch.mock.calls[0][1].body)).toEqual({ ...values, providerToken: '', provider: 'LOCAL' });
  });

  it('email sign-up works on our hosted app, where there is no Google to press', async () => {
    mock.fetch.mockResolvedValue({ status: 200, json: async () => ({}), headers: new Headers({ activate: 'true' }) });
    act(() => view.render(withVars(SignUp, signInVars({ FRONTEND_URL: hosted, ...googleChannel }))));
    expect(googleButton()).toBeUndefined();
    const values = { email: 'owner@example.invalid', password: crypto.randomUUID(), company: 'Test business' };
    await act(async () => {
      type('email', values.email);
      type('password', values.password);
      type('company', values.company);
    });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await vi.waitFor(() => expect(mock.fetch).toHaveBeenCalledTimes(1));
    expect(mock.fetch.mock.calls[0][0]).toBe('/auth/register');
    expect(JSON.parse(mock.fetch.mock.calls[0][1].body)).toMatchObject({ ...values, provider: 'LOCAL' });
  });
});
