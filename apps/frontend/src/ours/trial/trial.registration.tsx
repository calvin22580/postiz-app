'use client';
// OURS (2026-12-16): Introduce Calendar and explain what happens at expiry.
// OURS: two-step self-service free trial sign-up screen (/auth/trial and
// /auth when public trials are switched on).
// Step 1 requests an 8-digit verification code via POST /auth/trial ({ email })
// without collecting or storing a password or creating an account first.
// Step 2 completes sign-up via POST /auth/trial/complete ({ email, code,
// company, password }) and only shows confirmation on HTTP 200 { created: true }
// with a manual Sign in link (/auth/login).
// OURS (2026-12-27): when the trial takes a card, the owner is then signed in with
// the password they have just chosen (the code has proved the address), straight
// to the plan page. The confirmation with its Sign in link is what they see if
// that one attempt doesn't work.
import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { TrialEarlyAccess } from './trial.early.access';
import { takeTrialReturn, keepTrialReturn, useAuthReturnLink } from '../sign-in/auth.return';
import { planPath } from '../sign-in/checkout.return';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { useLinkToken } from '@gitroom/frontend/ours/three-posts/three.posts.hooks';
import {
  classifyTrialCompleteResponse,
  classifyTrialStartResponse,
  TRIAL_COMPLETE_ERROR_MESSAGES,
  TRIAL_START_ERROR_MESSAGES,
  type TrialCompleteErrorKind,
  type TrialCompleteFieldErrors,
  type TrialCompleteFieldName,
  type TrialStartFieldErrors,
  type TrialStartPayload,
  type TrialCompleteFormValues,
  validateTrialCompleteForm,
  validateTrialStartForm,
} from './trial.validation';

type TrialStep = 'email' | 'complete' | 'created';

type SubmitError = {
  kind: TrialCompleteErrorKind;
  message: string;
  status?: 403 | 404;
};

// Bound both the request and reading its body. An interrupted response
// cannot tell us whether the server accepted it. Never retry automatically.
async function postTrial<T>(
  send: ReturnType<typeof useFetch>,
  path: '/auth/trial' | '/auth/trial/complete' | '/auth/login',
  payload:
    | TrialStartPayload
    | (TrialCompleteFormValues & { from?: string; posts?: string })
    | { email: string; password: string; provider: 'LOCAL'; providerToken: '' },
  classify: (response: Response) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Trial request timed out'));
      controller.abort();
    }, 30_000);
  });
  try {
    const request = send(path, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal: controller.signal,
    }).then((response) => {
      if (!response) throw new Error('No trial response');
      return classify(response);
    });
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

const TRIAL_PRIVACY_STORAGE_KEYS = [
  'attribution',
  'utm',
  'landingUrl',
  'referrer',
] as const;

const fieldClass =
  'w-full min-h-[48px] rounded-[10px] border bg-[#0E0E0E] px-3.5 py-2.5 text-base text-white placeholder:text-[#9C9C9C] transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:border-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]';

const primaryButtonClass =
  'inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-5 py-3 text-base font-semibold text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]';

