// OURS (2026-12-24): where an approval link opens, without signing in. The
// link's token comes after the "#", so this server never sees it, and the
// page asks for nothing until the person types their code.
export const dynamic = 'force-dynamic';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { approvalLinksOn } from '@gitroom/nestjs-libraries/ours/approval-links/approval.link.config';
import { brand } from '@gitroom/frontend/ours/brand/brand';
import { ApproveByLinkPage } from '@gitroom/frontend/ours/approval-links/approve.by.link.page';

export const metadata: Metadata = {
  title: `${brand.name} Approve posts`,
  description: '',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function Page() {
  if (!approvalLinksOn()) notFound();
  return <ApproveByLinkPage />;
}
