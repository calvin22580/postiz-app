// OURS: honest unavailable screen shown for /auth/trial when public trials are off (HTTP 404).
import Link from 'next/link';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { TrialEarlyAccess } from './trial.early.access';

export function TrialUnavailable() {
  return (
    <section
      aria-labelledby="trial-unavailable-heading"
      data-testid="trial-unavailable"
      className="flex w-full flex-col gap-5 text-white"
    >
      <div className="flex flex-col gap-2.5">
        <h1
          id="trial-unavailable-heading"
          className="k-display text-[28px] sm:text-[32px] leading-[1.18] text-white"
        >
          Free trial sign-up isn’t available right now
        </h1>
        <p className="text-[15px] leading-[1.55] text-white/80">
          Self-service trial sign-up is currently closed. If you already have a{' '}
          {brand.name} account, you can sign in below.
        </p>
      </div>
      {/* OURS (2026-12-14): keep the contact route after closing public intake. */}
      {process.env.OURS_TRIAL_TEST_UNTIL === undefined && <TrialEarlyAccess />}
      <Link
        href="/auth/login"
        className="inline-flex min-h-[52px] w-full items-center justify-center rounded-full px-5 py-3 text-base font-semibold text-white transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:ring-[#FFE15A] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1A1919]"
        style={{ backgroundColor: brand.colour }}
      >
        Sign in
      </Link>
    </section>
  );
}
