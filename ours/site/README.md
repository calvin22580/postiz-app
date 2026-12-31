<!-- OURS (2026-12-22): scheduler preview, price and free trial. -->
# kanosena.com homepage

The public marketing site at `https://kanosena.com` (and `www.kanosena.com`).
The app itself stays at `https://app.kanosena.com` (`ours/deploy/cloudflare`).

- **What it is:** plain static files in `public/`, served by a Cloudflare
  Worker with static assets (`wrangler.jsonc`, Worker `kanosena-site`). No
  build step, no Worker code and no third-party requests. No cookies or
  analytics either, until `LIVE_POSTHOG_KEY` or `LIVE_ADVERT_RESULTS` is on in
  `build-pages.mjs`, and then only after a visitor says yes
  (`ours/docs/visitors.md`).
- **Design:** every page opens on near-black, with a big heading in Instrument
  Sans, one part of it in yellow, and a yellow button. A purple panel beside it
  carries the product: the calendar on the homepage, a post on each guide. The
  homepage stays dark all the way down. The other pages turn white below, because
  people read them. Pale purple bands and thin rules separate the rest, and every
  page with a header ends on purple and a black footer, with the support button in
  the corner. The not-found page links to support instead.
  Show the product or a real photo, never
  a cartoon or flat-colour drawing. `public/look.css` holds what every page shares. On top of it come `home.css` (the homepage), `guide.css` (the guides
  by trade and the page that lists them) or `pages.css` (everything else, plus
  `assistants.css` and `sample-week/week.css` where they apply). The colour
  tokens are the `--k-*` names from `ours/design-language/tokens.css`.
- **Frozen pages:** `/app/` and the three legal pages keep the purple look
  Google's reviewers saw, with `site.css` and `marketing.css`. Nothing else uses
  those two files. The build must leave these four pages byte for byte the same
  until the review is over (`REVIEWED` in `build-pages.mjs`).
- **Fonts** are self-hosted Latin subsets in `public/fonts`, all under the SIL
  Open Font Licence (licence text beside each file): Dela Gothic One for
  the logo's name (and headings on the frozen pages), Instrument Sans for
  everything else, and Caveat for the one
  word written by hand in the homepage headline. That page loads a file with
  only the letters of "month"; the full file is for `/app/` and the legal pages.
  Until they load, `look.css` shows a system font scaled to the same width, so
  the page doesn't jump.
- **Two parts.** `public/` holds the second part: sign-up is open, so its pages
  show the price and the trial. Deploy it only while anyone can sign up (step D8
  of `ours/docs/go-live.md`). In the first part every page says accounts are by
  invitation, and the price, the trial and the comparison guides are left
  out. To go back to it, change `LIVE` in `build-pages.mjs` to `invitation`,
  build and commit. To look at it first, copy
  `ours/site/public` to a folder of its own and run
  `node ours/site/build-pages.mjs --sign-up invitation --out <that folder>`. The words of each part sit in `access` in
  `build-pages.mjs`, and between `<!-- open -->` and `<!-- invitation -->`
  comments in `home.html` and `sample-week.html`. The specs build and check both
  (`pages/site.ts`, `pages/access.spec.ts`).
- **The bigger plans (second part, on from 26/12/2026).** `LIVE_PLANS` in `build-pages.mjs`
  is `one` while Standard by the month is all we sell, and `all` while Team,
  Pro, Ultimate and paying by the year are on sale (`ours/docs/autumn-billing.md`,
  "Putting them on sale"). To look first, add `--plans all` to the command above.
  The plans live once, in `TIERS`; the words that differ sit between
  `<!-- one plan -->` and `<!-- all plans -->` comments in `home.html`.
  Each plan card's button carries its plan (`&plan=team_month`), and the app opens
  the plan page on it. `EVERY_PLAN` is the list on every card: only what a new
  customer can use today. `LIVE_TRIAL_POSTS` stays `0` until the trial's
  limit on scheduled posts is live in the app, then it is that number for each channel.
