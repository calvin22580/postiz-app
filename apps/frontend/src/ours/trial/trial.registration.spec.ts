// @vitest-environment jsdom
// OURS (2026-12-16): Check the scheduling introduction and manual sign-in handoff.
// OURS: offline regression tests for two-step self-service public trial sign-up
// (/auth/trial and /auth), flag gating, exact request/response contracts,
// backend-compatible emoji & bcrypt length validation, privacy scrubbing,
// pre-hydration safety, mobile touch targets, keyboard accessibility, resend,
// stale-async isolation, duplicate/error recovery and secret hygiene.
// No running app, network requests or secrets.
import { act, createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthPage from '@gitroom/frontend/app/(app)/auth/page';
import TrialPage, { generateMetadata } from '@gitroom/frontend/app/(app)/auth/trial/page';
import TrialNotFound from '@gitroom/frontend/app/(app)/auth/trial/not-found';
import { STANDARD_TRIAL_DAYS } from '@gitroom/nestjs-libraries/ours/plans/autumn/client';
import { TrialRegistration } from './trial.registration';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { takeTrialReturn } from '../sign-in/auth.return';
import { TrialRegistration as SignUp, trialClosedInEurope, trialPlan, trialSource, trialTakesCard } from './trial.sign.up';
import {
  classifyTrialCompleteResponse,
  classifyTrialStartResponse,
  isValidEmail,
  isValidTrialCode,
  TRIAL_COMPLETE_ERROR_MESSAGES,
  TRIAL_START_ERROR_MESSAGES,
  utf8ByteLength,
  validateTrialCompleteForm,
  validateTrialStartForm,
  validatorCharLength,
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
// OURS (2026-12-14): the layout supplies this server decision to both forms.
vi.mock('@gitroom/react/helpers/variable.context', async () => {
  const { publicTrialsEnabled } = await import('../sign-in/sign.in.config');
  return { useVariables: () => ({ publicTrials: publicTrialsEnabled() }) };
});
vi.mock('@gitroom/helpers/utils/internal.fetch', () => ({
  internalFetch: (...args: unknown[]) => mock.internalFetch(...args),
}));
vi.mock('@gitroom/react/translation/get.translation.service.backend', () => ({
  getT: async () => (_key: string, fallback: string) => fallback,
}));
vi.mock('@gitroom/frontend/components/auth/register', () => ({
  Register: () =>
    createElement(
      'div',
      { 'data-testid': 'upstream-register' },
      'Upstream Register'
    ),
}));
vi.mock('@gitroom/frontend/components/auth/login.with.oidc', () => ({
  LoginWithOidc: (): null => null,
}));
vi.mock('next/navigation', () => ({
  notFound: () => mock.notFound(),
  useSearchParams: () => new URLSearchParams(),
}));

type MockResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
};

const FORBIDDEN_COPY_RE =
  /early access|email us|contact us|request a sample|recent job|pilot|invitation code|five days|5 days|automatic posting|auto-post|social posts|guaranteed|leads|newsletter|£|postiz/i;

const enablePublicTrials = () => {
  vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
  vi.stubEnv('OURS_TRIAL_ONLY', 'true');
  vi.stubEnv('DISABLE_REGISTRATION', 'true');
};

const advanceToCompleteStep = async (email = 'owner@example.invalid') => {
  mock.fetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: async () => ({ sent: true }),
  });
  render(createElement(TrialRegistration));
  const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;
  fireEvent.change(emailInput, { target: { value: email } });
  const form = screen.getByTestId('trial-signup').querySelector('form')!;
  await act(async () => {
    form.requestSubmit();
  });
  expect(screen.getByTestId('trial-complete')).toBeTruthy();
};

