// OURS: available by direct navigation only. The API enforces the privilege.
import { notFound } from 'next/navigation';
import { OwnerInviteAdmin } from '@gitroom/frontend/ours/owner-invite/owner.invite.admin';

export const dynamic = 'force-dynamic';

export default function Page() {
  if (process.env.OURS_OWNER_INVITE !== 'true' || process.env.DISABLE_REGISTRATION !== 'true') {
    notFound();
  }
  return <OwnerInviteAdmin />;
}