- **Photos into posts (on).** `LIVE_PHOTOS` in `build-pages.mjs` is `on`, so the
  website must never go live before the app has photos into posts and the
  privacy policy says that photos go to Anthropic. The switch covers the homepage
  (`pages/photo-story.mjs`, `public/photo-story.css`) and each line elsewhere that
  says who writes the posts (search for `photos ?`, `PHOTOS ?`, `withPhotos` and
  `<!-- photos -->`). `--photos off --out <folder>` builds the older version of
  every page into a copy of `public`. To go back to it, revert the commit that
  set `LIVE_PHOTOS`, which also changed `lastModified()`, `storyUpdate` and the checks.
  It says every plan and trial has it, and names the channels it can post to
  (`PHOTO_CHANNELS`, from `PLATFORM_LIST` in the app's `caption.plan.ts`, less
  those that need a choice). `/app/` is for platform reviewers and stays as it is.
- **Trying it with your own photos (off).** `LIVE_FREE_TRY` stays `off` until the
  app's `/three-posts` page takes photos on the live site and the words are
  approved. `--free-try on` builds it into a copy of `public`: links
  on the homepage, the trade guides that talk about photos and their index, and
  the first button on `/start/chatgpt-photos/` (`tryFirst`), with the trial under it. It
  shows nothing while `LIVE_PHOTOS` is off. The page takes a set number of people
  a day and a month, so never say it is always open.
  Switching it on also changes tests that check it is off, or that ban "no card"
  on every page (`sample-week.spec.ts`), so change those in the same pull request.
  Sign-ups through it keep the label of the page they started on; the posts they
  bring along (`ours_three_posts`) show who tried it first.
- **Price and trial (second part).** The words assume the trial charges by
  itself. The price, the short trial line and
  the "when your trial ends" notice each live once, in `PRICE`, `TRIAL_SHORT`
  and `TRIAL_EXPIRY` in `build-pages.mjs`. They must match Standard in
  `ours/autumn/catalogue.ts` (a test compares the price, channels and trial
  length), the app's Plan and usage page and section 8 of the terms.
  Every link to sign-up has the price, the automatic charge, the card and how
  to cancel in the same section (a test checks). Other "free trial" links,
  the header's included, go to `#pricing`, which says it all. Keep the `#pricing`
  link for visitors with bookmarks.
  Disabled channels count towards the plan's limit. New accounts can connect only the
  platforms in `trial.channel.service.ts`.
  Remove "a few trial places at a time" from the homepage and
  `pages/adverts.mjs` once places aren't limited.
- **Buttons** go to `https://app.kanosena.com/auth/trial`. The link says which
  page the button is on (`ours/docs/signup-source.md`) and nothing about the
  visitor. If sign-up closes for more than a short while, go back to the
  invitation wording: the page they open only says it's closed. Log in goes to
  `https://app.kanosena.com/auth/login`, and the footer links our About us,
  Connected accounts and Updates pages, our copies of the legal pages
  (`/privacy/`, `/terms/`, `/data-deletion/`), the support address, our LinkedIn
  Page and the source code. The legal pages and `/app/` keep their "Request
  early access" header while Google's branding review is open.
- **On the day it is published:** set the changed pages' dates in
  `lastModified()`, add an entry to `updates` in `pages/company.mjs` with that
  date, saying that anyone can start a trial and what it costs, then build.
- **Google section** (`#google`): what Kanosena will do with a Google Business
  Profile, the "no sexual or intimate images" line and the Limited Use
  sentence. Google's brand check (10/12/2026) asked for exactly this on the
  homepage. Keep it true to `gmb.provider.ts` and the privacy policy; when
  Google Business Profile goes live, change "on the way" here too.

## Editing and building

Edit `pages/home.html` and `pages/sample-week.html`. Run
`node ours/site/build-pages.mjs` from the repository root and commit the
generated output in `public/` with the sources. The builder fills the shared
header, closing section, footer, email links, guide lists and supported account
list.

The homepage opens on one kind of business at a time. `pages/showcase.mjs`
holds each one's headline ending and three short example posts, and
`public/trade.js` moves through them until the visitor picks one, presses
Pause or has asked their device for less motion. The headline, calendar,
open post, previews and guide link all follow. The calendar shows all three
posts, the card beside it the second and the previews the first. A guide
without a button here opens its own month, with no business picked. A wide screen
shows nine businesses, with the rest behind More (`SHORT` in `trade.js` and
the same number in `home.css`). In the headline, the crossed-out
"week" is drawn by `home.css`, so search engines and screen readers get only
"Stay in front of customers all month". The picture beside the business in the
headline is from its first post.