const fillCompleteForm = (values: {
  code?: string;
  company?: string;
  password?: string;
}) => {
  const code = screen.getByLabelText('Verification code') as HTMLInputElement;
  const company = screen.getByLabelText('Business name, or your own') as HTMLInputElement;
  const password = screen.getByLabelText('Password') as HTMLInputElement;
  if (values.code !== undefined) {
    fireEvent.change(code, { target: { value: values.code } });
  }
  if (values.company !== undefined) {
    fireEvent.change(company, { target: { value: values.company } });
  }
  if (values.password !== undefined) {
    fireEvent.change(password, { target: { value: values.password } });
  }
  return { code, company, password };
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', undefined);
  mock.fetch.mockReset();
  mock.internalFetch.mockReset();
  mock.notFound.mockClear();
  window.history.replaceState(null, '', '/auth/trial');
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The page as Next calls it, with the address's query.
const openTrial = (from?: string) => TrialPage({ searchParams: Promise.resolve(from ? { from } : {}) });

describe('flag gating for /auth/trial and /auth', () => {
  it('calls notFound on /auth/trial unless all three server flags are strictly true', async () => {
    enablePublicTrials();
    render(await openTrial());
    expect(screen.getByTestId('trial-signup')).toBeTruthy();
    cleanup();

    for (const flag of [
      'OURS_PUBLIC_TRIALS',
      'OURS_TRIAL_ONLY',
      'DISABLE_REGISTRATION',
    ]) {
      for (const value of [undefined, '', 'false', '1', 'TRUE']) {
        enablePublicTrials();
        vi.stubEnv(flag, value);
        await expect(openTrial()).rejects.toThrow('NEXT_NOT_FOUND');
      }
    }
  });

  it('offers a manual enquiry and normal login after public intake closes', () => {
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    render(createElement(TrialNotFound));
    const section = screen.getByTestId('trial-unavailable');
    expect(section.querySelector('form')).toBeNull();
    expectEarlyAccess(section);
    expect(mock.fetch).not.toHaveBeenCalled();
  });

  it('shows trial sign-up on /auth (no provider) when public trials are on and registration is closed', async () => {
    enablePublicTrials();
    mock.internalFetch.mockResolvedValue({
      json: async () => ({ register: false }),
    });
    const element = await AuthPage({
      searchParams: Promise.resolve({ provider: '' }),
    });
    render(element);

    expect(screen.getByTestId('trial-signup')).toBeTruthy();
    expect(screen.queryByTestId('registration-closed')).toBeNull();
    expect(screen.queryByTestId('upstream-register')).toBeNull();
    expect(document.body.textContent?.toLowerCase()).not.toContain(
      'early access'
    );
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
    const element = await AuthPage({
      searchParams: Promise.resolve({ provider: '' }),
    });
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
    const element = await AuthPage({
      searchParams: Promise.resolve({ provider: '' }),
    });
    render(element);

    expect(screen.getByTestId('registration-closed')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
  });

  it('preserves upstream registration on /auth when DISABLE_REGISTRATION is not true', async () => {
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'true');
    vi.stubEnv('OURS_TRIAL_ONLY', 'true');
    vi.stubEnv('DISABLE_REGISTRATION', 'false');
    const element = await AuthPage({
      searchParams: Promise.resolve({ provider: '' }),
    });
    render(element);

    expect(screen.getByTestId('upstream-register')).toBeTruthy();
    expect(screen.queryByTestId('trial-signup')).toBeNull();
    expect(mock.internalFetch).not.toHaveBeenCalled();
  });
});

describe('validation, emoji/bcrypt limits and response classification', () => {
  it('validates trimmed email for Step 1 and rejects malformed addresses', () => {
    expect(
      validateTrialStartForm({ email: '  owner+trial@example.co.uk  ' })
    ).toEqual({
      ok: true,
      payload: { email: 'owner+trial@example.co.uk' },
    });

    const empty = validateTrialStartForm({ email: '   ' });
    expect(empty.ok).toBe(false);
    if (empty.ok === false) {
      expect(empty.errors.email).toContain('Enter your email');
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

  it('validates 8-digit string code (leading zeros valid), trimmed company (3-128), untrimmed password (12-64) and emoji/bcrypt 72-byte limits', () => {
    const untrimmedPassword = '  correct horse  ';
    const valid = validateTrialCompleteForm({
      email: 'owner@example.invalid',
      code: ' 0012 3456 ',
      company: '  Oak & Mortar Ltd  ',
      password: untrimmedPassword,
    });
    expect(valid).toEqual({
      ok: true,
      payload: {
        email: 'owner@example.invalid',
        code: '00123456',
        company: 'Oak & Mortar Ltd',
        password: untrimmedPassword,
      },
    });

    // Leading zeros and code rejection cases
    expect(isValidTrialCode('00000000')).toBe(true);
    expect(isValidTrialCode('00123456')).toBe(true);
    expect(isValidTrialCode(' 0012 3456 ')).toBe(true);
    for (const badCode of [
      '',
      '   ',
      '1234567',
      '123456789',
      '0012345a',
      '0012-3456',
      '٠١٢٣٤٥٦٧',
    ]) {
      expect(isValidTrialCode(badCode)).toBe(false);
    }

    // Backend-compatible length counting (surrogate pairs + variation selectors)
    expect(validatorCharLength('😀😀')).toBe(2);
    expect(validatorCharLength('😀😀😀')).toBe(3);
    expect(validatorCharLength('☀️☀️')).toBe(2);
    expect(validatorCharLength('😀'.repeat(6))).toBe(6);
    expect(utf8ByteLength('😀'.repeat(18))).toBe(72);
    expect(utf8ByteLength('😀'.repeat(19))).toBe(76);
    expect(utf8ByteLength('é'.repeat(36))).toBe(72);
    expect(utf8ByteLength('é'.repeat(37))).toBe(74);

    // Company boundaries (including emoji)
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: '😀😀',
        password: 'p'.repeat(12),
      }).ok
    ).toBe(false);
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: '☀️☀️',
        password: 'p'.repeat(12),
      }).ok
    ).toBe(false);
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: '😀😀😀',
        password: 'p'.repeat(12),
      }).ok
    ).toBe(true);
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: ' ' + 'a'.repeat(128) + ' ',
        password: 'p'.repeat(64),
      }).ok
    ).toBe(true);
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: 'a'.repeat(127) + '😀',
        password: 'p'.repeat(12),
      }).ok
    ).toBe(true);
    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: 'a'.repeat(129),
        password: 'p'.repeat(12),
      }).ok
    ).toBe(false);

    // Password boundaries: 12-64 chars + 72-byte bcrypt ceiling
    const sixEmoji = validateTrialCompleteForm({
      email: 'a@b.co',
      code: '00123456',
      company: 'Oak Ltd',
      password: '😀'.repeat(6),
    });
    expect(sixEmoji.ok).toBe(false);
    if (sixEmoji.ok === false) {
      expect(sixEmoji.errors.password).toContain('at least 12');
    }

    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: 'Oak Ltd',
        password: '😀'.repeat(18),
      }).ok
    ).toBe(true);

    const nineteenEmoji = validateTrialCompleteForm({
      email: 'a@b.co',
      code: '00123456',
      company: 'Oak Ltd',
      password: '😀'.repeat(19),
    });
    expect(nineteenEmoji.ok).toBe(false);
    if (nineteenEmoji.ok === false) {
      expect(nineteenEmoji.errors.password).toContain('72 bytes');
    }

    expect(
      validateTrialCompleteForm({
        email: 'a@b.co',
        code: '00123456',
        company: 'Oak Ltd',
        password: 'é'.repeat(36),
      }).ok
    ).toBe(true);

    const thirtySevenAccented = validateTrialCompleteForm({
      email: 'a@b.co',
      code: '00123456',
      company: 'Oak Ltd',
      password: 'é'.repeat(37),
    });
    expect(thirtySevenAccented.ok).toBe(false);
    if (thirtySevenAccented.ok === false) {
      expect(thirtySevenAccented.errors.password).toContain('72 bytes');
    }

    const sixtyFiveAscii = validateTrialCompleteForm({
      email: 'a@b.co',
      code: '00123456',
      company: 'Oak Ltd',
      password: 'p'.repeat(65),
    });
    expect(sixtyFiveAscii.ok).toBe(false);
    if (sixtyFiveAscii.ok === false) {
      expect(sixtyFiveAscii.errors.password).toContain('64');
    }
  });

  it('classifies POST /auth/trial responses strictly (200 {sent:true}, 400, 404, 429 neutral, 503, unexpected)', async () => {
    expect(
      await classifyTrialStartResponse({
        ok: true,
        status: 200,
        json: async () => ({ sent: true }),
      })
    ).toEqual({ kind: 'sent' });

    for (const badSuccess of [
      { ok: true, status: 201, json: async () => ({ sent: true }) },
      { ok: true, status: 200, json: async () => ({}) },
      { ok: true, status: 200, json: async () => ({ sent: false }) },
      { ok: true, status: 200, json: async () => ({ sent: 'true' }) },
      { ok: true, status: 200, json: async () => ({ activate: true }) },
      {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('invalid json');
        },
      },
    ]) {
      expect(await classifyTrialStartResponse(badSuccess)).toEqual({
        kind: 'unexpected',
        message: TRIAL_START_ERROR_MESSAGES.unexpected,
      });
    }

    expect(
      await classifyTrialStartResponse({
        ok: false,
        status: 400,
        json: async () => ({ message: 'raw detail' }),
      })
    ).toEqual({
      kind: 'validation',
      message: TRIAL_START_ERROR_MESSAGES.validation,
    });

    expect(
      await classifyTrialStartResponse({
        ok: false,
        status: 404,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'disabled',
      status: 404,
      message: TRIAL_START_ERROR_MESSAGES.disabled,
    });

    const throttled = await classifyTrialStartResponse({
      ok: false,
      status: 429,
      json: async () => ({}),
    });
    expect(throttled).toEqual({
      kind: 'throttled',
      message: TRIAL_START_ERROR_MESSAGES.throttled,
    });
    expect(TRIAL_START_ERROR_MESSAGES.throttled).not.toMatch(
      /connection|this email|ip/i
    );
    // OURS (2026-12-28): the one limit that takes a day to clear says so
    expect(
      await classifyTrialStartResponse({
        ok: false,
        status: 429,
        json: async () => ({ statusCode: 429, limit: 'address' }),
      })
    ).toEqual({
      kind: 'throttled',
      message:
        'We can’t send another code to this address today. If you have a code from the last 10 minutes, it may still work. If not, please try again this time tomorrow.',
    });

    expect(
      await classifyTrialStartResponse({
        ok: false,
        status: 503,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'unavailable',
      message: TRIAL_START_ERROR_MESSAGES.unavailable,
    });

    // Step 1 must never expose duplicate existence even if 409 ever occurs
    for (const status of [409, 500]) {
      expect(
        await classifyTrialStartResponse({
          ok: false,
          status,
          json: async () => ({}),
        })
      ).toEqual({
        kind: 'unexpected',
        message: TRIAL_START_ERROR_MESSAGES.unexpected,
      });
    }
  });

  it('classifies POST /auth/trial/complete responses strictly (200 {created:true}, 400, 409 duplicate, 404, 429 neutral, 503, unexpected)', async () => {
    expect(
      await classifyTrialCompleteResponse({
        ok: true,
        status: 200,
        json: async () => ({ created: true }),
      })
    ).toEqual({ kind: 'created' });

    for (const badSuccess of [
      { ok: true, status: 201, json: async () => ({ created: true }) },
      { ok: true, status: 200, json: async () => ({}) },
      { ok: true, status: 200, json: async () => ({ created: false }) },
      { ok: true, status: 200, json: async () => ({ created: 'true' }) },
      { ok: true, status: 200, json: async () => ({ activate: true }) },
      {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('invalid json');
        },
      },
    ]) {
      expect(await classifyTrialCompleteResponse(badSuccess)).toEqual({
        kind: 'unexpected',
        message: TRIAL_COMPLETE_ERROR_MESSAGES.unexpected,
      });
    }

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 400,
        json: async () => ({ message: 'raw bad code' }),
      })
    ).toEqual({
      kind: 'validation',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.validation,
    });

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 409,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'duplicate',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.duplicate,
    });

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 404,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'disabled',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.disabled,
    });

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 429,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'throttled',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.throttled,
    });
    expect(TRIAL_COMPLETE_ERROR_MESSAGES.throttled).not.toMatch(
      /connection|this email|ip/i
    );

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 503,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'unavailable',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.unavailable,
    });

    expect(
      await classifyTrialCompleteResponse({
        ok: false,
        status: 500,
        json: async () => ({}),
      })
    ).toEqual({
      kind: 'unexpected',
      message: TRIAL_COMPLETE_ERROR_MESSAGES.unexpected,
    });
  });
});

