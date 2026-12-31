# ours/

Everything in this fork that is ours rather than upstream Postiz. Read
`FORK_RULES.md` first. Every upstream file we had to touch is listed in
`UPSTREAM_PATCHES.md`.

## Where our code lives

| Area | Path |
|------|------|
| Fork tooling, dev stack, tests config | `ours/` |
| Backend and orchestrator code | `libraries/nestjs-libraries/src/ours/` |
| Frontend code | `apps/frontend/src/ours/` (brand, locale, developer-tools, sandbox, profile, captions, graphics, seasonal) |
| Frontend routes | `apps/frontend/src/app/(app)/(site)/{sandbox,business-profile,captions}/` (new files only) |
| Browser tests | `ours/e2e/` (standalone package, outside the pnpm workspace) |
| Homepage at kanosena.com (static, own Worker) | `ours/site/` (see its README) |
| The page GitHub shows for this repository, and our security contact | `.github/README.md`, `.github/SECURITY.md` (new files; GitHub shows `.github/README.md` before upstream's root `README.md`, which stays untouched, as does upstream's root `SECURITY.md`) |

## Our documents

| Document | What it is for |
|---|---|
| `FORK_RULES.md` | Our standing rules. Read it before every task. |
| `UPSTREAM_PATCHES.md` | One row per upstream file we changed, and the upstream release we are based on. Checked by our unit tests. |
| `ARCHITECTURE.md` | A map of upstream Postiz: providers, posts, workflows, permissions. |
| `DEPLOYMENT.md` | What production needs: services and environment variables. |
| `AGPL_COMPLIANCE.md` | How we meet the licence, and what is still open. |
| `PLATFORM_APPROVALS.md` and `ours/docs/platform-review/` | Getting each social platform's developer app approved. |
| `ours/deploy/cloudflare/README.md` and `rollback.md` | The live deploy: release checklist, secrets, backups, rolling back. |
| `ours/docs/stripe-rollout.md`, `standard-renewal-recovery.md`, `trial-only-checkout.md`, `trial-signup.md`, `signup-source.md`, `owner-invite.md` | Billing and sign-up runbooks. |
| `ours/docs/go-live.md` | The order for switching on live payments through Autumn, how to go back, what only the owner can do, and what isn't proven. |
| `ours/docs/autumn-billing.md` | The move of checkout, plans, trials and usage to Autumn: the Autumn client, each workspace's local plan copy and the usage outbox. |
| `ours/docs/autumn-sandbox.md`, `autumn-scheduler.md` | Autumn: today it runs scheduler entitlements and the plans and AI-credits sandbox, while Stripe takes the payments. Pricing and credits are planned to move to Autumn later. |
| `ours/docs/visitors.md` | The cookie question, PostHog, and telling OpenAI what our ChatGPT adverts led to: how they work, switching on, checking. |
| `ours/docs/guided-first-week.md` | The guided first week for new owners: setup steps, emails, help pages, the two questions, its settings and the privacy wording it needs. |
| `ours/docs/photo-posts.md` | Photos into scheduled posts: the owner's journey, the rules, the calls, settings, cost and switching on. |
| `ours/docs/content-engine.md`, `caption-week-budget.md`, `assistant-directories.md` | AI writing, its cost, and the assistant connector listings. |
| `ours/site/README.md`, `ours/eval/README.md`, `ours/e2e/` | Homepage, AI evaluation suites, browser tests. |

## Merging an upstream release

We follow upstream's release tags, never their main branch. A sync is one pull
request of its own. Done this way for v2.30.0 in PR #127 (19/12/2026).

1. **Fetch and trial.** `git fetch upstream --tags`, then from an up-to-date
   `main`: `node ours/scripts/upstream-sync.mjs --check` (the register must
   match its current baseline first) and `node ours/scripts/upstream-sync.mjs
   vX.Y.Z`. The trial merge changes nothing in the checkout. It lists the
   conflicts, splits them into files the register expects and files it does
   not, and lists new or changed Temporal workflows, `schema.prisma` models
   and new build files. An unexpected conflict means the additive-only rule
   was broken: fix the cause before syncing.
2. **Merge, never rebase.** On a fresh branch from `origin/main`
   (`t3/upstream-sync-vX.Y.Z`): `git merge vX.Y.Z`. Never rebase or squash
   upstream's history, and never force-push `main`.
3. **Resolve conflicts with the register.** For each conflicted file, keep
   upstream's new code and reapply only what that file's row in
   `UPSTREAM_PATCHES.md` says our patch does, with its `OURS` marker. For
   `pnpm-lock.yaml`, take upstream's and run `pnpm install` to add our
   dependencies back. `schema.prisma`: upstream's models stay above our
   `OURS` block, which stays last and unchanged. Never edit a Temporal
   workflow that is already on `main`: if upstream ships a new workflow
   version, check our activities and callers against it ("Sending a post
   once" below).
4. **Update the register.** Change the "Based on upstream release" line (tag,
   commit, dates), rewrite any row whose patch changed, and add a History
   line. `node ours/scripts/upstream-sync.mjs --check` must pass.
5. **Run everything**, with logs in `~/Developer/QA/runs/kanosena/<run-id>/`:
   - `pnpm install --frozen-lockfile`
   - `pnpm exec vitest run --config ours/vitest.config.mts`, once without a
     database and once with the test databases. Without these opt-in
     variables the suites that need them skip silently:
     `OURS_PLAN_TEST_DATABASE_URL` and `OURS_TRIAL_CODE_TEST_DATABASE_URL`
     (disposable PostgreSQL databases),
     `OURS_TEST_REDIS_URL` (a disposable Redis), and
     `OURS_CALENDAR_TEST_SOCKET`, `OURS_CHECKOUT_TEST_SOCKET`,
     `OURS_CONNECTOR_TEST_SOCKET` and `OURS_FACEBOOK_TEST_SOCKET` (a private
     PostgreSQL socket directory; each
     spec's header says what it needs, and `ours/docs/stripe-rollout.md` shows
     a worked set-up for `OURS_CHECKOUT_TEST_SOCKET`)
   - `python3 -B ours/deploy/cloudflare/test_controlled_trial.py -v`
   - `pnpm --filter ./apps/backend run build` and `pnpm --filter ./apps/orchestrator run build`
   - `pnpm exec tsc --noEmit -p apps/frontend`
   - the browser tests, if screens we patch changed
6. **Review.** A fresh agent or a person who did not do the merge reviews
   the conflict resolutions against the register and against upstream's
   patterns. Fix what they find, then open the pull request with the
   template's `# QA` steps.
7. **Deploy** only after the owner merges, by the release checklist in
   `ours/deploy/cloudflare/README.md` (backup first, then `pnpm run deploy`,
   then wait up to about 10 minutes for the container change-over). Check
   something that only the new version does, such as a route upstream
   added, before calling the release live.

## Brand

The brand is Kanosena (chosen 17/11/2026). It is driven by environment variables:

| Variable | Used by | Default |
|----------|---------|---------|
| `NEXT_PUBLIC_BRAND_NAME` | frontend (build time), backend emails | `Kanosena` |
| `NEXT_PUBLIC_BRAND_COLOUR` | frontend colour tokens (buttons, links, focus), email header band | `#6B3BFF` |
| `NEXT_PUBLIC_BRAND_MODE` | frontend: `light` or `dark` for anyone who hasn't used the sun/moon switch (their choice is kept in upstream's `mode` cookie) | `light` |
| `NEXT_PUBLIC_BRAND_LOGO_URL` | optional image logo; without it the app shows the Kanosena sticker K and the name in Dela Gothic One | empty |
| `NEXT_PUBLIC_SOURCE_CODE_URL` | "Source code" link | our GitHub fork |
| `NEXT_PUBLIC_SOURCE_COMMIT` | frontend (build time): the commit the link opens, as `<repository>/tree/<commit>`. The Cloudflare image sets it from `source-commit.txt`, which `deploy.sh` writes from a clean tree at a pushed commit (`ours/deploy/cloudflare/README.md`). Without it the link opens the repository | empty |
| `EMAIL_FROM_NAME` | upstream's email sender name | set to the brand name |
| `OURS_EMAIL_LAYOUT` | backend: `upstream` puts upstream's email frame back instead of ours (`libraries/nestjs-libraries/src/ours/email/email.layout.ts`) | ours |

Defaults live in `apps/frontend/src/ours/brand/brand.defaults.json`.

How it works, without editing upstream screens one by one:

- **Name.** `apps/frontend/src/ours/brand/rebrand.cjs` is a build-time loader
  (wired in by `ours/next/with-ours.mjs`) that replaces the capitalised product
  name in the frontend and locale files as they compile. Lower-case `postiz`
  (domains, packages, CLI commands) is never touched, and third-party
  testimonials are excluded so we never put words in real people's mouths.
  Backend emails get the same treatment in `EmailService.sendEmailSync`.
- **UK English.** The same loader corrects upstream's customer-facing English
  (US spellings, typos, an unfinished sentence) from the table in
  `apps/frontend/src/ours/brand/uk.copy.json`: for each upstream file, exact
  text and its replacement, applied only in that file. Edit visible sentences
  only, never keys, identifiers, class names or other languages. A form `label`
  with no `translationKey` is translated under a key made from its English
  text, so respell it with upstream's key kept (`translationKey="label_…"`), or
  respell the English locale value instead. `rebrand.spec.ts` fails when an
  entry no longer matches the real file (for example after an upstream merge)
  or changes a translation key.
- **Logo.** Upstream's logo components are swapped for ours by module alias
  (`resolveAlias` in `with-ours.mjs`).
- **Colour.** `brand.style.tsx` overrides upstream's CSS colour variables.
- **Shape and spacing.** `app.look.ts` dresses the calendar's post cards, the
  left menu, Settings and Media through the classes upstream already gives
  them, so no upstream component changes for it (the post card alone carries
  our `k-card`). `app.look.spec.ts` fails when an upstream release renames one
  of those classes.
- **Static assets.** `favicon.ico`, `favicon.png` and `postiz.svg` in
  `apps/frontend/public` are replaced with the brand mark, and
  `apple-touch-icon.png` is added beside them (asset swaps, listed in
  `UPSTREAM_PATCHES.md`). They are the plain butter K from
  `ours/site/public/favicon.svg`; the touch icon is kanosena.com's. Regenerate
  them if the brand changes. Where the logo lives on each platform:
  `ours/docs/platform-review/README.md`, "The logo".

- **Legal links.** Upstream's sign-up page links to upstream's own terms and
  privacy pages. The loader points them at `NEXT_PUBLIC_TERMS_URL` and
  `NEXT_PUBLIC_PRIVACY_URL`, or at our own pages (below).

### Code fetched later (`apps/frontend/src/ours/speed`)

Upstream put the post editor, charts, media library, chat assistant and staff
tools in the first download of every page. They are now fetched when they are
needed (the editor soon after the page has opened), so the page opens first.

- `fetchedLater` in `ours/next/with-ours.mjs` lists the upstream modules swapped
  for a stand-in in `ours/speed`. Turbopack only: a Webpack build still works, with
  the larger downloads.
- `ours/ai/copilot.tsx` holds CopilotKit's names, and fetches it only with
  `OPENAI_API_KEY`. Upstream files that import it do so from there.
- At an upstream sync, compare `continue.provider.tsx` and `language.tsx` with
  their originals: they repeat upstream's conditions for drawing anything. The
  build fails if an upstream file starts to import a name a stand-in lacks.
- `load.later.tsx` tries a lost download twice more, then says so on screen. The message asks our own address for an answer first, so it only sends owners to check their connection when nothing answers, and says "on our side" otherwise.
  A window opened over unsaved work uses `windowPart`, not `next/dynamic`, which
  remembers a failure until the page is refreshed.
- `opening.tsx` is the app's outline, shown while the owner's details load. When
  upstream changes the menu's or top bar's size, change it here too.
- `small.picture.ts` draws the media library from small copies made by Cloudflare.
  It needs two things: `NEXT_PUBLIC_OURS_SMALL_PICTURES`, the uploads' address,
  when the frontend is built (for the live site, the build line in
  `ours/deploy/cloudflare/Dockerfile`: a `wrangler.jsonc` variable arrives too
  late), and Transformations switched on for the zone in Cloudflare (Images,
  Transformations). The free plan makes 5,000 copies a month and never charges.
  After that, while Transformations is off, and for pictures at any other
  address, the full pictures are shown.
- Uploads (`ours/media`): `photo.size.ts` is how photos are shrunk before upload
  (never over 3.5 MB, since Facebook refuses more than 4),
  `file.hash.ts` the fingerprint of an uploaded file.
- `/icons` is kept by the browser for a day (`headers` in `with-ours.mjs`), so a
  changed icon can take up to two days to reach everyone. Give ours a new name.

## Legal pages

Public pages, no sign-in needed: `/about.html` (what the service does and what
each platform is used for; the website URL for the Meta and LinkedIn apps),
`/privacy.html`, `/terms.html` and `/data-deletion.html` (the URL to give Meta
as "Data deletion instructions"). The log-in and sign-up panel links to all four.
Meta and LinkedIn setup and review pack: `ours/docs/platform-review/`.
Top-level paths ending in `.html` are skipped by upstream's proxy, so every
visitor and crawler reaches them without an upstream change.

- Routes: `apps/frontend/src/app/(legal)/` (own root layout, light theme, no app
  scripts or trackers).
- Content: `apps/frontend/src/ours/legal/` (`privacy.policy.tsx`,
  `terms.of.service.tsx`, `data.deletion.tsx`). Sources and open points:
  `apps/frontend/src/ours/legal/SOURCES.md`.
- Company facts: `legal.defaults.json`, each overridable by an environment
  variable (frontend build time). Empty values show as `[FILL IN: ...]`, and a
  "Draft" notice shows while a required value is empty or the pages are not
  marked in force. The ICO number is optional: the privacy policy only
  mentions an ICO registration once it is set.

| Variable | Default |
|----------|---------|
| `NEXT_PUBLIC_LEGAL_COMPANY_NAME` | `Steady Lamp Ltd` |
| `NEXT_PUBLIC_LEGAL_COMPANY_NUMBER` | `17533499` |
| `NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS` | `128 City Road, London, EC1V 2NX` |
| `NEXT_PUBLIC_LEGAL_ICO_NUMBER` | empty (optional) |
| `NEXT_PUBLIC_LEGAL_CONTACT_EMAIL` | `support@kanosena.com` |
| `NEXT_PUBLIC_LEGAL_JURISDICTION` | `England and Wales` |
| `NEXT_PUBLIC_LEGAL_LAST_UPDATED` | `19/11/2026` (DD/MM/YYYY) |
| `NEXT_PUBLIC_LEGAL_EFFECTIVE_DATE` | `19/11/2026` (DD/MM/YYYY) |
| `NEXT_PUBLIC_LEGAL_IN_FORCE` | `true`; `false` brings back the "Draft" notice |
| `NEXT_PUBLIC_LEGAL_PAID_PLANS` | `false`; `true` shows the terms' paid-plan section (renewal, cancelling, refunds, price changes). Turn it on with live sales, never before, by changing `paidPlans` in `legal.defaults.json` (not only the variable: the kanosena.com copies are built from the defaults) and rebuilding the site (`ours/docs/stripe-rollout.md`) |
| `NEXT_PUBLIC_LEGAL_BIGGER_PLANS` | `false`; `true` adds paying by the year and changing plan to the terms and the help pages. Change `biggerPlans` in `legal.defaults.json`, before `OURS_BIGGER_PLANS` (`ours/docs/autumn-billing.md`, "The bigger plans") |
| `NEXT_PUBLIC_LEGAL_SIGNUP_SOURCE` | `false`; `true` describes the sign-up source label in the privacy policy. Change `signupSource` in `legal.defaults.json`, not only the variable, and rebuild the site (`ours/docs/signup-source.md`) |
| `NEXT_PUBLIC_LEGAL_FIRST_WEEK` | `false`; `true` shows the privacy wording for the guided first week. Change `firstWeek` in `legal.defaults.json`, before any `OURS_FIRST_WEEK_*` setting (`ours/docs/guided-first-week.md`) |
| `NEXT_PUBLIC_LEGAL_TEAM_INVITES` | `false`; `true` shows the privacy wording for team invitations. Change `teamInvites` in `legal.defaults.json`, before `OURS_TEAM_INVITES` is on ("Team invitations") |
| `NEXT_PUBLIC_LEGAL_VISITOR_ANALYTICS`, `NEXT_PUBLIC_LEGAL_ADVERT_RESULTS` | `false`; `true` shows the privacy wording for PostHog, and for what our ChatGPT adverts led to. Change `visitorAnalytics` and `advertResults` in `legal.defaults.json`, before the settings they describe (`ours/docs/visitors.md`) |
| `NEXT_PUBLIC_LEGAL_REVIEWED` | `false`; a record of a solicitor's review, nothing on the pages depends on it |