The homepage is dark, while the app, the example posts and the coloured cards
on it stay light: `home.css` sets the two sets of colours at its top. Its
industries section shows nine lines of work as big cards (`SHOWN` in
`build-pages.mjs`, each with one of its example posts), then links every guide.
The trial's length is `TRIAL_DAYS` in `build-pages.mjs`, and a test keeps it the
same as the app's.

A business without a
guide carries its own name, times and ideas there, and links to the list of
guides until one with the same slug is added to `pages/trades.mjs`. Keep the
examples true all year, with no dates or seasons, and keep banks, advisers and
law firms clear of rates, returns, loans and promised results. A guide doesn't
need an entry: add one only for a profession the homepage should show.

The photos in `public/photos/` are free stock photos. `photos.csv` beside them
lists each one's photographer, page and licence: update it when you swap one.

"Write 20 posts. Show up 100 times." is a sum of posts over four weeks, worked
out by `public/reach.js`. Without the bigger plans, its accounts stop at what Standard allows. It counts
posts, never views or sales, and the research under it names whose it is.

The homepage's calendar is built by `pages/calendar.mjs`. Its default
café month remains readable without scripts. `public/demo.js` adds a
local editor with day, time and channel selection. Choosing an empty day opens
it there. Changes to one business are kept while visitors look at another,
and come back when that business is shown again, until Reset month. The offline demo
simulates scheduling without a connection. For a first post in the app,
use Add Channel in Calendar, then Create Post, then Schedule.
On phones, open the Post menu to find that action. A reopened draft uses
Schedule. Each guide links to
`/?example=<key>#try` using its trade slug or channel icon. Only a known
example key selects a different sample. Example text comes from the
existing guides and visitor edits never enter a link or leave the page.
The page itself holds only the homepage's own businesses. The build writes
every other guide's month to `public/examples.json`, which `demo.js` fetches
when a guide links to it.
The five-post review at `/sample-week/` is a separate roofing exercise.

## AI assistant guides

Keep these optional guides in Help. The directory listings link to them, so
a reviewer reads them beside the real permission screen.
Edit `pages/assistants.mjs` for the public connection prompt at
`/ai-assistants/` and the Claude, ChatGPT, Codex CLI, Claude Code and
other MCP guides. Each page includes its full prompt plus a static
`prompt.txt` alongside it. Each page offers a chat-only prompt
and explains permissions before copying connection instructions.
Match the consent screen: no ticks is read-only, saving drafts has its own
tick, and importing and deleting are two optional extras. Leave out platforms
customers can't connect yet. A new connection may leave an
old one working. Each member manages their own entries in
AI assistants → Connected apps for that business.
Keep the owner in charge of sign-in, consent and a separate confirmation
for one exact draft. The CLI prompts can offer one missing scoped setting
with permission. Codex add is manual only as it can start sign-in. Gemini
CLI is untested. VS Code and Cursor desktop registration is blocked by
the current callback rules. Keep their installation steps out. No live
discovery, sign-in or configuration change happens on this site. Keep
availability and client instructions under review before release.

`public/assistants.css` only styles these pages. `public/marketing.js`
copies the chosen prompt or server address on request and selects it
for manual copying if clipboard access fails. The existing signed-in
`/connect-claude` page on the app host is for reviewing saved drafts.

## First post guides

The homepage icons and current account cards lead to
`/channels/<icon>/`. The existing `/connected-accounts/#<icon>` links still
point to the privacy and permissions cards. Each guide has a fictional
example, a short walkthrough and a link
to the same example in the simulated calendar.