describe('Step 1 minimal view, pre-hydration safety, privacy scrubbing and mobile touch targets', () => {
  it('blocks native form submission before React hydrates and enables submit after hydration', () => {
    const ssrHtml = renderToString(createElement(TrialRegistration));
    expect(ssrHtml).toContain('method="post"');
    expect(ssrHtml).toMatch(
      /<button[^>]*type="submit"[^>]*disabled[^>]*>Send my code<\/button>/
    );

    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = ssrHtml;
    const before = container.querySelector('button[type="submit"]');
    render(createElement(TrialRegistration), { container, hydrate: true });
    const submit = screen.getByRole('button', {
      name: 'Send my code',
    }) as HTMLButtonElement;
    expect(submit).toBe(before);
    expect(submit.disabled).toBe(false);
  });

  it('renders a minimal mobile-first email step with 14 days free / no card, Send my code, Sign in, 44px+ targets and no /auth/activate or password fields', () => {
    render(createElement(TrialRegistration));
    const section = screen.getByTestId('trial-signup');
    const form = section.querySelector('form')!;

    expect(section.className).toContain('min-w-0');
    expect(form.method).toBe('post');
    expect(form.noValidate).toBe(true);
    expect(form.getAttribute('action')).toBeNull();

    // Captures strictly only email on Step 1 (never password or company before inbox proof)
    const inputNames = Array.from(form.querySelectorAll('input')).map(
      (el) => el.name
    );
    expect(inputNames).toEqual(['email']);

    const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;
    expect(emailInput.type).toBe('email');
    expect(emailInput.getAttribute('inputmode')).toBe('email');
    expect(emailInput.className).toContain('min-h-[48px]');
    expect(emailInput.className).toContain('text-base');

    const submit = screen.getByRole('button', {
      name: 'Send my code',
    }) as HTMLButtonElement;
    expect(submit.className).toContain('min-h-[52px]');

    const signIn = screen.getByRole('link', { name: 'Sign in' });
    expect(signIn.getAttribute('href')).toBe('/auth/login');
    expect(signIn.className).toContain('min-h-[44px]');

    const text = section.textContent || '';
    expect(text).toContain('14 days free. No card needed.');
    expect(text).toContain('Plan your own posts');
    expect(text).toContain('supported accounts you connect');
    expect(text).toContain('Request an 8-digit code by email to get started.');
    expect(text).not.toMatch(FORBIDDEN_COPY_RE);
    expect(section.innerHTML).not.toMatch(/mailto:|postiz\.com|\/auth\/activate/i);
    expect(screen.queryByRole('button', { name: /resend/i })).toBeNull();
  });

  // OURS (2026-12-27): from a plan card on our website
  it('says which plan they chose and opens the plan page on it', async () => {
    render(createElement(TrialRegistration, { takesCard: true, plan: { id: 'team_year', name: 'Team', interval: 'year' } }));
    expect(screen.getByTestId('trial-plan').textContent).toBe('You chose Team, paid yearly. You can change this before your trial starts.');
    // someone who already has an account keeps it too
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login?returnUrl=%2Fplan%3Fchoose%3Dteam_year');
    mock.fetch
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sent: true }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ created: true }) })
      // the sign-in that follows is refused, so the last screen offers it
      .mockResolvedValueOnce({ ok: false, status: 400 });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.invalid' } });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });
    fillCompleteForm({ code: '00123456', company: 'North Street Bakery', password: 'a-long-test-password' });
    await act(async () => {
      screen.getByTestId('trial-complete').querySelector('form')!.requestSubmit();
    });
    // the choice is not sent with the account
    expect(mock.fetch.mock.calls.map(([, init]) => init.body).join()).not.toContain('team');
    expect(within(screen.getByTestId('trial-created')).getByRole('link', { name: 'Sign in' }).getAttribute('href'))
      .toBe('/auth/login?returnUrl=%2Fplan%3Fchoose%3Dteam_year');
  });

  // OURS (2026-12-27): no second sign-in with the password they have just typed
  it('signs a new account in and leaves for the plan they chose, without the last screen', async () => {
    const local = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: local, removeItem: vi.fn() });
    let next: string | null = null;
    render(createElement(TrialRegistration, { takesCard: true, plan: { id: 'team_year', name: 'Team', interval: 'year' } }));
    mock.fetch
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sent: true }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ created: true }) })
      .mockImplementationOnce(async () => {
        // the layout reads this as the answer arrives
        next = takeTrialReturn();
        return { ok: true, status: 200, json: async () => ({ login: true }) };
      });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'Owner@Example.Invalid' } });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });
    fillCompleteForm({ code: '00123456', company: 'North Street Bakery', password: 'a-long-test-password' });
    await act(async () => {
      screen.getByTestId('trial-complete').querySelector('form')!.requestSubmit();
    });
    const [path, init] = mock.fetch.mock.calls[2];
    expect(path).toBe('/auth/login');
    // the account's address is kept in lower case
    expect(JSON.parse(init.body)).toEqual({
      email: 'owner@example.invalid', password: 'a-long-test-password', provider: 'LOCAL', providerToken: '',
    });
    expect(next).toBe(window.location.origin + '/plan?choose=team_year');
    expect(local).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
    // still on the form, busy, until the page has gone
    expect(screen.queryByTestId('trial-created')).toBeNull();
    expect((screen.getByRole('button', { name: 'Creating your account…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('knows only the plans on sale, and none while Autumn isn’t billing', () => {
    const env = { OURS_BILLING_MODE: 'autumn', OURS_BIGGER_PLANS: 'true' } as unknown as NodeJS.ProcessEnv;
    expect(trialPlan('team_month', env)).toEqual({ id: 'team_month', name: 'Team', interval: 'month' });
    for (const other of ['gold', '', undefined, ['team_month', 'pro_month']]) expect(trialPlan(other, env)).toBeUndefined();
    expect(trialPlan('team_month', { ...env, OURS_BIGGER_PLANS: 'false' })).toBeUndefined();
    expect(trialPlan('team_month', { ...env, OURS_BILLING_MODE: 'stripe' })).toBeUndefined();
  });

  // OURS (2026-12-22): with Autumn the free trial starts on the plan page, with a card
  it('says a card comes next, promises no charge only before the trial ends, and sends a new account to its plan', async () => {
    render(createElement(TrialRegistration, { takesCard: true }));
    expect(screen.getByTestId('trial-signup').textContent).toContain(`${STANDARD_TRIAL_DAYS} days free. Cancel any time.`);
    expect(document.body.textContent).not.toMatch(/no card needed/i);
    // someone who already has an account just signs in
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    mock.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sent: true }) });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.invalid' } });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });
    const step2 = screen.getByTestId('trial-complete');
    expect(step2.textContent).toContain(`you’ll add a card to start your ${STANDARD_TRIAL_DAYS}-day free trial. You pay nothing during it.`);
    expect(step2.textContent).toContain('If you cancel before that date, you won’t be charged.');
    expect(step2.textContent).toContain('By creating your account, you agree');
    expect(step2.textContent).not.toMatch(/charged automatically|no card needed/i);
    expect(within(step2).getByRole('button', { name: 'Create my account' })).toBeTruthy();
    fillCompleteForm({ code: '00123456', company: 'North Street Bakery', password: 'a-long-test-password' });
    mock.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ created: true }) });
    await act(async () => {
      step2.querySelector('form')!.requestSubmit();
    });
    const created = screen.getByTestId('trial-created');
    expect(created.textContent).toContain('One step left to start your free trial');
    expect(created.textContent).toContain('add a card on Stripe’s secure page. You pay nothing today.');
    expect(within(created).getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login?returnUrl=%2Fplan');
  });

  it('takes a card only while Autumn does the billing', () => {
    expect(trialTakesCard({ OURS_BILLING_MODE: 'autumn' })).toBe(true);
    expect(trialTakesCard({ OURS_BILLING_MODE: 'stripe' })).toBe(false);
    expect(trialTakesCard({})).toBe(false);
    // OURS (2026-12-25): what a search result says
    vi.stubEnv('OURS_BILLING_MODE', 'autumn');
    expect(generateMetadata().description).toMatch(new RegExp(`^Start a ${STANDARD_TRIAL_DAYS}-day free trial of [^.]+\\.$`));
    vi.stubEnv('OURS_BILLING_MODE', '');
    expect(generateMetadata().description).toMatch(/^Start a 14-day free trial of .+ No card needed\.$/);
    vi.unstubAllEnvs();
  });

  it('says where the plan can’t be bought before an account is made, while that is so', () => {
    expect(trialClosedInEurope({ OURS_BILLING_MODE: 'autumn' })).toBe(true);
    expect(trialClosedInEurope({ OURS_BILLING_MODE: 'autumn', OURS_SELL_IN_EEA: 'true' })).toBe(false);
    expect(trialClosedInEurope({})).toBe(false);
    render(createElement(TrialRegistration, { takesCard: true, closedInEurope: true }));
    expect(screen.getByTestId('trial-closed-in-europe').textContent).toMatch(/isn’t available in the EU, Iceland, Liechtenstein or Norway yet/);
    expect(screen.getByTestId('trial-signup').textContent).toContain('You’ll need a card to start the trial. You pay nothing today.');
    cleanup();
    render(createElement(TrialRegistration));
    expect(screen.queryByTestId('trial-closed-in-europe')).toBeNull();
    expect(screen.getByTestId('trial-signup').textContent).not.toContain('need a card');
  });

  // OURS (2026-12-28)
  it('says photos can be turned into posts only while they can', () => {
    for (const [setting, words] of [
      ['true', 'Turn photos of your work into posts, or write your own, and schedule them on supported accounts you connect. Request an 8-digit code'],
      ['', `Plan your own posts in ${brand.name} Calendar and schedule them on supported accounts you connect. Request an 8-digit code`],
    ]) {
      vi.stubEnv('OURS_PHOTO_POSTS', setting);
      render(SignUp({}));
      expect(screen.getByTestId('trial-signup').textContent).toContain(words);
      cleanup();
    }
    vi.unstubAllEnvs();
  });

  // OURS (2026-12-22): the label in the link they followed.
  it('takes a sign-up source from our own list only, and only while it is on', () => {
    const on = { OURS_SIGNUP_SOURCE: 'true' };
    expect(trialSource('trade-roofers', on)).toBe('trade-roofers');
    for (const from of ['owner@example.invalid', '', undefined, ['home', 'about'], 'HOME']) {
      expect(trialSource(from, on)).toBe('unknown');
    }
    expect(trialSource('home', { OURS_SIGNUP_SOURCE: 'false' })).toBeUndefined();
    expect(trialSource('home', {})).toBeUndefined();
  });

  it('passes the source from the address to the form', async () => {
    enablePublicTrials();
    const source = async () => (await openTrial('home')).type({ from: 'home' }).props.source;
    expect(await source()).toBeUndefined();
    vi.stubEnv('OURS_SIGNUP_SOURCE', 'true');
    expect((await openTrial('home')).props.from).toBe('home');
    expect(await source()).toBe('home');
  });

  it.each([['home'], [undefined]])('sends the source %s once, with the account, and keeps it nowhere', async (source) => {
    window.history.replaceState(null, '', '/auth/trial?from=home');
    const local = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn(), setItem: local });
    const session = vi.spyOn(Storage.prototype, 'setItem');
    const cookie = vi.spyOn(document, 'cookie', 'set');
    mock.fetch
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ sent: true }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ created: true }) });
    render(createElement(TrialRegistration, { source }));
    expect(window.location.search).toBe('');
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.invalid' } });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });
    fillCompleteForm({ code: '00123456', company: 'North Street Bakery', password: 'a-long-test-password' });
    await act(async () => {
      screen.getByTestId('trial-complete').querySelector('form')!.requestSubmit();
    });
    const [start, complete] = mock.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(start).toEqual({ email: 'owner@example.invalid' });
    expect(complete).toEqual({
      email: 'owner@example.invalid', code: '00123456', company: 'North Street Bakery', password: 'a-long-test-password',
      ...(source ? { from: source } : {}),
    });
    expect(screen.getByTestId('trial-created')).toBeTruthy();
    for (const write of [local, session, cookie]) expect(write).not.toHaveBeenCalled();
  });

  it('scrubs ad click parameters and returnUrl from URL and localStorage on mount without sending them', () => {
    window.history.replaceState(
      null,
      '',
      '/auth/trial?gclid=test-gclid&fbclid=test-fbclid&utm_source=meta&returnUrl=https%3A%2F%2Fapp.kanosena.com%2Flaunches'
    );
    const removeItem = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => 'https://app.kanosena.com/launches',
      removeItem,
      setItem,
    });

    render(createElement(TrialRegistration));

    expect(window.location.pathname).toBe('/auth/trial');
    expect(window.location.search).toBe('');
    expect(removeItem).toHaveBeenCalledWith('returnUrl');
    expect(removeItem).toHaveBeenCalledWith('attribution');
    expect(removeItem).toHaveBeenCalledWith('utm');
    expect(removeItem).toHaveBeenCalledWith('landingUrl');
    expect(removeItem).toHaveBeenCalledWith('referrer');
    expect(setItem).not.toHaveBeenCalled();
  });

  // OURS (2026-12-27): a phone may reload the form while they fetch the code
  it.each([['team_year', '?plan=team_year'], ['gold', ''], ['', '']])('keeps only a plan we sell in the address (%s)', (id, left) => {
    window.history.replaceState(null, '', '/auth/trial?from=home&utm_source=meta&plan=' + id);
    render(createElement(TrialRegistration, { takesCard: true }));
    expect(window.location.search).toBe(left);
  });

  it('retains the sign-in destination on /auth without saving ad details', () => {
    const target = new URL('/calendar', window.location.origin).href;
    window.history.replaceState(
      null,
      '',
      '/auth?utm_source=ad&returnUrl=' + encodeURIComponent(target)
    );
    const removeItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => target, removeItem });
    render(createElement(TrialRegistration));
    expect(window.location.search).toMatch(/^\?resume=[a-f0-9-]{36}$/);
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe('/auth/login' + window.location.search);
    expect(removeItem).toHaveBeenCalledWith('returnUrl');
    expect(removeItem).toHaveBeenCalledWith('utm');
    expect(mock.fetch).not.toHaveBeenCalled();
  });

  it('focuses email on invalid Step 1 submit, wires aria-invalid/describedby, and clears on edit', async () => {
    render(createElement(TrialRegistration));
    const form = screen.getByTestId('trial-signup').querySelector('form')!;
    const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;

    await act(async () => {
      form.requestSubmit();
    });
    expect(mock.fetch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(emailInput);
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(emailInput.getAttribute('aria-describedby')!)
        ?.textContent
    ).toContain('email');

    fireEvent.change(emailInput, { target: { value: 'owner@example.invalid' } });
    expect(emailInput.getAttribute('aria-invalid')).toBeNull();
  });
});