Provider names and regions in the privacy policy (hosting, email, R2
location, backups) are text in `privacy.policy.tsx`, not settings.

Changing `NEXT_PUBLIC_BRAND_*` needs a frontend restart (it is applied at build
time).

## Customer support

A Help button sits in the bottom corner of the signed-in screens that have our
footer, so not while connecting a channel or approving an assistant
(`apps/frontend/src/ours/support/`, rendered by our footer, so no upstream file
changes; upstream's own Discord button stays off while
`NEXT_PUBLIC_DISCORD_SUPPORT` is empty). It opens the ways to reach a person:
live chat once it is set up, email always, and the help pages for an owner who
has the guided first week. On a phone or tablet it waits at the end of the plan
screen until it's opened, so it doesn't lie over the button that starts the free
trial.

The chat is Crisp's own page in a frame. It loads only when the customer presses
"Chat with us", so there is no script or cookie from Crisp before that, and its
script never runs in our pages. The button says it saves a cookie. Nothing about
the customer is passed to it: they type their own email address, and that doesn't
prove whose account it is, so refunds, cancelling and deleting still need an
email from the account's address. The chat isn't tied to the sign-in either:
signing out doesn't clear it, so on a shared computer the next person may see it.
Safari may not remember a chat between visits.

| Variable | Default |
|----------|---------|
| `NEXT_PUBLIC_SUPPORT_CHAT` | empty; the Website ID from Crisp (Settings, Workspace, Setup & Integrations). Public, not a secret. Anything else counts as not set. Read when the frontend is built, so changing it needs a new build |

To switch live chat on, only with the owner's yes to the privacy wording:

1. In Crisp, turn on "Force visitors to identify themselves" by email, and sign the
   data processing agreement.
2. Try the chat with `NEXT_PUBLIC_SUPPORT_CHAT` set on a local copy: a message
   reaches the phone app, a reply shows in the chat, and check what a visitor who
   has left gets, and what they see when they come back (in Safari too). Check the cookie's name and life against section 11 of the
   privacy policy.
3. Put the ID in `support.defaults.json`, not only the variable (the kanosena.com
   privacy page is built from the defaults), and set `lastUpdated` in
   `legal.defaults.json` to the day of release, with the privacy page's date in
   `lastModified()` (`ours/site/build-pages.mjs`). The privacy policy's live chat
   wording appears by itself.
4. Rebuild the site (`node ours/site/build-pages.mjs`), then release the app and
   the site together. A chat on kanosena.com itself also needs
   `frame-src https://go.crisp.chat` in `ours/site/public/_headers`.

Crisp keeps chats until someone deletes them, and the privacy policy says support
messages go two years after the last contact, so delete old ones there too.

The reply time in `support.ts` is a promise. Give the same one on kanosena.com
and in the chat's own messages, and change them together.

## Dates and time zone

Customers who have not chosen their own settings see UK dates: DD/MM/YYYY, a
24-hour clock, weeks starting on Monday, and the calendar in Europe/London.
An owner who signs up where the clocks differ from London's gets their own time
zone saved once, when the app first opens (`ours/locale/own.timezone.tsx`).

| Variable | Default | Empty string means |
|----------|---------|--------------------|
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `en-GB` | the browser decides (upstream behaviour) |
| `NEXT_PUBLIC_DEFAULT_TIMEZONE` | `Europe/London` | the browser's time zone (upstream behaviour) |

Defaults live in `apps/frontend/src/ours/locale/locale.defaults.json`. A
user's own choices under Settings (time zone, AM:PM or 24 hours) still win.

How it works: upstream formats dates with dayjs in its built-in `en` locale,
whose short date is US style. `apps/frontend/src/ours/locale/locale.ts`
redefines `en` with dayjs's `en-gb` data, so the calendar, filters and date
pickers change without editing them. To add another region, add its dayjs
locale to `englishVariants` in that file. The interface text itself is still
upstream's English.

## Sign-in attempt limits

Upstream's email and password sign-in (`POST /auth/login`) has no limit of
its own. `LoginLimitInterceptor` (`apps/backend/src/ours/sign-in/`, counters
in `libraries/nestjs-libraries/src/ours/sign-in/`) counts every password
attempt (provider `LOCAL`) in Redis before upstream's handler runs. Other
providers send a one-time token, not a password, and pass straight through. By default, in 15 minutes: 10 tries at
one account from one network, 50 at one account from anywhere, and 30 from
one network across accounts. The network is Cloudflare's `CF-Connecting-IP`
(an IPv6 /64 counts once). Cyber Essentials asks for no more than 10 guesses
in 5 minutes. Keying the 10 by network as well means someone who only knows
an owner's address can't keep them out from a single network. A correct
password clears that account's counts (three tries if Redis drops out;
otherwise they expire with the window). Over a limit, or with Redis down, the
sign-in form shows a plain message under the email field and upstream's
handler never runs. Redis holds only keyed digests, never an address or an
IP. Tune with `OURS_LOGIN_ACCOUNT_LIMIT`, `OURS_LOGIN_CEILING` and
`OURS_LOGIN_SOURCE_LIMIT` (whole numbers from 1 to 100000). There is no
unlock button: each count ends 15 minutes after its first attempt.

It is on for every installation of this fork and needs Redis (`REDIS_URL`):
without it every password sign-in is refused. Off Cloudflare a client can
write `CF-Connecting-IP` itself, so only the account limits hold there.

## When the database is away

Upstream answers any error while reading a session as signed out, so a
database restart of a second signs out everyone who is using the app.
`ours/sign-in/unavailable.ts` (`libraries/nestjs-libraries/src`) changes that:

- A signed-in request the database could not check gets an empty 503 and the
  browser keeps its session, so the next request works again. A session that
  is really over is signed out as before. The public API answers a key the
  same way.
- Signing in, registering and resending the activation email say "Sign-in is
  not available right now. Please try again in a few minutes." when a
  database or network error stops them. Refusals written in words, such as a
  wrong password, read as before.
- A backend started while the database is away ends itself, and PM2 starts it
  again until the database answers.

## When email is down

`ours/email/mail.ready.ts` (`libraries/nestjs-libraries/src`) asks the SMTP
server whether it is there, at most every 15 to 30 seconds however many ask:

- Sign-up codes, "Forgot password" and the activation email answer 503 "We
  can't send emails right now. Please try again in a few minutes." instead of
  "sent". It is the same for every address, and nothing is counted.
  Nobody is refused until the check has worked once since the app started, so
  a check that never works can't close sign-up. The log then says "The email
  provider check worked for the first time since the app started".
- With a code allowance (`OURS_TRIAL_CODE_CAP`, or the first-five wave), a
  sign-up code that fails after that is sent again after 5, 20 and 60 seconds,
  unless it may have arrived.
- The scheduler keeps every other email and tries again for 24 hours, after 1
  minute at first and then up to every 15 (`email.delivery.ts` in
  `apps/orchestrator/src/ours`). That is only when the email was certainly
  not taken. After the three quick tries it gives up, as before, if any of them
  was refused for good (SMTP 550 to 559) or lost its connection halfway, and
  with Resend and SES, whose errors don't say.

A mail server that lets us sign in but refuses every email (such as over a
daily limit) counts as there, so those screens still say "sent".

Nobody is emailed about an email outage, of course: look for "The email
provider can't be reached" in the backend's log, or "check has not worked
since the app started", such as with a wrong password from the start.

## Team invitations (off by default)

Our own invitations, in `libraries/nestjs-libraries/src/ours/team/`, replace
upstream's, which stay off whatever the settings say: `POST /settings/team`
answers 503 (`TeamInvitesGuard`) and an `?org=` link opens the app like any
other link. Ours need two things:

- `OURS_TEAM_INVITES=true` for the backend and the frontend, and
- a plan with `teamMembers: true` (`plans.config.ts`: Team, Pro and Ultimate)
  that hasn't ended.

Without both, Settings has no Teams tab, unless the business already has other
people in it. Then the tab lists them, without the invitation controls, so the
owner can still change a role or remove someone (`useTeamsShown`,
`apps/frontend/src/ours/team/team.invites.tsx`). Upstream's own condition for
the tab, `user.tier.team_members`, still applies as well.

While they are on, Plan and usage, the plan emails and what is read before
starting or changing a plan say which plans can invite a team, and that moving
to one that can't pauses the people who were invited (`planIncludes` and
`losesTeam`, `ours/plans/autumn/agreement.ts`).

How an invitation works:

- The owner invites users and admins; an admin invites users. The link goes by
  email to the invited address only and is never shown to the person inviting.
- Settings, Teams lists who hasn't answered, with "Send again" (a new link; the
  last one stops) and "Withdraw".
- The link opens `/join-team#<token>` and changes nothing until they press
  Join. It works once, for 7 days, for that address: its own account joins,
  whoever is signed in. Someone new chooses a password there and gets an
  account without a business of their own, so no trial place is used.
- An invitation doesn't work while the person who sent it is out of the
  business or lacks a role above the one it gives, and isn't listed then. The database keeps a digest of the
  link, and the address only until they join (or 30 days after it runs out).
- Emails: 20 a day for a business, 3 a day to one address, 100 an hour in all,
  counted in Redis (`INVITE_LIMITS`); at most 20 people waiting per business,
  counted before sending, so invitations sent at the same moment can pass it by
  a few. The emails a day are the firm limit.
- The person who sent it gets an email when someone joins.

What a member may do, on top of upstream's own rules, while the setting is on:

- Only the owner and admins turn a channel off or on, or delete it
  (`TeamRolesGuard`, `apps/backend/src/ours/team.roles.guard.ts`). A user can
  still connect one, and connecting an account again turns its channel back on,
  even one the owner turned off: that takes signing in to the account itself.
  A user may also remove a channel nobody finished connecting
  (`DELETE /ours/unfinished-channels/:id`, `ours/channels/`): the login was done,
  no Page or account was ever chosen, and it has never had a post. We don't
  store who started it, so it can be a colleague's, who then signs in again.
  A Google or LinkedIn login left until its token was renewed stays for the
  owner or an admin to delete.
- Only the owner sees the business's API key. A business that had admins before
  the setting was on should renew its key (`POST /user/api-key/rotate`).

When a business moves to a plan without team members, a check every minute
pauses (`disabled`) the people who joined by invitation, and brings them back
when the plan has them again. The owner, and anyone who was in the business
some other way, is never touched. It pauses only when the running plan is
plainly known: a trial, an ended plan or a plan key that isn't in the
catalogue changes nothing. Paused people get none of the business's emails.
Settings, Teams says who is paused. Someone with no business to open is told so
when they sign in with their email and password.

An account made by accepting an invitation has no business of its own, so once
its last one goes nobody can sign in to close it. The same check notes the day
(`OursInvitedAccount`) and deletes the account 30 days later, as Settings would
(`LEFT_DAYS`). Being back in a business, or paused in one, stops that. Until
then the address still has an account, so its owner can't sign up for a business
of their own: support can delete the account sooner, or an owner can invite
them again. An administrator who swaps two people's logins should first check
that neither row is in `ours_invited_account`.

Switching `OURS_TEAM_INVITES` off again leaves people who are paused paused.
Move everyone back first, or remove them in Settings, Teams. The deletions carry
on whatever the setting says, because the privacy policy gives their dates: an
address 30 days after its invitation ran out, and an account 30 days after its
last business. Nobody can be invited back while it is off, so support has to add
or delete such an account.

Whatever the setting says, a disabled member gets no emails from the business.

Tests: `team.invite.*.spec.ts` beside the code (`team.invite.db.spec.ts` needs
`OURS_PLAN_TEST_DATABASE_URL`), and `apps/frontend/src/ours/team/*.spec.ts`.

## Assistant registration limits

AI assistants such as Claude and ChatGPT connect through upstream's public
OAuth client registration (`POST /api/oauth/register`), which adds a row for
every call. `ClientRegistrationInterceptor` (`apps/backend/src/ours/oauth/`,
counters in `libraries/nestjs-libraries/src/ours/oauth/`) runs before
upstream's handler:

- A registration with more than 10 redirect addresses (or grant or response
  types), or one of upstream's fields longer than 2,048 characters, gets 400
  (`invalid_redirect_uri` or `invalid_client_metadata`) and is not counted.
  Fields upstream ignores are not checked.
- A body without a list of redirect addresses goes to upstream's validation
  (400) and is not counted.
- Anything else counts in Redis: by default 60 in 15 minutes from one network
  (assistants register from shared servers, one registration per person
  connecting) and 1,000 an hour in total. Over a limit the answer is 429 with
  `Retry-After`; with Redis down, 503 `temporarily_unavailable`.

The network is Cloudflare's `CF-Connecting-IP` (an IPv6 /64 counts once), and
Redis holds only keyed digests. Tune with `OURS_OAUTH_REGISTER_SOURCE_LIMIT`
and `OURS_OAUTH_REGISTER_HOURLY_LIMIT` (whole numbers from 1 to 100000) if
people connecting an assistant are refused; on the live site that is a
`wrangler.jsonc` change and a deploy.

It is on for every installation of this fork and needs Redis (`REDIS_URL`):
without it every registration is refused. Off Cloudflare a client can write
`CF-Connecting-IP` itself, so only the service-wide limit holds there.

## Developer tools (hidden)

Upstream's developer screens point at upstream's own docs, CLI, MCP server and
connectors, so customers do not see them:

- Settings: the "Agents / Dev" tab (a `?tab=agents` link falls back to Global Settings)
- Settings > Apps: the developer "Apps" sub-tab for creating OAuth apps. The tab
  itself stays and shows only "Approved Apps", so customers can still see and
  revoke apps they have authorised.
- Onboarding: the "Connect Agents" step (onboarding goes Connect Channels, then What happens next). The last step is always ours (`ours/onboarding/next.steps.tsx`): upstream's "Watch Tutorial" is a video from Postiz's own YouTube channel.
- Billing page header: the "Developers" link
- Settings: the "Webhooks" tab (sends post data to any address; a developer feature)
- Left menu and typed addresses: upstream's "Agent" (`/agents`, needs an OpenAI
  key and can't schedule since M8) goes to the calendar, "Analytics"
  (`/analytics`) to "What worked", "Billing" (`/billing`, upstream's USD Stripe
  screen) to "Plan and usage", and the "Affiliate" link (upstream's own
  programme) is gone. The redirects are in `proxy.ts`, so a bookmark lands on our screen.

