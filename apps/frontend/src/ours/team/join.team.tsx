'use client';
// OURS (2026-12-24): someone opening their team invitation. The link's secret
// comes after the #, so it is only ever sent in the body of these two
// requests. Opening the page changes nothing: they join by pressing the button.
import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { readError } from '@gitroom/frontend/ours/profile/business.profile.hooks';

type Role = 'USER' | 'ADMIN';
type Closed = 'gone' | 'used' | 'expired' | 'paused';
type Invitation =
  | { state: Closed }
  | {
      state: 'open' | 'inactive';
      business: string;
      email: string;
      role: Role;
      hasAccount: boolean;
      signedInAs: string | null;
      signedIn: boolean;
    };
type Answer =
  | { state: Closed | 'inactive' | 'password' | 'again' }
  | { state: 'joined'; signedIn: boolean; signedInAs: string | null };

const FAILED = 'Something went wrong. Please try again in a few minutes.';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const field =
  'block mt-[6px] w-full min-h-[48px] rounded-[10px] border border-white/20 bg-[#0E0E0E] px-[14px] py-[10px] text-[16px] text-white focus-visible:border-[#FFE15A] focus-visible:ring-2 focus-visible:ring-[#FFE15A]';
const button =
  'inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-[20px] py-[12px] text-[16px] font-semibold text-white disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-[#FFE15A]';

const CLOSED: Record<Closed, { title: string; text: string }> = {
  gone: {
    title: 'This invitation isn’t open any more',
    text: 'It was withdrawn or replaced by a newer one, or the person who sent it can’t invite people any more. Use the link in the latest email, or ask for another.',
  },
  used: {
    title: 'This invitation has been used',
    text: 'Someone has already joined with this link. If that was you, sign in to carry on. If it wasn’t, tell the person who invited you.',
  },
  expired: {
    title: 'This invitation has run out',
    text: 'Ask the person who invited you to send it again.',
  },
  paused: {
    title: 'You can’t join just now',
    text: 'This business’s plan doesn’t include team members at the moment. Your link will work if that changes before it runs out.',
  },
};

// undefined until the browser has read the address, null without a link in it
const useToken = () => {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const read = () => {
      const value = window.location.hash.slice(1);
      setToken(TOKEN.test(value) ? value : null);
    };
    read();
    // another invitation opened in the same tab
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  return token;
};

const useInvitation = (token?: string | null) => {
  const fetch = useFetch();
  return useSWR<Invitation>(
    token ? ['ours-join-team', token] : null,
    async () => {
      const res = await fetch('/ours/join-team', { method: 'POST', body: JSON.stringify({ token }) });
      if (!res.ok) throw new Error('load failed');
      return res.json();
    },
    { revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false }
  );
};

const Screen = ({ title, children }: { title: string; children?: ReactNode }) => {
  const heading = useRef<HTMLHeadingElement>(null);
  // read out by a screen reader each time the page changes
  useEffect(() => heading.current?.focus(), [title]);
  return (
    <div className="flex w-full min-w-0 flex-col gap-[16px] text-[15px] leading-[1.6] [overflow-wrap:anywhere]">
      <h1 ref={heading} tabIndex={-1} className="text-[28px] font-semibold leading-[1.2] outline-none">{title}</h1>
      {children}
    </div>
  );
};

const SignIn = ({ children }: { children: ReactNode }) => (
  <Link href="/auth/login" className={button} style={{ backgroundColor: brand.colour }}>{children}</Link>
);

