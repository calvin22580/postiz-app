// OURS (2026-12-24): draws the free picture templates on the image sizes guide.
// Run it by hand when a size or a safe area changes. Never run by the site build.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SIZES_PATH, advert, templates } from './pages/howtos.mjs';

const { chromium } = createRequire(new URL('../e2e/package.json', import.meta.url))('@playwright/test');
const assets = join(import.meta.dirname, 'public');
const font = readFileSync(join(assets, 'fonts/InstrumentSans-Variable-latin.woff2')).toString('base64');

// Each shaded part: left, top, width, height and what happens to it.
const shaded = {
  'story-and-reel-1080x1920.png': [[0, 0, 1080, 250, 'Covered by your name'], [0, 1580, 1080, 340, 'Covered by buttons and captions']],
  [advert.file]: [[0, 0, 1080, advert.top, 'Covered by your name'], [0, 1920 - advert.bottom, 1080, advert.bottom, 'Covered by the advert’s text and button'], [0, advert.top, advert.side, 1920 - advert.top - advert.bottom], [1080 - advert.side, advert.top, advert.side, 1920 - advert.top - advert.bottom]],
  'portrait-post-1080x1350.png': [[0, 0, 34, 1350], [1046, 0, 34, 1350]],
};
const note = {
  'story-and-reel-1080x1920.png': 'Keep words and faces here',
  [advert.file]: 'Keep words and faces here',
  'portrait-post-1080x1350.png': 'The shaded edges are cut off on your profile grid',
};

const page = ({ file, width, height }) => `<!doctype html><meta charset="utf-8"><style>
    @font-face {font-family:Instrument; font-weight:400 700; src:url(data:font/woff2;base64,${font})}
    body {margin:0; width:${width}px; height:${height}px; position:relative; overflow:hidden; font:600 44px/1.25 Instrument; color:#4f23d9; text-align:center; text-shadow:0 0 10px #fff, 0 0 10px #fff, 0 0 10px #fff}
    div {position:absolute; display:flex; align-items:center; justify-content:center; background:rgb(107 59 255/.3)}
    p {position:absolute; inset:0; margin:auto; width:70%; height:fit-content}
    svg {position:absolute; inset:0}
  </style><body>${(shaded[file] ?? []).map(([left, top, w, h, text = '']) => `<div style="left:${left}px;top:${top}px;width:${w}px;height:${h}px">${text}</div>`).join('')}${note[file]
    ? `<p>${note[file]}</p>`
    : `<svg viewBox="0 0 320 320"><path fill="rgb(107 59 255/.3)" fill-rule="evenodd" d="M0 0H320V320H0ZM160 0A160 160 0 1 0 160 320A160 160 0 1 0 160 0Z"/><circle cx="160" cy="160" r="116" fill="none" stroke="#6b3bff" stroke-width="2" stroke-dasharray="6 5"/></svg><p style="font-size:20px">Keep your logo inside the dotted line</p>`}`;

mkdirSync(join(assets, SIZES_PATH), { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM_PATH });
try {
  const tab = await browser.newPage({ offline: true });
  for (const template of [...templates, advert]) {
    await tab.setViewportSize({ width: template.width, height: template.height });
    await tab.setContent(page(template));
    await tab.evaluate(() => document.fonts.ready);
    await tab.screenshot({ path: join(assets, SIZES_PATH, template.file), omitBackground: true });
  }
} finally {
  await browser.close();
}