describe('Two-step happy path, resend, Change email, Step 3 confirmation and secret hygiene', () => {
  it('completes POST /auth/trial {email} -> Step 2 (8-digit code, 10-min expiry, Sign in, Forgot password, consent, no /auth/activate) -> POST /auth/trial/complete {email,code,company,password} -> Step 3 confirmation without auto sign-in', async () => {
    const removeItem = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: () => 'https://app.kanosena.com/?org=stale',
      removeItem,
      setItem,
    });
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const secretCode = '00123456';
    const secretPassword = '  long test passphrase 2026  ';

    mock.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sent: true }),
    });

    render(createElement(TrialRegistration));
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: '  Owner@Example.Invalid  ' },
    });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });

    // Strict Step 1 contract: POST /auth/trial with exact JSON { email }
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(mock.fetch.mock.calls[0][0]).toBe('/auth/trial');
    expect(mock.fetch.mock.calls[0][1].method).toBe('POST');
    const step1Body = JSON.parse(mock.fetch.mock.calls[0][1].body);
    expect(Object.keys(step1Body)).toEqual(['email']);
    expect(step1Body).toEqual({ email: 'Owner@Example.Invalid' });

    // Step 2 screen: heading focused, 8-digit + 10-minute expiry explained, Sign in & Forgot password visible, no /auth/activate
    const completeSection = screen.getByTestId('trial-complete');
    const step2Heading = screen.getByRole('heading', {
      name: 'Enter your verification code',
    });
    expect(document.activeElement).toBe(step2Heading);
    const step2Text = completeSection.textContent || '';
    expect(step2Text).toContain('Owner@Example.Invalid');
    expect(step2Text).toContain('8-digit');
    expect(step2Text).toContain('10 minutes');
    expect(step2Text).toContain('new scheduling and channel connections pause');
    expect(step2Text).toContain('We’ll still try to publish scheduled posts, including repeats, unless you cancel them.');
    expect(step2Text).toContain('You won’t be charged automatically.');
    expect(step2Text).not.toMatch(FORBIDDEN_COPY_RE);
    expect(completeSection.innerHTML).not.toMatch(
      /\/auth\/activate|mailto:|postiz\.com/i
    );

    const existingOwner = screen.getByTestId('trial-existing-owner');
    const step2SignIn = within(existingOwner).getByRole('link', {
      name: 'Sign in',
    });
    const step2Forgot = within(existingOwner).getByRole('link', {
      name: 'Forgot password',
    });
    expect(step2SignIn.getAttribute('href')).toBe('/auth/login');
    expect(step2Forgot.getAttribute('href')).toBe('/auth/forgot');
    expect(step2SignIn.className).toContain('min-h-[44px]');
    expect(step2Forgot.className).toContain('min-h-[44px]');

    // Step 2 form: three editable inputs, numeric one-time-code attributes, 44px+ password toggle, Terms & Privacy before final submit
    const form = completeSection.querySelector('form')!;
    expect(form.method).toBe('post');
    expect(form.noValidate).toBe(true);
    expect(form.getAttribute('action')).toBeNull();
    expect(
      Array.from(form.querySelectorAll<HTMLInputElement>('input:not([hidden])')).map((el) => el.name)
    ).toEqual(['code', 'company', 'password']);
    const account = form.querySelector<HTMLInputElement>('input[autocomplete="username"]')!;
    expect(account.readOnly && account.hidden).toBe(true);
    expect(account.value).toBe('Owner@Example.Invalid');

    const codeInput = screen.getByLabelText(
      'Verification code'
    ) as HTMLInputElement;
    expect(codeInput.type).toBe('text');
    expect(codeInput.getAttribute('inputmode')).toBe('numeric');
    expect(codeInput.getAttribute('autocomplete')).toBe('one-time-code');
    expect(codeInput.className).toContain('min-h-[48px]');
    expect(codeInput.className).toContain('text-base');

    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement;
    const toggle = screen.getByRole('button', {
      name: 'Show password',
    }) as HTMLButtonElement;
    expect(toggle.type).toBe('button');
    expect(toggle.className).toContain('min-h-[44px]');
    expect(passwordInput.type).toBe('password');
    fireEvent.click(toggle);
    expect(passwordInput.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide password');
    fireEvent.click(toggle);
    expect(passwordInput.type).toBe('password');

    const consent = screen.getByTestId('trial-consent');
    const terms = within(consent).getByRole('link', {
      name: /Terms of service/i,
    });
    const privacy = within(consent).getByRole('link', {
      name: /Privacy policy/i,
    });
    expect(terms.getAttribute('href')).toBe('/terms.html');
    expect(privacy.getAttribute('href')).toBe('/privacy.html');
    expect(terms.getAttribute('rel')).toBe('noopener noreferrer');
    expect(privacy.getAttribute('rel')).toBe('noopener noreferrer');
    expect(terms.className).toContain('min-h-[44px]');
    expect(privacy.className).toContain('min-h-[44px]');
    expect(form.querySelector('input[type="checkbox"]')).toBeNull();

    // Fill Step 2 with leading-zero code, whitespace-padded company, untrimmed password
    fillCompleteForm({
      code: secretCode,
      company: '  North Street Bakery  ',
      password: secretPassword,
    });

    mock.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ created: true }),
    });

    await act(async () => {
      form.requestSubmit();
    });

    // Strict Step 2 contract: POST /auth/trial/complete with exact JSON { email, code, company, password }
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    expect(mock.fetch.mock.calls[1][0]).toBe('/auth/trial/complete');
    expect(mock.fetch.mock.calls[1][1].method).toBe('POST');
    const step2Body = JSON.parse(mock.fetch.mock.calls[1][1].body);
    expect(Object.keys(step2Body).sort()).toEqual([
      'code',
      'company',
      'email',
      'password',
    ]);
    expect(step2Body).toEqual({
      email: 'Owner@Example.Invalid',
      code: '00123456',
      company: 'North Street Bakery',
      password: secretPassword,
    });

    // Step 3 confirmation: heading focused, prominent Sign in, no automatic sign-in, no secrets anywhere
    const createdSection = screen.getByTestId('trial-created');
    const createdHeading = screen.getByRole('heading', {
      name: 'Your 14-day free trial is ready',
    });
    expect(document.activeElement).toBe(createdHeading);
    expect(createdSection.querySelector('form')).toBeNull();
    expect(createdSection.textContent).toContain('Start in Calendar');
    expect(createdSection.textContent).toContain('a supported account you can manage');
    expect(createdSection.textContent).not.toContain('business profile');
    expect(createdSection.textContent).not.toContain(secretCode);
    expect(createdSection.textContent).not.toContain(secretPassword);
    expect(createdSection.innerHTML).not.toMatch(/\/auth\/activate/i);

    const createdSignIn = within(createdSection).getByRole('link', {
      name: 'Sign in',
    });
    expect(createdSignIn.getAttribute('href')).toBe('/auth/login');
    expect(createdSignIn.className).toContain('min-h-[52px]');

    // No automatic sign-in request; secrets never in URL, storage or console
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    expect(window.location.href).not.toContain(secretCode);
    expect(window.location.href).not.toContain(secretPassword);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).toHaveBeenCalledWith('returnUrl');
    for (const spy of [logSpy, errSpy, warnSpy]) {
      const joined = JSON.stringify(spy.mock.calls);
      expect(joined).not.toContain(secretCode);
      expect(joined).not.toContain(secretPassword);
    }
  });

  it('supports keyboard validation focus order on Step 2 (code -> company -> password)', async () => {
    await advanceToCompleteStep('owner@example.invalid');
    const form = screen.getByTestId('trial-complete').querySelector('form')!;
    const code = screen.getByLabelText('Verification code') as HTMLInputElement;
    const company = screen.getByLabelText('Business name, or your own') as HTMLInputElement;
    const password = screen.getByLabelText('Password') as HTMLInputElement;

    await act(async () => {
      form.requestSubmit();
    });
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(code, { target: { value: '00123456' } });
    expect(code.getAttribute('aria-invalid')).toBeNull();
    fireEvent.change(company, { target: { value: '😀😀' } });
    await act(async () => {
      form.requestSubmit();
    });
    expect(document.activeElement).toBe(company);
    expect(company.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(company, { target: { value: 'North Street Bakery' } });
    fireEvent.change(password, { target: { value: '😀'.repeat(19) } });
    await act(async () => {
      form.requestSubmit();
    });
    expect(document.activeElement).toBe(password);
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-describedby')).toContain(
      'trial-password-error'
    );
    expect(mock.fetch).toHaveBeenCalledTimes(1);
  });

  it('resends via email-only POST /auth/trial, preserves typed Step 2 fields, and handles shared 429 rate-limits', async () => {
    await advanceToCompleteStep('owner@example.invalid');
    const { code, company, password } = fillCompleteForm({
      code: '00998877',
      company: 'Meadow Brook Florist',
      password: 'typed-before-resend-password',
    });

    const resend = screen.getByRole('button', {
      name: 'Resend code',
    }) as HTMLButtonElement;
    expect(resend.type).toBe('button');
    expect(resend.className).toContain('min-h-[44px]');

    // Successful resend via POST /auth/trial with exact { email }
    mock.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sent: true }),
    });
    await act(async () => {
      fireEvent.click(resend);
    });
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    expect(mock.fetch.mock.calls[1][0]).toBe('/auth/trial');
    expect(mock.fetch.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(mock.fetch.mock.calls[1][1].body)).toEqual({
      email: 'owner@example.invalid',
    });

    const status = screen.getByTestId('trial-resend-status');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toContain('8-digit code');
    expect(status.textContent).toContain('10 minutes');
    expect(status.textContent).not.toMatch(/we.ve sent|we.ll send|will arrive/i);

    // Typed fields preserved across resend
    expect(code.value).toBe('00998877');
    expect(company.value).toBe('Meadow Brook Florist');
    expect(password.value).toBe('typed-before-resend-password');

    // Shared 429 rate-limit on resend preserves fields and shows neutral slow-down
    mock.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: async () => ({ message: 'raw limiter bucket info' }),
    });
    await act(async () => {
      fireEvent.click(resend);
    });
    const alert = screen.getByTestId('trial-submit-error');
    expect(alert.textContent).toContain(TRIAL_START_ERROR_MESSAGES.throttled);
    expect(alert.textContent).not.toContain('raw limiter bucket info');
    expect(code.value).toBe('00998877');
    expect(company.value).toBe('Meadow Brook Florist');
    expect(password.value).toBe('typed-before-resend-password');
  });

  it('safely resets code, company and password when clicking Change email and focuses the email field', async () => {
    await advanceToCompleteStep('typo@example.invalid');
    fillCompleteForm({
      code: '00123456',
      company: 'Oak & Mortar Ltd',
      password: 'sensitive-password-value',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;
    expect(document.activeElement).toBe(emailInput);
    expect(emailInput.value).toBe('typo@example.invalid');

    // Moving forward with corrected email starts with cleared code, company and password
    fireEvent.change(emailInput, { target: { value: 'fixed@example.invalid' } });
    mock.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sent: true }),
    });
    await act(async () => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });

    expect(
      (screen.getByLabelText('Verification code') as HTMLInputElement).value
    ).toBe('');
    expect(
      (screen.getByLabelText('Business name, or your own') as HTMLInputElement).value
    ).toBe('');
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe(
      ''
    );
  });
});

