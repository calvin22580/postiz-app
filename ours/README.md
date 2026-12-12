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

## Brand

The brand is Kanosena (chosen 17/11/2026). It is driven by environment variables:

| Variable | Used by | Default |
|----------|---------|---------|
| `NEXT_PUBLIC_BRAND_NAME` | frontend (build time), backend emails | `Kanosena` |
| `NEXT_PUBLIC_BRAND_COLOUR` | frontend colour tokens (buttons, links, focus), email header band | `#6B3BFF` |
| `NEXT_PUBLIC_BRAND_MODE` | frontend: `light` or `dark` for anyone who hasn't used the sun/moon switch (their choice is kept in upstream's `mode` cookie) | `light` |
| `NEXT_PUBLIC_BRAND_LOGO_URL` | optional image logo; without it the app shows the Kanosena sticker K and the name in Dela Gothic One | empty |
| `NEXT_PUBLIC_SOURCE_CODE_URL` | "Source code" link | our GitHub fork |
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
- **Logo.** Upstream's logo components are swapped for ours by module alias
  (`resolveAlias` in `with-ours.mjs`).
- **Colour.** `brand.style.tsx` overrides upstream's CSS colour variables.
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
| `NEXT_PUBLIC_LEGAL_REVIEWED` | `false`; a record of a solicitor's review, nothing on the pages depends on it |

Provider names and regions in the privacy policy (hosting, email, R2
location, backups) are text in `privacy.policy.tsx`, not settings.

Changing `NEXT_PUBLIC_BRAND_*` needs a frontend restart (it is applied at build
time).

## Dates and time zone

Customers who have not chosen their own settings see UK dates: DD/MM/YYYY, a
24-hour clock, weeks starting on Monday, and the calendar in Europe/London.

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
deleted, and the backend public API, MCP server and OAuth apps are unchanged
(hiding the screens does not switch those off; our own assistant connector,
below, switches upstream's MCP routes off while it is on).

## Assistant connector (Claude, ChatGPT), off by default

Owners can ask Claude, ChatGPT or another connected assistant to save drafts.
“AI assistants” (`/connect-claude`) shows partial previews. The words may be
shortened or formatted differently, and the preview can omit replies and media.
Choose **Open in calendar** to see the saved day in your time zone. Select the
draft at the suggested time on the right channel. If the time has passed,
choose a future time in the editor. Check every word, all replies, links and
media, the destination account and the time before choosing **Schedule** there.
Opening the calendar sends only the day range and view. It never schedules a post.

The connector lives in
`libraries/nestjs-libraries/src/ours/connector`,
`apps/backend/src/ours/connector.controller.ts` and `apps/frontend/src/ours/connector`.

- **Settings.** `OURS_MCP_CONNECTOR=true` turns it on (unset: nothing changes,
  upstream's MCP starts as before). `OURS_MCP_CONNECTOR_PROFILE=false` stops
  the assistant reading the business profile (read-only, on by default, as
  chosen on 09/12/2026). `OURS_UPSTREAM_MCP=true` keeps upstream's MCP
  routes (`/mcp`, `/mcp/:apiKey`, `/mcp-oauth*`) running beside ours; they are off
  while ours is on, because both accept the same OAuth tokens and upstream's
  offers tools we don't (AI images and video, connecting channels, changing
  scheduled posts).
- **Address.** `NEXT_PUBLIC_BACKEND_URL` + `/connector`, so
  `https://app.kanosena.com/api/connector` on the live site.
- **Which apps (checked 09/12/2026).** The page has a tab for each:
  - *Claude* (claude.ai and Claude Desktop, every plan; Free allows one custom
    connector): "Add to Claude" opens Claude's add-connector form with the name
    and address filled in.
  - *ChatGPT* (web only): Plugins > plus > "Add custom MCP server", name,
    address, OAuth, tick "I understand and want to continue", "Create as a
    plugin". There is no link that fills the form in, so "Open ChatGPT" opens
    `chatgpt.com/plugins` and the page shows the address with a Copy button.
    OpenAI gives full MCP, including tools that save things, only to
    Business, Enterprise and Edu (Pro gets read and fetch only; OpenAI's help
    page says nothing about Plus or Free), and the page says so. Reaching every ChatGPT plan means publishing a ChatGPT app through
    OpenAI's review; `OPENAI_APP_CHALLANGE` (upstream's spelling) answers its
    domain check at `/.well-known/openai-apps-challenge` while upstream's MCP
    is off, and the Worker sends that path to the backend.
  - *Other apps*: Le Chat (Mistral), Claude Code, Cursor, VS Code, Gemini CLI
    and the like, with the address. The Gemini app's own custom apps are
    US-only (18+, personal accounts), so they are not offered to UK owners.
