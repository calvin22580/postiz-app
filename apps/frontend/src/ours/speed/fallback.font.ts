// OURS: upstream's font. In the app it is only the fallback for letters ours
// doesn't have (ours/brand/brand.style.tsx). Upstream asks every page to fetch both files
// (125 KB) before anything else. Here a browser fetches one only if it needs it.
import localFont from 'next/font/local';

export const jakartaSans = localFont({
  src: [
    { path: '../../fonts/plus-jakarta-sans/PlusJakartaSans.woff2', weight: '500 700', style: 'normal' },
    { path: '../../fonts/plus-jakarta-sans/PlusJakartaSans-Italic.woff2', weight: '500 700', style: 'italic' },
  ],
  preload: false,
});