Set `NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS=true` to show them again. Nothing is
deleted, and the backend public API, MCP server and existing OAuth apps are
unchanged (hiding the screens does not switch those off; our own assistant
connector, below, switches upstream's MCP routes off while it is on). While they
are hidden, the backend refuses to create a new OAuth app
(`apps/backend/src/ours/developer.apps.guard.ts`). Assistants still connect.

## Assistant connector (Claude, ChatGPT), off by default

<!-- OURS (2026-12-15): private connector 2 and plugin migration. -->

[Private packages 0.1.7](assistant-distribution/README.md) require connector 2.0.0
for connected use. A package version or installed name does not establish access.
Check the server, skill and fresh tool list together. If the save tool is missing,
use supplied facts to leave a complete post in chat. Never try an older tool or
a scheduling tool instead. No installation, listing or release is implied.

Owners can ask Claude, ChatGPT or another connected assistant to save drafts.
“AI assistants” (`/connect-claude`) shows partial previews. The words may be
shortened or formatted differently, and the preview can omit replies and media.
Choose **Open in calendar** to see the saved day in your time zone. Select the
draft at the suggested time on the right channel. If the time has passed,
choose a future time in the editor. Check every word, all replies, links and
media, the destination account and the time before choosing **Schedule** there.
Only a verified match is highlighted. **View day** alone cannot identify the
draft. Stop if the match is unclear. Opening Calendar never schedules a post.

The connector lives in
`libraries/nestjs-libraries/src/ours/connector`,
`apps/backend/src/ours/connector.controller.ts` and `apps/frontend/src/ours/connector`.

- **Settings.** `OURS_MCP_CONNECTOR=true` turns it on (unset: nothing changes,
  upstream's MCP starts as before). `OURS_MCP_CONNECTOR_PROFILE=false` stops
  the assistant reading the business profile (read-only, on by default, as
  chosen on 09/12/2026). `OURS_UPSTREAM_MCP=true` keeps upstream's MCP
  routes (`/mcp`, `/mcp/:apiKey`, `/mcp-oauth*`) running beside ours; they are off
  while ours is on. Upstream offers tools we don't (AI images and video,
  connecting channels, changing scheduled posts). Assistant tokens are
  confined to the connector.
- **Address.** `NEXT_PUBLIC_BACKEND_URL` + `/connector`, so
  `https://app.kanosena.com/api/connector` on the live site.
- **Public installation guide.** Link owners to [AI assistant setup](https://app.kanosena.com/ai-assistants.html)
  after deploying these routes. [Plain text](https://app.kanosena.com/ai-assistants.txt)
  is the generic MCP prompt. Both use the public page group's top-level file
  convention and read only connector configuration. Make the feature and
  profile flags and public backend URL available to the frontend server too.
  When disabled or missing a secure address, the guide withholds setup and
  the text request returns 404. The signed-in page uses the existing overview.
- **Setup and review.** Choose a client and copy one prompt. The assistant
  shows one post in chat first using public facts the owner supplies. The prompt asks
  before saving and leaves sign-in, consent and scheduling to the owner.
  This is guidance to the client. The server still enforces the draft-only
  boundary. See [installation sources, directory copy and review cases](docs/assistant-directories.md)
  for client permissions, OAuth limitations and evidence still needed.
- **Sign-in.** Upstream's OAuth server (dynamic client registration and
  PKCE), with our discovery documents and our consent screen at
  `/oauth/authorize-connector`. Upstream builds its discovery URLs with
  `new URL('/path', backend)`, which drops `/api`, so ours computes them
  itself. The documents live at the site root
  (`/.well-known/oauth-protected-resource/api/connector`,
  `/.well-known/oauth-authorization-server`); the Worker
  (`ours/deploy/cloudflare/src/index.ts`) sends those paths to the backend
  under `/api`. The consent screen adds `iss` (RFC 9207) to the answer it sends
  back, allowed or cancelled, and the metadata says so
  (`authorization_response_iss_parameter_supported`); ChatGPT's newer fixed
  callback needs that. Client ID metadata documents (CIMD) are not supported;
  every app above falls back to dynamic registration.
  Only dedicated assistant consent grants access. Ordinary OAuth tokens,
  organisation API keys and legacy grants without tool binding cannot access
  the connector. Earlier draft access needs fresh sign-in and explicit consent.
  Old permissions are never remapped. Sign-in precedes tool discovery.
  Existing tool-bound read access stays valid for the same resource, membership
  and read tools. The one-use code and bearer bind the exact approved tools.
  A change to those tools requires reconnection while the set differs, with
  one exception (22/12/2026): the look-ups in `connector.grant.ts` (`LOOKUPS`,
  Discord channels and Pinterest boards). Switching one on or off leaves
  existing connections working. Each keeps only the look-ups its owner
  approved that are still on, and connecting again adds a new one. Connections
  that an earlier look-up change cut off work again on the same terms, unless
  they were disconnected. Never list a tool there that shares business facts,
  saves, changes or deletes. Release this before switching on a look-up.
  Reload any open consent page after the upgrade or a competing approval.
  The consent screen shows the checked return address of a self-registered
  app or the address saved on any other app.
- **Tools.** The assistant can list channels, check their rules, read calendar
  posts and media and check media status. The assistant may request read
  and write together. Choose **Allow access** with no ticks for read-only.
  Even this can share unpublished team data with the app and its provider.
  With both scopes requested, **Allow draft saves** adds saves and enabled Discord
  channel and Pinterest board lookups. Two further choices, initially off,
  allow permanent draft deletion and public media import independently
  where available. Neither is needed for saving. Import contacts the source
  and creates a copy anyone with the link can see. Adjustment can replace it.
  Even without import, saving can fetch media URLs during validation. It never
  shortens links: no shortening service is set up, so the tool has no such field.
  The writer can stop a running workflow with the saved post ID. It starts
  no publishing workflow.
  “Read business profile” returns checked facts with sources and style notes
  when shared. It excludes demo facts.
- **Business and channel availability (20/12/2026).** `integrationList` also
  returns the signed-in `business` (ID and workspace name only), `saving`
  (whether this connection can save drafts right now: read-only grants and
  lapsed plans say why) and, per channel, `status` (`ready`, `disabled`,
  `reconnect_needed`, `setup_incomplete`). Only when asked with
  `includeAvailable: true`, it adds `availableToConnect`, the same list
  as Add channel for this business, with `alreadyConnected` where it has a
  channel there (plan channel limits still apply); a platform missing from it
  is not offered to this business. Platforms named in
  `OURS_RESTRICTED_PROVIDERS` (live: `threads,tiktok,linkedin-page`) carry a
  `restriction` note until their review passes. Add Channel, onboarding and the
  phone list show the same platforms as "(limited until review)", with that
  note as the tile's tooltip (`TrialChannelService.offered`, 21/12/2026). If the extra channel details
  can't be read, the channels still list without them. No tool was added or renamed,
  so existing connections keep working without reconnecting.
- **Complete calendar previews.** `postsListTool` adds each post's
  `attachments` (path and alt text) and its `replies` in order.
  `notShown` counts posts left out of a long answer, and `skip` reads on.
- **Save drafts for calendar review.** `saveDraftsForReview` accepts
  several independent `socialPost` items. Each `postsAndComments` array must
  contain exactly one post. A reply anywhere rejects the entire request before
  any draft is written. The underlying writer saves replies separately, so
  the owner could otherwise open an incomplete draft. Add replies in the editor.
  The starter asks for separate confirmation, then saves one item. Report
  only matching `waiting_for_review` results. Preserve the exact `reviewAt`
  including its fragment (top level for one result, per item for several).
  Explain errors and warnings. A save can persist after failure. Check Calendar
  before any new request and never retry automatically.
  An optional `businessId` refuses the whole request unless it is the
  signed-in business. An identical item (same channel and time, the same words
  ignoring markup and `http(s)` links, the same attachment paths and settings)
  that is a waiting assistant draft, or scheduled or published, is returned
  with `alreadySaved: true` instead of being saved again
  (`already_in_calendar` when it is no longer a draft). The check runs before
  the write, so only a retry after the first attempt finished is caught. A
  changed retry is a new draft.
- **Scheduling.** Saving needs a running plan or trial and uses no scheduling
  allowance. The connector forces draft saves, and the existing direct posting
  gate in `PostsService.createPost` still applies. The old signed-in
  `POST /ours/connector/posts/:group/approve` always returns 410. Only the
  calendar editor handles scheduling and its normal checks.
- **Delete an assistant draft.** The separately authorised
  `deleteWaitingAssistantDraft` and the signed-in screen can permanently
  remove a waiting draft saved by any assistant in this business, including
  past connections and replies. The words, links to media, settings,
  comments and any failed-send records are erased and an empty row stays.
  Media files remain, as do redirects an earlier version made on a server with
  a link shortener (hosted Kanosena has none), and backups keep older copies until
  they expire. The transaction checks that each row is still an unchanged
  draft at the write. It never cancels a workflow. Avoid deleting while someone has the editor
  open. A stale editor can still submit a save after a deletion.
- **Disconnecting.** Cancel leaves existing access unchanged. To stop it,
  disconnect under **AI assistants → Connected apps** in the right business.
  Reconnect and start a fresh session to choose different permissions.
  Approval replaces the grant for the same client registration, member and business.
  A new client registration can leave a separate connection in place.
  Compare **Ref** and recorded permissions for entries with the same name.
  These do not confirm a working connection. Disconnect unwanted entries
  before reconnecting, including all indistinguishable ones for that app.
- **Hosted configuration.** The existing connector flag predates v2.
  `ours/deploy/cloudflare/wrangler.jsonc` sets `"OURS_MCP_CONNECTOR": "true"`
  and `"DCR_VERIFIED_DOMAINS": "claude.ai,claude.com,chatgpt.com,openai.com,mistral.ai"`.
  Desktop apps can also register local callbacks. This does not confirm live v2 support.
- **Tests.** Run `pnpm exec vitest run --config ours/vitest.config.mts connector`
  for the controller, tool, repository, calendar link and consent tests. An
  earlier sign-in flow was also run in a browser against a local stack behind a proxy
  that copies the Worker's routing, once each the way Claude, ChatGPT (both
  callback styles), Le Chat and a desktop tool do it: register, consent, `iss`
  and `state` on the way back, token, tools, cancel.

## Keyboard, Back and failed posts

- **A ring where the keyboard is.** Upstream hides every outline.
  `focusRingCss` (`ours/brand/brand.style.tsx`) gives one back to buttons,
  links, tick boxes and lists, only when they are reached from the keyboard;
  the clickable `div`s get theirs from `ours/a11y/keyboard.choice.ts`.
- **No zooming on iPhones.** An iPhone zooms the page when a field under 16px is
  tapped. `phoneFieldsCss` (same file) makes fields and the post editor 16px on
  iPhones and iPads only.
- **Back doesn't lose a post.** While the post editor is open, the browser's or
  phone's Back closes what is on top (a sheet, a picker), and for the editor
  itself asks first, as its own close button does. Reloading or closing the tab
  asks when a new post has words or media, or a saved one was changed
  (`ours/editor/leave.guard.ts`).
- **Why a post failed** is written in its editor
  (`ours/calendar/failed.post.notice.tsx`), in the words of the calendar card's
  hover text, which a phone can't show.

## Sending a post once

A post must not go out twice, go out without the owner knowing, or stay
missing without a word. Our code for this sits in
`libraries/nestjs-libraries/src/ours/publishing/` and
`apps/orchestrator/src/ours/`.

- **A record per send** (`post.send.ts`, table `ours_post_send`). Every send
  claims its record before the request that publishes. A run that finds a claim
  it did not finish never sends again. If the platform gave a post ID, it is
  used. If not, the post is marked as failed and the owner is asked to look at
  the channel before trying again.
- **Which requests publish** (`SendRules`, the optional `sending` member of a
  provider). A lost answer or a server error on one of them is never retried. A
  clear "too busy" is, by the workflow. Reads and uploads keep upstream's
  retries. A provider without `sending` is claimed when it is called. Add
  `sending` when switching on a platform. `starts` is for a platform where that
  request only starts the post, so a refusal after it is believed. YouTube
  needs its own rule before it is switched on: an upload that was cut off can
  be resumed, but now ends with "it may already be live".
- **Posts in several parts** (stories, albums, threads in one call). Once a
  part is live, a failure of the rest says so, and never that the post didn't go
  out. A provider without `sending` calls `partSent()` after each part.
- **Our workflow** (`ours/post.workflow.v1.ts`, started through `POST_WORKFLOW`
  in `send.outcome.ts`). It replaces upstream's `postWorkflowV113` for posts
  saved from now on. Runs that started on an older version finish on it, and
  their sends use the same record. A repeating post moves to ours when its
  owner next saves it, or when the hourly search finds it without a run.
  Saving a repeating post ends its old series. If the scheduler can't be
  reached at that moment, that happens as soon as it is back (`post.run.ts`).
- **Late posts** (`late.post.ts`). A one-off post more than two hours late (for
  example after a long outage) is not sent. It is marked as failed and the owner is told.
  A repeating post skips that date and carries on with the next.
- **Changes while sending.** Moving, editing or deleting a post in the seconds
  it is being sent is refused, and the owner is asked to check it in a few
  minutes. A change and a send that start together can't both go through: the
  change writes the post in a RepeatableRead transaction, and the send touches
  the same row before it publishes. Keep to that for any new way to change a
  scheduled post: put the check and the write in `asOneStep` (tested in
  `post.send.race.spec.ts`).

Once our workflow is on `main` it is frozen, like upstream's: a change needs a
new version, and `POST_WORKFLOW` pointed at it. When an upstream release
brings a newer post workflow, keep ours running, read what theirs changed, and
bring it into our next version if we want it.

## Sandbox channel

A pretend channel for testing and demos without platform approvals.

- Enable with `SANDBOX_CHANNEL_ENABLED=true` (backend and orchestrator). Off by default.
- Connect it from "Add channel" → "Sandbox (test only, never publishes)". It
  asks only for a name, stored as `Sandbox · <name>`.
  The live site hides it there (`sandbox` in `HIDDEN_PROVIDERS`, since
  30/12/2026); a Sandbox channel that is already connected keeps working.
- Posts go through the normal scheduler. When the workflow fires, the provider
  records the post (log line `[SANDBOX - NOT PUBLISHED]`) and returns a release
  link to `/sandbox/<postId>`, our own page that says plainly nothing was
  published. No network call is made.
- Labelled everywhere a Sandbox post shows (`ours/sandbox/sandbox.markers.tsx`):
  the post editor's shared preview, calendar rows ("Test only, never
  publishes" in the day and list views, a "Sandbox" badge in the week and month
  cells), the post preview and its shared view, and the Sandbox post page.

## More platforms (hidden until approved)

Upstream's YouTube and Pinterest channels are ready to switch on, each still
in `HIDDEN_PROVIDERS`. Bluesky is switched on (19/12/2026), and WordPress and
Listmonk since 21/12/2026; none of them needs an approval. DEV is ready and
waits for a first checked article. These are swapped for ours by one
marked line each in `integration.manager.ts`:

- `ours/youtube/youtube.provider.ts`: asks Google for three scopes only
  (`userinfo.profile`, `youtube.readonly`, `youtube.upload`), the set we put
  through Google's verification.
- `ours/bluesky/bluesky.provider.ts`: the connect form asks for a Bluesky app
  password, with hints, instead of the main password.
- `ours/wordpress/wordpress.provider.ts`: the same for a WordPress application
  password. Also stops a post with attached media or comments, which upstream
  leaves out of the article.
- `ours/devto/dev.to.provider.ts`: the connect form says where to get the key.
- `ours/listmonk/listmonk.provider.ts`: connects with an API user that can't
  read the server's settings, and with an address ending in "/". Also stops a
  post with attached media or added posts, which upstream leaves out of the
  email.

Pinterest is upstream's, unchanged. Which platforms to offer, in what order,
and the steps for each: `ours/docs/platform-review/more-platforms.md`.

## Business profile

An owner enters their website and gets a profile they can check and edit.
Screen: `/business-profile` (menu: "Business profile"). Code:
`libraries/nestjs-libraries/src/ours/{crawler,profile,ai}/`,
`apps/backend/src/ours/`, `apps/frontend/src/ours/profile/`.

How it works:

1. **Crawl** (`WebsiteCrawler`): the homepage plus up to 10 same-site pages,
   about/services/contact first. Follows robots.txt, refuses private and local
   addresses (checked on every redirect), 10 s and 2 MB per page.
2. **Clean** (`cleanHtml`): visible text only. Scripts, styles, comments,
   menus, hidden and screen-reader-only text are removed, and lines that read
   like instructions to an AI are replaced with a marker. Email addresses
   hidden by Cloudflare's email obfuscation are decoded.
3. **Extract**: Claude reads the pages, marked as untrusted, and returns claims
   with a source URL and an exact quote for each. Without `ANTHROPIC_API_KEY` a
   rule-based demo extractor runs instead, and the screen says "Demo mode".
4. **Ground** (`groundExtraction`): a claim is kept only if its quote really is
   on a page we read (and, for phone, email, name and social links, the value
   is in the quote). Everything else is dropped, and the field shows "Not found
   on your website".
5. Every AI call's tokens and cost are logged per organisation in `ours_ai_usage`.

Owner edits are saved as "Added by you" and survive "Read my website again".
The build runs in the background in the backend process and the screen polls
it. A build stuck for more than 10 minutes (for example after a restart) is
marked as failed so the owner can try again.

**No website.** An owner with no profile yet, or whose first website read failed
with nothing saved yet, can choose "Enter my details instead" and type their
business name and one thing they do or sell (`POST /ours/business-profile/manual`).
Nothing is fetched, no AI is used and no website read is counted, but the plan
or trial must still be running. Both details are saved as "Added by you", which
is enough for a first week of posts, and a later website read keeps them. Such a
profile starts clean with no website address (stored empty) and no pages, so a
failed initial address is never kept as a source or next target and the screen
never calls it read or a demo. When earlier saved details already exist on a
failed profile, manual replacement is refused so prior facts are never mixed or
lost. A read the owner has moved on from (it timed out, another started, or they
entered their details) saves nothing and gives its read back. Browser test:
`ours/e2e/tests/owner-profile.spec.ts`.

**Saving onto the right profile.** `GET /ours/business-profile` and profile
write responses also return `organizationId` and `context` (one opaque value for
which business it is and which version of its profile, or that it has none yet).
The screen sends `context` back on every write. If the backend sees a different
business or version when it checks the request, it returns 409 before checking
the plan or timing out a website read. The context is required on `/manual` and
`/keep` and optional on `/build` and `PUT /fields/:key` for older screens.
A later conflict during a first plan check can still start the trial clock.
The website read itself is refunded if the conditional write loses that race.
`POST /ours/business-profile/build` checks the stored version before and after
DNS validation and starts the build conditionally (unique create when empty, or
matching status and `updatedAt`), returning any claimed allowance ticket once on
conflict with no crawl or AI work. A field edit is also saved only onto the
version it was based on. The screen fetches fresh state on mount, keys its SWR
cache by the signed-in organisation with reconnect revalidation off, and fails
closed (requiring a page reload) if another tab switched business on mount,
polling or "Show the latest version". Forms (including "Read my website again")
pin the context they opened on; at 409, retries on the stale form (including
Enter submission) stay disabled until the owner explicitly chooses "Show the
latest version", keeping typed input on screen if that refresh fails transiently.
When reading the website again fails and any earlier details exist (even partial
ones), "Keep my saved details" (`POST /ours/business-profile/keep`) returns to
them unchanged — restoring the earlier source website address (or empty for a
manual profile) so the failed address is never kept as the next target — with no
allowance, AI or trial, and every field editable on the profile afterwards.

| Variable | Used by | Default |
|----------|---------|---------|
| `ANTHROPIC_API_KEY` | backend: AI extraction | empty (demo extractor) |
| `OURS_AI_MODEL` | backend | `claude-opus-5-5` |
| `OURS_CRAWLER_ALLOW_PRIVATE` | backend: lets the crawler read localhost (dev and browser tests only, never in production) | off |


## Weekly posts (captions)

The owner gets a week of posts written from their business profile, and
approves each one. Screen: `/captions` (menu: "Weekly posts"). Code:
`libraries/nestjs-libraries/src/ours/captions/`,
`apps/backend/src/ours/captions.controller.ts`, `apps/frontend/src/ours/captions/`.

How it works:

1. **Plan** (`caption.plan.ts`): the week starting next Monday, one post a
   weekday, each written for as many platforms as the plan includes
   (connected ones first) from the platform list `CAPTION_PLATFORMS`:
   Facebook, Instagram, LinkedIn, X, Threads, Bluesky, Google Business
   Profile, Pinterest, Tumblr, Mastodon, Telegram and Discord. Each has its
   own posting time, style, character limit and hashtag, link and contact
   rules, in the organisation's time zone (`OURS_DEFAULT_TIMEZONE`, default
   `Europe/London`). The facts are the profile's claims (website or owner),
   each with an id. Tone of voice comes from the profile, or "friendly, clear
   and professional" when it was not found.
2. **Write**: Claude gets the facts inside `<untrusted_business_profile>` and
   must cite the fact ids each caption uses. Without `ANTHROPIC_API_KEY` a
   template-based demo writer runs, and the screen says "Demo mode". A thin
   profile gives fewer days rather than padded posts.
3. **Check** (`groundCaptions`): a caption is kept only if it cites real facts
   and every number, price or percentage, email, web address, @handle and
   offer, award or quality word ("free", "best", "award-winning" and so on) is
   in the profile. Anything else is dropped, and the screen says how many.