Under the homepage's logos, `wall: true` in `pages/company.mjs` names the
platforms still waiting for approval. They show as names, without a logo or a
link, and join the logos once their status opens. Add only platforms we have
applied to or are about to. Before adding a logo, read the platform's own rules.
Checked 26/12/2026: LinkedIn allows its logo only on share and follow buttons for
an app like ours, Twitch doesn't approve its logos in other companies' marketing,
Google allows neither its logo nor its G there (its product icons have rules of
their own), and TikTok wants written permission first. Name those four in words:
before opening one, give it a tile that shows its name, as X has. Checked 27/12/2026:
X's developer policy lets an app like ours show its name and logo only to mark posts
from X as its own, so `platforms/large/x.png` is our own tile with the name in
Instrument Sans, never X's logo.
Telegram's bot developer terms (8.1) keep its logo out of a bot's branding and
advertising, so `platforms/large/telegram.png` is a name tile too.
Facebook's logo is the white f in a blue circle, never the f on a square.
Pinterest's is its red circle, and needs a call to action beside it. Tumblr asks
for the sentence about its API on `/connected-accounts/`.

The names beside the trial buttons and in the comparison guides (“New accounts can’t
connect …”) come from `LOOKED_FOR` in `company.mjs`, and each goes once new customers
can connect it. The accounts new customers *can* connect are still typed by hand in
`compare.mjs`, several files in `pages/buyers/`, `adverts.mjs`, `home.html` and the
dentists' guide in `trades.mjs`, so change those too: search `pages/` for “Telegram”.
`/start/chatgpt/` has its own words.

For newly available channels, set the `icon` in `pages/company.mjs` and
add its logo, 160 pixels square, to `public/platforms/large/`. The small ones in
`public/platforms/` are for the legal pages only. Add the guide in `pages/channels.mjs`. Where
the platform takes a picture, name a `photo` from `public/photos/` and its `alt`,
and set `attached: false` when the picture goes among the words instead. Check the public workspace guard,
provider and current platform requirements before adding a guide. The build
requires an example for every current channel open to new connections.

## Sample week (`/sample-week/`)

Keep the sample week’s five fictional drafts readable without JavaScript.
The shorter alternatives
live in `data-short`. The script keeps choices in memory only. The email link
must never include edits or tracking parameters. See Link previews for card artwork.
Weekly drafts and calendar scheduling are separate steps.

Update the pages’ dates in `lastModified()` in `build-pages.mjs` when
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

The name "Kanosena" must stay in the main heading of both the homepage (where
only screen readers and search engines get it, under the logo) and this page, and in the `application-name` tag: Google compares the consent
screen's app name with the page. While Google's OAuth branding human review
(submitted 10/12/2026) is open, `appPage()` keeps its frozen header and closing
so `public/app/index.html` stays byte-for-byte unchanged. Its original list includes X. The connected accounts page explains how to check availability in a workspace.

## Legal pages (privacy, terms, data deletion)

