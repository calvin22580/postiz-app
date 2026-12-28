'use client';
// OURS: a post's statistics (with the chart library), fetched when they are opened.
import { ComponentProps } from 'react';
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part } from '@gitroom/frontend/ours/speed/load.later';
import type { StatisticsModal as Real } from '../../components/launches/statistics';

export const StatisticsModal = dynamic<ComponentProps<typeof Real>>(
  () => part(() => import('../../components/launches/statistics'), 'StatisticsModal'),
  { ssr: false, loading: () => <LoadingComponent /> }
);
