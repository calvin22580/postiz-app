// OURS: direct self-service free trial sign-up route (also used by ads).
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { publicTrialsEnabled } from '@gitroom/frontend/ours/sign-in/sign.in.config';
import { TrialRegistration, trialTakesCard } from '@gitroom/frontend/ours/trial/trial.sign.up';

export const dynamic = 'force-dynamic';

export const generateMetadata = (): Metadata => ({
  title: `Start a free trial | ${brand.name}`,
  description: `Start a ${trialTakesCard() ? '7-day free trial' : '14-day free trial'} of ${brand.name}.${trialTakesCard() ? '' : ' No card needed.'}`,
});

export default async function TrialPage(params: { searchParams: Promise<{ from?: string | string[] }> }) {
  if (!publicTrialsEnabled()) {
    notFound();
  }
  return <TrialRegistration from={(await params.searchParams).from} />;
}