4. **Approve**: each caption shows "Waiting for your approval". "Approve and
   schedule" creates one upstream post (`PostsService.createPost`, type
   `schedule`) at the planned time, after upstream's own checks
   (`PostsService.validatePosts`). Only Sandbox channels are accepted unless
   `OURS_REAL_CHANNEL_POSTS=true`. With it on, the screen shows "Where posts
   go": one channel per platform in the week, the business's own first, and
   a post is accepted only on a channel of its own platform (or a Sandbox
   one). The platform list fills in the post settings upstream needs (for
   example X's "who can reply"), Discord asks which Discord channel and
   Pinterest which board (upstream's own lists, `POST
   /integrations/function`), and Instagram and Pinterest posts need their
   graphic. "Approve all" names the accounts and says real ones publish for
   real. Captions that are not approved are never scheduled.

Writing runs in the background in the backend process (like the profile
build) and the screen polls it; a week stuck for 10 minutes is marked as
failed. Each AI call's cost is logged under the feature `captions`.

**Starting a week for the right business.** `GET /ours/captions` and
`POST /ours/captions/write` also return `organizationId`, the signed-in
session's business. "Write next week's posts" sends the business the screen
showed as `organizationId` (required); the session still decides the
business. When the two differ (switched in another tab or window, even as the
request is sent) the backend refuses with a 409 carrying
`businessSwitched: true` before anything else happens: no profile read, no
week of allowance used, no week claimed. A page from before this check sends
no business and gets a 400 asking for a reload, so it starts nothing. The
screen keys its SWR cache by the signed-in organisation, accepts a week only
when its `organizationId` matches, keeps a write's answer only under the
business it was sent for (however late it arrives, even after the tab moved
on to another business), sends one write at a time, and on a mismatch shows
"Reload this page" as the profile screen does. Other refusals (plan limits,
a week already written) show as before. A start whose answer never arrives is
not retried for the owner: the screen says it couldn't confirm, looks again,
and shows the week if it started.

| Variable | Used by | Default |
|----------|---------|---------|
| `OURS_DEFAULT_TIMEZONE` | backend: caption posting times | `Europe/London` |
| `OURS_REAL_CHANNEL_POSTS` | backend: approving onto the business's own channels, not only Sandbox ones | off (`true` turns it on) |

### Reviewing the week (Milestone 5)

The same screen is the review screen. While a post waits for approval the
owner can:

- **Edit** it in their own words (`PUT /ours/captions/:id/text`, platform
  length limits). Owner wording is their own claim, so it is never removed,
  but details the profile doesn't have (numbers, prices, links and so on, the
  same check as step 3) are shown as "Check before approving".
- **Rewrite** it (`POST /ours/captions/:id/rewrite`, optional note of up to
  300 characters). One caption is written again from the profile as it is
  now, and goes through the same check; if it fails, the current version is
  kept. Each caption can be rewritten 5 times (`MAX_REWRITES`), counted before
  the call is made. Each AI call is logged under the feature
  `caption-rewrite`. In demo mode the writer picks another prepared version
  and ignores the note, and the screen says so.
- **Reject** it (`POST /ours/captions/:id/reject`): it is never scheduled, and
  can be brought back (`/restore`).
- **Approve all**: the screen calls the single approve endpoint once per
  waiting post, so each one gets the same checks and plan limit.

After rejecting, the owner can say why with one tap (`PUT
/ours/captions/:id/reject-reason`: wrong topic, doesn't sound like us, not
true, too salesy, something else). It is optional, can be changed, and is
cleared when the post is brought back.

Filters show all, waiting, approved or rejected posts. An approved post no
longer changes here (it is an upstream post by then), but its card follows the
calendar: its time is the calendar post's, and it says when the post has gone
out, didn't go out, was moved back to drafts or was deleted there
(`PerformanceService.calendarPosts`, upstream keeps a post's id when it is
edited). Every card says "Written by AI" (not in demo mode), as the privacy
policy and terms promise. Approval is still
Sandbox-only: see ARCHITECTURE.md "Approval before scheduling".

## Blog posts (B1, off by default)

With `OURS_BLOG_POSTS=true`, the weekly posts screen gets a card for a blog
post for the owner's website. Code: `libraries/nestjs-libraries/src/ours/blog/`,
`apps/backend/src/ours/blog.posts.controller.ts`, `apps/frontend/src/ours/blog/`.

1. **Ask**: "Anything new to tell customers this month?" (optional, up to 600
   characters). The answer is used for that post only, as facts with the
   field `news`, and is offered again if that post fails or is rejected.
2. **Write**: one post with a title (up to about 70 characters), a search
   description (110 to 155 characters) and about 500 to 800 words in headed
   sections, from the profile facts and the owner's news only. General
   common-sense advice is allowed; laws, regulations, statistics, prices or
   claims that aren't in the facts are not. Without `ANTHROPIC_API_KEY` a
   template writer runs and the card says "Demo".
3. **Check**: the Blog Checker (with `OURS_BLOG_CHECKER=true`), then the
   caption hard rules over the title, description and body, plus length and
   bracket-placeholder checks. A post that fails is not shown, and the
   allowance is given back.
4. **Approve**: the owner approves, edits, rewrites (up to 3 times a post,
   counted as rewrites; the version before the rewrites stays one click away) or rejects with a one-tap reason. Approving only marks
   the post ready: the card then offers "Copy post" (formatted, for website
   editors), "Copy as HTML", "Copy as plain text", and the title and search
   description separately. Nothing is published (WordPress publishing is B2).

One post waits for approval at a time. Posts count towards the plan's
monthly blog posts (Starter 2, Growth 4, Pro 8, trial 1) when writing starts;
the plans page lists them only while the feature is on. Costs are logged
under `blog-post`, `blog-rewrite` and `blog-check`. API: `GET /ours/blog-posts`,
`POST /ours/blog-posts/write`, `POST /ours/blog-posts/:id/approve`,
`PUT /ours/blog-posts/:id/words`, `POST /ours/blog-posts/:id/reject`,
`PUT /ours/blog-posts/:id/reject-reason`, `POST /ours/blog-posts/:id/restore`,
`POST /ours/blog-posts/:id/rewrite`, `POST /ours/blog-posts/:id/keep-previous`. Browser test: `ours/e2e/tests/blog.spec.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_BLOG_POSTS` | off | `true` turns blog posts on (card, API and plan line). |
| `OURS_BLOG_CHECKER` | off | `true` runs the Blog Checker. Leave off until the long-post test set (`ours/eval/blog`) passes. |

## Post graphics

Every weekly post gets a graphic in the business's own colour and logo.
Screen: the "Your graphics" panel and a preview on each post in `/captions`.
Code: `libraries/nestjs-libraries/src/ours/graphics/`,
`apps/backend/src/ours/brand.kit.controller.ts`, `apps/frontend/src/ours/graphics/`.

How it works:

1. **Brand kit**: the owner picks a brand colour (a neutral grey until then,
   never our product's colour) and can upload a logo (PNG, JPEG or WebP, up to
   3 MB). The logo is re-encoded as a PNG of at most 600 px, so nothing else
   in the file survives, and kept in `ours_brand_kit`.
2. **Layouts** (`graphic.content.ts`): statement, card, contact details, and
   name and logo. One a day is chosen automatically and is the same on every
   platform that day; the owner can pick another or "No graphic" before
   approving.
3. **Words**: only fixed labels ("Our services", "Find us") and business
   profile values, copied as they are. Too long to fit means not used, never
   shortened. A layout without what it needs falls back to one that has it.
4. **Sizes**: Instagram and Facebook 1080 × 1350 (4:5 portrait), LinkedIn
   1200 × 1200.
5. **Drawing** (`graphic.renderer.ts`): `sharp`, with our bundled font files,
   so it needs no fonts on the server and no image service.
6. **Approval**: the graphic is drawn, saved to the organisation's media
   library (upstream storage) and attached to the scheduled post. Previews
   are never stored.

| Variable | Used by | Default |
|----------|---------|---------|
| `OURS_GRAPHICS_FONT_DIR` | backend: where the graphic fonts are, if not found next to the source | found automatically |


## Photo touch-ups (off by default)

With `OURS_PHOTO_EDITS=true`, the weekly posts screen gets a "Your photos"
panel, and each post waiting for approval can use one of the owner's photos
instead of its graphic. Code: `libraries/nestjs-libraries/src/ours/photos/`,
`apps/backend/src/ours/photos.controller.ts`, `apps/frontend/src/ours/photos/`.

The rule: AI only ever improves a photo the owner took. It never makes up a
photo of the business, its work, its premises or its people.

1. **Add**: the owner ticks "This is my photo to use, and anyone in it is
   happy for it to be posted" and uploads a JPEG, PNG or WebP (up to 12 MB,
   at least 320 px). It is re-encoded as a JPEG of at most 2048 px with no
   metadata, so no location or camera details are kept. Up to 24 photos.
2. **Touch up** (one at a time, up to 5 per photo): better light and colour,
   remove something (the owner says what, up to 200 characters), plain
   background (white or the brand colour), sharper and bigger, or a change
   in the owner's own words (see "Ask for a change" below). Each comes
   with fixed instructions that forbid adding anything or changing what is
   for sale. Google's Nano Banana 3 (`gemini-nano-banana-3`, Gemini API,
   official `@google/genai` SDK) does it when `OURS_GEMINI_API_KEY` is set.
   Without a key a demo editor adjusts the picture with `sharp`, can't remove
   anything, and every result says "Demo touch-up, no AI".
3. **Choose**: the touch-up appears beside the original; the owner picks
   which version posts get, and can switch back at any time.
4. **Use and approve**: on a post, "Use one of your photos". On approval the
   chosen version is fitted to a shape every feed accepts (4:5 to 1.91:1,
   centre crop only when needed), saved to the media library as the post's
   own copy and attached. A touched-up photo sets upstream's `made_with_ai`
   post setting, which Facebook and Instagram turn into their "AI info"
   label; the Sandbox page shows that it was asked for. Demo touch-ups use no
   AI and don't ask for it. Google also adds an
   invisible SynthID watermark to every image it edits.

Touch-ups count towards the plan's monthly photo touch-ups (Starter 10, Growth
30, Pro 60, trial 5; placeholders until priced) when they start, and a touch-up
that fails is given back. So is a light, "remove" or typed change that comes
back just as it went in (`looksUnchanged` in `photo.image.ts`): the owner is
told so and nothing is kept, though its cost is still logged. A faint change is
kept, for the owner to judge. The plans page lists them only while the feature
is on. Each Gemini call's tokens and cost are logged under `photo-edit` (image
output tokens at $30 per million, text and thinking at $7.50, input at $1.50;
about $0.05 to $0.08 a touch-up at 2K). Deleting a photo puts waiting posts
back on their graphic; approved posts keep their copy. Deleting the
organisation's data removes photos and their files.

**Ask for a change** (`OURS_PHOTO_ASK=true` as well). The owner types what
they'd like done, up to 300 characters, from their photo or from the touch-up
they have. The words are checked before the photo editor sees them: Claude
reads the words (not the photo) and either lets the change go ahead or gives
one of eight reasons, each with our own plain message. How a photo looks may
change; people, what the business sells, its work, its premises and any damage
may not, and nothing real may be added. A refused change, or one that couldn't
be checked (it has 45 seconds), never reaches the editor and goes back to the
plan's allowance; as with any touch-up, one whose photo is deleted meanwhile
doesn't. The check's cost is logged under `photo-request-check` (about $0.003).
The editor's own instructions allow the same changes and forbid the same ones,
and pass the words as data: change both together. With no
`ANTHROPIC_API_KEY` a few plain word rules stand in, but only beside the demo
editor: with a Gemini key and no Claude key the typing box stays off. Code:
`photos/checkers/`. Test set: `ours/eval/photo-requests/`.

**Words on your photo** (`OURS_PHOTO_WORDS=true` as well). Up to 80 characters
and, if the owner likes, their logo, at the top or bottom, on a band in the
brand colour or in white on a soft shadow. We draw them ourselves
(`renderOnPhoto` in `graphics/graphic.renderer.ts`), in the bundled font, on
the version posts get, each time a post's picture is made: no AI, no cost, no
touch-up used and no AI label of their own. The stored photo never changes. A
new brand colour or logo counts as a new version of the photo, so a post the
owner approves always carries the picture they saw. A long web address or
handle is made smaller, never split over two lines. Characters the font can't
draw, such as emoji, are refused with a message.

API: `GET /ours/photos` (with the `organizationId` it is for), `POST /ours/photos`
(`{ dataUrl, ownPhoto: true, organizationId }`, refused with 409 for another business),
`POST /ours/photos/:id/edit` (`{ kind, note?, background?, from? }`),
`PUT /ours/photos/:id/version` (`{ version: 'edited' | 'original' }`),
`PUT /ours/photos/:id/words` (`{ text, place, style, logo }`, no text and no
logo takes them off), `GET /ours/photos/:id/image` (the photo as posts show it),
`DELETE /ours/photos/:id`, `PUT /ours/captions/:id/photo` (`{ photoId }`, null
for the graphic). Browser test: `ours/e2e/tests/photos.spec.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_PHOTO_EDITS` | off | `true` turns photo touch-ups on (panel, API, post picker and plan line). |
| `OURS_PHOTO_ASK` | off | `true` adds "Ask for a change". Needs `OURS_PHOTO_EDITS`, and `ANTHROPIC_API_KEY` whenever `OURS_GEMINI_API_KEY` is set. |
| `OURS_PHOTO_WORDS` | off | `true` adds "Words on your photo". Needs `OURS_PHOTO_EDITS`. |
| `OURS_GEMINI_API_KEY` | none | A paid-tier Gemini API key from Google AI Studio. Backend only. Without it, touch-ups use the labelled demo editor. The Gemini API terms allow only paid services for apps used in the UK. |
| `OURS_PHOTO_EDIT_MODEL` | `gemini-nano-banana-3` | The Gemini model that edits photos. |
| `OURS_PHOTO_EDIT_SIZE` | `2K` | Output size asked for: `1K`, `2K` or `4K`. |

Before switching it on for customers: the privacy policy names Google as a
processor of uploaded photos, but also says we never use Google APIs to create
or edit images, so that sentence has to change first.

Before "Ask for a change" goes on as well:

- the privacy policy must say that the change an owner types is sent to
  Anthropic and Google (section 4, photo touch-ups, and the Anthropic and Google
  rows in section 6). It only mentions "your description of what to remove";
- run `ours/eval/photo-requests/run.sh` with the Claude key: no misleading
  change may be let through.

## UK dates in posts (Milestone 6)

When a bank holiday or an occasion like Mother's Day is coming up, the weekly
posts may mention it. Screen: the "UK dates in your posts" panel in
`/captions`, and a "UK date: … Source: …" line on each post that uses one.
Code: `libraries/nestjs-libraries/src/ours/seasonal/`,
`apps/backend/src/ours/seasonal.controller.ts`, `apps/frontend/src/ours/seasonal/`.

How it works:

1. **The calendar** (`uk.calendar.ts`) is written by hand, never generated.
   Bank holidays are copied from GOV.UK (`https://www.gov.uk/bank-holidays.json`)
   per nation. Occasions (Black Friday, Small Business Saturday, Christmas,
   Mothering Sunday, Pancake Day, Valentine's, Easter Sunday, Father's Day,
   Halloween, Bonfire Night, and the national days of each nation) each carry
   the page they were checked against. Remembrance, moon-sighted festivals,
   school holidays and unofficial "awareness days" are left out on purpose
   (see the file's header).
2. **The owner's choices** (`ours_seasonal_settings`): their nation (England
   until they choose; bank holidays differ), dates on or off, and dates they
   skip (skipping applies every year).
3. **Writing a week**: `SeasonalService.factsForWeek` picks the dates in that
   week, plus ones coming up within their lead time (Mothering Sunday 14
   days, a bank holiday 4), at most 3, nearest first. They go to the writer as
   facts with the field `seasonal`, listed apart from the untrusted profile.
4. **Checks** (`groundCaptions`): a caption can cite a date but still needs a
   profile fact; a date's day and date only count for a caption that cites
   it; offer words ("deal", "sale") are still dropped. The writer is told
   never to say the business is open, closed or has something on for a date
   unless the profile says so. Days GOV.UK marks without bunting (Good
   Friday, Battle of the Boyne) are listed but never suggested.
5. **Demo mode** adds one "Coming up: …" post for the nearest kept date.

API: `GET /ours/seasonal`, `PUT /ours/seasonal/settings` (`nation`, `enabled`),
`PUT /ours/seasonal/dates/:key` (`skip`).

**Adding a year** (the occasions run to 31/12/2027, bank holidays to the end
of 2028): copy the dates from the same sources into `uk.calendar.ts`, update
`CALENDAR_CHECKED_ON` and `CALENDAR_COVERS_UNTIL`, and run our unit tests;
they cross-check the dates against each other (Easter, Mothering Sunday,
Pancake Day, weekdays). When the list runs out, the panel says how far it has
been checked.

## Plans and usage (Milestone 7)

Screen: `/plan` ("Plan and usage" in the menu). Code:
`libraries/nestjs-libraries/src/ours/plans/`, `apps/backend/src/ours/plan.controller.ts`,
`apps/backend/src/ours/channel.limit.guard.ts`, `apps/frontend/src/ours/plans/`.

- **Plans and limits** are in `plans.config.ts`. Every price and limit there is
  a **placeholder** to tune. Starter £79, Growth £149, Pro £299 a month, plus a
  free trial for new organisations.
- **What's counted each month** (the billing month: from the day the paid plan
  started, so it resets on the customer's billing date, as upstream does; a
  change between paid plans keeps the date):
  weeks of posts written, posts scheduled, AI rewrites and website reads
  for the profile. Each new schedule counts once per channel, including
  its replies. Weekly approval uses its own single place. Editing or
  moving a queued post on the same channel is free. So are drafts and
  cancellations. Cancelling does not restore the original place.
  Scheduling a published post again takes another place. A post that
  fails when it's due keeps its place (we can't always tell whether the
  platform took it), and scheduling it again on the same channel, from
  the editor or by moving it, is free while the plan is active
  (`PlanService.retry`; the scheduler test still claims, as its ledger
  records every write).
  A calendar save reserves all new places before writing. Each channel
  commits separately. A failed save returns its unused places, while
  channels already saved keep theirs. Connected channels (including
  disabled ones) count as they stand. Failed writing and website reads
  give their places back. A rewrite counts once written, even if the
  owner discards it. Graphics are drawn locally at no cost and have no
  separate limit.
- **Platforms**: a week of posts is written for as many platforms as the plan
  includes (`platforms`: Starter 1, Growth 2, Pro 3, trial 3), taking the ones
  the business has connected first, then Facebook, Instagram, LinkedIn.
