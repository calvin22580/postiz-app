'use client';
// OURS: the "Continue With" part of upstream's sign-in and sign-up forms
// (components/auth/login.tsx and register.tsx). Our hosted app can leave
// Google out (ours/sign-in/sign.in.config.ts), and then the heading and the
// "or" divider must not stay behind with nothing between them.
import { FC, ReactNode } from 'react';
import Link from 'next/link';
import { useAuthReturnLink } from './auth.return';
import { useVariables } from '@gitroom/react/helpers/variable.context';

// Mirrors the choices login.tsx and register.tsx make: upstream's legacy
// Gitroom mode (IS_GENERAL unset) always has GitHub, a generic OAuth install
// always has its own button, and otherwise Google is drawn beside whichever
// of Apple, Farcaster and the wallet are set up.
export const useSocialSignIn = () => {
  const {
    isGeneral,
    genericOauth,
    googleLoginHidden,
    appleClientId,
    neynarClientId,
    billingEnabled,
  } = useVariables();
  const google = !googleLoginHidden;
  return {
    google,
    any:
      !isGeneral ||
      !!genericOauth ||
      google ||
      !!appleClientId ||
      !!neynarClientId ||
      !!billingEnabled,
  };
};

export const OursIfGoogleSignIn: FC<{ children: ReactNode }> = ({
  children,
}) => (useSocialSignIn().google ? <>{children}</> : null);

// `gap` keeps the space the heading left between the title and the form.
export const OursIfSocialSignIn: FC<{ children: ReactNode; gap?: boolean }> = ({
  children,
  gap,
}) => {
  const { any } = useSocialSignIn();
  if (any) {
    return <>{children}</>;
  }
  return gap ? <div className="h-[32px]" /> : null;
};

// OURS (2026-12-14): a client-side route change keeps the consent page as
// document.referrer, even on a trial reload. Start a clean document instead.
export const OursSignUpLink: FC<{ children: ReactNode; className: string }> = (props) => {
  const { publicTrials } = useVariables();
  const href = useAuthReturnLink('/auth');
  return publicTrials && href !== '/auth'
    ? <a href={href} rel="noreferrer" {...props} />
    : <Link href="/auth" {...props} />;
};

// While public trials are on, the link under the sign-in form offers the free
// trial (never "Ask for early access"). When public trials are off and sign-up
// is closed, it still leads to the early access page (OursRegistrationClosed).
export const OursSignUpLabel: FC<{ children: ReactNode }> = ({ children }) => {
  const { publicTrials, registrationClosed } = useVariables();
  if (publicTrials) {
    return <>Start a free trial</>;
  }
  return registrationClosed ? <>Ask for early access</> : <>{children}</>;
};
