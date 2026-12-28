// OURS (2026-12-27): where a signed-in person lands once they are in no
// business: someone removed them from a team, or the team was paused
// (afterSignedOut, ours/editor/signed.out.tsx). They used to land on "Start
// your free trial" with nothing said. The words are the sign-in form's
// (NO_BUSINESS_MESSAGE, ours/team/team.membership.ts).
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { Email, LegalPage } from '@gitroom/frontend/ours/legal/legal.page';

export const metadata: Metadata = {
  title: `You aren’t in a business at the moment | ${brand.name}`,
  robots: { index: false },
};

export default function Page() {
  const facts = legalFacts();
  return (
    <LegalPage title="You aren’t in a business at the moment" current="/no-business.html" facts={facts} plain>
      <div className="flex flex-col gap-[12px]">
        <p>You’ve been signed out, because your account can’t open a business just now.</p>
        <p>
          Ask the person who invited you, or email <Email address={facts.contactEmail} />.
        </p>
        <p>
          If you use {brand.name} with another email address,{' '}
          <a href="/auth/login" className="text-btnPrimary underline underline-offset-2">
            sign in with that one
          </a>
          .
        </p>
      </div>
    </LegalPage>
  );
}
