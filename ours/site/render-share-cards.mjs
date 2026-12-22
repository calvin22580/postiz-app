// OURS (2026-12-15): optional offline artwork export. Never run by the site build.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cards } from './share-cards.mjs';

const { chromium } = createRequire(new URL('../e2e/package.json', import.meta.url))('@playwright/test');
const assets = join(import.meta.dirname, 'public');
const data = (file, type = 'image/svg+xml') =>
  `data:${type};base64,${readFileSync(join(assets, file)).toString('base64')}`;

const post = (image, colour) => `<div class="post">
  <div style="background:${colour}">${image}</div><i></i><i></i>
</div>`;
const tile = `<svg viewBox="0 0 200 170" fill="#fff" stroke="#292034" stroke-width="3" stroke-linejoin="round">
  <circle cx="145" cy="48" r="28" fill="#ffe15a"/>
  <path d="M-6 67q5-17 18-14c3-20 32-24 39-5q18-3 20 19Z"/>
  <path d="M18 112h166v62H18" fill="#ffebcc"/>
  <path d="M64 126h74v52H64zM71 133h60v45H71z" fill="#fff"/>
  <path d="M71 133h60v45H71z" fill="#b5e9f9"/><path d="M101 133v42m-30-21h60"/>
  <path d="M61 82V36h33v46M56 26h43v13H56z" fill="#e58361"/>
  <path d="M0 104h200v11H0z"/>
  <g fill="#ed8968">${[2,1,0].map(row => Array.from({ length: 7 }, (_, col) =>
    `<path d="M${col*31-8} ${58+row*15}h27l2 16q-15 10-31 0z"/>`).join('')).join('')}</g>
  <rect x="-5" y="52" width="210" height="10" fill="#bb5440"/>
</svg>`;

const chat = `<svg viewBox="0 0 270 260" stroke="#211834" stroke-width="6" stroke-linejoin="round">
  <path fill="#2fd1e0" d="M85 61h130q38 0 38 38v76q0 36-36 36l8 35-53-35H85q-36 0-36-36V97q0-36 36-36Z"/>
  <path fill="white" d="M44 13h123q37 0 37 37v63q0 34-34 34H97l-54 37 8-37q-42 0-42-37V48q0-35 35-35Z"/>
  <g fill="#211834"><circle cx="66" cy="80" r="9"/><circle cx="106" cy="80" r="9"/><circle cx="146" cy="80" r="9"/></g>
</svg>`;
const draft = `<svg viewBox="0 0 270 260" stroke="#211834" stroke-width="6" stroke-linejoin="round" stroke-linecap="round">
  <path fill="white" d="M17 30q0-15 15-15h120l55 55v154q0 15-15 15H32q-15 0-15-15Z"/>
  <path fill="#c6b6ff" d="M152 15v40q0 15 15 15h40Z"/>
  <path d="M50 64h65M50 100h119M50 136h67M50 200h45" stroke-width="10"/>
  <g transform="rotate(36 187 148)">
    <path fill="#ffe15a" d="M164 58h46v139l-23 42-23-42Z"/>
    <path fill="#ffcfbf" d="M164 197h46l-23 42Z"/>
    <path fill="#211834" d="M178 224h18l-9 15Z"/>
    <path fill="#ff5c8a" d="M164 65V44q0-12 12-12h22q12 0 12 12v21Z"/>
    <path fill="white" d="M164 62h46v17h-46Z"/>
    <path d="M187 80v115"/>
  </g>
</svg>`;
const art = {
  assistants: [chat, draft],
  roofers: [post(`<img src="${data('sample-week/porch.svg')}">`, '#b5e9f9'), post(tile, '#b5e9f9')],
};

// The homepage's card looks like the homepage: its photos, and "week" crossed out.
const home = ([first, second, caption]) => `<!doctype html><meta charset="utf-8"><style>
    @font-face {font-family:Dela; src:url(${data('fonts/DelaGothicOne-Regular-latin.woff2', 'font/woff2')})}
    @font-face {font-family:Caveat; font-weight:700; src:url(${data('fonts/Caveat-Bold-latin.woff2', 'font/woff2')})}
    @font-face {font-family:Instrument; font-weight:400 700; src:url(${data('fonts/InstrumentSans-Variable-latin.woff2', 'font/woff2')})}
    body {margin:0; height:630px; overflow:hidden; text-align:center; background:white; color:#121212; font:400 70px/1.16 Dela; letter-spacing:-1.4px}
    header {margin-top:44px; display:flex; gap:12px; align-items:center; justify-content:center; font-size:30px; letter-spacing:0}
    header img {width:48px}
    main {margin-top:34px}
    span {position:relative; display:inline-block; color:#8e899c}
    span svg {position:absolute; left:-4%; top:44%; width:108%}
    b {position:absolute; left:50%; top:-50px; transform:translateX(-50%) rotate(-5deg); color:#6b3bff; font:700 86px/1 Caveat}
    footer {margin-top:16px; font:500 30px/1.3 Instrument; letter-spacing:-.3px; color:#5f5b70}
    aside {display:flex; gap:26px; justify-content:center; margin-top:30px}
    aside img {width:330px; height:270px; object-fit:cover; border-radius:22px}
  </style><body>
    <header><img src="${data('favicon.svg')}">Kanosena</header>
    <main>${first.replace('month', `<span>week<b>month</b><svg viewBox="0 0 200 20"><path fill="#6b3bff" d="M0 13Q100 7 200 0v5Q100 13 0 19z"/></svg></span>`)}<br>${second}</main>
    <footer>${caption}</footer>
    <aside>${['buns', 'chambers', 'mugs'].map(photo => `<img src="${data(`photos/${photo}.webp`, 'image/webp')}">`).join('')}</aside>`;

