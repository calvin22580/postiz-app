// OURS (2026-12-22): where the "Stop these reminders" link in our emails goes,
// served at /stop-reminders.html (a top-level .html path, so nobody has to
// sign in). It takes a press: mail scanners open links by themselves.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { LegalPage } from '@gitroom/frontend/ours/legal/legal.page';
import { StopReminders } from '@gitroom/frontend/ours/first-week/stop.reminders';

export const metadata: Metadata = {
  title: `Stop email reminders | ${brand.name}`,
  robots: { index: false },
  // the link holds a personal token: other sites never see it
  referrer: 'no-referrer',
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const { t } = await searchParams;
  return (
    <LegalPage title="Stop email reminders" current="/stop-reminders.html" facts={legalFacts()} plain>
      <StopReminders
        token={typeof t === 'string' ? t : ''}
        backendUrl={process.env.NEXT_PUBLIC_BACKEND_URL!}
        contactEmail={legalFacts().contactEmail}
      />
    </LegalPage>
  );
}
