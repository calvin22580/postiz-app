// OURS (2026-12-24): help with connecting Bluesky or WordPress, served at /help-bluesky-wordpress.html (a top-level .html path, so the
// frontend proxy lets every visitor through). Content: ours/first-week/help.pages.tsx.
import { Help, helpMetadata } from '@gitroom/frontend/ours/first-week/help.pages';

// off or on is a setting of the running app, not of the build
export const dynamic = 'force-dynamic';

export const metadata = helpMetadata('forms');

export default function Page() {
  return <Help page="forms" />;
}
