// OURS: direct self-service free trial sign-up route (also used by ads).
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { internalFetch } from '@gitroom/helpers/utils/internal.fetch';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { trialPageEnabled } from '@gitroom/frontend/ours/sign-in/sign.in.config';
import { TrialRegistration } from '@gitroom/frontend/ours/trial/trial.registration';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: `Start a free trial | ${brand.name}`,
  description: `Start a 14-day free trial of ${brand.name}. No card needed.`,
};

async function admissionOpen() {
  try {
    const response = await internalFetch('/auth/trial/admission', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    return response.ok && (await response.json()).open === true;
  } catch {
    return false;
  }
}

export default async function TrialPage() {
  // OURS (2026-12-17): only the open one-send form offers direct code entry.
  const singleSend = process.env.OURS_PUBLIC_TRIAL_CAP === '2';
  if (!trialPageEnabled() || (singleSend && !(await admissionOpen()))) {
    notFound();
  }
  return <TrialRegistration allowExistingCode={singleSend} />;
}