describe('Double-submit protection and stale async isolation', () => {
  it('prevents double submits on Step 1 and Step 2 while requests are in flight', async () => {
    let finishStep1!: (response: MockResponse) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise<MockResponse>((resolve) => {
        finishStep1 = resolve;
      })
    );

    render(createElement(TrialRegistration));
    const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'owner@example.invalid' } });
    const step1Form = screen.getByTestId('trial-signup').querySelector('form')!;
    const step1Submit = screen.getByRole('button', {
      name: 'Send my code',
    }) as HTMLButtonElement;

    act(() => {
      step1Form.requestSubmit();
      step1Form.requestSubmit();
    });
    expect(mock.fetch).toHaveBeenCalledTimes(1);
    expect(step1Submit.disabled).toBe(true);
    expect(step1Submit.getAttribute('aria-busy')).toBe('true');

    fireEvent.click(step1Submit);
    fireEvent.submit(step1Form);
    expect(mock.fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishStep1({ ok: true, status: 200, json: async () => ({ sent: true }) });
    });
    expect(screen.getByTestId('trial-complete')).toBeTruthy();

    // Now test Step 2 double-submit prevention
    let finishStep2!: (response: MockResponse) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise<MockResponse>((resolve) => {
        finishStep2 = resolve;
      })
    );

    const { code, company, password } = fillCompleteForm({
      code: '00123456',
      company: 'Holloway Roofing',
      password: 'twelve-or-more-characters',
    });
    const step2Form = screen
      .getByTestId('trial-complete')
      .querySelector('form')!;
    const step2Submit = screen.getByRole('button', {
      name: 'Start 14-day free trial',
    }) as HTMLButtonElement;
    const resendButton = screen.getByRole('button', {
      name: 'Resend code',
    }) as HTMLButtonElement;

    act(() => {
      step2Form.requestSubmit();
      step2Form.requestSubmit();
    });
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    expect(step2Submit.disabled).toBe(true);
    expect(step2Submit.getAttribute('aria-busy')).toBe('true');
    expect(resendButton.disabled).toBe(true);
    expect(code.disabled).toBe(true);
    expect(company.disabled).toBe(true);
    expect(password.disabled).toBe(true);

    fireEvent.click(step2Submit);
    fireEvent.click(resendButton);
    expect(mock.fetch).toHaveBeenCalledTimes(2);

    await act(async () => {
      finishStep2({
        ok: true,
        status: 200,
        json: async () => ({ created: true }),
      });
    });
    expect(screen.getByTestId('trial-created')).toBeTruthy();
  });

  it('keeps the account confirmation visible when changing address during completion', async () => {
    await advanceToCompleteStep('first@example.invalid');

    let finishOldComplete!: (response: MockResponse) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise<MockResponse>((resolve) => {
        finishOldComplete = resolve;
      })
    );

    fillCompleteForm({
      code: '00123456',
      company: 'First Business',
      password: 'first-secret-password-123',
    });
    act(() => {
      screen.getByTestId('trial-complete').querySelector('form')!.requestSubmit();
    });
    expect(mock.fetch).toHaveBeenCalledTimes(2);

    const change = screen.getByRole('button', { name: 'Change email' }) as HTMLButtonElement;
    expect(change.disabled).toBe(true);
    fireEvent.click(change);
    expect(screen.getByTestId('trial-complete')).toBeTruthy();

    await act(async () => {
      finishOldComplete({ ok: true, status: 200, json: async () => ({ created: true }) });
    });
    expect(screen.getByTestId('trial-created').textContent).toContain('first@example.invalid');
    expect(screen.queryByTestId('trial-signup')).toBeNull();
  });

  it('ignores an older resend after a change of address', async () => {
    await advanceToCompleteStep('second@example.invalid');
    // Start a slow resend for second email, then change email before it resolves with 429
    let finishOldResend!: (response: MockResponse) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise<MockResponse>((resolve) => {
        finishOldResend = resolve;
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
    expect(screen.getByTestId('trial-signup')).toBeTruthy();

    await act(async () => {
      finishOldResend({ ok: false, status: 429, json: async () => ({}) });
    });
    expect(screen.queryByTestId('trial-submit-error')).toBeNull();
    expect(screen.getByTestId('trial-signup')).toBeTruthy();
  });

  it('ignores stale Step 1 async response if the email input changes before resolution', async () => {
    let finishFirstStart!: (response: MockResponse) => void;
    mock.fetch.mockReturnValueOnce(
      new Promise<MockResponse>((resolve) => {
        finishFirstStart = resolve;
      })
    );

    render(createElement(TrialRegistration));
    const emailInput = screen.getByLabelText('Email address') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: 'first@example.invalid' } });
    act(() => {
      screen.getByTestId('trial-signup').querySelector('form')!.requestSubmit();
    });

    // Email changes before the first response arrives
    fireEvent.change(emailInput, { target: { value: 'second@example.invalid' } });
    const submitButton = screen.getByRole('button', {
      name: 'Send my code',
    }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);

    await act(async () => {
      finishFirstStart({
        ok: true,
        status: 200,
        json: async () => ({ sent: true }),
      });
    });

    // Must remain on Step 1 with the new email rather than advancing for the stale address
    expect(screen.getByTestId('trial-signup')).toBeTruthy();
    expect(screen.queryByTestId('trial-complete')).toBeNull();
    expect(emailInput.value).toBe('second@example.invalid');
    expect(submitButton.disabled).toBe(false);
  });
});

