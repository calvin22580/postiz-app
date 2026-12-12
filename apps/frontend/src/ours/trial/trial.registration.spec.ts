// @vitest-environment jsdom
// OURS: offline regression tests for self-service public trial sign-up
// (/auth/trial and /auth), flag gating, strict request contract, validation,
// keyboard accessibility, consent links, error handling and activation resend.
// No running app, network requests or secrets.
import { act, createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthPage from '@gitroom/frontend/app/(app)/auth/page';
import TrialPage from '@gitroom/frontend/app/(app)/auth/trial/page';
import TrialNotFound from '@gitroom/frontend/app/(app)/auth/trial/not-found';
import { TrialRegistration } from './trial.registration';
import {
  classifyTrialResponse,
  isValidEmail,
  TRIAL_ERROR_MESSAGES,
  validateTrialForm,
} from './trial.validation';

const mock = vi.hoisted(() => ({
  fetch: vi.fn(),
  internalFetch: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({
  useFetch: () => mock.fetch,
}));
vi.mock('@gitroom/helpers/utils/internal.fetch', () => ({
  internalFetch: (...args: unknown[]) => mock.internalFetch(...args),
}));
vi.mock('@gitroom/react/translation/get.translation.service.backend', () => ({
  getT: async () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/components/auth/register', () => ({
  Register: () =>
    createElement('div', { 'data-testid': 'upstream-register' }, 'Upstream Register'),
}));
vi.mock('@gitroom/frontend/components/auth/login.with.oidc', () => ({
  LoginWithOidc: () => null,
}));
vi.mock('next/navigation', () => ({
  notFound: () => mock.notFound(),
  useSearchParams: () => new URLSearchParams(),
}));

const enablePublicTrials = () => {
  vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
  vi.stubEnv('OURS_TRIAL_ONLY', 'true');
  vi.stubEnv('DISABLE_REGISTRATION', 'true');
};

const fillForm = (values: { company?: string; email?: string; password?: string }) => {
  const company = screen.getByLabelText('Business name') as HTMLInputElement;
  const email = screen.getByLabelText('Email address') as HTMLInputElement;
  const password = screen.getByLabelText('Password') as HTMLInputElement;
  if (values.company !== undefined) {
    fireEvent.change(company, { target: { value: values.company } });
  }
  if (values.email !== undefined) {
    fireEvent.change(email, { target: { value: values.email } });
  }
  if (values.password !== undefined) {
    fireEvent.change(password, { target: { value: values.password } });
  }
  return { company, email, password };
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mock.fetch.mockReset();
  mock.internalFetch.mockReset();
  mock.notFound.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('flag gating for /auth/trial and /auth', () => {
  it('calls notFound on /auth/trial unless all three server flags are strictly true', () => {
    enablePublicTrials();
    render(createElement(TrialPage));
    expect(screen.getByTestId('trial-signup')).toBeTruthy();
    cleanup();

    for (const flag of ['OURS_PUBLIC_TRIALS', 'OURS_TRIAL_ONLY', 'DISABLE_REGISTRATION']) {
      for (const value of [undefined, '', 'false', '1', 'TRUE']) {
        enablePublicTrials();
        vi.stubEnv(flag, value);
        expect(() => TrialPage()).toThrow('NEXT_NOT_FOUND');
      }
    }
  });

  it('renders an honest unavailable view with sign-in link on /auth/trial 404 fallback', () => {
    render(createElement(TrialNotFound));
    const section = screen.getByTestId('trial-unavailable');
    expect(section.querySelector('form')).toBeNull();
    expect(section.textContent).toContain('isn’t available right now');
    expect(section.textContent?.toLowerCase()).not.toContain('early access');
    expect(section.innerHTML).not.toMatch(/mailto:/i);
    const signIn = screen.getByRole('link', { name: 'Sign in' });
    expect(signIn.getAttribute('href')).toBe('/auth/login');
  });

  it('shows trial sign-up on /auth (no provider) when public trials are on and registration is closed', async () => {
    enablePublicTrials();
    mock.internalFetch.mockResolvedValue({
      json: async () => ({ register: false }),
    });
    const element = await AuthPage({ searchParams: Promise.resolve({ provider: '' }) });
    render(element);

    expect(screen.getByTestId('trial-signup')).toBeTruthy();
    expect(screen.queryByTestId('registration-closed')).toBeNull();
    expect(screen.queryByTestId('upstream-register')).toBeNull();
    expect(document.body.textContent?.toLowerCase()).not.toContain('early access');
    expect(document.body.innerHTML).not.toMatch(/mailto:/i);
  });

  it('preserves provider callbacks on /auth even while public trials are on', async () => {
    enablePublicTrials();
    mock.internalFetch.mockResolvedValue({
      json: async () => ({ register: false }),
    });
    const element = await AuthPage({
      searchParams: Promise.resolve({ provider: 'GOOGLE' }),
    });
    render(element);

    expect(screen.getByTestId('upstream-register')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
  });

  it('preserves first-user bootstrap on /auth when can-register is true', async () => {
    enablePublicTrials();
    mock.internalFetch.mockResolvedValue({
      json: async () => ({ register: true }),
    });
    const element = await AuthPage({ searchParams: Promise.resolve({ provider: '' }) });
    render(element);

    expect(screen.getByTestId('upstream-register')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
  });

  it('preserves closed-registration early-access notice on /auth when public trials are off', async () => {
    vi.stubEnv('DISABLE_REGISTRATION', 'true');
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    mock.internalFetch.mockResolvedValue({
      json: async () => ({ register: false }),
    });
    const element = await AuthPage({ searchParams: Promise.resolve({ provider: '' }) });
    render(element);

    expect(screen.getByTestId('registration-closed')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
  });

  it('preserves upstream registration on /auth when DISABLE_REGISTRATION is not true', async () => {
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    vi.stubEnv('DISABLE_REGISTRATION', 'false');
    const element = await AuthPage({ searchParams: Promise.resolve({ provider: '' }) });
    render(element);

    expect(screen.getByTestId('upstream-register')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
    expect(mock.internalFetch).not.toHaveBeenCalled();
  });
});

describe('validation and response classification', () => {
  it('validates trimmed company (3-128), valid trimmed email, and untrimmed password (12-64)', () => {
    const validPassword = '  correct horse  ';
    const valid = validateTrialForm({
      company: '  Oak & Mortar Ltd  ',
      email: '  owner+trial@example.co.uk  ',
      password: validPassword,
    });
    expect(valid).toEqual({
      ok: true,
      payload: {
        company: 'Oak & Mortar Ltd',
        email: 'owner+trial@example.co.uk',
        password: validPassword,
      },
    });

    // Boundary lengths
    expect(
      validateTrialForm({
        company: '  abc  ',
        email: 'a@b.co',
        password: 'p'.repeat(12),
      }).ok
    ).toBe(true);
    expect(
      validateTrialForm({
        company: ' ' + 'a'.repeat(128) + ' ',
        email: 'owner@sub.example.co.uk',
        password: 'p'.repeat(64),
      }).ok
    ).toBe(true);

    // Out-of-bounds lengths and malformed emails
    const tooShort = validateTrialForm({
      company: '  ab  ',
      email: 'not-an-email',
      password: 'p'.repeat(11),
    });
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) {
      expect(tooShort.errors.company).toContain('at least 3');
      expect(tooShort.errors.email).toContain('valid email');
      expect(tooShort.errors.password).toContain('at least 12');
    }

    const tooLong = validateTrialForm({
      company: 'a'.repeat(129),
      email: 'a..b@example.com',
      password: 'p'.repeat(65),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.errors.company).toContain('128');
      expect(tooLong.errors.email).toContain('valid email');
      expect(tooLong.errors.password).toContain('64');
    }

    for (const badEmail of [
      '',
      '   ',
      'a@b',
      'a@b.c',
      '.a@example.com',
      'a.@example.com',
      'a b@example.com',
      'a@-example.com',
      'a@example-.com',
      'a@b@example.com',
      'a@example..com',
    ]) {
      expect(isValidEmail(badEmail)).toBe(false);
    }
  });

  it('classifies 2xx activate, 400, 404/503, 429, and unexpected responses strictly', async () => {
    expect(
      await classifyTrialResponse({
        ok: true,
        status: 201,
        json: async () => ({ activate: true }),
      })
    ).toEqual({ kind: 'activate' });

    for (const bad2xx of [
      { ok: true, status: 200, json: async () => ({}) },
      { ok: true, status: 200, json: async () => ({ activate: false }) },
      { ok: true, status: 200, json: async () => ({ activate: 'true' }) },
      { ok: true, status: 200, json: async () => { throw new SyntaxError('invalid json'); } },
    ]) {
      expect(await classifyTrialResponse(bad2xx)).toEqual({
        kind: 'unexpected',
        message: TRIAL_ERROR_MESSAGES.unexpected,
      });
    }

    expect(
      await classifyTrialResponse({ ok: false, status: 400, json: async () => ({}) })
    ).toEqual({ kind: 'validation', message: TRIAL_ERROR_MESSAGES.validation });

    for (const status of [404, 503]) {
      expect(
        await classifyTrialResponse({ ok: false, status, json: async () => ({}) })
      ).toEqual({ kind: 'unavailable', message: TRIAL_ERROR_MESSAGES.unavailable });
    }

    expect(
      await classifyTrialResponse({ ok: false, status: 429, json: async () => ({}) })
    ).toEqual({ kind: 'throttled', message: TRIAL_ERROR_MESSAGES.throttled });

    expect(
      await classifyTrialResponse({ ok: false, status: 500, json: async () => ({}) })
    ).toEqual({ kind: 'unexpected', message: TRIAL_ERROR_MESSAGES.unexpected });
  });
});

describe('TrialRegistration form, copy, consent, keyboard and submission behaviour', () => {
  it('renders honest British English copy, consent links, sign-in/resend links, and only 3 inputs', () => {
    render(createElement(TrialRegistration));
    const section = screen.getByTestId('trial-signup');
    const form = section.querySelector('form')!;

    expect(form.method).toBe('post');
    expect(form.noValidate).toBe(true);
    expect(form.getAttribute('action')).toBeNull();

    // Captures strictly only business name, email and password
    const inputNames = Array.from(form.querySelectorAll('input')).map((el) => el.name);
    expect(inputNames).toEqual(['company', 'email', 'password']);

    // Allowed copy and forbidden claims guardrails
    const text = section.textContent || '';
    expect(text).toContain('14 days free. No card needed.');
    expect(text).toContain('Nothing is published without your approval');
    expect(text).toContain('ends after 14 days without charging you');
    expect(text).not.toMatch(
      /early access|email us|contact us|request a sample|pilot|invitation code|five days|5 days|automatic posting|auto-post|guaranteed|leads|£|postiz/i
    );
    expect(section.innerHTML).not.toMatch(/mailto:|postiz\.com/i);

    // Terms and privacy consent notice
    const consent = screen.getByTestId('trial-consent');
    expect(consent.textContent).toContain('agree to our');
    const terms = screen.getByRole('link', { name: /Terms of service/i });
    const privacy = screen.getByRole('link', { name: /Privacy policy/i });
    expect(terms.getAttribute('href')).toBe('/terms.html');
    expect(privacy.getAttribute('href')).toBe('/privacy.html');
    expect(terms.getAttribute('rel')).toBe('noopener noreferrer');
    expect(privacy.getAttribute('rel')).toBe('noopener noreferrer');

    // Sign-in and activation resend links
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(
      screen.getByRole('link', { name: 'Resend activation email' }).getAttribute('href')
    ).toBe('/auth/activate');
  });

  it('supports keyboard validation focus, aria-invalid/describedby, and non-submitting password toggle', async () => {
    render(createElement(TrialRegistration));
    const form = screen.getByTestId('trial-signup').querySelector('form')!;
    const company = screen.getByLabelText('Business name') as HTMLInputElement;
    const email = screen.getByLabelText('Email address') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    const toggle = screen.getByRole('button', { name: 'Show password' }) as HTMLButtonElement;

    // Show/hide password toggle uses type="button" and never submits
    expect(toggle.type).toBe('button');
    expect(password.type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(password.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide password');
    expect(mock.fetch).not.toHaveBeenCalled();

    // Empty submit focuses Business name first and wires aria-invalid + aria-describedby
    await act(async () => {
      form.requestSubmit();
    });
    expect(mock.fetch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(company);
    expect(company.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(company.getAttribute('aria-describedby')!)?.textContent).toContain(
      'business name'
    );

    // Fixing business name clears its error and next invalid submit focuses Email
    fireEvent.change(company, { target: { value: 'North Street Bakery' } });
    expect(company.getAttribute('aria-invalid')).toBeNull();
    await act(async () => {
      form.requestSubmit();
    });
    expect(document.activeElement).toBe(email);
    expect(email.getAttribute('aria-invalid')).toBe('true');

    // Fixing email and submitting with short password focuses Password
    fireEvent.change(email, { target: { value: 'owner@example.invalid' } });
    fireEvent.change(password, { target: { value: 'short' } });
    await act(async () => {
      form.requestSubmit();
    });
    expect(document.activeElement).toBe(password);
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-describedby')).toContain('trial-password-error');
    expect(mock.fetch).not.toHaveBeenCalled();
  });

  it('POSTs strict JSON {company, email, password} to /auth/trial, clears returnUrl, and shows check-inbox with sign-in and /auth/activate resend', async () => {
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => 'https://app.kanosena.com/?org=stale',
      removeItem,
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const secretPassword = '  long test passphrase 2026  ';
    mock.fetch.mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({ activate: true }),
    });

    render(createElement(TrialRegistration));
    fillForm({
      company: '  North Street Bakery  ',
      email: '  owner@example.invalid  ',
      password: secretPassword,
    });

    const form = screen.getByTestId('trial-signup').querySelector('form')!;
    await act(async () => {
      form.requestSubmit();
    });

    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(mock.fetch.mock.calls[0][0]).toBe('/auth/trial');
    expect(mock.fetch.mock.calls[0][1].method).toBe('POST');
    const sent = JSON.parse(mock.fetch.mock.calls[0][1].body);
    expect(Object.keys(sent).sort()).toEqual(['company', 'email', 'password']);
    expect(sent).toEqual({
      company: 'North Street Bakery',
      email: 'owner@example.invalid',
      password: secretPassword,
    });
    expect(removeItem).toHaveBeenCalledWith('returnUrl');

    // Never logged password
    for (const spy of [logSpy, errSpy, warnSpy]) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(secretPassword);
    }

    // Check-inbox screen: generic wording, focus moved to heading, sign-in & resend links
    const inbox = screen.getByTestId('trial-check-inbox');
    const heading = screen.getByRole('heading', { name: 'Check your inbox' });
    expect(document.activeElement).toBe(heading);
    expect(inbox.textContent).toContain('If that address is new');
    expect(inbox.textContent).toContain('Already have a');
    expect(inbox.textContent).not.toContain(secretPassword);
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(
      screen.getByRole('link', { name: 'Resend activation email' }).getAttribute('href')
    ).toBe('/auth/activate');

    // Returning to edit clears the password and focuses the email field
    fireEvent.click(screen.getByRole('button', { name: 'Use a different email' }));
    const emailAfter = screen.getByLabelText('Email address') as HTMLInputElement;
    const passwordAfter = screen.getByLabelText('Password') as HTMLInputElement;
    expect(document.activeElement).toBe(emailAfter);
    expect(emailAfter.value).toBe('  owner@example.invalid  ');
    expect(passwordAfter.value).toBe('');
  });

  it('disables inputs and prevents double submits while a request is in flight', async () => {
    let finish!: (response: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );

    render(createElement(TrialRegistration));
    const { company, email, password } = fillForm({
      company: 'Holloway Roofing',
      email: 'owner@example.invalid',
      password: 'twelve-or-more-characters',
    });
    const form = screen.getByTestId('trial-signup').querySelector('form')!;
    const submit = screen.getByRole('button', {
      name: 'Start 14-day free trial',
    }) as HTMLButtonElement;
    const toggle = screen.getByRole('button', {
      name: 'Show password',
    }) as HTMLButtonElement;

    // Synchronous double submit fires only one network call
    act(() => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(submit.disabled).toBe(true);
    expect(submit.getAttribute('aria-busy')).toBe('true');
    expect(company.disabled).toBe(true);
    expect(email.disabled).toBe(true);
    expect(password.disabled).toBe(true);
    expect(toggle.disabled).toBe(true);

    // Clicking while disabled does not submit again
    fireEvent.click(submit);
    fireEvent.submit(form);
    expect(mock.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish({ ok: true, status: 200, json: async () => ({ activate: true }) });
    });
    expect(screen.getByTestId('trial-check-inbox')).toBeTruthy();
  });

  it.each<{
    label: string;
    setup: () => void;
    expectedText: string;
    expectSignInInAlert: boolean;
  }>([
    {
      label: 'missing network',
      setup: () => mock.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')),
      expectedText: TRIAL_ERROR_MESSAGES.network,
      expectSignInInAlert: false,
    },
    {
      label: 'unexpected 200 body without activate:true',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ activate: false }),
        }),
      expectedText: TRIAL_ERROR_MESSAGES.unexpected,
      expectSignInInAlert: true,
    },
    {
      label: '400 validation error',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({ message: 'raw internal validation detail' }),
        }),
      expectedText: TRIAL_ERROR_MESSAGES.validation,
      expectSignInInAlert: true,
    },
    {
      label: '404 unavailable registration',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          json: async () => ({}),
        }),
      expectedText: TRIAL_ERROR_MESSAGES.unavailable,
      expectSignInInAlert: true,
    },
    {
      label: '503 unavailable registration',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 503,
          json: async () => {
            throw new Error('html error page');
          },
        }),
      expectedText: TRIAL_ERROR_MESSAGES.unavailable,
      expectSignInInAlert: true,
    },
    {
      label: '429 throttled',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 429,
          json: async () => ({}),
        }),
      expectedText: TRIAL_ERROR_MESSAGES.throttled,
      expectSignInInAlert: false,
    },
  ])(
    'handles $label, preserves input values, re-enables controls, and allows retry',
    async ({ setup, expectedText, expectSignInInAlert }) => {
      setup();
      render(createElement(TrialRegistration));
      const values = {
        company: 'Meadow Brook Florist',
        email: 'owner@example.invalid',
        password: 'safe-retry-password-1234',
      };
      const { company, email, password } = fillForm(values);
      const form = screen.getByTestId('trial-signup').querySelector('form')!;

      await act(async () => {
        form.requestSubmit();
      });

      const alert = screen.getByTestId('trial-submit-error');
      expect(alert.getAttribute('role')).toBe('alert');
      expect(alert.textContent).toContain(expectedText);
      expect(alert.textContent).not.toContain('raw internal validation detail');
      if (expectSignInInAlert) {
        expect(alert.querySelector('a[href="/auth/login"]')).toBeTruthy();
      }

      // Form inputs preserved and re-enabled for retry
      expect(company.value).toBe(values.company);
      expect(email.value).toBe(values.email);
      expect(password.value).toBe(values.password);
      expect(company.disabled).toBe(false);
      expect(email.disabled).toBe(false);
      expect(password.disabled).toBe(false);

      // Retry succeeds cleanly with preserved inputs
      mock.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ activate: true }),
      });
      await act(async () => {
        form.requestSubmit();
      });
      expect(mock.fetch).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('trial-check-inbox')).toBeTruthy();
    }
  );
});
