'use client';
// OURS: upstream's Sentry feedback button, fetched only when Sentry is set up.
import { FC } from 'react';
import dynamic from 'next/dynamic';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { part } from '@gitroom/frontend/ours/speed/load.later';
import { sentryStarted } from '@gitroom/frontend/ours/speed/sentry.client';

const Real = dynamic(
  () =>
    part(
      () => sentryStarted().then(() => import('../../components/new-layout/sentry.feedback.component')),
      'AttachToFeedbackIcon',
      () => null
    ),
  { ssr: false }
);

export const AttachToFeedbackIcon: FC = () => (useVariables().sentryDsn ? <Real /> : null);
