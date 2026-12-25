// OURS: kanosena.com's copies of the legal pages (built by build-pages.mjs)
// must say exactly what the app's pages say. If this fails, run
// `node ours/site/build-pages.mjs` and commit the output.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LegalFacts, legalFacts } from '@gitroom/frontend/ours/legal/legal';
import { PrivacyPolicy } from '@gitroom/frontend/ours/legal/privacy.policy';
import { TermsOfService } from '@gitroom/frontend/ours/legal/terms.of.service';
import { DataDeletion } from '@gitroom/frontend/ours/legal/data.deletion';
// plain .mjs build helper (ours/site has no TypeScript build)
import { pageBody } from './legal.mjs';
import { site } from './site';

const PUBLIC = join(__dirname, '..', 'public');
const committed = (dir: string) => readFileSync(join(PUBLIC, dir, 'index.html'), 'utf8');
const body = (page: FC<{ facts: LegalFacts }>) =>
  pageBody(renderToStaticMarkup(createElement(page, { facts: legalFacts({}) })));

describe('kanosena.com legal pages', () => {
  it.each([
    ['privacy', PrivacyPolicy],
    ['terms', TermsOfService],
    ['data-deletion', DataDeletion],
  ] as const)('%s matches the app page', (dir, page) => {
    expect(committed(dir)).toContain(body(page));
  });

  it('link to each other on kanosena.com, not to the app', () => {
    const privacy = committed('privacy');
    expect(privacy).toContain('href="/data-deletion/"');
    expect(privacy).toContain('href="/terms/"');
    expect(privacy).not.toMatch(/href="\/[a-z-]+\.html"/);
    expect(privacy).toContain('Last updated ' + legalFacts({}).lastUpdated);
  });

  it('the homepage links these copies and says how Google data is used', () => {
    const home = readFileSync(join(PUBLIC, 'index.html'), 'utf8');
    expect(home).toContain('<a href="/privacy/">Privacy policy</a>');
    expect(home).toContain('<a href="/terms/">Terms of service</a>');
    expect(home).toContain('id="google"');
    expect(home).toContain('Google API Services User Data Policy');
    expect(home).toContain('sexual or intimate images');
    // Google's brand check compares the consent screen's app name with the
    // homepage: the name leads the page beside the logo, the title and the name tag
    expect(home).toMatch(/<a class="brand" href="\/" aria-label="Kanosena home">.*<span>Kanosena<\/span><\/a>/);
    expect(home).toContain('<title>Kanosena | ');
    expect(home).toContain('<meta name="application-name" content="Kanosena">');
  });

  it('the app page says what Kanosena does and how it uses Google data', () => {
    const app = committed('app');
    expect(app).toContain('<h1><span class="hl">Kanosena</span></h1>');
    expect(app).toContain('Kanosena and your Google Business Profile');
    expect(app).toContain('Google API Services User Data Policy');
    expect(app).toContain('href="/privacy/#google-user-data"');
    expect(app).toContain('href="/privacy/">Privacy policy</a>');
  });

  it('keeps login and the early access request available on legal pages', () => {
    for (const dir of ['privacy', 'terms', 'data-deletion'] as const) {
      const page = committed(dir);
      expect(page).toContain('<a href="https://app.kanosena.com/auth/login">Log in</a>');
      expect(page).toContain(
        '<a class="btn btn-butter btn-sm" href="mailto:support@kanosena.com?subject=Early%20access%20to%20Kanosena"><span class="hide-xs">Request early access</span><span class="show-xs">Early access</span></a>',
      );
      expect(page).not.toContain('/auth/trial');
    }
  });

  // every business starts on the app's 14-day trial, so no page may promise
  // early access is free with no end date
  it('every page describes the same 14-day free trial', () => {
    const open = site('open');
    for (const dir of ['', 'about', 'terms', 'social-media-for/tradespeople']) {
      const html = readFileSync(join(open, dir, 'index.html'), 'utf8');
      expect(html).toMatch(/14-day free trial|free trial of 14 days/);
      for (const page of [html, committed(dir)]) {
        expect(page).not.toMatch(/free for our first businesses|free during early access|while we test/i);
      }
    }
    // before sign-up opens, the homepage says what an invitation comes with
    expect(readFileSync(join(site('invitation'), 'index.html'), 'utf8')).toContain('An invitation comes with a 14-day trial');
  });

  // OURS (2026-12-24): the paid plan's terms are published (go-live.md, D1)
  it('terms section 8 says when the card is charged, how to cancel and what is refunded', () => {
    const terms = committed('terms').match(/<main[^>]*>[\s\S]*?<\/main>/)?.[0] ?? '';
    const fees = terms.match(/<section id="fees">[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(fees).toContain('14-day free trial');
    expect(fees).toContain('You add a payment card to start it and pay nothing during it');
    expect(fees).toMatch(/we charge your card automatically, then every month( \(or every year, if you chose to pay by the year\))?, unless you cancel before the trial ends/);
    expect(fees).toContain('You can cancel at any time on the Plan page');
    expect(fees).toContain('Full refund in the first 14 days');
    expect(fees).toContain('Any posts you have already scheduled still go out unless you cancel them');
    // the price is on the Plan page, in the customer's own currency
    expect(fees).not.toMatch(/£\d+/);
    expect(terms).not.toMatch(
      /do not need a payment card|not currently available|provisional|takes no real money|not taking payments yet|early access|test payment/i,
    );
  });
});
