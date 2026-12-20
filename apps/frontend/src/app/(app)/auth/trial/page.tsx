// OURS: direct self-service free trial sign-up route (also used by ads).
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { publicTrialsEnabled } from '@gitroom/frontend/ours/sign-in/sign.in.config';
import { TrialRegistration } from '@gitroom/frontend/ours/trial/trial.registration';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Start a free trial | ${brand.name}`,
  description: `Start a 14-day free trial of ${brand.name}. No card needed.`,
};

export default async function TrialPage() {
  if (!publicTrialsEnabled()) {
    notFound();
  }
  return <TrialRegistration />;
}