function expectEarlyAccess(section: HTMLElement) {
  expect(section.textContent).toContain('ask about early access');
  const links = within(section).getAllByRole('link');
  expect(links.map(link => link.getAttribute('href'))).toEqual([
    'mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena',
    '/auth/login',
  ]);
  expect(links[0].textContent).toBe('support@kanosena.com');
}

describe('manual early-access enquiries', () => {
  it('uses the configured public contact address and a fixed subject', async () => {
    enablePublicTrials();
    vi.stubEnv('NEXT_PUBLIC_LEGAL_CONTACT_EMAIL', 'access@example.invalid');
    await refuseTrial('start');
    const link = within(screen.getByRole('alert')).getByRole('link', { name: 'access@example.invalid' });
    expect(link.getAttribute('href')).toBe('mailto:access@example.invalid?subject=Early%20access%20to%20Kanosena');
  });

  it.each(['start', 'resend', 'complete'])('keeps %s refusals private once sign-up has closed', async step => {
    enablePublicTrials();
    vi.stubEnv('OURS_PUBLIC_TRIALS', 'false');
    await refuseTrial(step);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('isn’t available right now');
    expect(alert.innerHTML).not.toMatch(/mailto:|early access|tester|private|full/i);
    expect(within(alert).getByRole('link').getAttribute('href')).toBe('/auth/login');
  });

  it.each([
    ['start', 403], ['resend', 403], ['complete', 403],
    ['start', 404], ['resend', 404], ['complete', 404],
  ] as const)('offers contact after public %s returns %i without sharing details', async (step, status) => {
    enablePublicTrials();
    vi.stubEnv('OURS_PUBLIC_TRIAL_CAP', '6');
    await refuseTrial(step, status);
    const alert = screen.getByRole('alert');
    expectEarlyAccess(alert);
    if (step === 'start' && status === 404) {
      expect(within(alert).queryByRole('button', { name: 'I already have a code' })).toBeNull();
    }
    expect(alert.innerHTML).not.toMatch(/example.invalid|00123456|Fictional|secret|reserved|guarantee|raw/i);
    expect(mock.fetch).toHaveBeenCalledTimes(step === 'start' ? 1 : 2);
  });

  it('allows an existing code after a public refusal without another send or a reset promise', async () => {
    enablePublicTrials();
    await refuseTrial('start');
    const alert = screen.getByRole('alert');
    expectEarlyAccess(alert);
    expect(alert.textContent).not.toMatch(/minute|hour|tomorrow|try again|we.ll email|we.ve sent/i);
    fireEvent.click(within(alert).getByRole('button', { name: 'I already have a code' }));
    expect(screen.getByTestId('trial-complete').textContent).toContain('owner@example.invalid');
    expect(mock.fetch).toHaveBeenCalledTimes(1);
  });

  async function refuseTrial(step: string, status = 403) {
    if (step === 'start') {
      render(createElement(TrialRegistration));
      fireEvent.change(screen.getByLabelText('Email address'), {
        target: { value: 'owner@example.invalid' },
      });
    } else {
      await advanceToCompleteStep();
      fillCompleteForm({ code: '00123456', company: 'Fictional Ltd', password: 'secret-password' });
    }
    const json = vi.fn(async () => ({ message: 'raw private detail' }));
    mock.fetch.mockResolvedValueOnce({ ok: false, status, json });
    await act(async () => {
      if (step === 'resend') fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
      else document.querySelector('form')!.requestSubmit();
    });
    expect(json).not.toHaveBeenCalled();
  }
});