export function JoinTeam() {
  const fetch = useFetch();
  const token = useToken();
  const { data, error, isLoading, mutate } = useInvitation(token);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [answer, setAnswer] = useState<{ token: string; result: Answer }>();

  const join = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (busy || !token) return;
      const password = new FormData(event.currentTarget).get('password') || undefined;
      setBusy(true);
      setProblem('');
      try {
        const res = await fetch('/ours/join-team/accept', {
          method: 'POST', body: JSON.stringify({ token, password }),
        });
        if (!res.ok) {
          setProblem((await readError(res)) || FAILED);
          return;
        }
        const result: Answer = await res.json();
        if (result.state === 'password' || result.state === 'again') {
          // their account was made or removed since this page opened
          await mutate();
          setProblem('Something changed since you opened this page. Check the details and try again.');
          return;
        }
        setAnswer({ token, result });
      } catch {
        setProblem(FAILED);
      } finally {
        setBusy(false);
      }
    },
    [busy, token, fetch, mutate]
  );

  if (token === undefined || (token && isLoading)) return <p role="status">Opening your invitation…</p>;
  if (!token) {
    return (
      <Screen title="This link isn’t complete">
        <p>Open the invitation from your email again. If it still doesn’t work, ask the person who invited you to send another.</p>
      </Screen>
    );
  }
  if (error || !data) {
    return (
      <Screen title="We couldn’t open your invitation">
        <p>{FAILED}</p>
        <button type="button" onClick={() => mutate()} className={button} style={{ backgroundColor: brand.colour }}>Try again</button>
      </Screen>
    );
  }

  const result = answer?.token === token ? answer.result : undefined;
  if (result?.state === 'joined' && 'business' in data) {
    return (
      <Screen title={`You’ve joined ${data.business}`}>
        {result.signedIn ? (
          // a full load, so the app opens on the business they just joined
          <a href="/launches" className={button} style={{ backgroundColor: brand.colour }}>Open {brand.name}</a>
        ) : result.signedInAs ? (
          <p>
            You’re signed in here as {result.signedInAs}. To open {data.business}, sign out, then sign in as {data.email}.
          </p>
        ) : (
          <>
            <p>Sign in as {data.email} to start.</p>
            <SignIn>Sign in</SignIn>
          </>
        )}
      </Screen>
    );
  }

  const state = result && result.state in CLOSED ? (result.state as Closed) : data.state in CLOSED ? (data.state as Closed) : null;
  if (state) {
    return (
      <Screen title={CLOSED[state].title}>
        <p>{CLOSED[state].text}</p>
        {state === 'used' && <SignIn>Sign in</SignIn>}
      </Screen>
    );
  }
  if (!('business' in data)) return null;
  if (data.state === 'inactive' || result?.state === 'inactive') {
    return (
      <Screen title="Confirm your email address first">
        <p>
          There’s already an account for {data.email}, but its address hasn’t been confirmed. Use the activation link we emailed when
          it was made. If you didn’t choose its password yourself, set a new one with “Forgot password”. Then open this invitation again.
        </p>
        <Link href="/auth/activate" className="underline underline-offset-4">Send the activation email again</Link>
      </Screen>
    );
  }

  return (
    <Screen title={`Join ${data.business}`}>
      <p>
        You’ve been invited to help with {data.business} on {brand.name}, as {data.role === 'ADMIN' ? 'an admin' : 'a user'}.{' '}
        {data.role === 'ADMIN'
          ? 'You’ll be able to schedule posts, manage its channels and team, and change its plan.'
          : 'You’ll be able to schedule posts and manage its channels.'}
      </p>
      <p>
        {data.hasAccount
          ? `You’ll join with your account, ${data.email}.`
          : `You’ll join as ${data.email}. Choose a password for your new account.`}
      </p>
      {data.signedInAs && (
        <p>You’re signed in here as {data.signedInAs}. That account won’t join: this invitation is only for {data.email}.</p>
      )}
      <form method="post" onSubmit={join} className="flex flex-col gap-[16px]">
        {!data.hasAccount && (
          <>
            {/* so a password manager saves the right address */}
            <input type="email" name="email" autoComplete="username" value={data.email} readOnly hidden />
            <label>
              New password (12–64 characters)
              <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={64} required className={field} />
            </label>
            <p className="text-[13px]">
              By joining you agree to our <a className="underline" href={legalPaths.terms}>terms of service</a> and{' '}
              <a className="underline" href={legalPaths.privacy}>privacy policy</a>.
            </p>
          </>
        )}
        {problem && <p role="alert">{problem}</p>}
        <button type="submit" disabled={busy} className={button} style={{ backgroundColor: brand.colour }}>
          {busy ? 'Joining…' : `Join ${data.business}`}
        </button>
      </form>
      <p className="text-[13px]">Not expecting this? Close this page and you won’t be added to anything.</p>
    </Screen>
  );
}
