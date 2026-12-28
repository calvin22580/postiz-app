'use client';
// OURS: the staff tools bar, fetched only for staff.
import dynamic from 'next/dynamic';
import { part } from '@gitroom/frontend/ours/speed/load.later';

export const Impersonate = dynamic(
  () => part(() => import('../../components/layout/impersonate'), 'Impersonate'),
  { ssr: false }
);
