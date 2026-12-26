// OURS (2026-12-25): help with the free trial and first payment, served at /help-trial-payment.html (a top-level .html path, so the
// frontend proxy lets every visitor through). Content: ours/first-week/help.pages.tsx.
import { Help, helpMetadata } from '@gitroom/frontend/ours/first-week/help.pages';

// off or on is a setting of the running app, not of the build
export const dynamic = 'force-dynamic';

export const metadata = helpMetadata('trial');

export default function Page() {
  return <Help page="trial" />;
}