`public/privacy/`, `public/terms/` and `public/data-deletion/` are the app's
own legal pages (`apps/frontend/src/ours/legal`), rendered by
`pages/legal.mjs` (Vite's module runner + React) inside the site's header and
footer. The words are written once, in the app; these are copies, so:

- After editing any legal page in the app, run
  `node ours/site/build-pages.mjs` and commit the output. The unit test
  `ours/site/pages/legal.spec.ts` fails while the copies are out of date.
- Then deploy both: the app (`pnpm run deploy` in `ours/deploy/cloudflare`) and this site,
  so the two addresses say the same thing.
- Why two addresses: Google's brand verification wants the homepage and its
  privacy policy on the same static site, away from any sign-in screen. The
  Google consent screen names `https://kanosena.com/privacy/` and
  `https://kanosena.com/terms/`. Meta, LinkedIn and the other platforms still
  have the app's `https://app.kanosena.com/*.html` addresses, which keep
  working.

## Guides by trade and profession

`public/social-media-for/` holds one guide per trade or profession and the page
that lists them. They are generated, then committed, so deploying still needs
no build step:

- Words live in `pages/trades.mjs` and `pages/industries.mjs`, and for the
  professions added from 22/12/2026 in `pages/professions.mjs`, which has both
  shapes in one file. Edit there, then run `node ours/site/build-pages.mjs` from
  the repo root and commit the output.
- The layout lives in `pages/guide.mjs`. To add a guide, add its words: the page,
  the list, the search box, the sitemap and its example month all follow. Each
  guide says its `group` in the list, `one` for the question headings ("a law
  firm"), `also`, the other names people type in the search box, and `related`,
  the two guides its reader would look at next.
- Each of a guide's three example posts names a `photo` in `public/photos/` and
  its `alt`, unless the homepage shows that business and gives them there. The
  words and the photo must match. `lead` is the largest text after the heading,
  so start it with the advice.
- `public/guide.js` adds the Copy buttons and the search box. The guides read
  the same without it.
- The roofing examples at `/social-media-for/roofers/` use
  `pages/roofers.mjs`. Link this page from the hub, the tradespeople guide
  and the sample week. All five examples should work without JavaScript.
- The build also writes `public/sitemap.xml`. `public/robots.txt` points at it.
- Rules for the content: example posts are always for made-up businesses and
  say so; nothing is claimed about Kanosena customers or results; every rule
  that comes from a law or a regulator links to its source (unlinked rules are
  general good practice); the "checked on" date (the guide's own
  `checked`, or `CHECKED` in trades.mjs) is updated when the facts are
  re-checked. The dates in the sitemap come from `lastModified()` in
  `build-pages.mjs`: record significant changes to a page there.
- The researched sections are how customers choose, when to start posting in
  2027 and posts to fill in (rules at the top of `pages/industries.mjs`). Replace the 2027 dates each autumn, and update
  `INDUSTRIES_CHECKED` when the sources are read again.
  The build also writes the posts to fill in to
  `apps/frontend/src/ours/first-week/trade.posts.json`, for the app's First week.
- The first six trades were picked from UK keyword data (OpenSEO / DataForSEO,
  27/11/2026). The next six were added on
  22/12/2026 from the industry research, and the professions in
  `pages/professions.mjs` after them.
  Town pages were left out on purpose: the town searches are for agencies, and
  a page per town with no local content would count as a doorway page.

## Free guides for any trade (`/guides/`)

Guides aimed at searches UK owners make before they look for a tool
(picked from OpenSEO data and live Google results, 21/12 and 24/12/2026). Words
live in `pages/basics.mjs` (the first three), `howtos.mjs`, `facebook.mjs`,
`reviews.mjs` and `awareness.mjs` beside it.

- **UK social media calendar** (`/guides/uk-social-media-calendar/`): the same
  list of dates feeds the page, the `.ics` calendar file and the `.csv`
  spreadsheet. The address has no year in it, so keep it and replace the dates
  each autumn. Check every date against the sources linked on the page.
- **UK awareness days** (`/guides/uk-awareness-days/`, words in
  `pages/awareness.mjs`): one list feeds the page and its two files, the same way.
  A date goes in only when its organiser gives it, and its name links to that
  page. Lists on other sites are often wrong. Days with no 2027 date yet are in
  `waiting`: look again in February and June, and move them up. Replace the
  whole list each autumn.
- **How to schedule Facebook and Instagram posts**: Meta's own free tools,
  then where Kanosena fits. Meta changes its menus and limits often, so check
  the steps every few months.
- **Best time to post in the UK**: other companies' published studies, named
  and linked. We have no timing data of our own, so don't imply that we do.

- **When UK customers search for each trade**: our own sums from Google Ads'
  monthly estimates, in `pages/searches.mjs`, which says how they were made.
  Redo them once a year. Print only the rounded sums, never the raw monthly
  figures and never as a download of them: our supplier's terms don't allow
  its data to be passed on. The trade guides quote the same searches, so
  keep the two in step.
- **How to see your scheduled posts**, **How to set up a Facebook Page** and the
  three in `pages/facebook.mjs` (linking Instagram, who has access, changing the
  name or deleting a Page): Meta's menus again, so check the steps every few
  months. `facebook.com/help` doesn't let robots read it, so these rest on named
  guides that say when they checked it.
- **Google review link**, **Replying to Google reviews** and **QR codes**
  (`pages/reviews.mjs`): the steps and rules are from Google's help pages and the
  CMA. Kanosena doesn't read reviews or post to Google, and the pages say so.
  `public/qr-code.js` draws the code and the sign in the browser and sends
  nothing. `public/qrcode-generator.js` is version 2.0.4 of that npm package (MIT
  licence, kept in the file), unchanged, so don't edit it.
- **Instagram and Facebook picture sizes**: the free templates are drawn by
  `render-size-templates.mjs`. Run it by hand when a size changes, the same way
  as the share cards. **Instagram safe zones** uses the same templates, one more
  for adverts and `public/safe-zone.js`, which lays them over a visitor's own
  picture in the browser and never uploads it. Meta publishes figures for
  adverts only.

Update `BASICS_CHECKED`, `SCHEDULE_CHECKED`, `TIMES_CHECKED`, `HOWTOS_CHECKED`, `FACEBOOK_CHECKED`, `REVIEWS_CHECKED` or `AWARENESS_CHECKED`, and `lastModified()`, when the
facts are checked again.

Four comparison guides sit beside them (words in `pages/compare.mjs`): free
schedulers, Hootsuite and Buffer alternatives with UK prices, what social media
management costs in the UK, and what AI tools that write posts cost
(`AI_TOOLS_CHECKED`; it says plainly that Kanosena doesn't write them). Pound prices are worked out
from each list price and HMRC's monthly rate at the top of the file. Every claim
about another company needs a source on its page. Check them all every three
months, then update `COMPARE_CHECKED`, the rates and `lastModified()`. Never
compare us with Postiz here (FORK_RULES.md, branding).

Twelve more are for people choosing a tool, one file each in `pages/buyers/`,
listed in `pages/buyers.mjs`: what Buffer, Hootsuite, Metricool, Later and Sprout
Social cost in pounds, two compared, Canva's planner, posting everywhere at once,
stories, a planner spreadsheet and a price calculator. The rules at the top of
`pages/compare.mjs` apply to them too.

- Each pricing guide exports `quotes`, and the **price calculator** takes its
  sums from those, so a price is changed in one place. `public/tool-prices.js`
  works out the visitor's own size in the browser and sends nothing.
- `vat: 1` or `addsVat: false` marks a tool that doesn't add VAT for UK customers.
  Metricool is the only one. Look again on 01/04/2027, when HMRC expects overseas
  suppliers to start charging it.
- Hootsuite shows UK visitors pounds, but we can only open its dollar page, so
  its pound prices come from other UK sites, named on the page. Check those first.
- The **planner spreadsheet** is made by `render-planner-template.py`, run by
  hand. Run it again when the calendar's dates change, and each autumn.
- The guides for trades still hidden from Google are in `steps` in
  `pages/professions.mjs`.

`/guides/` itself redirects to the hub (`public/_redirects`).

## Pages for adverts

`/start/facebook/`, `/start/google/` and `/start/chatgpt/` are the pages our
adverts open (words in `pages/adverts.mjs`, rules at the top of that file). They
are built only once sign-up is open. Search engines are asked to leave them out,
they aren't in the sitemap and no page links to them. Each carries its own
sign-up label, so release the app with that label before an advert runs
(`ours/docs/signup-source.md`). An advert must say the same thing as its page,
with the price and the card.

The trial buttons on the ChatGPT page go through `/start/chatgpt/go`, a plain
redirect in `public/_redirects` that carries the page's label, so visits to it can
be counted without a script or a cookie. Give another advert's page the same line
there and its buttons use it. `/start/chatgpt-photos/try` does the same for the
free try's button.

The ChatGPT page opens on a box for one of the visitor's own posts
(`public/start.js`). It takes one post at a time. Until the app takes a whole list
(`OURS_MANY_POSTS`) the page says the same: set `LIVE_LIST` in `build-pages.mjs` to `on`
only in the release that switches that on, or after it. Their words are never
stored or sent. With scripts off the page is whole and only the box is left
out. The box must not look like a ChatGPT chat (OpenAI's advert rules).
The pictures in `public/app-screens/` are phone screens cut from the café advert's
film, recorded in the real app on 27/12/2026 with a made-up business. Take them
again when the app's post box changes. Don't use a film here: Workers static
assets ignore range requests, and Safari needs those to play one.

**With photos on** (`--photos on`), the same addresses get shorter pages
(`leanPage`, `withPhotos` in `pages/adverts.mjs`) and `/start/chatgpt-photos/`
is built too, for the second ChatGPT advert (label `ad-chatgpt-b`).

- Release them only once photos into posts is on in the app. The page about pasting
  a list (`lean: 'paste'`) also waits for `LIVE_LIST`: until then `/start/chatgpt/`
  keeps its longer page. Build everything with `--photos on --list on`.
- Each page has an example for every trade in `advertJobs`
  (`pages/photo-story.mjs`), and follows the one picked. A new trade needs its
  own number in the two lists in `public/start.css`; a test checks.
- An advert for one trade opens on its example with `?for=` and the trade's
  name, such as `/start/facebook/?for=salons` or `?for=guest%20houses`
  (`public/start-trade.js`). A name it doesn't know opens on the first.
- The box on `/start/chatgpt/` splits a pasted list with the app's own reader.
  Edit `pages/start-list.ts`, never `public/start-list.js`, and run
  `node ours/site/build-start-list.mjs` after changing it or `many.posts.read.ts`.
  A test fails while the built file is older. Nothing pasted is stored or sent.
- The times in the drawings are the app's usual ones: 12:30 for Facebook and
  18:30 for Instagram (photos), 09:20 for a pasted list.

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
  customers can connect it on the live app. The homepage omits accounts
  marked `limitedAccess`. Update the FAQ and About text in the same commit.
- **Updates** is a short dated log of real changes (newest first). Add an
  entry when something changes that a customer would care about: a new
  platform, a new feature switched on, a price change. Never backdate, never
  announce something before it is live.

## Trust and search files

- Keep `logo-512.png` for search and as the default share image. The Apple
  touch icon is for phone home screens. Leave the old `og-image.png`
  unreferenced because it promises automatic posting.
- `.well-known/security.txt` tells people how to report a security problem
  (RFC 9116). **Renew `Expires` before 09/12/2027.**
- `a0940c10b256476da72cb234a1832db6.txt` is the IndexNow key (public by
  design). It lets us tell Bing and other IndexNow search engines when pages
  change, through the OpenSEO project "Kanosena" (`submit_indexnow_urls`).
  Google doesn't use IndexNow; it reads the sitemap in Search Console.
- `_headers` adds HSTS (one year, kanosena.com only, no subdomains) on top of
  Cloudflare's "Always Use HTTPS".

## Link previews

The homepage, the AI assistant pages and every guide have a committed
1200 × 630 JPEG in `public/share/`. Only Open Graph and X metadata refer to
them. No browser or image build is needed to deploy. A guide without its own
picture shows `guides.jpg`, so making one can wait.

The words and photos are in `share-cards.mjs`. A guide's come from its title
and the photos on its three example posts. The layout is in `render-share-cards.mjs`, and the
same words form the image descriptions in `build-pages.mjs`. After adding a
guide, changing its title or swapping one of its photos, from the repo root, with
the existing `ours/e2e` Playwright tools and a local Chromium available, run

```sh
node ours/site/render-share-cards.mjs
node ours/site/build-pages.mjs
```

The exporter embeds the site's fonts, favicon and photos as data URLs
in an offline Chromium page. To select an existing headless shell, set
`E2E_CHROMIUM_PATH` to its executable path.
Check the full images and a 320 × 168 thumbnail. Some apps cut previews to a
square, so keep the homepage's words inside the central 630px. Commit the
pictures and the generated HTML together and update the expected descriptions
in the site tests.

## Look at it locally

```sh
cd ours/site/public && python3 -m http.server 8787
```

Then open http://localhost:8787.

## Deploy

From a machine with Wrangler logged in:

```sh
cd ours/site && npx wrangler@4.162.0 deploy
```

<!-- OURS (2026-12-19): GitHub Actions is disabled on this fork since 18/12/2026. -->
The **"Deploy homepage (ours)"** workflow on `main` (Actions tab) does the same
in under a minute, once GitHub runs this fork's workflows again (since
18/12/2026 it answers "Actions has been disabled for this repository"). It uses
the same `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets
as the app deploy. The token needs Workers Scripts Edit and Workers Routes Edit
on the `kanosena.com` zone (the app deploy already needs both).

The first deploy attaches the `kanosena.com` and `www.kanosena.com` custom
domains, which adds their DNS records. The existing email records (iCloud MX,
SPF, DKIM) are not touched.

Previews: the Worker also answers on its workers.dev address, so a change can
be checked before it is merged.
