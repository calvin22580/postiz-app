'use client';
// OURS: self-service 14-day free trial sign-up screen (/auth/trial and /auth
// when public trials are switched on). Captures only business name, email and
// new password, posts strict JSON to /auth/trial via useFetch, and leads into
// the existing activation email and /auth/activate resend flow.
import { FormEvent, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import {
  classifyTrialResponse,
  TRIAL_ERROR_MESSAGES,
  TrialErrorKind,
  TrialFieldErrors,
  TrialFieldName,
  validateTrialForm,
} from './trial.validation';

type SubmitError = {
  kind: TrialErrorKind;
  message: string;
};

const fieldClass =
  'w-full min-h-[48px] rounded-[10px] border bg-[#0E0E0E] px-3.5 py-2.5 text-base text-white placeholder:text-[#9C9C9C] transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:border-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]';

const linkClass =
  'text-white underline underline-offset-4 hover:text-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:rounded';

export function TrialRegistration() {
  const fetch = useFetch();
  const returnUrl = useReturnUrl();

  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<TrialFieldErrors>({});
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'form' | 'check-inbox'>('form');

  const submittingRef = useRef(false);
  const returnedToFormRef = useRef(false);
  const companyRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const checkInboxHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step === 'check-inbox') {
      checkInboxHeadingRef.current?.focus();
    } else if (returnedToFormRef.current) {
      returnedToFormRef.current = false;
      emailRef.current?.focus();
    }
  }, [step]);

  function clearFieldError(name: TrialFieldName) {
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    if (submitError?.kind === 'validation') {
      setSubmitError(null);
    }
  }

  function focusFirstInvalid(errors: TrialFieldErrors) {
    if (errors.company) {
      companyRef.current?.focus();
    } else if (errors.email) {
      emailRef.current?.focus();
    } else if (errors.password) {
      passwordRef.current?.focus();
    }
  }

  function handleEditDetails() {
    returnedToFormRef.current = true;
    setFieldErrors({});
    setSubmitError(null);
    setStep('form');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || busy) {
      return;
    }

    const validation = validateTrialForm({ company, email, password });
    if (!validation.ok) {
      setFieldErrors(validation.errors);
      setSubmitError(null);
      focusFirstInvalid(validation.errors);
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    setFieldErrors({});
    setSubmitError(null);

    try {
      // Clear any stale post-login redirect so verifying this new account
      // lands cleanly in onboarding rather than an earlier session's link.
      try {
        returnUrl.getAndClear();
      } catch {
        // Ignore blocked storage in strict private browsing.
      }

      const response = await fetch('/auth/trial', {
        method: 'POST',
        body: JSON.stringify({
          company: validation.payload.company,
          email: validation.payload.email,
          password: validation.payload.password,
        }),
      });

      if (!response) {
        setSubmitError({
          kind: 'unexpected',
          message: TRIAL_ERROR_MESSAGES.unexpected,
        });
        return;
      }

      const outcome = await classifyTrialResponse(response);
      if (outcome.kind === 'activate') {
        setPassword('');
        setShowPassword(false);
        setStep('check-inbox');
        return;
      }

      setSubmitError({ kind: outcome.kind, message: outcome.message });
    } catch {
      setSubmitError({
        kind: 'network',
        message: TRIAL_ERROR_MESSAGES.network,
      });
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  if (step === 'check-inbox') {
    return (
      <section
        aria-labelledby="trial-check-inbox-heading"
        data-testid="trial-check-inbox"
        className="flex w-full flex-col gap-5 text-white"
      >
        <div className="flex flex-col gap-3">
          <span className="inline-flex self-start rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200">
            Check your email
          </span>
          <h1
            id="trial-check-inbox-heading"
            ref={checkInboxHeadingRef}
            tabIndex={-1}
            className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:rounded"
          >
            Check your inbox
          </h1>
          <p className="text-[15px] leading-[1.55] text-white/85">
            If that address is new to {brand.name}, we’ve sent an activation
            link. Open it to verify your email and start your 14-day free trial.
          </p>
          <p className="text-sm leading-[1.55] text-white/75">
            Nothing there after a few minutes? Check your spam or junk folder,
            or request a fresh link below.
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-[12px] border border-white/15 bg-[#0E0E0E] p-4">
          <p className="text-sm leading-[1.5] text-white/85">
            Already have a {brand.name} account with that email address? Sign in
            instead.
          </p>
          <Link
            href="/auth/login"
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full px-5 py-3 text-base font-semibold text-white transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0E0E0E]"
            style={{ backgroundColor: brand.colour }}
          >
            Sign in
          </Link>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-sm text-white/75">
          <Link href="/auth/activate" className={linkClass}>
            Resend activation email
          </Link>
          <button
            type="button"
            onClick={handleEditDetails}
            className={linkClass}
          >
            Use a different email
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="trial-signup-heading"
      data-testid="trial-signup"
      className="flex w-full flex-col gap-5 text-white"
    >
      <div className="flex flex-col gap-2.5">
        <p className="inline-flex self-start rounded-full bg-[#FFE15A] px-3 py-1 text-xs font-semibold text-[#121212]">
          14 days free. No card needed.
        </p>
        <h1
          id="trial-signup-heading"
          className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white"
        >
          Start your free trial
        </h1>
        <p className="text-[15px] leading-[1.5] text-white/80">
          Create your workspace to draft social posts from your business
          profile. Nothing is published without your approval, and your trial
          ends after 14 days without charging you.
        </p>
      </div>

      <form
        method="post"
        noValidate
        onSubmit={handleSubmit}
        className="flex w-full flex-col gap-4"
      >
        {submitError && (
          <div
            role="alert"
            data-testid="trial-submit-error"
            className={clsx(
              'flex flex-col gap-2 rounded-[10px] border px-4 py-3 text-sm leading-[1.5]',
              submitError.kind === 'unavailable' ||
                submitError.kind === 'throttled'
                ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
                : 'border-red-400/40 bg-red-500/10 text-red-200'
            )}
          >
            <p>{submitError.message}</p>
            {(submitError.kind === 'unavailable' ||
              submitError.kind === 'unexpected' ||
              submitError.kind === 'validation') && (
              <p className="text-xs text-white/85">
                Already have an account?{' '}
                <Link href="/auth/login" className={clsx('font-medium', linkClass)}>
                  Sign in
                </Link>
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="trial-company"
            className="text-sm font-medium text-white"
          >
            Business name
          </label>
          <input
            id="trial-company"
            ref={companyRef}
            name="company"
            type="text"
            autoComplete="organization"
            required
            disabled={busy}
            value={company}
            onChange={(event) => {
              setCompany(event.target.value);
              clearFieldError('company');
            }}
            placeholder="Your business name"
            aria-invalid={fieldErrors.company ? 'true' : undefined}
            aria-describedby={
              fieldErrors.company ? 'trial-company-error' : undefined
            }
            className={clsx(
              fieldClass,
              fieldErrors.company ? 'border-red-400' : 'border-[#333232]'
            )}
          />
          {fieldErrors.company && (
            <p id="trial-company-error" className="text-xs text-red-300">
              {fieldErrors.company}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="trial-email"
            className="text-sm font-medium text-white"
          >
            Email address
          </label>
          <input
            id="trial-email"
            ref={emailRef}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            disabled={busy}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearFieldError('email');
            }}
            placeholder="Email address"
            aria-invalid={fieldErrors.email ? 'true' : undefined}
            aria-describedby={
              fieldErrors.email ? 'trial-email-error' : undefined
            }
            className={clsx(
              fieldClass,
              fieldErrors.email ? 'border-red-400' : 'border-[#333232]'
            )}
          />
          {fieldErrors.email && (
            <p id="trial-email-error" className="text-xs text-red-300">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="trial-password"
            className="text-sm font-medium text-white"
          >
            Password
          </label>
          <div className="relative flex items-center">
            <input
              id="trial-password"
              ref={passwordRef}
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              disabled={busy}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                clearFieldError('password');
              }}
              placeholder="At least 12 characters"
              aria-invalid={fieldErrors.password ? 'true' : undefined}
              aria-describedby={
                fieldErrors.password
                  ? 'trial-password-hint trial-password-error'
                  : 'trial-password-hint'
              }
              className={clsx(
                fieldClass,
                'pr-16',
                fieldErrors.password ? 'border-red-400' : 'border-[#333232]'
              )}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-pressed={showPassword}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 inline-flex min-h-[36px] min-w-[48px] items-center justify-center rounded-md px-2 text-xs font-medium text-white/80 hover:text-white disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#FFE15A]"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <p id="trial-password-hint" className="text-xs text-white/65">
            12 to 64 characters. A short passphrase of a few words works well.
          </p>
          {fieldErrors.password && (
            <p id="trial-password-error" className="text-xs text-red-300">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <p
          className="text-xs leading-[1.55] text-white/75"
          data-testid="trial-consent"
        >
          By starting your free trial, you agree to our{' '}
          <a
            href={legalPaths.terms}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            Terms of service
            <span className="sr-only"> (opens in a new tab)</span>
          </a>{' '}
          and{' '}
          <a
            href={legalPaths.privacy}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            Privacy policy
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          . We’ll email you a link to verify your address.
        </p>

        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="mt-1 inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-5 py-3 text-base font-semibold text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]"
          style={{ backgroundColor: brand.colour }}
        >
          {busy ? 'Starting your free trial…' : 'Start 14-day free trial'}
        </button>
      </form>

      <div className="flex flex-col gap-2 border-t border-white/10 pt-4 text-center text-sm text-white/80">
        <p>
          Already have an account?{' '}
          <Link href="/auth/login" className={clsx('font-medium', linkClass)}>
            Sign in
          </Link>
        </p>
        <p className="text-xs text-white/65">
          Waiting for a verification email?{' '}
          <Link href="/auth/activate" className={linkClass}>
            Resend activation email
          </Link>
        </p>
      </div>
    </section>
  );
}