describe('Error handling, verified duplicates, typing preservation and retry recovery', () => {
  it.each<{
    label: string;
    setup: () => void;
    expectedText: string;
    expectSignInInAlert: boolean;
  }>([
    {
      label: 'Step 1 ambiguous network failure',
      setup: () =>
        mock.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')),
      expectedText: TRIAL_START_ERROR_MESSAGES.network,
      expectSignInInAlert: false,
    },
    {
      label: 'Step 1 unexpected 200 without sent:true',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ sent: false }),
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.unexpected,
      expectSignInInAlert: true,
    },
    {
      label: 'Step 1 400 validation error',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({ message: 'raw start error detail' }),
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.validation,
      expectSignInInAlert: true,
    },
    {
      label: 'Step 1 403 trial places full',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: async () => ({ message: 'raw 403 detail' }),
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.disabled,
      expectSignInInAlert: true,
    },
    {
      label: 'Step 1 404 disabled',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          json: async () => ({ message: 'raw 404 detail' }),
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.disabled,
      expectSignInInAlert: true,
    },
    {
      label: 'Step 1 429 neutral slow-down',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 429,
          json: async () => ({ message: 'raw rate limit bucket' }),
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.throttled,
      expectSignInInAlert: false,
    },
    {
      label: 'Step 1 503 temporary unavailability',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 503,
          json: async () => {
            throw new Error('html error page');
          },
        }),
      expectedText: TRIAL_START_ERROR_MESSAGES.unavailable,
      expectSignInInAlert: true,
    },
  ])(
    'handles $label, preserves email, echoes no raw server text, and allows retry',
    async ({ setup, expectedText, expectSignInInAlert }) => {
      setup();
      render(createElement(TrialRegistration));
      const emailInput = screen.getByLabelText(
        'Email address'
      ) as HTMLInputElement;
      fireEvent.change(emailInput, {
        target: { value: '  owner@example.invalid  ' },
      });
      // Email inputs remove surrounding spaces before React sees the value.
      const beforeSubmit = emailInput.value;
      expect(beforeSubmit).toBe('owner@example.invalid');
      const form = screen.getByTestId('trial-signup').querySelector('form')!;

      await act(async () => {
        form.requestSubmit();
      });

      const alert = screen.getByTestId('trial-submit-error');
      expect(alert.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(alert);
      expect(alert.textContent).toContain(expectedText);
      expect(alert.textContent).not.toMatch(/raw |html error page/i);
      expect(Boolean(alert.querySelector('a[href="/auth/login"]'))).toBe(
        expectSignInInAlert
      );

      // Preserves typed email and re-enables controls for retry
      const submitButton = screen.getByRole('button', {
        name: 'Send my code',
      }) as HTMLButtonElement;
      expect(emailInput.value).toBe(beforeSubmit);
      expect(emailInput.disabled).toBe(false);
      expect(submitButton.disabled).toBe(false);

      mock.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ sent: true }),
      });
      await act(async () => {
        form.requestSubmit();
      });
      expect(mock.fetch).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('trial-complete')).toBeTruthy();
    }
  );

  it.each<{
    label: string;
    setup: () => void;
    expectedText: string;
    expectSignInInAlert: boolean;
    expectForgotInAlert: boolean;
  }>([
    {
      label: 'Step 2 ambiguous network failure',
      setup: () =>
        mock.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.network,
      expectSignInInAlert: true,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 unexpected 200 without created:true',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ created: false }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.unexpected,
      expectSignInInAlert: true,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 400 invalid/expired code or bad details',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 400,
          json: async () => ({ message: 'raw code mismatch detail' }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.validation,
      expectSignInInAlert: false,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 409 verified duplicate account',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 409,
          json: async () => ({ message: 'raw userId duplicate detail' }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.duplicate,
      expectSignInInAlert: true,
      expectForgotInAlert: true,
    },
    {
      label: 'Step 2 403 trial places full',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: async () => ({ message: 'raw disabled detail' }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.disabled,
      expectSignInInAlert: true,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 404 disabled',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          json: async () => ({ message: 'raw disabled detail' }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.disabled,
      expectSignInInAlert: true,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 429 neutral slow-down',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 429,
          json: async () => ({ message: 'raw throttle detail' }),
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.throttled,
      expectSignInInAlert: false,
      expectForgotInAlert: false,
    },
    {
      label: 'Step 2 503 temporary unavailability',
      setup: () =>
        mock.fetch.mockResolvedValueOnce({
          ok: false,
          status: 503,
          json: async () => {
            throw new Error('html gateway error');
          },
        }),
      expectedText: TRIAL_COMPLETE_ERROR_MESSAGES.unavailable,
      expectSignInInAlert: true,
      expectForgotInAlert: false,
    },
  ])(
    'handles $label, preserves typed code/company/password, echoes no raw server text, and allows retry',
    async ({
      setup,
      expectedText,
      expectSignInInAlert,
      expectForgotInAlert,
    }) => {
      await advanceToCompleteStep('owner@example.invalid');
      setup();

      const values = {
        code: '00123456',
        company: 'Meadow Brook Florist',
        password: 'safe-retry-password-1234',
      };
      const { code, company, password } = fillCompleteForm(values);
      const form = screen.getByTestId('trial-complete').querySelector('form')!;

      await act(async () => {
        form.requestSubmit();
      });

      const alert = screen.getByTestId('trial-submit-error');
      expect(alert.getAttribute('role')).toBe('alert');
      expect(document.activeElement).toBe(alert);
      expect(alert.textContent).toContain(expectedText);
      expect(alert.textContent).not.toMatch(/raw |html gateway error/i);
      expect(Boolean(alert.querySelector('a[href="/auth/login"]'))).toBe(
        expectSignInInAlert
      );
      expect(Boolean(alert.querySelector('a[href="/auth/forgot"]'))).toBe(
        expectForgotInAlert
      );

      // Preserves all typed values and re-enables controls for retry
      const submitButton = screen.getByRole('button', {
        name: 'Start 14-day free trial',
      }) as HTMLButtonElement;
      expect(code.value).toBe(values.code);
      expect(company.value).toBe(values.company);
      expect(password.value).toBe(values.password);
      expect(code.disabled).toBe(false);
      expect(company.disabled).toBe(false);
      expect(password.disabled).toBe(false);
      expect(submitButton.disabled).toBe(false);

      // Retry succeeds cleanly with preserved inputs
      mock.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ created: true }),
      });
      await act(async () => {
        form.requestSubmit();
      });
      expect(mock.fetch).toHaveBeenCalledTimes(3);
      expect(screen.getByTestId('trial-created')).toBeTruthy();
    }
  );
});

