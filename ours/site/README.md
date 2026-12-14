# kanosena.com homepage

The public marketing page at `https://kanosena.com` (and `www.kanosena.com`).
The app itself stays at `https://app.kanosena.com` (`ours/deploy/cloudflare`).

- **What it is:** plain static files in `public/`, served by a Cloudflare
  Worker with static assets (`wrangler.jsonc`, Worker `kanosena-site`). No
  build step, no Worker code, no cookies, no analytics, no third-party
  requests.
- **Design:** the page follows the Story Mode design language in
  `ours/design-language` (colours, type, stickers and the rules on what may
  touch a customer's post). The colour tokens are copied into the page's
  `:root` block as `--k-*`, matching `ours/design-language/tokens.css`.
- **Fonts** are self-hosted Latin subsets in `public/fonts`, all under the SIL
  Open Font Licence (licence text beside each file): Dela Gothic One for
  headings, Instrument Sans for everything else, and Caveat for the short
  handwritten notes.
- **Prices and allowances** on the page are copied from
  `libraries/nestjs-libraries/src/ours/plans/plans.config.ts`. When those
  change, change the pricing section of `public/index.html` too. The page,
  the guides, About and the terms ("8. Fees") all describe the app's 14-day
  free trial (`OURS_TRIAL_DAYS`); change them together if the trial changes,
  and update "8. Fees" when real payments start.
- While public sign-up is closed, lead with the sample week and offer
  **Request early access** by email. Keep the subject fixed, with no visitor
  data or tracking. Switch to trial links only after verifying admission is
  open on the running app. Log in goes to `https://app.kanosena.com/auth/login`,
  and the footer links our About us, Connected accounts and Updates pages, our
  copies of the legal pages (`/privacy/`, `/terms/`, `/data-deletion/`), the
  support address, our LinkedIn Page and the source code.
- **Google section** (`#google`): what Kanosena will do with a Google Business
  Profile, the "no sexual or intimate images" line and the Limited Use
  sentence. Google's brand check (10/12/2026) asked for exactly this on the
  homepage. Keep it true to `gmb.provider.ts` and the privacy policy; when
  Google Business Profile goes live, change "on the way" here too.

## Sample week (`/sample-week/`)

Like the homepage, `public/sample-week/index.html` is hand-written. Keep its
five fictional drafts readable without JavaScript. The shorter alternatives
live in `data-short`. The script keeps choices in memory only. The email link
must never include edits or tracking parameters. All pages use the K logo for link previews.
Weekly drafts and calendar scheduling are separate steps.

Update the hand-written pages’ dates in `lastModified()` in `build-pages.mjs` when
their content changes. Run `pnpm exec vitest run --config ours/vitest.config.mts ours/site/pages`
from the repo root to check the sample, brand and legal pages.

## The app page (`/app/`)

`public/app/` is one plain page about the app itself: what it does, which
accounts it connects, exactly what it does with a Google Business Profile, and
who runs it. Built by `build-pages.mjs` (`appPage()`). Google's OAuth consent
screen names it as the **App home page** (from 10/12/2026): Google's brand
check wants a page that says what the app is for and how it uses Google data,
and a page it had never judged before passed for other developers when the
site's front page kept failing. Keep it true to the privacy policy's "Google
user data" block.

The name "Kanosena" must stay in the main heading of both the homepage and
this page, and in the `application-name` tag: Google compares the consent
screen's app name with the page. While Google's OAuth branding human review
(submitted 10/12/2026) is open, `appPage()` keeps its frozen header and closing
so `public/app/index.html` stays byte-for-byte unchanged.

## Legal pages (privacy, terms, data deletion)

`public/privacy/`, `public/terms/` and `public/data-deletion/` are the app's
own legal pages (`apps/frontend/src/ours/legal`), rendered by
`pages/legal.mjs` (Vite's module runner + React) inside the site's header and
footer. The words are written once, in the app; these are copies, so:

- After editing any legal page in the app, run
  `node ours/site/build-pages.mjs` and commit the output. The unit test
  `ours/site/pages/legal.spec.ts` fails while the copies are out of date.
- Then deploy both: the app ("Deploy to Cloudflare (ours)") and this site,
  so the two addresses say the same thing.
- Why two addresses: Google's brand verification wants the homepage and its
  privacy policy on the same static site, away from any sign-in screen. The
  Google consent screen names `https://kanosena.com/privacy/` and
  `https://kanosena.com/terms/`. Meta, LinkedIn and the other platforms still
  have the app's `https://app.kanosena.com/*.html` addresses, which keep
  working.

## Guide pages ("Social media for your trade")

`public/social-media-for/` holds a hub page and one guide per trade
(restaurants and cafés, salons, tradespeople, estate agents, accountants,
dental practices). They are generated, then committed, so deploying still needs
no build step:

- Words live in `pages/trades.mjs`. Edit there, then run
  `node ours/site/build-pages.mjs` from the repo root and commit the output.
- The roofing examples at `/social-media-for/roofers/` use
  `pages/roofers.mjs`. Link this page from the hub, the tradespeople guide
  and the sample week. All five examples should work without JavaScript.
- The build also writes `public/sitemap.xml`. `public/robots.txt` points at it.
- Shared styles for these pages are in `public/site.css` (same tokens as the
  homepage, which keeps its own inline copy).
- Rules for the content: example posts are always for made-up businesses and
  say so; nothing is claimed about Kanosena customers or results; every rule
  that comes from a law or a regulator links to its source (unlinked rules are
  general good practice); the "checked on" date (`CHECKED` in trades.mjs) is
  updated when the facts are re-checked. Record significant changes for
  individual pages in `lastModified()` in `build-pages.mjs`.
- Trades were picked from UK keyword data (OpenSEO / DataForSEO, 27/11/2026).
  Town pages were left out on purpose: the town searches are for agencies, and
  a page per town with no local content would count as a doorway page.

## Company pages (About us, Connected accounts, Updates)

`public/about/`, `public/connected-accounts/` and `public/updates/` are built
by the same `build-pages.mjs` from `pages/company.mjs`, with the same header
and footer as the guides.

- **About us** shows the company facts (they must match Companies House and
  `apps/frontend/src/ours/legal/legal.defaults.json`). `COMPANY.founder` names
  Calvin Holloway (agreed 10/12/2026); leave it empty for anyone who hasn't
  agreed to be shown.
- **Connected accounts** says, for each platform, what we see and what we do
  with it. It must match the privacy policy
  (`apps/frontend/src/ours/legal/privacy.policy.tsx`) and the review packs in
  `ours/docs/platform-review/`. Google's verification asks the homepage to
  explain why we ask for Google data, which is why the page carries the
  Limited Use sentence. Move a platform from `next` to `now` only once
  customers can connect it on the live app, and change the homepage's
  "Accounts you can connect" and "On the way" lists in the same commit.
- **Updates** is a short dated log of real changes (newest first). Add an
  entry when something changes that a customer would care about: a new
  platform, a new feature switched on, a price change. Never backdate, never
  announce something before it is live.

## Trust and search files

- The 512px K logo is the share image and the logo for search engines.
  The Apple touch icon is for phone home screens. Keep the old 1200×630
  image out of page metadata because it promises automatic posting.
- `.well-known/security.txt` tells people how to report a security problem
  (RFC 9116). **Renew `Expires` before 09/12/2027.**
- `a0940c10b256476da72cb234a1832db6.txt` is the IndexNow key (public by
  design). It lets us tell Bing and other IndexNow search engines when pages
  change, through the OpenSEO project "Kanosena" (`submit_indexnow_urls`).
  Google doesn't use IndexNow; it reads the sitemap in Search Console.
- `_headers` adds HSTS (one year, kanosena.com only, no subdomains) on top of
  Cloudflare's "Always Use HTTPS".

## Look at it locally

```sh
cd ours/site/public && python3 -m http.server 8787
```

Then open http://localhost:8787.

## Deploy

Run the **"Deploy homepage (ours)"** workflow on `main` (Actions tab). It uses
the same `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets
as the app deploy and takes under a minute. The token needs Workers Scripts
Edit and Workers Routes Edit on the `kanosena.com` zone (the app deploy
already needs both).

Or from a machine with Wrangler logged in:

```sh
cd ours/site && npx wrangler@4.162.0 deploy
```

The first deploy attaches the `kanosena.com` and `www.kanosena.com` custom
domains, which adds their DNS records. The existing email records (iCloud MX,
SPF, DKIM) are not touched.

Previews: the Worker also answers on its workers.dev address, so a change can
be checked before it is merged.
