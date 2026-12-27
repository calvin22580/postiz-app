// OURS: upstream's error reporting (Sentry), fetched only when a Sentry address
// (NEXT_PUBLIC_SENTRY_DSN) is set. We don't use it, and it was about a third
// of the code on the sign-up page.
type Real = typeof import('../../../../../libraries/react-shared-libraries/src/sentry/initialize.sentry.client');

let real: Promise<Real> | undefined;

export const initializeSentryClient = (environment: string, dsn: string) => {
  if (!dsn) return;
  real ??= import('../../../../../libraries/react-shared-libraries/src/sentry/initialize.sentry.client');
  void real.then((sentry) => sentry.initializeSentryClient(environment, dsn)).catch(() => {
    real = undefined;
  });
};

export const setSentryUser = (user?: { id: string; email?: string; orgId: string } | null) => {
  void real?.then((sentry) => sentry.setSentryUser(user)).catch(() => undefined);
};

// For app/global-error.tsx: upstream's Sentry.captureException, which does
// nothing when Sentry was never started.
export const Sentry = {
  captureException: (error: unknown) => {
    void real
      ?.then(() => import('@sentry/nextjs'))
      .then((sentry) => sentry.captureException(error))
      .catch(() => undefined);
  },
};