describe('a trial request that does not finish', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts an emailed code when confirmation is lost without sending again', async () => {
    vi.useFakeTimers();
    mock.fetch.mockReturnValueOnce(new Promise(() => {}));
    render(createElement(TrialRegistration));
    const email = screen.getByLabelText('Email address');
    fireEvent.change(email, { target: { value: 'owner@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send my code' }));
    const signal = mock.fetch.mock.calls[0][1].signal as AbortSignal;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(signal.aborted).toBe(true);
    fireEvent.click(
      screen.getByRole('button', { name: 'I already have a code' })
    );
    expect(screen.getByTestId('trial-complete').textContent).toContain(
      'owner@example.invalid'
    );
    expect(mock.fetch).toHaveBeenCalledTimes(1);
  });

  it('offers the code shortcut from the start, and not after a rejection', async () => {
    mock.fetch
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce({ status: 400, ok: false });
    render(createElement(TrialRegistration));
    const email = screen.getByLabelText('Email address');
    const shortcut = () =>
      screen.queryByRole('button', { name: 'I already have a code' });
    expect(shortcut()).toBeTruthy();
    fireEvent.change(email, { target: { value: 'owner@example.invalid' } });
    const button = screen.getByRole('button', { name: 'Send my code' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(shortcut()).toBeTruthy();
    fireEvent.change(email, { target: { value: 'other@example.invalid' } });
    expect(shortcut()).toBeTruthy();
    await act(async () => {
      fireEvent.click(button);
    });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(shortcut()).toBeNull();
  });

  it('goes back to the code step after a reload, without another email', () => {
    render(createElement(TrialRegistration));
    const shortcut = screen.getByRole('button', { name: 'I already have a code' });
    fireEvent.click(shortcut);
    expect(screen.getByText('Enter your email address.', { exact: false })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.invalid' } });
    fireEvent.click(shortcut);
    expect(screen.getByTestId('trial-complete').textContent).toContain('owner@example.invalid');
    expect(mock.fetch).not.toHaveBeenCalled();
  });

  it.each(['complete', 'resend'])(
    'recovers when the %s body stalls and ignores a late success',
    async (action) => {
      await advanceToCompleteStep();
      vi.useFakeTimers();
      const values = {
        code: '00123456',
        company: 'Example Roofing',
        password: 'fictional-passphrase-123',
      };
      const { code, company, password } = fillCompleteForm(values);
      let finish!: (result: object) => void;
      const body = new Promise<object>((resolve) => {
        finish = resolve;
      });
      const json = vi.fn(() => body);
      mock.fetch.mockResolvedValueOnce({ status: 200, ok: true, json });
      const complete = action === 'complete';
      const name = complete ? 'Start 14-day free trial' : 'Resend code';
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name }));
      });
      expect(json).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(mock.fetch.mock.calls[1][1].signal.aborted).toBe(true);
      const alert = screen.getByTestId('trial-submit-error');
      if (complete)
        expect(alert.querySelector('a[href="/auth/login"]')).toBeTruthy();
      expect(
        (screen.getByRole('button', { name }) as HTMLButtonElement).disabled
      ).toBe(false);
      expect(code.value).toBe(values.code);
      expect(company.value).toBe(values.company);
      expect(password.value).toBe(values.password);
      await act(async () => {
        finish(complete ? { created: true } : { sent: true });
        await body;
      });
      expect(screen.queryByTestId('trial-resend-status')).toBeNull();
      expect(screen.queryByTestId('trial-created')).toBeNull();
      expect(screen.getByTestId('trial-submit-error')).toBe(alert);
      expect(mock.fetch).toHaveBeenCalledTimes(2);
    }
  );
});