- **Sign-in.** Upstream's OAuth server (dynamic client registration, PKCE,
  `pos_` tokens), with our discovery documents and our consent screen at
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
  Only `pos_` OAuth tokens work here, never an organisation API key.
  While the connector is on, a token given to a self-registered app works only
  here: the public API refuses it (`connectorOnlyToken()`, one logged line in
  `public.auth.middleware.ts`), so the consent screen's "it can't change or
  delete scheduled posts" holds. The consent screen names where upstream really
  sends the owner back: the checked address of a self-registered app, or the
  address saved on any other app.
- **Tools.** The assistant can list channels, check their rules, look up
  platform details, read calendar posts and media, check media status and
  upload media from a public link. “Read business profile” returns checked
  facts with sources and style notes when shared. It excludes demo facts.
- **Save drafts for calendar review.** `integrationSchedulePostTool` accepts
  several independent `socialPost` items. Each `postsAndComments` array must
  contain exactly one post. A reply anywhere rejects the entire request before
  any draft is written. The underlying writer saves replies separately, so
  the owner could otherwise open an incomplete draft. Add replies in the editor.
  The tool returns `waiting_for_review`, a signed-in `reviewAt` link to AI
  assistants and any warnings. Clients should refresh their tool definitions
  to replace `approveAt` and the public `previewUrl`.
- **Scheduling.** Saving needs a running plan or trial and uses no scheduling
  allowance. The connector forces draft saves, and the existing direct posting
  gate in `PostsService.createPost` still applies. The old signed-in
  `POST /ours/connector/posts/:group/approve` always returns 410. Only the
  calendar editor handles scheduling and its normal checks.
- **Delete an assistant draft.** The tool and screen can delete a draft saved
  by any connected assistant in this business, including its replies. The
  transaction checks that each row is still an unchanged draft at the write.
  It never cancels a workflow. Avoid deleting while someone has the editor
  open. A stale editor can still submit a save after a deletion.
- **Disconnecting.** "Connected apps" on the same page revokes the app's token
  straight away (upstream's `revokeApp`). Settings > Apps lists it too.
- **Live site.** On since 10/12/2026: `"OURS_MCP_CONNECTOR": "true"` in the `vars` in
  `ours/deploy/cloudflare/wrangler.jsonc` (remove it and deploy to turn it off), and
  `"DCR_VERIFIED_DOMAINS": "claude.ai,claude.com,chatgpt.com,openai.com,mistral.ai"`
  so only those web apps can register a callback (apps on the owner's own
  computer, like Claude Code, still can), then run "Deploy to Cloudflare (ours)".
- **Tests.** Run `pnpm exec vitest run --config ours/vitest.config.mts connector`
  for the controller, tool, repository, calendar link and consent tests. The
  whole sign-in was also run in a browser against a local stack behind a proxy
  that copies the Worker's routing, once each the way Claude, ChatGPT (both
  callback styles), Le Chat and a desktop tool do it: register, consent, `iss`
  and `state` on the way back, token, tools, cancel.

## Sandbox channel

A pretend channel for testing and demos without platform approvals.

- Enable with `SANDBOX_CHANNEL_ENABLED=true` (backend and orchestrator). Off by default.
- Connect it from "Add channel" → "Sandbox (test only, never publishes)". It
  asks only for a name, stored as `Sandbox · <name>`.
- Posts go through the normal scheduler. When the workflow fires, the provider
  records the post (log line `[SANDBOX - NOT PUBLISHED]`) and returns a release
  link to `/sandbox/<postId>`, our own page that says plainly nothing was
  published. No network call is made.
- Labelled everywhere a Sandbox post shows (`ours/sandbox/sandbox.markers.tsx`):
  the post editor's shared preview, calendar rows ("Test only, never
  publishes" in the day and list views, a "Sandbox" badge in the week and month
  cells), the post preview and its shared view, and the Sandbox post page.

## More platforms (hidden until approved)

Upstream's YouTube, Pinterest and Bluesky channels are ready to switch on,
each still in `HIDDEN_PROVIDERS`. Two are swapped for ours by one marked line
each in `integration.manager.ts`:

- `ours/youtube/youtube.provider.ts`: asks Google for three scopes only
  (`userinfo.profile`, `youtube.readonly`, `youtube.upload`), the set we put
  through Google's verification.
