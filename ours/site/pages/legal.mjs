// OURS: renders the app's legal pages (privacy policy, terms of service, data
// deletion) for kanosena.com, from the same React components the app serves at
// app.kanosena.com/*.html (apps/frontend/src/ours/legal). One source of words,
// two addresses: Google's brand check wants the homepage and its privacy policy
// on the same static site, with nothing near a sign-in screen.
//
// Uses Vite's module runner (vite is already a root dependency, and our unit
// tests compile the same files the same way: ours/vitest.config.mts), so the
// build needs no extra tools. Called by build-pages.mjs.
import { runnerImport } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const LEGAL = '/apps/frontend/src/ours/legal';

const config = {
  configFile: false,
  envDir: false,
  root: ROOT,
  logLevel: 'error',
  // the frontend's tsconfig preserves JSX for Next.js; compile it here
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: [{ find: /^@gitroom\/frontend\/(.*)$/, replacement: `${ROOT}/apps/frontend/src/$1` }],
  },
};

const load = async (file) => (await runnerImport(`${LEGAL}/${file}`, config)).module;

// Links between the legal pages point at their kanosena.com copies.
const PATHS = {
  '/privacy.html': '/privacy/',
  '/terms.html': '/terms/',
  '/data-deletion.html': '/data-deletion/',
  '/about.html': '/about/',
};

// The app styles these pages with Tailwind classes, which kanosena.com doesn't
// have. Keep the few boxes that matter as our own classes, drop the rest.
function tidy(html) {
  return html
    .replace(/ class="overflow-x-auto[^"]*"/g, ' class="table-wrap" tabindex="0"')
    .replace(/ class="rounded-\[10px\] border[^"]*"/g, ' class="note"')
    .replace(/ class="font-\[600\]"/g, ' class="sub"')
    .replace(/ class="[^"]*"/g, (m) => (/"(table-wrap|note|sub)"/.test(m) ? m : ''))
    .replace(/ aria-current="page"/g, '')
    .replace(/href="(\/[a-z-]+\.html)"/g, (m, p) => (PATHS[p] ? `href="${PATHS[p]}"` : m));
}

// The page's own words: the <article> body without its heading block (the
// kanosena.com page prints the title and dates in its own header). Exported
// for the test that keeps the committed pages in step with the app's.
export function pageBody(html) {
  const article = html.match(/<article[^>]*>([\s\S]*)<\/article>/);
  if (!article) throw new Error('legal page has no <article>');
  const inner = article[1].replace(/^<div[^>]*><h1[\s\S]*?<\/h1>[\s\S]*?<\/div>/, '');
  if (inner === article[1]) throw new Error('legal page heading block not found');
  return tidy(inner);
}

export async function renderLegalPages() {
  const [{ legalFacts, missingFacts }, { PrivacyPolicy }, { TermsOfService }, { DataDeletion }] =
    await Promise.all([
      load('legal.ts'),
      load('privacy.policy.tsx'),
      load('terms.of.service.tsx'),
      load('data.deletion.tsx'),
    ]);
  // The live app sets no NEXT_PUBLIC_LEGAL_* values, so the defaults are what
  // app.kanosena.com shows. Ignore this machine's environment.
  const facts = legalFacts({});
  const missing = missingFacts(facts);
  if (missing.length || !facts.inForce) {
    throw new Error(`legal facts not ready for publishing: ${missing.join(', ') || 'inForce is false'}`);
  }
  const render = (page) => pageBody(renderToStaticMarkup(createElement(page, { facts })));
  return {
    facts,
    privacy: render(PrivacyPolicy),
    terms: render(TermsOfService),
    dataDeletion: render(DataDeletion),
  };
}
