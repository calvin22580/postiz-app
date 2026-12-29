'use client';
// OURS: upstream's welcome steps, fetched only for someone who is shown them.
import { ComponentProps } from 'react';
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part } from '@gitroom/frontend/ours/speed/load.later';
import type { OnboardingModal as Real } from '../../components/onboarding/onboarding.modal';

export const OnboardingModal = dynamic<ComponentProps<typeof Real>>(
  () => part(() => import('../../components/onboarding/onboarding.modal'), 'OnboardingModal'),
  { ssr: false, loading: () => <LoadingComponent /> }
);