- `ours/bluesky/bluesky.provider.ts`: the connect form asks for a Bluesky app
  password, with hints, instead of the main password.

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
  Scheduling again or retrying a failed publication takes another place.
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
| `OURS_BILLING_MODE` | `off` | `test`: admins switch plan on `/plan`, no payment, labelled "Test mode". `stripe`: admins pay through Stripe (below). `off`: the screen asks the owner to email us (`NEXT_PUBLIC_LEGAL_CONTACT_EMAIL`). |
| `OURS_STRIPE_SECRET_KEY` | | Secret. Stripe secret or restricted key. A test key (`sk_test_`/`rk_test_`) shows a "Test payments" notice on `/plan`. |
| `OURS_STRIPE_WEBHOOK_SECRET` | | Secret. Signing secret (`whsec_…`) of the webhook endpoint below. Without it `stripe` mode stays `off`. |
| `OURS_STRIPE_ALLOW_LIVE` | | Must be `true` for a live key (`sk_live_`) to take payments. Any live key without it falls back to `off`. |
| `OURS_STRIPE_PORTAL_CONFIGURATION` | | Optional `bpc_…` id of a customer portal set up for our plans. Stripe's default portal settings are used otherwise. |
| `OURS_TRIAL_DAYS` | `14` | Length of the free trial. |
| `OURS_CURRENCY` | `GBP` | Currency the prices are shown in. |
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

### Payments with Stripe (`OURS_BILLING_MODE=stripe`)

Code: `libs/ours/plans/plan.stripe.ts` (Checkout, portal, webhook checks) and
`PlanService.stripeWebhook` / `syncStripeSubscription`.

- **First plan:** Stripe Checkout, a monthly subscription. The plan changes
  only when Stripe's webhook says the subscription is active, never on the
  redirect back. `/plan?checkout=success` waits for it (up to a minute).
- **Changing plan while paying:** Stripe's customer portal shows the prorated
  amount and confirms. **Card, invoices and cancelling:** the same portal
  (`GET /ours/plan/billing`).
- **Cancelled or unpaid:** at the end of the paid period the plan ends. New
  work stops with "Your plan ended on DD/MM/YYYY…", and posts already
  scheduled still go out (same as an ended trial).
- **Prices** are found by lookup key `ours_plan_<key>_monthly` (`starter`,
  `growth`, `pro`). Checkout refuses if Stripe's amount, currency or interval
  differs from `plans.config.ts`, so a customer is never charged a price we
  don't show. Changing a price means a new Stripe price with the same lookup
  key (`transfer_lookup_key`) and the new amount in `plans.config.ts`.
- **Webhook:** `POST <backend>/ours/stripe/webhook` (on the live site
  `https://app.kanosena.com/api/ours/stripe/webhook`). Events:
  `checkout.session.completed`, `customer.subscription.created`,
  `customer.subscription.updated`, `customer.subscription.deleted`.
  Each is checked against `OURS_STRIPE_WEBHOOK_SECRET`, and the
  subscription is read fresh from Stripe, so order and repeats don't matter.
  It never throws; a failure answers 500 and Stripe retries. A second live
  subscription for one organisation, or a price we don't know, is logged as
  an error for a person to check.
- **One Stripe customer per organisation**, tagged
  `metadata.organizationId`. A new checkout first looks for it and its live
  subscription, so a second click or tab opens the portal instead of a
  second subscription. Paused, cancelled and unpaid subscriptions end the
  plan on the date Stripe ended them.
- **VAT:** with `OURS_VAT_REGISTERED=true`, Checkout adds VAT with Stripe Tax
  (`automatic_tax`), so Stripe Tax must be set up with the UK registration
  first. Prices in Stripe stay before VAT ("exclusive").
- **Going live:** rows still hold test subscription ids; they're treated as
  "none" when Stripe says they don't exist, so nothing needs clearing.
- **Setup for a new Stripe account or sandbox:** one product per plan with a
  monthly GBP price at the plan's amount and its lookup key; a webhook
  endpoint with the events above; the customer portal switched on, with
  "switch plans" listing the three prices. Then set the secrets above and
  `OURS_BILLING_MODE=stripe`.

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

## Deleting data (pre-launch)

Upstream only marks a deleted account's organisation and a disconnected
channel as deleted. Ours then erases the data, so the data deletion page is true:

- **Account deleted** (Settings > Global Settings > Delete Account): our
  business profile, captions, weeks, brand kit, UK date choices, post
  results and owner signals are deleted; upstream's post text, comments, signatures, sets,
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
  and their results. Connecting the same account again makes a fresh channel.
  Only the login id is kept, as the md5 hash upstream itself keeps for deleted
  accounts, so upstream's free-trial check still recognises it. Channels
  erased before 11/12/2026 (which kept the name and account id) are erased
  again by the next sweep. Their stored pictures, and those of channels of
  deleted accounts (upstream clears the link first), can't be found any more:
  the files stay in storage under random names that nothing links to.
- Kept: our AI cost log, plan and usage counters (billing records, no customer
  content), and the emptied upstream rows other rows point at.
- When: straight after upstream's delete route answers (a global interceptor,
  no upstream edit), when the backend starts, and once a day. Each organisation
  and channel is erased once (`ours_erasure`) and a failed one is retried.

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
