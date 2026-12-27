'use client';
// OURS: upstream's Sentry feedback button, fetched only when Sentry is set up.
import { FC } from 'react';
import dynamic from 'next/dynamic';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { part } from '@gitroom/frontend/ours/speed/load.later';

const Real = dynamic(
  () => part(() => import('../../components/new-layout/sentry.feedback.component'), 'AttachToFeedbackIcon', () => null),
  { ssr: false }
);

export const AttachToFeedbackIcon: FC = () => (useVariables().sentryDsn ? <Real /> : null);
