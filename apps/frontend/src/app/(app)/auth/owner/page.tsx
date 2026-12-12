// OURS: a fixed address to share separately from the code.
import { notFound } from 'next/navigation';
import { OwnerRegistration } from '@gitroom/frontend/ours/owner-invite/owner.registration';

export const dynamic = 'force-dynamic';

export default function Page() {
  if (process.env.OURS_OWNER_INVITE !== 'true' || process.env.DISABLE_REGISTRATION !== 'true') {
    notFound();
  }
  return <OwnerRegistration />;
}
