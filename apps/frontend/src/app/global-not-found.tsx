// OURS (2026-12-27): an address with no page showed Next's bare "404" with no
// way back. The app has several root layouts, so this file brings its own
// <html> (experimental.globalNotFound in ours/next/with-ours.mjs).
import './global.scss';
import { Metadata } from 'next';
import { cookies } from 'next/headers';
import clsx from 'clsx';
import { jakartaSans } from '@gitroom/frontend/fonts/plus-jakarta-sans/plus.jakarta.sans.font';
import { bodyMode, brand, MODE_COOKIE } from '@gitroom/frontend/ours/brand/brand';
import { BrandStyle } from '@gitroom/frontend/ours/brand/brand.style';
import { localeSettings } from '@gitroom/frontend/ours/locale/locale';

export const metadata: Metadata = {
  title: `Page not found | ${brand.name}`,
};

export default async function GlobalNotFound() {
  return (
    <html lang={localeSettings.locale || 'en'}>
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <BrandStyle />
      </head>
      <body className={clsx(jakartaSans.className, bodyMode((await cookies()).get(MODE_COOKIE)?.value))}>
        <main className="flex min-h-screen items-center justify-center bg-newBgColor p-[16px] text-newTextColor">
          <div className="flex w-full max-w-[460px] flex-col items-start gap-[16px] rounded-[16px] bg-newBgColorInner p-[32px] text-[15px] leading-[1.6] mobile:p-[24px]">
            <h1 className="k-display text-[26px] leading-[1.2]">We can’t find that page</h1>
            <p>The link may be old, or part of the address may be missing.</p>
            <a
              href="/"
              className="flex h-[44px] items-center rounded-[8px] bg-btnPrimary px-[24px] font-[600] text-white"
            >
              Go to {brand.name}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