const secondaryButtonClass =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-white/20 bg-[#0E0E0E] px-3.5 py-2 text-sm font-medium text-white transition-colors hover:border-white/40 hover:text-[#FFE15A] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]';

const touchLinkClass =
  'inline-flex min-h-[44px] items-center text-white underline underline-offset-4 hover:text-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:rounded';

function isWarningError(kind: TrialCompleteErrorKind): boolean {
  return kind === 'disabled' || kind === 'throttled' || kind === 'unavailable';
}

// React reads the server snapshot for the HTML and during hydration.
// There are no further changes to subscribe to once this form is interactive.
const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

// OURS (2026-12-17): a returning recipient can enter a code without spending another send.
// takesCard (2026-12-22): the free trial starts on the plan page, with a card.
// source (2026-12-22): which page or advert they came from, sent once with the
// account details and kept nowhere in the browser. Undefined while that is off.
// closedInEurope (2026-12-24): the plan can't be bought there, said before an
// account is made rather than after.
// plan (2026-12-27): the plan whose button they pressed, if any. The plan page opens on it.
// photoPosts (2026-12-28): photos can be turned into posts, so say it here too.
export function TrialRegistration({ takesCard = false, closedInEurope = false, source, plan, photoPosts = false }: {
  takesCard?: boolean;
  closedInEurope?: boolean;
  source?: string;
  plan?: { id: string; name: string; interval: 'month' | 'year' };
  photoPosts?: boolean;
}) {
  const fetch = useFetch();
  // OURS (2026-12-14): private refusals stay generic, even for the same 403.
  const { publicTrials } = useVariables();
  // OURS (2026-12-14): only an explicit return on /auth survives the query scrub.
  const returnHref = useAuthReturnLink('/auth/login');
  const toPlan = '/auth/login?returnUrl=' + encodeURIComponent(planPath(plan?.id));
  // someone who already has an account keeps the plan they pressed
  const signInHref = takesCard && plan && returnHref === '/auth/login' ? toPlan : returnHref;
  // a new account goes on to start its free trial, unless it was already
  // on its way somewhere
  const createdHref = takesCard && signInHref === '/auth/login' ? toPlan : signInHref;

  // OURS (2026-12-27): the free posts they come from, if they do, sent once
  // with the account details (ours/docs/three-posts.md)
  const { token: posts } = useLinkToken('posts=');

  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [step, setStep] = useState<TrialStep>('email');
  const [email, setEmail] = useState('');
  const [requestedEmail, setRequestedEmail] = useState('');
  const [code, setCode] = useState('');
  const [company, setCompany] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [startFieldErrors, setStartFieldErrors] =
    useState<TrialStartFieldErrors>({});
  const [completeFieldErrors, setCompleteFieldErrors] =
    useState<TrialCompleteFieldErrors>({});
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const mountedRef = useRef(false);
  const flowIdRef = useRef(0);
  const submittingRef = useRef(false);
  const resendingRef = useRef(false);
  const returnedToEmailRef = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const completeHeadingRef = useRef<HTMLHeadingElement>(null);
  const createdHeadingRef = useRef<HTMLHeadingElement>(null);

  // Keep upstream marketing data out of the trial, including on resends.
  const clearPrivacyStorage = useCallback(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        for (const key of TRIAL_PRIVACY_STORAGE_KEYS) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore blocked storage in strict private browsing.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    clearPrivacyStorage();
    return () => {
      mountedRef.current = false;
    };
  }, [clearPrivacyStorage]);

  useEffect(() => {
    if (step === 'complete') {
      completeHeadingRef.current?.focus();
    } else if (step === 'created') {
      createdHeadingRef.current?.focus();
    } else if (returnedToEmailRef.current) {
      returnedToEmailRef.current = false;
      emailRef.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    if (submitError) errorRef.current?.focus();
  }, [submitError]);

  function clearCompleteFieldError(name: TrialCompleteFieldName) {
    setCompleteFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    if (submitError?.kind === 'validation') {
      setSubmitError(null);
    }
  }

  function focusFirstInvalidComplete(errors: TrialCompleteFieldErrors) {
    if (errors.code) {
      codeRef.current?.focus();
    } else if (errors.company) {
      companyRef.current?.focus();
    } else if (errors.password) {
      passwordRef.current?.focus();
    }
  }

  function handleEmailChange(value: string) {
    flowIdRef.current += 1;
    if (submittingRef.current) {
      submittingRef.current = false;
      setBusy(false);
    }
    setEmail(value);
    setStartFieldErrors((prev) => (prev.email ? {} : prev));
    setSubmitError(null);
  }

  function enterCode(address: string) {
    setRequestedEmail(address);
    setEmail(address);
    setCode('');
    setCompany('');
    setPassword('');
    setShowPassword(false);
    setCompleteFieldErrors({});
    setSubmitError(null);
    setResendStatus(null);
    setStep('complete');
  }

  function handleChangeEmail() {
    // Completion may already have created the account. Wait for its response.
    if (submittingRef.current || busy) return;
    flowIdRef.current += 1;
    submittingRef.current = false;
    resendingRef.current = false;
    returnedToEmailRef.current = true;
    setBusy(false);
    setResending(false);
    setRequestedEmail('');
    setCode('');
    setCompany('');
    setPassword('');
    setShowPassword(false);
    setStartFieldErrors({});
    setCompleteFieldErrors({});
    setSubmitError(null);
    setResendStatus(null);
    setStep('email');
  }

  function startEmail() {
    if (!hydrated || submittingRef.current || busy) return;
    const validation = validateTrialStartForm({ email });
    if (validation.ok === false) {
      setStartFieldErrors(validation.errors);
      setSubmitError(null);
      emailRef.current?.focus();
      return;
    }
    return validation.payload;
  }

  function resumeCode() {
    const payload = startEmail();
    if (payload) enterCode(payload.email);
  }

  async function handleStartSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = startEmail();
    if (!payload) return;
    const requestFlowId = ++flowIdRef.current;
    submittingRef.current = true;
    setBusy(true);
    setStartFieldErrors({});
    setSubmitError(null);

    try {
      clearPrivacyStorage();

      const outcome = await postTrial(
        fetch,
        '/auth/trial',
        payload,
        classifyTrialStartResponse
      );
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }

      if (outcome.kind === 'sent') {
        enterCode(payload.email);
        return;
      }

      setSubmitError(outcome);
    } catch {
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }
      setSubmitError({
        kind: 'network',
        message: TRIAL_START_ERROR_MESSAGES.network,
      });
    } finally {
      if (mountedRef.current && flowIdRef.current === requestFlowId) {
        submittingRef.current = false;
        setBusy(false);
      }
    }
  }

  async function handleResendCode() {
    if (
      !hydrated ||
      !requestedEmail ||
      submittingRef.current ||
      resendingRef.current ||
      busy ||
      resending
    ) {
      return;
    }

    const requestFlowId = flowIdRef.current;
    const targetEmail = requestedEmail;
    resendingRef.current = true;
    setResending(true);
    setSubmitError(null);
    setResendStatus(null);

    try {
      clearPrivacyStorage();

      const outcome = await postTrial(
        fetch,
        '/auth/trial',
        { email: targetEmail },
        classifyTrialStartResponse
      );
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }

      if (outcome.kind === 'sent') {
        setResendStatus(
          `If ${targetEmail} is new to ${brand.name}, check your inbox or junk folder for a fresh 8-digit code. Codes expire in 10 minutes.`
        );
        return;
      }

      setSubmitError({ kind: outcome.kind, message: outcome.message });
    } catch {
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }
      setSubmitError({
        kind: 'network',
        message: TRIAL_START_ERROR_MESSAGES.network,
      });
    } finally {
      if (mountedRef.current && flowIdRef.current === requestFlowId) {
        resendingRef.current = false;
        setResending(false);
      }
    }
  }

  // The layout reads the answer's headers and leaves for the plan page. The
  // account's address is kept in lower case, whatever they typed.
  async function signIn(email: string, newPassword: string) {
    keepTrialReturn(planPath(plan?.id));
    const signedIn = await postTrial(
      fetch,
      '/auth/login',
      { email: email.toLowerCase(), password: newPassword, provider: 'LOCAL', providerToken: '' },
      async (response) => response.ok
    ).catch(() => false);
    if (!signedIn) takeTrialReturn();
    return signedIn;
  }

  async function handleCompleteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !hydrated ||
      !requestedEmail ||
      submittingRef.current ||
      resendingRef.current ||
      busy ||
      resending
    ) {
      return;
    }

    const validation = validateTrialCompleteForm({
      email: requestedEmail,
      code,
      company,
      password,
    });
    if (validation.ok === false) {
      setCompleteFieldErrors(validation.errors);
      setSubmitError(null);
      focusFirstInvalidComplete(validation.errors);
      return;
    }

    const requestFlowId = flowIdRef.current;
    submittingRef.current = true;
    setBusy(true);
    setCompleteFieldErrors({});
    setSubmitError(null);
    setResendStatus(null);
    let leaving = false;

    try {
      clearPrivacyStorage();

      const outcome = await postTrial(
        fetch,
        '/auth/trial/complete',
        { ...validation.payload, ...(source ? { from: source } : {}), ...(posts ? { posts } : {}) },
        classifyTrialCompleteResponse
      );
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }

      if (outcome.kind === 'created') {
        clearPrivacyStorage();
        if (takesCard && (await signIn(requestedEmail, password))) {
          leaving = true;
          setPassword(''); // Back can bring this page back as it was left
          return;
        }
        if (!mountedRef.current) return;
        setCode('');
        setCompany('');
        setPassword('');
        setShowPassword(false);
        setCompleteFieldErrors({});
        setSubmitError(null);
        setResendStatus(null);
        setStep('created');
        return;
      }

      setSubmitError({ kind: outcome.kind, message: outcome.message });
    } catch {
      if (!mountedRef.current || flowIdRef.current !== requestFlowId) {
        return;
      }
      setSubmitError({
        kind: 'network',
        message: TRIAL_COMPLETE_ERROR_MESSAGES.network,
      });
    } finally {
      if (!leaving && mountedRef.current && flowIdRef.current === requestFlowId) {
        submittingRef.current = false;
        setBusy(false);
      }
    }
  }

  if (step === 'created') {
    return (
      <section
        aria-labelledby="trial-created-heading"
        data-testid="trial-created"
        className="flex w-full min-w-0 flex-col gap-5 text-white"
      >
        <div className="flex flex-col gap-3">
          <span className="inline-flex self-start rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-200">
            {takesCard ? 'Account created' : 'Trial created'}
          </span>
          <h1
            id="trial-created-heading"
            ref={createdHeadingRef}
            tabIndex={-1}
            className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:rounded"
          >
            {takesCard ? 'One step left to start your free trial' : 'Your 14-day free trial is ready'}
          </h1>
          <p className="text-[15px] leading-[1.55] text-white/85">
            Sign in with{' '}
            <span className="font-medium text-white [overflow-wrap:anywhere]">
              {requestedEmail}
            </span>{' '}
            {takesCard
              ? 'and your new password. You’ll see the price and the date of your first payment, then add a card on Stripe’s secure page. You pay nothing today.'
              : 'and your new password. Start in Calendar. You can explore it before connecting a channel. To schedule your own post, you’ll need a supported account you can manage.'}
          </p>
        </div>

        <Link
          href={createdHref}
          onClick={clearPrivacyStorage}
          className={primaryButtonClass}
          style={{ backgroundColor: brand.colour }}
        >
          Sign in
        </Link>
      </section>
    );
  }

  if (step === 'complete') {
    return (
      <section
        aria-labelledby="trial-complete-heading"
        data-testid="trial-complete"
        className="flex w-full min-w-0 flex-col gap-5 text-white"
      >
        <div className="flex flex-col gap-2.5">
          <span className="inline-flex self-start rounded-full bg-[#FFE15A] px-3 py-1 text-xs font-semibold text-[#121212]">
            {takesCard ? '7 days free. Cancel any time.' : '14 days free. No card needed.'}
          </span>
          <h1
            id="trial-complete-heading"
            ref={completeHeadingRef}
            tabIndex={-1}
            className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:rounded"
          >
            Enter your verification code
          </h1>
          <p className="text-[15px] leading-[1.55] text-white/85">
            If{' '}
            <span className="font-medium text-white [overflow-wrap:anywhere]">
              {requestedEmail}
            </span>{' '}
            is new to {brand.name}, look for an 8-digit code in your inbox
            or junk folder. It expires in 10 minutes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!hydrated || busy || resending}
            aria-busy={resending}
            onClick={handleResendCode}
            className={secondaryButtonClass}
          >
            {resending ? 'Sending code…' : 'Resend code'}
          </button>
          <button
            type="button"
            onClick={handleChangeEmail}
            disabled={busy}
            className={clsx(touchLinkClass, 'disabled:cursor-not-allowed disabled:opacity-60')}
          >
            Change email
          </button>
        </div>

        {resendStatus && (
          <div
            role="status"
            aria-live="polite"
            data-testid="trial-resend-status"
            className="rounded-[10px] border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-sm leading-[1.5] text-emerald-100"
          >
            {resendStatus}
          </div>
        )}

        <form
          method="post"
          noValidate
          onSubmit={handleCompleteSubmit}
          className="flex w-full flex-col gap-4"
        >
          {/* Pair the new password with the requested address for password managers. */}
          <input
            type="email"
            autoComplete="username"
            name="email"
            value={requestedEmail}
            readOnly
            hidden
          />
          {submitError && (
            <div
              role="alert"
              ref={errorRef}
              tabIndex={-1}
              data-testid="trial-submit-error"
              className={clsx(
                'flex flex-col gap-2 rounded-[10px] border px-4 py-3 text-sm leading-[1.5]',
                isWarningError(submitError.kind)
                  ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
                  : 'border-red-400/40 bg-red-500/10 text-red-200'
              )}
            >
              <p>{submitError.message}</p>
              {publicTrials && submitError.kind === 'disabled' && <TrialEarlyAccess />}
              {submitError.kind === 'duplicate' && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                  <Link
                    href={signInHref}
                    onClick={clearPrivacyStorage}
                    className={clsx('font-medium', touchLinkClass)}
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/auth/forgot"
                    onClick={clearPrivacyStorage}
                    className={clsx('font-medium', touchLinkClass)}
                  >
                    Forgot password
                  </Link>
                </div>
              )}
              {(submitError.kind === 'disabled' ||
                submitError.kind === 'unavailable' ||
                submitError.kind === 'network' ||
                submitError.kind === 'unexpected') && (
                <div>
                  <Link
                    href={signInHref}
                    onClick={clearPrivacyStorage}
                    className={clsx('font-medium', touchLinkClass)}
                  >
                    Sign in
                  </Link>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="trial-code"
              className="text-sm font-medium text-white"
            >
              Verification code
            </label>
            <input
              id="trial-code"
              ref={codeRef}
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              disabled={busy}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                clearCompleteFieldError('code');
              }}
              placeholder="8-digit code"
              aria-invalid={completeFieldErrors.code ? 'true' : undefined}
              aria-describedby={
                completeFieldErrors.code
                  ? 'trial-code-hint trial-code-error'
                  : 'trial-code-hint'
              }
              className={clsx(
                fieldClass,
                'tracking-[0.16em] tabular-nums',
                completeFieldErrors.code ? 'border-red-400' : 'border-[#333232]'
              )}
            />
            <p id="trial-code-hint" className="text-xs text-white/65">
              Enter all 8 digits from your email, including any leading zeros.
            </p>
            {completeFieldErrors.code && (
              <p id="trial-code-error" className="text-xs text-red-300">
                {completeFieldErrors.code}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="trial-company"
              className="text-sm font-medium text-white"
            >
              Business name, or your own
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
                clearCompleteFieldError('company');
              }}
              placeholder="Your business, organisation or own name"
              aria-invalid={completeFieldErrors.company ? 'true' : undefined}
              aria-describedby={
                completeFieldErrors.company ? 'trial-company-error' : undefined
              }
              className={clsx(
                fieldClass,
                completeFieldErrors.company
                  ? 'border-red-400'
                  : 'border-[#333232]'
              )}
            />
            {completeFieldErrors.company && (
              <p id="trial-company-error" className="text-xs text-red-300">
                {completeFieldErrors.company}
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
                  clearCompleteFieldError('password');
                }}
                placeholder="At least 12 characters"
                aria-invalid={completeFieldErrors.password ? 'true' : undefined}
                aria-describedby={
                  completeFieldErrors.password
                    ? 'trial-password-hint trial-password-error'
                    : 'trial-password-hint'
                }
                className={clsx(
                  fieldClass,
                  'pr-16',
                  completeFieldErrors.password
                    ? 'border-red-400'
                    : 'border-[#333232]'
                )}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 inline-flex min-h-[44px] min-w-[48px] items-center justify-center rounded-md px-2.5 text-xs font-medium text-white/85 hover:text-white disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#FFE15A]"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <p id="trial-password-hint" className="text-xs text-white/65">
              12 to 64 characters. A few words together work well.
            </p>
            {completeFieldErrors.password && (
              <p id="trial-password-error" className="text-xs text-red-300">
                {completeFieldErrors.password}
              </p>
            )}
          </div>

          <div
            className="flex flex-col gap-0.5 text-xs leading-[1.55] text-white/75"
            data-testid="trial-consent"
          >
            <p>
              {takesCard
                ? 'Next, you’ll add a card to start your 7-day free trial. You pay nothing during it. We show the price and the date of your first payment before you add your card. If you cancel before that date, you won’t be charged.'
                : 'When your trial ends, new scheduling and channel connections pause. We’ll still try to publish scheduled posts, including repeats, unless you cancel them. You won’t be charged automatically.'}
            </p>
            <p>By {takesCard ? 'creating your account' : 'starting your free trial'}, you agree to the terms and privacy policy below.</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <a
                href={legalPaths.terms}
                target="_blank"
                rel="noopener noreferrer"
                className={touchLinkClass}
              >
                Terms of service
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <a
                href={legalPaths.privacy}
                target="_blank"
                rel="noopener noreferrer"
                className={touchLinkClass}
              >
                Privacy policy
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
          </div>

          <button
            type="submit"
            disabled={!hydrated || busy || resending}
            aria-busy={busy}
            className={clsx('mt-1', primaryButtonClass)}
            style={{ backgroundColor: brand.colour }}
          >
            {takesCard
              ? busy ? 'Creating your account…' : 'Create my account'
              : busy ? 'Creating your free trial…' : 'Start 14-day free trial'}
          </button>
        </form>

        <div
          data-testid="trial-existing-owner"
          className="flex flex-col gap-1 rounded-[12px] border border-white/15 bg-[#0E0E0E] px-4 py-3 text-sm leading-[1.5] text-white/85"
        >
          <p>
            Already have a {brand.name} account with that address? You won’t
            receive a trial code.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link
              href={signInHref}
              onClick={clearPrivacyStorage}
              className={clsx('font-medium', touchLinkClass)}
            >
              Sign in
            </Link>
            <Link
              href="/auth/forgot"
              onClick={clearPrivacyStorage}
              className={clsx('font-medium', touchLinkClass)}
            >
              Forgot password
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="trial-signup-heading"
      data-testid="trial-signup"
      className="flex w-full min-w-0 flex-col gap-5 text-white"
    >
      <div className="flex flex-col gap-2.5">
        <p className="inline-flex self-start rounded-full bg-[#FFE15A] px-3 py-1 text-xs font-semibold text-[#121212]">
          {takesCard ? '7 days free. Cancel any time.' : '14 days free. No card needed.'}
        </p>
        <h1
          id="trial-signup-heading"
          className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white"
        >
          Start your free trial
        </h1>
        <p className="text-[15px] leading-[1.55] text-white/80">
          {photoPosts ? 'Turn photos of your work into posts, or write your own,' : `Plan your own posts in ${brand.name} Calendar`} and schedule them on
          supported accounts you connect.{' '}
          Request an 8-digit code by email to get started.
        </p>
        {plan && (
          <p className="text-[15px] leading-[1.55] text-white" data-testid="trial-plan">
            You chose {plan.name}, paid {plan.interval}ly. You can change this before your trial starts.
          </p>
        )}
        {posts && (
          <p className="text-[15px] leading-[1.55] text-white/80" data-testid="trial-three-posts">
            Your free posts will be waiting in your account. Finish signing up on this page to keep them.
          </p>
        )}
        {takesCard && (
          <p className="text-[15px] leading-[1.55] text-white/80">
            You’ll need a card to start the trial. You pay nothing today.
          </p>
        )}
        {closedInEurope && (
          <p data-testid="trial-closed-in-europe" className="text-[15px] leading-[1.55] text-white/80">
            {brand.name} isn’t available in the EU, Iceland, Liechtenstein or Norway yet.
          </p>
        )}
      </div>

      <form
        method="post"
        noValidate
        onSubmit={handleStartSubmit}
        className="flex w-full flex-col gap-4"
      >
        {submitError && (
          <div
            role="alert"
            ref={errorRef}
            tabIndex={-1}
            data-testid="trial-submit-error"
            className={clsx(
              'flex flex-col gap-1.5 rounded-[10px] border px-4 py-3 text-sm leading-[1.5]',
              isWarningError(submitError.kind)
                ? 'border-amber-400/40 bg-amber-500/10 text-amber-100'
                : 'border-red-400/40 bg-red-500/10 text-red-200'
            )}
          >
            <p>{submitError.message}</p>
            {publicTrials && submitError.kind === 'disabled' && <TrialEarlyAccess />}
            {/* OURS (2026-12-15): 403 can mean no more sends. On closure (404), completion is unavailable too. */}
            {((publicTrials && submitError.kind === 'disabled' && submitError.status === 403) ||
              submitError.kind === 'network' ||
              submitError.kind === 'unexpected' ||
              submitError.kind === 'unavailable' ||
              submitError.kind === 'throttled') && (
              <button
                type="button"
                className={clsx(touchLinkClass, 'self-start')}
                disabled={!hydrated || busy}
                onClick={resumeCode}
              >
                I already have a code
              </button>
            )}
            {(submitError.kind === 'disabled' ||
              submitError.kind === 'unavailable' ||
              submitError.kind === 'unexpected' ||
              submitError.kind === 'validation') && (
              <div>
                <Link
                  href={signInHref}
                  onClick={clearPrivacyStorage}
                  className={clsx('font-medium', touchLinkClass)}
                >
                  Sign in
                </Link>
              </div>
            )}
          </div>
        )}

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
            autoCorrect="off"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => handleEmailChange(event.target.value)}
            placeholder="Email address"
            aria-invalid={startFieldErrors.email ? 'true' : undefined}
            aria-describedby={
              startFieldErrors.email ? 'trial-email-error' : undefined
            }
            className={clsx(
              fieldClass,
              startFieldErrors.email ? 'border-red-400' : 'border-[#333232]'
            )}
          />
          {startFieldErrors.email && (
            <p id="trial-email-error" className="text-xs text-red-300">
              {startFieldErrors.email}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={!hydrated || busy}
          aria-busy={busy}
          className={clsx('mt-1', primaryButtonClass)}
          style={{ backgroundColor: brand.colour }}
        >
          {busy ? 'Sending code…' : 'Send my code'}
        </button>
      </form>

      {/* OURS (2026-12-24): a page reloaded at the code step comes back here */}
      {!submitError && (
        <button
          type="button"
          className={clsx(touchLinkClass, 'self-center text-sm')}
          disabled={!hydrated || busy}
          onClick={resumeCode}
        >
          I already have a code
        </button>
      )}

      <div className="border-t border-white/10 pt-3 text-center text-sm text-white/80">
        <p className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
          <span>Already have an account?</span>
          <Link
            href={signInHref}
            onClick={clearPrivacyStorage}
            className={clsx('font-medium', touchLinkClass)}
          >
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}
