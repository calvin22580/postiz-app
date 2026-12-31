// OURS (2026-12-27): root layout for businesses' public link pages. Kept apart
// from the app's layout, as our legal pages are, so they load without sign-in,
// app scripts, trackers or cookies. New route group, no upstream files changed.
import '../global.scss';
import { ReactNode } from 'react';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';
import { localeSettings } from '@gitroom/frontend/ours/locale/locale';

export default function LinksLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={localeSettings.locale || 'en'}>
      {/* the shared stylesheet colours the body for the app, so ours are marked important */}
      <body className={`${jakartaSans.className} !bg-[#F6F4EF] text-[#14181C]`}>
        {children}
      </body>
    </html>
  );
}
