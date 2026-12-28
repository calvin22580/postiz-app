// OURS: upstream's error reporting (Sentry), fetched only when a Sentry address
// (NEXT_PUBLIC_SENTRY_DSN) is set. We don't use it, and it was about a third
// of the code on the sign-up page. With an address, errors in the moment before
// it arrives aren't reported.
type Real = typeof import('../../../../../libraries/react-shared-libraries/src/sentry/initialize.sentry.client');

let real: Promise<Real> | undefined;

export const initializeSentryClient = (environment: string, dsn: string) => {
  if (!dsn) return;
  real ??= import('../../../../../libraries/react-shared-libraries/src/sentry/initialize.sentry.client').then((sentry) => {
    sentry.initializeSentryClient(environment, dsn);
    return sentry;
  });
  real.catch(() => {
    real = undefined;
  });
};

// For sentry.feedback.tsx: upstream's button looks for Sentry once, when it is drawn.
export const sentryStarted = async () => {
  await real;
};

export const setSentryUser = (user?: { id: string; email?: string; orgId: string } | null) => {
  void real?.then((sentry) => sentry.setSentryUser(user)).catch(() => undefined);
};

// For app/global-error.tsx: upstream's Sentry.captureException, which does
// nothing when Sentry was never started. (A Webpack build starts upstream's own
// module, so this doesn't report there: see fetchedLater in next/with-ours.mjs.)
export const Sentry = {
  captureException: (error: unknown) => {
    void real
      ?.then(() => import('@sentry/nextjs'))
      .then((sentry) => sentry.captureException(error))
      .catch(() => undefined);
  },
};
