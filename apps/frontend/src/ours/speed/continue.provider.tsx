'use client';
// OURS: choosing a page or account after connecting a channel. Fetched only on
// the way back from the platform, the one time upstream's component draws anything.
import { FC } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { part } from '@gitroom/frontend/ours/speed/load.later';

const Real = dynamic(
  () => part(() => import('../../components/layout/continue.provider'), 'ContinueProvider'),
  { ssr: false }
);

export const ContinueProvider: FC = () => {
  const query = useSearchParams();
  return query.get('added') && query.get('continue') ? <Real /> : null;
};
