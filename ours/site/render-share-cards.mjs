// OURS (2026-12-15): optional offline artwork export. Never run by the site build.
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cards } from './share-cards.mjs';

const { chromium } = createRequire(new URL('../e2e/package.json', import.meta.url))('@playwright/test');
const assets = join(import.meta.dirname, 'public');
const data = (file, type = 'image/svg+xml') =>
  `data:${type};base64,${readFileSync(join(assets, file)).toString('base64')}`;

// Apps that show a square preview cut off both sides, so keep the homepage's words in the middle.
const page = ({ lines: [first, second], caption, photos }) => `<!doctype html><meta charset="utf-8"><style>
    @font-face {font-family:Dela; src:url(${data('fonts/DelaGothicOne-Regular-latin.woff2', 'font/woff2')})}
    @font-face {font-family:Caveat; font-weight:700; src:url(${data('fonts/Caveat-Bold-latin.woff2', 'font/woff2')})}
    @font-face {font-family:Instrument; font-weight:400 700; src:url(${data('fonts/InstrumentSans-Variable-latin.woff2', 'font/woff2')})}
    body {margin:0; height:630px; overflow:hidden; display:flex; flex-direction:column; align-items:center; justify-content:center;
      text-align:center; background:white; color:#121212; font:400 ${photos ? 50 : 84}px/1.2 Dela; letter-spacing:-.02em}
    header {display:flex; gap:12px; align-items:center; font-size:28px; letter-spacing:0}
    header img {width:46px}
    main {margin-top:${photos ? 26 : 44}px; white-space:nowrap}
    em {font-style:normal; color:#6b3bff}
    span {position:relative; display:inline-block; color:#8e899c}
    span svg {position:absolute; left:-4%; top:44%; width:108%}
    span b {position:absolute; left:50%; top:-34px; transform:translateX(-50%) rotate(-5deg); color:#6b3bff; font:700 62px/1 Caveat}
    footer {margin-top:${photos ? 12 : 30}px; font:500 ${photos ? 27 : 34}px/1.3 Instrument; letter-spacing:-.01em; color:#5f5b70}
    aside {display:flex; gap:22px; margin-top:28px}
    aside img {width:350px; height:290px; object-fit:cover; border-radius:22px}
  </style><body>
    <header><img src="${data('favicon.svg')}">Kanosena</header>
    <main>${first.includes('month')
      ? `${first.replace('month', '<span>week<b>month</b><svg viewBox="0 0 200 20"><path fill="#6b3bff" d="M0 13Q100 7 200 0v5Q100 13 0 19z"/></svg></span>')}<br>${second}`
      : `${first}<br><em>${second}</em>`}</main>
    <footer>${caption}</footer>
    ${photos ? `<aside>${photos.map(photo => `<img src="${data(`photos/${photo}.webp`, 'image/webp')}">`).join('')}</aside>` : ''}`;

mkdirSync(join(assets, 'share'), { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM_PATH });
try {
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, offline: true });
  for (const [name, card] of Object.entries(cards)) {
    await tab.setContent(page(card));
    await tab.evaluate(async () => {
      await Promise.all(Array.from(document.images, img => img.decode()));
      await document.fonts.ready;
      const main = document.querySelector('main');
      const wide = main.offsetWidth / 1080;
      if (wide > 1) main.style.fontSize = `${parseFloat(getComputedStyle(main).fontSize) / wide}px`;
    });
    await tab.screenshot({ path: join(assets, 'share', `${name}.jpg`), type: 'jpeg', quality: 84 });
  }
} finally {
  await browser.close();
}