- **What a plan leaves out isn't offered.** `GET /ours/plan/features`
  (`PlanService.features`, a read that starts nothing) says whether the
  plan covers weekly posts and website reads. Where it doesn't (Standard),
  the menu leaves out Weekly posts and What worked, the business profile asks
  the owner's questions without offering to read a website, and an old link to
  either page says what the plan covers, with a way to the calendar. The
  plan's own rules are unchanged, and a plan that covers them shows
  everything as before (the two menu entries once the plan is known, or
  can't be read).
- **Fair use**: AI cost logged in `ours_ai_usage` is capped per plan
  (`aiSpendUsd`). The owner sees a fair-use message, never the amount.
- **Trial**: starts the first time an organisation is seen, `OURS_TRIAL_DAYS`
  long (14). Its allowance covers the whole trial. When a trial or paid plan
  ends, new AI work, approvals and new channels stop. The signed-in calendar
  also stops new schedules, immediate publication, retries and republishing.
  Existing scheduled posts still go out. Owners can save drafts, cancel, move
  or edit existing scheduled posts on the same channel. Adding a reply or
  changing to a new repeat interval needs an active plan, even after the
  first publication. A reschedule shows the date the calendar reads back.

Settings (all optional):

| Variable | Default | Meaning |
|---|---|---|
| `OURS_BILLING_MODE` | `off` | `test` lets admins try plans locally. [`autumn-sandbox`](docs/autumn-sandbox.md) connects a single fictional local business to Autumn for trial, plan and shared credit tests. `stripe` uses Stripe (below). `off` directs the owner to email us (`NEXT_PUBLIC_LEGAL_CONTACT_EMAIL`). |
| `OURS_BILLING_MODE=autumn` | | Being built (the move to Autumn billing, [`docs/autumn-billing.md`](docs/autumn-billing.md)): Autumn holds each workspace's plan, trial and usage. Until the move is finished the plan screen behaves as `off`. Needs `AUTUMN_SECRET_KEY`. |
| `OURS_AUTUMN_WEBHOOK_SECRET` | | Secret. Signing secret (`whsec_…`) of Autumn's webhook endpoint, `POST <backend>/ours/autumn/webhook` ([`docs/autumn-billing.md`](docs/autumn-billing.md)). Without it, Autumn's webhooks are refused and Autumn sends them again later. |
| `OURS_AUTUMN_ALLOW_LIVE` | | Must be `true` for `autumn` mode to use a live Autumn key (`am_sk_live_`). Without it only a test key (`am_sk_test_`) works. |
| `OURS_BIGGER_PLANS` | | `true` offers Team, Pro, Ultimate and paying by the year in `autumn` mode, and moving between plans. Anything else offers Standard by the month alone; plans already bought carry on ([The bigger plans](docs/autumn-billing.md#the-bigger-plans)). |
| `OURS_STRIPE_SECRET_KEY` | | Secret. Stripe secret or restricted key. A test key (`sk_test_`/`rk_test_`) shows a "Test payments" notice on `/plan`. |
| `OURS_STRIPE_WEBHOOK_SECRET` | | Secret. Signing secret (`whsec_…`) of the webhook endpoint below. Without it `stripe` mode stays `off`. In `autumn` mode the same endpoint takes only refunds and disputes (`ours/docs/autumn-billing.md`). |
| `OURS_STRIPE_ALLOW_LIVE` | | Must be `true` for a live key (`sk_live_`) to take payments. Any live key without it falls back to `off`. |
| `OURS_STRIPE_PORTAL_CONFIGURATION` | | Verify a separate `bpc_…` ID before offering plan switches. Management always checks the default portal separately. |
| `OURS_SCHEDULER_STANDARD_MODE` | | `live` or `test`, matching the key. On hosted it makes the app recognise Standard subscriptions (renewals, refunds, disputes, cancellations). Keep it set while anyone subscribes. See [Hosted Standard sales](docs/stripe-rollout.md#hosted-standard-sales). |
| `OURS_STANDARD_LIVE_SALES` | | `true` opens hosted Standard checkout, only with a live key. |
| `OURS_STANDARD_TEST_SALES` | | `true` opens hosted Standard checkout, only with a test key (rehearsal, labelled "Test payments"). Both set to `true` closes checkout. |
| `OURS_STANDARD_CURRENCIES` | | Comma-separated currencies hosted Standard may be sold in, such as `gbp,eur,usd`. Each needs a currency option on the Standard price in Stripe, which holds the amounts. A business keeps the currency it first paid in. Unset: the price's own currency only (USD). See [Standard in pounds and euros](docs/stripe-rollout.md#standard-in-pounds-and-euros). |
| `OURS_BILLING_REVIEW_EMAIL` | | Address that gets one email per new billing review entry (identifiers only). Empty: log line only. |
| `OURS_TRIAL_DAYS` | `14` | Length of the free trial. |
| `OURS_CURRENCY` | `GBP` | Currency shown on the cards and required for Stripe prices and payments. |
| `OURS_VAT_REGISTERED` | `false` | `true` shows prices as "+ VAT" with the VAT-inclusive figure. |
| `OURS_VAT_RATE` | `0.2` | VAT rate used when registered. |

Do not set upstream's `STRIPE_PUBLISHABLE_KEY` or `STRIPE_SECRET_KEY`: they
turn on upstream's own billing screens and USD limits, and (since the
09/12/2026 upstream merge) a banner and digest email asking customers to review
Postiz on Trustpilot. Our Stripe code uses only the `OURS_STRIPE_*` names.

Also leave upstream's `AUTOMATIONS_VERIFY_TOKEN` unset: it switches on comment
automations, and Facebook and Instagram connections then ask for extra Meta
permissions (`pages_manage_metadata`, `pages_messaging`,
`instagram_manage_messages`) that our Meta app hasn't been approved for.

Set `COPILOTKIT_TELEMETRY_DISABLED=true` and `MASTRA_TELEMETRY_DISABLED=true`
everywhere the backend runs, your local `.env` included. Upstream's AI helper
(CopilotKit, at `/copilot/chat` and `/copilot/agent`) otherwise sends about
one in twenty of its usage events from the server to `telemetry.copilotkit.ai`
(some also to `api.segment.io`) whenever its chat runs, which needs
`OPENAI_API_KEY`: event names, package versions, counts, the model name and,
when a chat fails, the error message.
Mastra, behind the helper, has its own opt-out reporting to PostHog's US
servers. Neither is in our privacy policy. The live site sets both in
`deploy/cloudflare/wrangler.jsonc`, and `check-controlled-trial.py` refuses a
deploy without them. The helper's browser code makes no such calls on our
domain: its developer console and inspector run only on `localhost`.

### Payments with Stripe (`OURS_BILLING_MODE=stripe`)

The [Stripe adapter](../libraries/nestjs-libraries/src/ours/plans/plan.stripe.ts)
handles Checkout, the portal and payment checks. `PlanService.paymentWebhook`
applies each decision through `applyBillingUpdate`. Keep checkout closed until
the [Stripe rollout checklist](docs/stripe-rollout.md) passes.

- **First payment and upgrades** require a fresh, active subscription with
  `metadata.organizationId`, one eligible item and a fully paid latest invoice.
  One paid allocation to a PaymentIntent or charge must cover the bill.
  Customer, subscription, item, price, period, currency and mode must agree.
  A prorated upgrade needs one new debit and one linked credit. Each credit
  must identify the exact debit on a previous paid invoice, back to the
  original monthly charge (up to two prior invoices).
  The redirect to `/plan?checkout=success` only waits for confirmation.
- **Pending or unverifiable payments** give no new allowance. This includes
  `trialing`, `past_due`, collection on hold, a pending update, a zero bill
  and a payment marked paid outside Stripe. The last allowance, usage and
  billing date stay in place. Payment can arrive later through `invoice.paid`
  without another subscription update. A paid switch keeps that month's use.
  Unsupported changes such as credit-only downgrades need reconciliation or
  a later qualifying paid cycle.
- **Ends** apply without checking a price or payment. `unpaid` and `paused`
  can recover after a verified payment. `canceled` and `incomplete_expired`
  are permanent. Existing scheduled posts still go out.
- **Prices** use `ours_plan_<key>_monthly` for `starter`, `growth` and `pro`.
  Checkout, app-initiated switches and grants require the configured amount
  and currency, matching test or live mode, one licensed unit billed per unit
  every month, and no quantity transformation or custom amount. A purchase
  needs an active price. Archiving alone leaves an existing paid subscription
  valid. Moving a lookup key can break recognition of the old price. Reconcile
  existing subscribers before replacing any price.
- **Switches** require a fresh subscription read and the same payment
  evidence as a grant, including earlier credited invoices. An unresolved
  payment leads to management only. Use a distinct product for each plan.
- **Management** at `GET /ours/plan/billing` is available to admins with a
  linked subscription or a first subscription bound by a signed Checkout
  completion. The latter leaves the trial, usage and closure hold unchanged
  while payment is unresolved. Opening the page checks the subscription
  and customer against the business and billing mode. The default portal
  must be readable, active, allow cancellation and disable subscription
  updates. The app pins that configuration for management, including during
  trial-only rollback. Without a separate ID, Stripe [uses the default
  configuration](https://docs.stripe.com/api/customer_portal/sessions/create)
  for switch confirmations too. Keep switches closed until a separate
  configuration has passed a [hosted confirmation](https://docs.stripe.com/customer-management/portal-deep-links)
  in the intended sandbox. Check the offered products, monthly prices,
  quantity of one and treatment of prorations. Verify a declined switch
  leaves access unchanged and cancellation remains available.
- **Webhook** at `POST <backend>/ours/stripe/webhook` (public app path
  `https://app.kanosena.com/api/ours/stripe/webhook`) needs
  `checkout.session.completed`, `invoice.paid`, `customer.subscription.created`,
  `customer.subscription.updated` and `customer.subscription.deleted`.
  Verify `checkout.session.expired` separately for automatic expiry handling.
  Match the endpoint to the installed Stripe SDK's `2026-02-25.clover` API
  version. Verify delivery and version before rollout. Each event must pass
  the raw-body signature check against `OURS_STRIPE_WEBHOOK_SECRET`.
  A signed paid invoice supplies only a subscription reference from
  `parent.subscription_details.subscription` or the older top-level
  `subscription`. Conflicting or malformed references are ignored. All grant
  evidence comes from fresh reads, including on duplicate deliveries.
  Deliveries handled at the same time, by any number of processes, are
  applied one at a time per organisation, in the order Stripe was read. Each
  notes the organisation's `billingRevision` before reading Stripe, and is
  applied only if no other decision was saved in the meantime. Otherwise it
  reads Stripe again, at most three times, then answers 500 so Stripe sends
  it again. So one read earlier never overrides one read later, whatever the
  servers' clocks say. `ours_billing_subscription` keeps the latest decision
  for each subscription, so a cancellation that finishes before the first
  confirmation is saved still ends the plan. An older subscription read
  before its replacement ended can't reopen the plan. A paid-up read that
  can't be applied (the event names no organisation, or another one, or a
  decision was saved meanwhile) is never applied as live. It is kept once,
  on that subscription's record for the organisation the subscription
  names, before Stripe is read again, so a later conflict, a failed read or
  a retry can't lose it. Recording new live evidence advances the
  subscription's `liveRevision` and the plan's `billingRevision` together
  in the same transaction (without granting access), even when another
  renewal already left `liveRevision` equal to `billingRevision`, so earlier
  unpaid reads retry instead of slipping through if the follow-up read fails,
  and overlapping reads started after the sighting keep the earliest end
  date. On a still-live record holding tentative end evidence (`endedAt`,
  `endedRevision`), a stale or organisation-discovery (`from === undefined`)
  live snapshot that cannot prove recovery (`from === undefined` or
  `from <= endedRevision`) preserves that tentative date while still
  advancing `liveRevision` and `billingRevision` together; only a fresh
  consistent live decision or a stale live read started strictly after the
  tentative end committed (`from > endedRevision`) clears it.
  After a delivery has already retried once, a fresh live read that matches
  the organisation's already-active plan at the latest revision with no
  tentative end coalesces into an applied unchanged decision (still
  advancing both revisions together), so concurrent live deliveries don't
  invalidate each other into 500s. Only a repeat of a decision already
  applied (`decided`) coalesces, and never for a closed business, so a
  paid-up read kept without being applied can't settle a payment page by
  coalescing. Any end of that subscription saved for
  that organisation, by this delivery or another, then ends the free trial
  it replaced. Nothing is kept and `billingRevision` does not advance for a
  pending checkout, a price we don't know, a subscription on record for
  another organisation, a duplicate stale live sighting already recorded on
  a non-terminal ended record at the current revision, or an organisation
  with no plan row. A stale end read started after the subscription was
  last seen live (`from >= liveRevision`) keeps its earlier date as
  tentative evidence (`endedAt`, `endedRevision`) on a still-live record —
  including a legacy currently paid plan matching the exact non-local
  provider and subscription with no billing record yet, seeded via
  `skipDuplicates` with `decided: false` — without revoking access,
  confirming a waiting payment page, touching another business's record, or
  advancing `billingRevision`, so a following cancellation keeps that
  earlier date even if another subscription expired in between, while a real
  recovery clears it. Once a subscription has ended for good (`terminal`),
  a stale live read only restarts its end date when it started after the
  first end was saved (`from > endedRevision`), so an old active read
  delayed past both an unpaid/paused end and cancellation keeps the earlier
  date (while still ending a replaced free trial when never seen live
  before). One read is counted once when an end is dated.
  Residual ordering trade-offs without wall-clock ordering or extra schema:
  if a stale live sighting commits before a concurrent stale end read
  started at the same earlier revision, the end read (`from < liveRevision`)
  cannot be ordered after it and retries from the fresh read; because
  tentative end evidence does not advance `billingRevision`, a live read
  started at that same revision concurrently with the tentative end still
  applies as fresh and clears the tentative date; on a non-terminal ended
  record (`unpaid`/`paused`), an earlier stale live sighting still clears
  `endedRevision` so an interrupted recovery forces in-flight unpaid reads
  to retry; and Stripe keeps no `unpaid_at` timestamp, so an unpaid end is
  dated only when observed before cancellation.
  Read or storage failures return 500 for redelivery. Unverified active
  payments (including unknown prices) are acknowledged with a warning and
  require investigation. Check duplicate subscriptions and ownership errors
  separately.
- **One Stripe customer per organisation**, tagged
  `metadata.organizationId`. When the app finds a live subscription, it
  checks the proposed switch before opening the portal. A failed check
  stops the change without creating a second subscription.
  Paused, cancelled and unpaid subscriptions end the plan on the date
  Stripe ended them, using `ended_at`, or `canceled_at` once
  cancelled, or `trial_end` once paused. Stripe keeps no date for unpaid, so
  that end dates from the first read that saw it, and the date stays the
  same whichever delivery is saved first. Later reads of the same end, a
  cancellation after an unpaid month included, keep its first date until
  a fresh read verifies an active, paid subscription. A plan that ended before
  `ours_billing_subscription` existed (12/12/2026) keeps its end date the
  same way.
- **Legacy subscription ownership (plans from before 12/12/2026):** before
  claiming a first `ours_billing_subscription` row for any business — on an
  applied live or ended decision, a stale or discovery live sighting, a stale
  tentative legacy end, or a subscription the plan moves off — the repository
  checks inside the transaction, under the caller's plan-row lock, whether
  another business's `ours_plan_subscription` row already names that exact
  `(paymentProvider, externalId)` (including legacy active, ended or closed
  plans). Only a boolean conflict check runs: no other business's id or plan
  data is read, returned or logged. A misdirected delivery naming another
  business is refused (`other-organisation`, `held`, or an ignored sighting),
  grants no access, leaves `billingRevision` unchanged, binds no history row,
  settles no waiting payment page, and never stops the legacy owner from
  renewing, replacing or cancelling its subscription. Missing
  `ours_plan_subscription` rows are created lazily inside `applyBillingUpdate`'s
  own transaction (using `trialDays()`) and rolled back on ownership failure or
  a stale read before any plan row existed, so a misdirected notification
  (against a legacy plan row, an existing billing record, or replacement
  history) or a losing first-notification race never creates a plan row or
  starts an unopened business's free trial early. Subscriptions that share
  an `externalId` under distinct `paymentProvider` values do not conflict.
- **A subscription the plan moves off** (a second subscription for the same
  business, or a plan from before 12/12/2026 naming one nothing else knows
  about) goes on record in `ours_billing_subscription` as not over for good,
  unless a record of it is already there, which is left as it is. It can
  still renew, or be unpaid or paused, so deleting the account waits until
  Stripe says it is cancelled or expired. If that subscription is on record
  (or named on a legacy plan row) for another business instead, the plan stays
  on it and an error is logged ("on record for another organisation") for a
  person to work out which business it belongs to.
- **Deleting an account** (Settings, Delete account) is refused while a
  business that goes with it has a payment page whose own outcome hasn't
  come back, a subscription that is live, unpaid or paused (one the plan
  moved off included), or an ended plan not on record as cancelled for good
  (including plans that ended before 12/12/2026). Each Checkout page gets a
  row in `ours_checkout_reservation` just before it opens, tied to a SHA-256
  digest of its Checkout Session id before the owner gets the link (the id
  itself is never stored or logged). A signed `checkout.session.expired` for
  that session settles the row. A signed `checkout.session.completed` for it,
  naming the same business, ties the row to the subscription it started
  (`externalId`, once), and the row settles when a decision about that
  subscription, read fresh from Stripe, has been applied for the same
  business (`decided` on its `ours_billing_subscription` row): at once if
  one already was, or with that decision, in whichever order they arrive,
  across restarts. An unverified payment or unknown price leaves the row
  waiting for a later decision. A subscription event or `invoice.paid`
  can settle only a row that completion tied to that subscription.
  A paid-up read kept without being applied, or a subscription the plan
  moved off, settles none. The last check marks the businesses closed
  (`closedAt`) in the same step, and no payment page opens for them after
  that. A subscription confirmed for a closed business gives it no plan and
  is logged as an error: cancel it and refund.
- **Which businesses go with an account:** each one the owner owns, unless
  another owner can still look after it: their membership isn't disabled and
  their account is activated and not deleted. Ordinary members don't count,
  and the owner's own membership counts even if it is disabled. The last
  check takes the plan row of every business the owner owns, then reads the
  owners and billing, and in one step closes the ones that go and takes the
  owner out of the ones that stay, or does neither. So two owners deleting
  their accounts at once can't each leave the business to the other. If the
  businesses that would go aren't the ones upstream cancelled its own
  billing for a moment earlier (another owner left meanwhile), deletion is
  refused with "We couldn't check billing" and the owner tries again; the
  retry checks the business as theirs alone. A deletion that failed after
  the last check counts the closed businesses as going, so trying again
  finishes it.
- **Before upstream's cancellation** (its inherited billing, called once per
  business that goes) the same check runs again under the same locks, and
  refuses before any cancellation unless the businesses that go are exactly
  the ones the preview found and nothing about their billing stops them. It
  then holds them for this closure attempt alone (`closingBy` on
  `ours_plan_subscription` is the attempt's own random token, not the
  account's id, so two tabs of one account are two attempts): while held, no
  payment page opens, test mode sets no plan, and any other attempt, the
  same account's included, is refused ("We couldn't check billing"), from
  the preview on. Before each of upstream's cancellation calls the check
  runs again and the hold must still be this attempt's, so nothing more is
  cancelled once anything changed. An attempt lets go of, or closes with,
  only its own hold: the last check, a refusal or a failed cancellation lets
  go. A hold lapses after 10 minutes (`closingUntil`) only if no cancellation
  call has started; from the first call it has no `closingUntil` and never
  lapses by itself, since a call that is slow or never answers may still be
  running (see "A business stuck as being closed" below). A business that
  would go but has another owner who isn't activated yet (membership not
  disabled, account not deleted) is refused here and by the preview ("hasn't
  activated their account yet"), so checking again tells the owner the same,
  because activating during upstream's cancellation would leave a business
  with a co-owner and a cancellation. Disabled owner memberships and deleted
  accounts can't come back in the app, so they don't stop it, and a business
  already closed by an earlier attempt goes either way.
- **A business stuck as being closed** (its owner can't pay, and deleting
  the account says "We couldn't check billing"): its plan row has
  `closingBy` set and no `closingUntil`. (One with a `closingUntil` lapses
  by itself then.) That attempt stopped part-way, and one of upstream's
  cancellation calls may still have been running, so nothing lets go of it
  by itself. Before letting go, make sure no request from before is still
  running: every backend instance has restarted or been redeployed since the
  row's `updatedAt` (which is at or after when the hold was taken);
  otherwise wait for that. Check that business's customer in Stripe (and in
  upstream's own billing, if it is ever switched on) in the right mode, and
  reconcile anything left open as below. Then let go of that one hold only,
  in one conditional update: set `closingBy` and `closingUntil` to null on
  that row where `closingBy` is still the token you read, so a newer
  attempt's hold is never cleared. Leave `closedAt` as it is (a closed
  business goes with the next deletion). The owner can then delete their
  account again, or pay. Write down what was checked.
- **Manual expiry checks** remain necessary until delivery of
  `checkout.session.expired` is verified. Changing the endpoint needs separate
  approval. Without delivery a page left unpaid holds deletion until a person checks.
  Nothing here assumes a page has expired after any set time: Stripe decides
  how long each one stays open, and it can be paid until it closes. Pages
  opened before this release, a page Stripe failed to open or whose row
  couldn't be tied to it (no `sessionDigest`), and one completed with a
  subscription that never gets a decision for that business (named by
  another business, or a price we don't know that never changes; logged)
  also wait for a person. So does a subscription the plan moved off that
  Stripe already shows as cancelled or expired: Stripe sends no new event
  for it.
- **Before switching this on (operator prerequisite):** payment pages opened
  before this release have no row in `ours_checkout_reservation`, and plans
  from before 12/12/2026 can name subscriptions nothing is on record about,
  so deletion can't see either of them yet. Nothing in the code pauses
  payments or deletion, so during the cutover stop both on every running
  instance (for example by taking the backend out of service, or refusing
  `PUT /ours/plan` and `POST /user/delete-account` in front of it). Then, in
  Stripe test mode and in live mode, go through every Checkout session that
  is still open or has completed, and every subscription that isn't
  cancelled, and match each to its business: a completed session's
  subscription and every subscription that isn't cancelled must be on record
  for that business (`decided` true once confirmed against Stripe), and a
  session still open must be closed or wait until it is. Also check
  `ours_plan_subscription` for any preexisting duplicate rows naming the same
  non-local `(paymentProvider, externalId)` across more than one business and
  reconcile them (see "Preexisting duplicate legacy subscriptions" below),
  since unconfirmed duplicates fail closed for all affected businesses. Check
  any business left over by hand (below) before its owner can delete their
  account. Only then let payment pages and deletion run again.
- **Closing an account by hand** (the owner emails us): prefer the normal
  path. Confirm the business, its Stripe customer and whether the objects
  are in test or live mode (the key the app runs with decides which one it
  reads; ids from the other mode read as missing). If the owner wants to
  stop paying, cancel the subscription in Stripe (or have them do it in the
  portal), then let the webhook apply it: Stripe's `customer.subscription`
  event is read fresh and, in one step, ends the plan, records the end date
  and the end for good, and settles a payment page that completed with that
  subscription. If the event was missed, have Stripe deliver that
  subscription's latest event to the endpoint again rather than editing
  rows. Never edit only `ours_billing_subscription`: marking a subscription
  `terminal` alone leaves the plan row on the paid plan, so the business
  still has its plan and deletion stays refused, and leaves the end
  undated. If a row must be changed by hand (a subscription the plan moved
  off that Stripe already ended, an existing `ours_billing_subscription` row
  recorded with `decided` false from a sighting or replacement, or one from
  the other mode), reconcile all four against Stripe for that one business,
  together, in one transaction that updates that business's plan row first
  (adding one to `billingRevision` so any in-flight webhook re-reads), and only
  after Stripe shows the subscription cancelled or expired: the
  `ours_billing_subscription` row (`state` `ended`, `terminal` true, `decided`
  true once confirmed against Stripe so any completed payment page settles,
  `observedAt` now, and `endedAt` and `latestEndedAt` set to Stripe's
  `ended_at`); the plan row,
  if it is on that subscription (`plan` `trial`, `trialEndsAt` the same end
  date, `paymentProvider` and `externalId` unchanged); every
  `ours_checkout_reservation` row with no `settledAt`, each matched to a
  Checkout session Stripe shows as expired, or completed with that
  subscription (`settledAt` now, `outcome` `checked`); and nothing open
  left in Stripe for that customer. Write down what was checked. Delete no
  rows. A row whose session can't be found stays as it is and the
  deletion waits, with one exception: a row with no `sessionDigest` (Stripe
  failed to open the page, or the row couldn't be tied to it) can't be
  matched to a session by id. Settle it only after confirming in Stripe, in
  the right mode, that no Checkout session for that business (its
  `client_reference_id` or `metadata.organizationId` is the organisation's
  id) was created from a few minutes before the row's `createdAt` onwards
  that isn't already matched to another row (compare the SHA-256 of each
  session id with `sessionDigest`, for example `printf %s cs_... | shasum -a
  256`), and that no subscription for that business exists that isn't on
  record for it. If any such session or subscription exists, it may be this
  page's: reconcile it first. Only then set `settledAt` now and `outcome`
  `checked`. During the cutover (above), do this only after payments and
  deletion are paused. If a deletion failed part-way, the business stays
  closed to new payments: deleting again finishes it, or clear `closedAt` to
  keep the business.
- **A plan that ended before 12/12/2026** names a subscription with no
  `ours_billing_subscription` row, so deletion is refused ("We couldn't
  check billing") and there is no row to edit. Once Stripe shows that
  subscription cancelled or expired, add its record in one atomic upsert on
  its unique key (`paymentProvider` `stripe`, `externalId` the subscription
  id), never a read followed by an insert, since a webhook for the same
  subscription can write it at the same moment, and with its update half
  limited to a row for the same organisation (in SQL, `INSERT … ON CONFLICT
  ("paymentProvider", "externalId") DO UPDATE … WHERE` the existing row's
  `organizationId` is that business): `organizationId` that business,
  `state` `ended`, `terminal` true, `decided` true (a decision for that
  business, so a payment page that completed with it settles), `observedAt`
  now, and `endedAt` and `latestEndedAt` Stripe's `ended_at`. The plan row
  stays on that subscription as an ended trial. If a row already exists for
  another organisation, change nothing and work out which business it
  belongs to. Do it in one transaction that updates that business's plan row
  first (adding one to `billingRevision`), which takes the same lock
  webhooks wait on and makes a webhook that read Stripe before it read
  again. During the cutover, do this only while payments and deletion are
  paused.
- **Preexisting duplicate legacy subscriptions (manual support response):** if
  two or more legacy `ours_plan_subscription` rows already name the same
  `(paymentProvider, externalId)` with no `ours_billing_subscription` row yet,
  no business can claim the subscription automatically. The existing plan
  can still give access until the records are reconciled. Payment pages
  stay pending and closure is refused. The service logs an ownership error
  for a refused decision or replacement without naming the other business.
  A stale or discovery read can be refused silently.
  1. Confirm in Stripe (in the right mode: test or live) which single business
     owns the subscription (`metadata.organizationId`, customer
     `metadata.organizationId`, Checkout session `client_reference_id`,
     invoices and email).
  2. For the confirmed owner, in one transaction that updates its
     `ours_plan_subscription` row first (adding one to `billingRevision`),
     atomically upsert its `ours_billing_subscription` row on
     `("paymentProvider", "externalId")` (with the update half limited to
     `organizationId` equal to that confirmed owner). Use a fresh confirmed
     decision from `billingUpdateFor` in `plan.stripe.ts`. Record `observedAt`
     at the time of the check and `decided` true only for a confirmed decision.
     If the owner or status is uncertain, a live price is unrecognised,
     or the result is `ignore`, leave the records unchanged and keep
     closure on hold.
     - For a live decision, set `state` to `live`, `terminal` to false and
       `liveRevision` to the new `billingRevision`. Never reopen a record
       already confirmed as terminal.
     - For `paused` or `unpaid`, set `state` to `ended` and `terminal` to
       false. The subscription can recover. Keep account closure blocked.
     - Only `canceled` and `incomplete_expired` are permanent. Set `state`
       to `ended` and `terminal` to true only for those two statuses.

     For an end, use the date returned by the provider adapter. Preserve
     earlier confirmed end evidence as in `endWith` in `plan.repository.ts`.
     Align the confirmed owner's plan and settle only matching, confirmed
     `ours_checkout_reservation` rows. Request a fresh subscription event
     after reconciliation and check that the plan and history agree.
  3. For every non-owner business whose legacy `ours_plan_subscription` row
     wrongly named that subscription, in a transaction locking its plan row
     (adding one to `billingRevision`), remove the wrong subscription link
     (`paymentProvider` `none`, `externalId` null, and the appropriate trial or
     ended state), and check Stripe for any separate customer, subscription or
     open `ours_checkout_reservation` that belongs to that business.
  4. Write down what was checked and delete no billing or checkout history
     rows. During cutover, do this while payments and deletion are paused.
- **VAT:** with `OURS_VAT_REGISTERED=true`, Checkout adds VAT with Stripe Tax
  (`automatic_tax`), so Stripe Tax must be set up with the UK registration
  first. Prices in Stripe stay before VAT ("exclusive").
- **Before any new account, sandbox or live rollout**, follow the
  [Stripe checklist](docs/stripe-rollout.md), including signed `invoice.paid`
  delivery and hosted portal acceptance. Check test and live records in their
  own mode. A missing subscription in one mode can still exist in the other.
  Test rows can block account deletion and have no separate mode marker.
  Reconcile them individually and preserve their history.

To move a customer to a plan by hand while `OURS_BILLING_MODE=off`, set
`plan` on their row in `ours_plan_subscription` (Prisma Studio) to `starter`,
`growth` or `pro`.

API: `GET /ours/plan`, `PUT /ours/plan` (`plan`; answers with `redirect` when the owner must pay first), `GET /ours/plan/billing`, `POST /ours/stripe/webhook` (no sign-in, Stripe-signed).

## What worked (Milestone 8)

Screen: `/results` ("What worked" in the menu). Code:
`libraries/nestjs-libraries/src/ours/performance/`,
`libraries/nestjs-libraries/src/ours/approval/`,
`apps/backend/src/ours/performance.controller.ts`,
`apps/backend/src/ours/direct.posting.guard.ts`, `apps/frontend/src/ours/results/`.

- Each approved post's results are read through upstream's post analytics when
  the owner opens the screen. Sandbox posts report **simulated** results
  (labelled everywhere, repeatable per post).
- A post's day comes from its calendar post, so a post the owner moved counts
  on the day it really went out. Before the first results, the screen says
  when the approved posts are all on the Sandbox (their results will be
  simulated) and that posts made in the calendar aren't counted.
- Until 20 posts have results the screen says there isn't enough to go on and
  nothing changes. After that it says which kinds of post, days and graphics
  did clearly better or worse than the rest (at least 5 posts each, 99% range one side).
- Kinds that did clearly better or worse steer which ideas next week's posts
  use. They never add claims: the business profile is still the only source.
- Posts from the public API, CLI and MCP/agent tools can only be drafts, so
  nothing is scheduled without approval in the app.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_ALLOW_DIRECT_POSTING` | `false` | `true` lets the public API, CLI and MCP/agent schedule posts directly again (skipping approval). Leave off for customers. |

API: `GET /ours/performance`.

## How your posts did (off by default)

Screen: `/post-results` ("Results" in the menu), on every plan. Every post that
went out in the last 7, 30 or 90 days and every channel: views, likes, comments,
shares and clicks, the best first, compared with the same number of days before.
Code: `libraries/nestjs-libraries/src/ours/post-results/`,
`apps/backend/src/ours/post.results.controller.ts`,
`apps/frontend/src/ours/post-results/`.

- Days are the signed-in person's own (`User.timezoneName`), as in the calendar, and
  `OURS_DEFAULT_TIMEZONE`'s for someone who never chose.
- One menu entry for results: while this is on, "What worked" leaves the menu and
  is a tab beside it (`results.tabs.tsx`). Another results page joins with one
  line there.
- A number a platform hasn't given is null in the API and "We don't know" on the
  screen, never 0. Views are never added up across platforms: each counts them
  its own way.
- The numbers come from upstream's `checkPostAnalytics` and are kept in
  `ours_post_result`, one row per post, so the page opens at once. Opening it
  asks the platforms about posts whose numbers are missing or old, in the
  background: at most 30 posts a minute for each business, four channels at once
  and less when a channel stops answering;
  again after an hour while nothing is reported (three days for a post over 30 days
  old), after six hours once it is, and once more when a post is 30 days old. Nothing is asked while nobody looks.
- A platform that can't give numbers says why in `noPostNumbers()` on its
  provider: X while `DISABLE_X_ANALYTICS` is set (each read is paid for), TikTok
  and Google Business Profile. A platform without upstream's `postAnalytics` gets a general sentence.
- Facebook: `ours/facebook/facebook.provider.ts` adds a post's views (times shown,
  as for a reel), comments and shares, and calls upstream's "Impressions" what it is,
  "Unique Impressions" (people reached), with
  the permission upstream's numbers already use. Everything that reads the same
  answer gets them too while this is on: "What worked" (comments and shares), the
  Statistics window, the public API and the assistants' statistics tool. LinkedIn
  Page and YouTube drop a 0 that isn't one (see their providers).
- Sandbox numbers are made up. They show only while the business has no real
  channel, and the page says so.
- A post that repeats is one row, with the numbers for the last time it went out.
  If it also went out in the earlier period, nothing is compared.
- "Up from" and "Down from" show only when, in both periods, we have that number
  for at least 80% of the posts of every channel that gives it. A post of the last
  day without numbers doesn't count against it.
- Before Pinterest is shown to customers: upstream reads only a Pin's last 89 days,
  so an older Pin's numbers come out too low here.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_POST_RESULTS` | off | `true` turns the page, its menu entry and its API on. Adds the table `ours_post_result`. |

API: `GET /ours/post-results/status` and `GET /ours/post-results` (`days`, `sort`,
`channel`, `limit`, `offset`). The phone apps read the same answer, so only add to it.
Browser test: `E2E_POST_RESULTS=on pnpm exec playwright test post-results`, with the
stack started with `OURS_POST_RESULTS=true`, `DISABLE_X_ANALYTICS=true` and
`SANDBOX_CHANNEL_ENABLED=true`.

**Before customers see it: one real Facebook post and one real Instagram post.** All of
this comes from Meta's documents and stand-in answers; no real account was read. Use our
own Page's and Instagram account's posts, at least a day old, with a few likes. It only
reads, and changes nothing at Meta.

1. While the page is still off, open each post in the live calendar and choose Statistics.
   Instagram's views, likes, comments and shares should be the ones Instagram shows under
   the post's insights. Facebook's reactions and clicks should match the Page's.
2. The new Facebook request, once, in Meta's Graph API Explorer with our app and our Page
   chosen: `GET /{page id}_{post id}/insights?metric=post_media_view,post_activity_by_action_type`.
   It should give the post's views, and its comments and shares by name (`comment`,
   `share`). An error, or no `post_media_view`, means every Facebook post would say "We
   don't know" for views, comments and shares: fix `feedNumbers` first.
3. If Facebook gives nothing at all, look at how many likes the Page has: Meta's reference
   says insights are only for Pages with 100 or more. Then small Pages need their
   numbers from the post itself (`shares` and the reactions' total) before this goes on.
4. Switch it on, open Results in our own business straight away, and compare the same two
   posts again, with a reel if there is one. If a number is wrong, set
   `OURS_POST_RESULTS=false` and release again.

## How people find you: searches that matter (D1)

Plan: the "Kanosena 'How people find you': plan" doc (26/11/2026), milestones
D1 to D6. D1 is this part: the Google searches we watch for each business.

Shown at the top of `/results` ("What worked"), only while
`OURS_SEARCH_REPORT=true`. Code: `libraries/nestjs-libraries/src/ours/search/`,
`apps/backend/src/ours/search.controller.ts`, `apps/frontend/src/ours/search/`.
Table: `ours_tracked_search`.

- From the business profile's services and town we suggest searches: local
  ones first ("dog grooming harrogate", "dog grooming near me"), then wider
  topics people search for, each with its average monthly Google searches.
  Brand searches and anything already answered are left out.
- The owner ticks which ones we watch (local ones start ticked), turns down
  the rest, or types in their own. Nothing is watched until they choose.
- The plan sets how many searches are watched at once (`trackedSearches` in
  `plans.config.ts`: trial 10, Starter 10, Growth 25, Pro 50).
- Search data is untrusted input. It only decides what we watch (and, in D3,
  what we write about). It never becomes a claim about the business.
- D1 only builds the list. Checking where the business appears for each
  search is D2.

**Where the figures come from.** With `OURS_DATAFORSEO_LOGIN` and
`OURS_DATAFORSEO_PASSWORD` set, from DataForSEO Labs (`keyword_overview` for
the local searches, `keyword_ideas` for topics; about $0.03 a set of
suggestions). Without them, a **Simulated** provider makes up repeatable
figures for free, and the screen labels them as made up. Every paid call is
logged in `ours_ai_usage` (feature `search.ideas`, provider `dataforseo`, the
provider's own charge), so it shows in `ai-cost-summary.mjs` and counts towards
the plan's fair-use cap. Paid suggestions can be asked for at most once a day
per business.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_SEARCH_REPORT` | off | `true` shows the section and turns on its API. |
| `OURS_DATAFORSEO_LOGIN` / `OURS_DATAFORSEO_PASSWORD` | empty | DataForSEO API login (Basic auth). Backend only. Empty = Simulated figures. |
| `OURS_SEARCH_LOCATION_CODE` | `2826` | DataForSEO country code for demand figures (2826 = United Kingdom; Labs only takes countries). |
| `OURS_SEARCH_LANGUAGE_CODE` | `en` | Language for demand figures. |
| `OURS_SEARCH_MARKET_LABEL` | `the UK` | Finishes "searches a month in …" on screen. |

API: `GET /ours/search`, `POST /ours/search/suggest`, `POST /ours/search/track`
(`{ ids }`), `POST /ours/search/add` (`{ keyword }`), `DELETE /ours/search/:id`.

## Many posts at once (off by default)

With `OURS_MANY_POSTS=true`, a line above the calendar ("Got a list of posts?
Add them all at once") opens `/many-posts`. The owner pastes a list or adds a
spreadsheet, looks through every post, and schedules them with one press. Code:
`libraries/nestjs-libraries/src/ours/many-posts/`,
`apps/backend/src/ours/many.posts.controller.ts`,
`apps/frontend/src/ours/many-posts/`. No table of its own.

- **What it reads.** Pasted text (split at each day, number, dash line, blank
  line or new line), cells copied from a spreadsheet, and `.csv`, `.tsv`, `.txt` and
  `.xlsx` files, up to 100 posts at a time. Column names are forgiving, and
  Buffer's own bulk upload template works as it is. Files are read in the
  browser and never sent to us; only the posts are.
- **What an assistant writes.** A list with an assistant's marks (markdown
  headings, "Caption:", "Here's a week of posts for your café:") is read as a
  week from ChatGPT or Claude: "Monday" becomes the post's day (the next one
  from tomorrow, or in the week its heading names), "Date:" and "Platform:"
  lines are followed, headings, photo ideas and its talk are left out, and the
  screen names each line it left out. A list the owner typed keeps every word,
  except a date or a day that every post starts with ("29 December: Scones
  today.", "Monday: Scones today."): that is when it goes out, and the card says
  it was left out. Days stay in a list with opening hours. One plain week whose
  first day is more than three days off starts with the next day it names, and
  one press puts it back in its own order. Where a weekday isn't its date's,
  the owner chooses between the two.
- **When.** A post keeps its own date. The others take the calendar's next free
  times from tomorrow, by the same rule as "next free time" there: a post a day
  unless the owner chooses every free time, every other day or a week. The card
  of such a post says so when its words mention another day ("We're back on
  Monday 4 January").
- **One last step, for every list.** People write days and times in more ways
  than we can learn, so nothing goes out on our reading alone. "Schedule 8
  posts" opens "Is this right?": how many posts, how often, the first and the
  last day, whether they have days of their own, and every word of every post,
  by day. Its buttons wait a second, so a double-click on the one before is no
  yes, and so do those behind it after "Go back". Above them it says which columns the words and days came from, what was left out,
  which days the list mentions, and which words may not be for posting, such as a note to a colleague. Only
  "Yes, schedule them" there saves anything, at exactly the times shown. The
  notes come from `checked` and `doubts` in `many.posts.read.ts`: a new way to
  write a day belongs in `DAY_SIGNS` there, so that it is pointed out, before it
  is ever read. Drafts skip this step, as nothing goes out.
- **Where.** Every usable channel unless the owner or the list says otherwise. A
  channel that takes only pictures is skipped for a post without one. Channels
  with questions of their own for each post (TikTok, YouTube) stay with the
  calendar.
- **Pictures.** Links are kept in the media library (through the same guarded
  fetch as the public API). File names are matched with photos added together.
- **What waits for the owner.** Anything the calendar would refuse, a day that
  has passed, that we can't read or that isn't the weekday given with it
  (one press takes the date), a missing photo, a channel they don't have,
  a gap such as "[your phone number]". A day or a time we can't read is never
  left to the next free time: that post waits. Some things only the owner can
  say, so the card asks: whether a day in the words ("Monday 9am: Soup is
  on", "Friday night is curry night") is when it goes out, whether "Hi Sam" or "Kind regards" is one of
  the posts, and whether an assistant's last words belong to the last post
  (always asked where such a list ends in a paragraph of its own). A day in a
  column we don't know is asked about too.
  Dates such as 05/01 are day first, except in an American browser in America.
  Rows hidden or crossed out in a spreadsheet are left out, and the screen says
  how many. Of a cell only partly crossed out, the rest is kept and the card
  names what was left out. A post whose day is crossed out asks whether that is
  still when it goes out. Where several sheets of a file hold posts, the owner first ticks
  those that should go out: one may be "Already posted". A hidden sheet, and rows
  with a day but no post, are named as left out. Of two columns with
  different dates, the one named for posting is used ("Publish date", not
  "Date").
  The same words on the same channel (in the list, coming up, or out in the last 90 days) are left out
  unless they say "Post it anyway".
- **Saving.** One post after another through the calendar's own `POST /posts`,
  with its saved-once keys, so plan and trial limits are the calendar's and a
  lost answer never makes a second post. The calendar is looked at again just
  before each one, by one tab of the browser at a time, so a list open in two
  tabs goes out once. Two people saving the same list in the same second on two
  computers can still both save it. When the plan is full the run stops,
  says why and keeps the rest. "Undo all" takes back what hasn't gone out, and
  stops a post the owner has since made repeat. A
  save whose answer never came is looked up by its key first (`/find`), so the
  screen never says a post is off the calendar when it may be on it.
- The list lives in the open page only. A reload starts afresh. Signed out while
  the posts are going out, the page stays (`holdPage` in `signed.out.tsx`), and
  the owner signs in on another tab and carries on.
- **Known limits.** A sheet with a column of words for each channel is read as
  one column for all of them, so the last step has to be read. A channel that is
  connected again while the page is open is only used after a reload. A look at
  the calendar that never gets an answer leaves "0 of 3 done" until the browser
  gives up, and another tab with the same list goes on without it after nearly
  four minutes, so both could save. Sheets named "Week 1", "Week 2" with one
  "Friday" each all take the same Friday.

API: `GET /ours/many-posts`, `POST /ours/many-posts/{times,check,picture,find,undo}`.
Browser tests: `cd ours/e2e && E2E_MANY_POSTS=on pnpm exec playwright test many-posts`
(`E2E_MANY_POSTS=off` with a stack that hasn't got the setting).

| Variable | Default | Meaning |
|---|---|---|
| `OURS_MANY_POSTS` | off | `true` shows the line and the screen, and turns on their API. |

## Guided first week (off by default)

Takes a new owner from sign-up to a first published post: five steps at
`/first-week`, a welcome email, reminders they can ask for, help pages and two
short questions. Settings (`OURS_FIRST_WEEK_*`), rules and how to switch it on:
`ours/docs/guided-first-week.md`. Who gets how far:
`DATABASE_URL="…" node ours/scripts/first-week-report.mjs`.

## Photos into posts (off by default)

An owner chooses photos, presses "Create and schedule", and gets a post a day
on their own channels, from the next day at the earliest. Settings
(`OURS_PHOTO_POSTS*`), rules, cost, the calls the phone apps make too, and how
to switch it on: `ours/docs/photo-posts.md`.

## Deleting data (pre-launch)

Upstream only marks a deleted account's organisation and a disconnected
channel as deleted. Ours then erases the data, so the data deletion page is true:

- **Account deleted** (Settings > Global Settings > Delete Account): our
  business profile, captions, weeks, brand kit, UK date choices, post
  results, owner signals and first-week progress and answers are deleted; upstream's post text, comments, signatures, sets,
  webhooks, auto-post feeds, plugs, error logs and notifications are deleted or
  emptied; uploaded files and approved graphics are removed from storage; stored
  third-party keys and app tokens are hashed or cleared; the organisation is
  renamed "Deleted organisation" and its API key cleared; tags, customer
  names, video clippings and OAuth app secrets are emptied too. Upstream already
  hashes the user's details and the channels' tokens.
- **Channel disconnected**: everything the platform told us about it goes.
  Its tokens and handle are hashed or cleared, its name becomes "Disconnected
  channel", its platform account id is replaced with a random `erased_…` one,
  its stored picture is removed from storage (unless another channel or the
  media library still uses the same file), its provider settings are emptied, and its posts
  (upstream deletes them with the channel) lose their links on the platform
  and their results. The log of its failed posts goes, and so do the notices in
  the bell with a link to one of its posts or with its name (since 29/12/2026;
  a daily sweep also takes those of channels disconnected before then, once no
  channel of that platform is connected). Some others wait for that as well:
  with a name the channel had earlier, with an earlier link of a repeating post
  that was saved again, or written while the channel was being erased. Notices
  about a failed automation (we leave automations off) stay until the account
  is deleted. Connecting the same account again makes a fresh channel.
  Only the login id is kept, as the md5 hash upstream itself keeps for deleted
  accounts, so upstream's free-trial check still recognises it. Channels
  erased before 11/12/2026 (which kept the name and account id) are erased
  again by the next sweep. Their stored pictures, and those of channels of
  accounts deleted before the closure listed them (27/12/2026), can't be found
  any more: the files stay in storage under random names that nothing links to.
- Kept: our AI cost log, plan and usage counters except the sign-up source
  (billing records, no customer content), and the emptied upstream rows other rows point at.
- When: straight after upstream's delete route answers (a global interceptor,
  no upstream edit), when the backend starts, and once a day. Each organisation
  and channel is erased once (`ours_erasure`) and a failed one is retried.
  What is left of disconnected channels is looked for again every time.
- A stored file that can't be removed at the time (one of these, or a photo the
  owner deleted) is listed in `ours_file_removal` and tried again by every
  start-up and daily sweep, and after an account is closed, until it is gone.
  The channel pictures of an account are listed as it closes, because upstream
  clears their links before our sweep. A picture under an older storage address
  (media.steadylamp.com) isn't listed and stays in storage.
  Before each try we look for the file's name in every business's media, photos,
  posts, saved sets, channel pictures, captions and clips. One that is used stays,
  marked `inUse`, and goes once nothing uses it.
  The log says how many couldn't be removed (not the ones in use) and since
  when. If the app stops between deleting a photo's row and its file, the file
  isn't listed.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_ERASURE_SWEEP` | on | `false` turns off the start-up and daily sweep (the erasure straight after a delete still runs). |

The browser test `prelaunch.spec.ts` checks the database directly, at
`E2E_DATABASE_URL` (default: the local dev database).

## Content engine (owner signals and AI cost)

The map of every AI step that writes or checks posts, what it reads and what
it may change, is `ours/docs/content-engine.md`. Every content-engine change
updates it in the same pull request.

**Owner signals (E1).** Each owner action on a post is kept as one row in
`ours_brand_signal`: approved (with whether the owner changed the text),
edited (before and after), rejected, the reason for rejecting, brought back,
and rewrite (before, after and the owner's note). Code writes these, never
AI. Recording a signal never blocks the owner's action: a failure is only
logged. Brand memory (E4, below) learns each brand's
style from them; the owner will see what was learned (E5).

**What each AI step costs.** Every AI call is already logged in
`ours_ai_usage`. To see the cost per step (totals only, no customer content):

```
DATABASE_URL="postgresql://…" node ours/scripts/ai-cost-summary.mjs
node ours/scripts/ai-cost-summary.mjs --days 30 --org <organisationId>
```

**The Checker (E2, off by default).** With `OURS_CAPTION_CHECKER=true`, one more AI call reads each written caption against the profile, claim by claim, and passes it, fixes it once, or drops it, before the usual checks. It also checks AI rewrites, never the owner's own edits. Without an API key a demo Checker passes everything. It stays off until the test set shows it helps.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_CAPTION_CHECKER` | off | `true` turns the Checker on. |
| `OURS_AI_CHECKER_MODEL` | `claude-sonnet-5-5` | The Checker's model. Change it only after a test-set comparison. |

**Brand memory (E4, off by default).** With `OURS_BRAND_MEMORY=true`, a Memory keeper turns the owner's actions on posts into short lessons about how they like posts written (no exclamation marks, no hard selling, say "pop in"). It runs before each week is written, only when there are new actions, in one structured call on Haiku (it matched or beat Anthropic's memory tool and a Managed Agents memory store on our test set, at half the cost). Our code checks every lesson before storing it and refuses facts about the business, lessons without real owner actions behind them, and lessons the owner switched off. Lessons backed by two agreeing actions go to the week writer, rewrites and the Checker as a short brief: a preference, never a source of claims. Without an API key a demo keeper learns two lessons by rule. It ships to live only together with the screen that shows owners what was learned (E5).

**What we've learned (E5).** `/learned` shows the owner every lesson, grouped in their own terms (how posts sound, words they use, what they leave out), with the owner actions that taught it ("You changed … to …"). They can change a lesson, switch it off or back on, delete it, or write one themselves. Their changes are final: the keeper can't edit an owner's lesson, and switched-off or deleted lessons stay hidden so they can't be learned again. A lesson the owner writes gets the same checks as the keeper's, so prices, hours, dates and credentials are turned away towards the business profile. Your posts links to the screen once memory is on; there's no menu entry until memory goes live. API: `GET /ours/brand-memory`, `POST /ours/brand-memory/lessons`, `PUT /ours/brand-memory/lessons/:id`, `PUT …/:id/off`, `PUT …/:id/on`, `DELETE …/:id`. Browser test: `ours/e2e/tests/memory.spec.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_BRAND_MEMORY` | off | `true` turns brand memory on. |
| `OURS_AI_MEMORY_MODEL` | `claude-haiku-5-5` | The Memory keeper's model. Change it only after a test-set comparison. |
| `OURS_MEMORY_KEEPER` | single call | `memory-tool` uses the memory tool keeper instead (for test comparisons). |
| `OURS_MEMORY_AGENT_ID`, `OURS_MEMORY_ENVIRONMENT_ID` | unset | Memory eval only (`ours/eval/memory`, keeper `managed-agents`): reuse an agent and environment made earlier; unset, each eval run makes new ones. The live app never uses this keeper. |