function layout(name, [first, second, caption]) {
  return `<!doctype html><meta charset="utf-8"><style>
    @font-face {font-family:Dela; src:url(${data('fonts/DelaGothicOne-Regular-latin.woff2', 'font/woff2')})}
    @font-face {font-family:Instrument; font-weight:400 700; src:url(${data('fonts/InstrumentSans-Variable-latin.woff2', 'font/woff2')})}
    body {--ink:#251937; --accent:#ffe15a; margin:0; text-align:center; color:white;
      background:#6b3bff; font:400 38px/1 Dela}
    .assistants {background:var(--ink)}
    .roofers {background:#ffe15a; color:var(--ink); --accent:#4f23d9}
    header {margin-top:66px; display:flex; gap:14px; align-items:center; justify-content:center}
    header img {width:64px; transform:rotate(-7deg)}
    main {margin:55px auto 0; font-size:83px; letter-spacing:-1px; word-spacing:7px; line-height:1.24}
    span {color:var(--accent); position:relative}
    span svg {position:absolute; width:92%; left:4%; bottom:-18px}
    footer {margin:66px auto 0; font:600 38px/1.17 Instrument; width:560px; text-wrap:balance}
    aside {position:absolute; width:216px; left:43px; top:185px; transform:rotate(-9deg)}
    aside + aside {left:auto; right:43px; top:206px; transform:rotate(9deg)}
    .assistants aside {width:235px; top:204px}
    .post {background:white; padding:13px; border:6px solid var(--ink); border-radius:28px; box-shadow:7px 9px var(--ink)}
    .post div {height:148px; border-radius:13px; overflow:hidden}
    .post img, .post svg {width:100%; height:100%; object-fit:contain}
    .roofers .post img {object-fit:cover}
    i {display:block; height:11px; background:var(--ink); border-radius:10px; width:90%; margin-top:18px}
    i + i {width:60%; margin:12px 0 6px; background:#a99ac8}
    .accents {position:absolute; inset:0; z-index:-1}
  </style><body class="${name}">
    <header><img src="${data('favicon.svg')}">Kanosena</header>
    <main>${first}<br><span>${second}<svg viewBox="0 0 500 28">
      <path fill="currentColor" d="M1 22Q179-7 491 6Q503 8 494 14Q228 8 9 28Q-2 28 1 22"/>
    </svg></span></main>
    <footer>${caption}</footer>
    <aside>${art[name][0]}</aside><aside>${art[name][1]}</aside>
    <svg class="accents" viewBox="0 0 1200 630">
      <path fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"
        d="M132 132l-9-44m38 44 21-64m6 74 35-28M997 506l-32 30m59-21-12 52m43-56 10 30"/>
      <path fill="var(--accent)" d="M963 54q3 48 47 50-42 5-47 50-5-45-47-50 42-4 47-50M227 472q5 49 47 51-43 5-47 51-4-46-47-51 43-5 47-51"/>
      <path fill="currentColor" d="M1023 111q2 25 26 27-24 2-26 27-2-25-26-27 24-2 26-27M161 463q2 25 26 27-24 2-26 27-2-25-26-27 24-2 26-27"/>
    </svg>`;
}

const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, offline: true });
  for (const [name, copy] of Object.entries(cards)) {
    await page.setContent(name === 'home' ? home(copy) : layout(name, copy));
    await page.evaluate(async () => {
      await Promise.all(Array.from(document.images, img => img.decode()));
      await document.fonts.ready;
      if ([...document.fonts].some(font => font.status !== 'loaded')) throw Error('Missing font');
    });
    await page.screenshot({ path: join(assets, `share-${name}.png`) });
  }
} finally {
  await browser.close();
}
