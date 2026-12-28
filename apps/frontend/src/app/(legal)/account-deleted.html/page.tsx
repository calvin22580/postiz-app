// OURS (2026-12-27): where someone lands after deleting their account, served
// at /account-deleted.html (a top-level .html path, so nobody has to sign in).
// They used to land on the sign-in page with nothing said.
import { Metadata } from 'next';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { legalFacts, legalPaths } from '@gitroom/frontend/ours/legal/legal';
import { Email, LegalPage } from '@gitroom/frontend/ours/legal/legal.page';

export const metadata: Metadata = {
  title: `Your account has been deleted | ${brand.name}`,
  robots: { index: false },
};

export default function Page() {
  const facts = legalFacts();
  return (
    <LegalPage title="Your account has been deleted" current="/account-deleted.html" facts={facts} plain>
      <div className="flex flex-col gap-[12px]">
        <p>You’ve been signed out of {brand.name}, and there’s nothing else you need to do.</p>
        <p>
          Posts that were already published stay where they are. If you were part of someone else’s business, its
          channels and posts haven’t changed.
        </p>
        <p>
          <a href={legalPaths.dataDeletion} className="text-btnPrimary underline underline-offset-2">
            Delete your data
          </a>{' '}
          explains what we delete and what we have to keep. If something doesn’t look right, email{' '}
          <Email address={facts.contactEmail} />.
        </p>
      </div>
    </LegalPage>
  );
}
