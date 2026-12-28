'use client';
// OURS (2026-12-27): upstream's plan screen for an account with no plan, fetched
// only for those accounts. It also fetches js.stripe.com as soon as it loads.
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part } from '@gitroom/frontend/ours/speed/load.later';

export const FirstBillingComponent = dynamic(
  () => part(() => import('@gitroom/frontend/components/billing/first.billing.component'), 'FirstBillingComponent'),
  { ssr: false, loading: () => <LoadingComponent /> }
);
