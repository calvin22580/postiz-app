// OURS (2026-12-25): help with cancelling and refunds, served at /help-cancel-refund.html (a top-level .html path, so the
// frontend proxy lets every visitor through). Content: ours/first-week/help.pages.tsx.
import { Help, helpMetadata } from '@gitroom/frontend/ours/first-week/help.pages';

// off or on is a setting of the running app, not of the build
export const dynamic = 'force-dynamic';

export const metadata = helpMetadata('cancel');

export default function Page() {
  return <Help page="cancel" />;
}
