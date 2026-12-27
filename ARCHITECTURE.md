# ARCHITECTURE.md

A map of upstream Postiz, first written at **v2.26.0** for planning our milestones and still accurate in outline at the current baseline (see the first line of `UPSTREAM_PATCHES.md`). It is a map, not an audit. Where our own code lives and how to run it: `ours/README.md`. Paths are from the repo root. `libs/` below is short for `libraries/nestjs-libraries/src/`.

## The shape of the system

| Part | Where | Tech |
|---|---|---|
| Frontend | `apps/frontend` | **Next.js 16** app router (upstream's `CLAUDE.md` says Vite, but `package.json` runs `next dev`), Tailwind 3, SWR via `useFetch` |
| API | `apps/backend` | NestJS 11. Controllers only, and the logic lives in `libs/` |
| Background jobs | `apps/orchestrator` | NestJS + **Temporal** workers (workflows and activities) |
| Shared server code | `libraries/nestjs-libraries` | Prisma repositories and services, providers, AI, email, upload |
| Shared UI and helpers | `libraries/react-shared-libraries`, `libraries/helpers` | Translations (`t()`), fetch helpers |
| Data | Postgres via Prisma 6.5 (one schema file), Redis, Temporal (its own Postgres and Elasticsearch) | |

Backend layering is DTO → Controller → (Manager) → Service → Repository, and upstream expects it everywhere.

## Social providers and OAuth

- **One class per platform** in `libs/integrations/social/*.provider.ts`. Each extends `SocialAbstract` (`libs/integrations/social.abstract.ts`) and implements `SocialProvider` (`social.integrations.interface.ts`): `identifier`, `scopes`, `generateAuthUrl`, `authenticate`, `refreshToken`, `post`, and optional analytics and comments.
- **Registration is a hard-coded array**, `socialIntegrationList`, in `libs/integrations/integration.manager.ts`. Milestone 1a added one spread line there for `oursSocialProviders()`, so our providers (Sandbox) need no further upstream edits. `HIDDEN_PROVIDERS` (env, comma-separated identifiers) hides providers from the add-channel screen **without code edits**, which is how we can show only our chosen platforms.
- **OAuth flow:** the frontend asks `GET /integrations/social/:integration` (`apps/backend/src/api/routes/integrations.controller.ts`) for the auth URL. The platform redirects to the frontend route `apps/frontend/src/app/(app)/integrations/social/[provider]/page.tsx` (`components/launches/continue.integration.tsx`), which posts the code to `POST /integrations/social-connect/:integration` (`no.auth.integrations.controller.ts`). Page-picking providers then finish with `POST /integrations/provider/:id/connect`. Tokens are stored on the `Integration` row, encrypted if `ENCRYPTION_PROVIDER` is set. Some providers (Facebook, Instagram, LinkedIn Page) are `isBetweenSteps`, meaning the user picks a Page after OAuth.
- `SocialAbstract.checkScopes` rejects a connection unless **every** requested scope was granted.
- **Per-provider frontend pieces:** settings and preview components in `apps/frontend/src/components/new-launch/providers/<identifier>/`, and an icon in `apps/frontend/public/icons/platforms/<identifier>.png`.
- **Temporal task queues are per provider:** `libs/temporal/temporal.module.ts` creates a worker queue named after each identifier's first segment, so a new provider gets its own queue automatically.

## Posts: creation, scheduling, publishing

1. The calendar UI (`apps/frontend/src/components/launches/`, the editor in `components/new-launch/`) calls `POST /posts` (`posts.controller.ts`, with `@CheckPolicies(... POSTS_PER_MONTH)`).
2. `PostsService` (`libs/database/prisma/posts/posts.service.ts`) writes `Post` rows (one per channel, grouped by `group`) and calls `startWorkflow`, which starts **`postWorkflowV112`** on the `main` queue with id `post_<postId>`.
3. The workflow (`apps/orchestrator/src/workflows/post-workflows/post.workflow.v1.1.2.ts`) sleeps until `publishDate`, then calls activities in `apps/orchestrator/src/activities/post.activity.ts` (`postSocial`, `postComment`, `changeState`, `updatePost`) on the provider's queue. These call `provider.post(...)` and set `Post.state` to `PUBLISHED` or `ERROR` with `releaseURL`.
4. `Post.state` is only `QUEUE | PUBLISHED | ERROR | DRAFT`. There is no "awaiting approval" state.
5. **Workflow rule from upstream:** a workflow in `origin/main` is never edited. Changes ship as a new versioned workflow (hence v1.0.1 to v1.1.2), and activity signatures never change.

Other entry points that create posts: the public API, the MCP / AI agent tools (`libs/chat/tools/integration.schedule.post.ts`), autopost (RSS) and the CLI.

## Organisations, users, permissions

- Prisma models: `Organization`, `User`, and `UserOrganization` (join table with `role`: `SUPERADMIN | ADMIN | USER`, and `disabled`). A user can belong to several organisations.
- `apps/backend/src/services/auth/auth.middleware.ts` reads the `auth` cookie or header (JWT) and picks the active org from `showorg`. Controllers get it with `@GetOrgFromRequest()`.
- Permissions use CASL: `permissions.service.ts` and `permissions.guard.ts` with `@CheckPolicies([action, Section])`. Most checks are **plan limits** (channels, posts per month, team members, webhooks), not roles. **If `STRIPE_PUBLISHABLE_KEY` is unset, every check passes** and the org is treated as `PRO`.
- `Customer` groups channels per client inside one org (agency use).
- Every repository query is scoped by `organizationId`. Our code must do the same.

## Existing AI features

- `libs/openai/openai.service.ts`: OpenAI (`gpt-4.1`, `chatgpt-image-latest`, hard-coded). Generates posts, image prompts, slides and voice, and extracts website text. `fal.service.ts` handles image and video models.
- **Agent / MCP:** Mastra (`libs/chat/`), with tools in `libs/chat/tools/` that can list channels, generate media and **schedule posts directly**. The UI lives at `/agents`, and the `CopilotController` is at `/copilot/*`. `libs/agent/` holds an older LangChain graph.
- Video generation: `libs/videos/`. Clipping: RunPod.
- **Usage metering** is only the `Credits` table (`type` such as `ai_images`), via `SubscriptionService.useCredit` / `checkCredits`. There is **no per-call cost logging**, so FORK_RULES' cost-logging rule needs our own table.
- Gated by the plan flag `ai` in `pricing.ts` and by `OPENAI_API_KEY` being set.

## Billing and plan limits

- `libs/database/prisma/subscriptions/pricing.ts`: hard-coded tiers `FREE / STANDARD / PRO / TEAM / ULTIMATE` with USD prices and limits. `Subscription.subscriptionTier` is a Prisma enum with the same names.
- Stripe: `libs/services/stripe.service.ts` and `payment/` (also RevenueCat). Webhooks go to `POST /payment/:provider` and `POST /stripe`. Billing UI: `apps/frontend/src/app/(app)/(site)/billing`.
- Self-hosted without Stripe keys means no limits (see Permissions).

## Public API

- `apps/backend/src/public-api/routes/v1/public.integrations.controller.ts`, mounted at **`/public/v1`**: posts (list, create, delete), media upload, channels, connect, analytics, video, clipping and debug.
- Auth: `public.auth.middleware.ts` accepts the org's `apiKey` in `Authorization`, or an OAuth token from the built-in OAuth app system (`/oauth`). Rate limited by `API_LIMIT` per hour. Gated by the plan flag `public_api`.
- `apps/sdk` is a JS SDK for it. The MCP server reuses the same services.

## Where our code goes (without editing upstream)

Milestone 1a set the convention: our code lives in folders named **`ours/`**. See `ours/README.md` and `UPSTREAM_PATCHES.md`.

| What | Where | Upstream edit needed |
|---|---|---|
| Server logic (services, repositories, providers) | `libraries/nestjs-libraries/src/ours/<feature>/` (e.g. `ours/sandbox/`, `ours/brand/`) | None |
| Extra social providers | Add to `oursSocialProviders()` in `libs/ours/ours.social.providers.ts` | None. 1a already spreads it into `socialIntegrationList` |
| Post-editor provider components | `apps/frontend/src/ours/sandbox/ours.providers.ts` | None. 1a already spreads it into `show.all.providers.tsx` |
| Our API routes | A new NestJS module, e.g. `apps/backend/src/ours/ours.module.ts`, with controllers under an `/ours/*` or feature prefix | **One line** in `apps/backend/src/app.module.ts` `imports` (made in Milestone 2: `OursModule`) |
| Background jobs | Our own workflow and activity files, e.g. `apps/orchestrator/src/ours/` | One export line in `workflows/index.ts`, and activity registration in the orchestrator module (not yet made) |
| Screens | New routes in `apps/frontend/src/app/(app)/(site)/<feature>/` (1a added `sandbox/[id]`), with components in `apps/frontend/src/ours/` | Menu entries are hard-coded in `components/layout/top.menu.tsx`. Make **one edit** that spreads in a menu array from our own file (made in Milestone 2: `oursFirstMenu()` from `apps/frontend/src/ours/menu/ours.menu.tsx`) |
| Database | One delimited `// ==== OURS ====` block at the **end** of `schema.prisma`. Prisma 6.5 multi-file schemas need a preview flag and new `--schema` paths in upstream scripts, so a separate file costs more edits than it saves | Appending is the edit. Decided in Milestone 2, see "Our database decisions" |
| Branding | `apps/frontend/src/ours/brand/` (`brand.defaults.json`, `BrandStyle`, a build-time rebrand loader via `with-ours.mjs`), and `libs/ours/brand/` for emails | Done in 1a, listed in `UPSTREAM_PATCHES.md` |
| Tests | `ours/vitest.config.mts` (unit), `ours/e2e/` (Playwright) | None |

## Things in upstream that will make milestones 2 to 5 harder

1. **Prisma relations need both sides.** If our table has a relation to `Organization` or `Post`, Prisma requires a back-relation field **on the upstream model**, which is an upstream edit. Choose per table: either plain `organizationId String` / `postId String` columns with no `@relation` (no foreign key; enforce scoping in our repositories), or accept a single logged line per upstream model. Decide once, in milestone 2.
2. **`prisma db push` on start, no migrations.** `pnpm run pm2-run` runs `prisma db push` against the single schema. Our tables must live in that schema, or a push may try to drop them. There is no migration history to lean on for risky changes.
3. **No approval state on posts, and several back doors that publish.** The public API, MCP tools, the AI agent and autopost can all schedule posts straight to `QUEUE`. For "never publish without approval", our drafts should live in our own tables and only become upstream `Post`s once the owner approves. For customers, disable or hide the agent and MCP surfaces (and `public_api` by plan), or route them through our approval step.
4. **AI is hard-wired to OpenAI `gpt-4.1` with no cost logging.** Milestones 2 and 3 should use our own AI client wrapper with per-org cost logging, and should not extend `OpenaiService`. `extractWebsiteText` exists, but it has no sources or citations, so it does not fit milestone 2's "source for every claim".
5. **The UI is calendar-centric.** The editor modal (`components/new-launch/`) is large and provider-driven. The milestone 5 review screen should be our own page that calls `PostsService` after approval, not a modification of the editor. The existing preview and comments page (`(app)/(preview)`) may help with sharing a post for feedback.
6. **Billing is hard-coded** (`pricing.ts` tiers, USD, enum tiers). Milestone 7 will need a careful plan. Note that removing Stripe keys silently lifts all limits.
7. **Menu and providers are arrays in upstream files**, so each needs one logged edit (1a has already made the provider ones).
8. **Upstream moves fast** (v1.0.1 to v1.1.2 post workflows already). Avoid depending on internal method signatures where a public service method exists.

## Our database decisions (Milestone 2, 15/11/2026)

These apply to every model we add from now on.

1. **Where our models live: one block at the end of upstream's `schema.prisma`.** Upstream runs `prisma db push` against that single file on start, with no migrations, so a model kept anywhere else could be dropped by a push. The block starts with an `OURS (2026-11-15)` banner and must stay last in the file. Model names start with `Ours`, and tables are mapped to `ours_*` with `@@map`, so our tables are easy to tell apart in the database. When merging upstream, keep our block after whatever upstream adds.
2. **How our tables link to upstream's: plain id columns, no Prisma `@relation`.** A relation would need a back-reference field on the upstream model (`Organization`, `Post` and so on), which is an upstream edit on every model we touch. Instead our tables hold `organizationId String` (and later `postId String` and similar) with an index, and no foreign key. The rules that come with this:
   - every repository query filters by `organizationId` (FORK_RULES: every query is scoped to the organisation);
   - deleting an upstream row does not cascade to ours. Upstream soft-deletes organisations and posts (`deletedAt`), so this rarely matters, but any clean-up we need is our job, in our own code;
   - joins to upstream data are done in our services with a second query, not with Prisma `include`.

Milestone 2 added `OursBusinessProfile` (one per organisation, `organizationId` unique) and `OursAiUsage` (one row per AI generation call, for cost logging).

Milestone 3 added `OursCaptionWeek` (one row per "write next week's posts") and `OursCaptionDraft` (one row per caption, waiting for approval). A draft becomes an upstream `Post` only when the owner approves it; `postId` then links the two (plain column, as above).

Milestone 4 added `OursBrandKit` (one per organisation: brand colour, and the owner's logo as a small re-encoded PNG in a `Bytes` column) and two nullable columns on `OursCaptionDraft`: `graphicLayout` (null = automatic, `none` = no graphic) and `graphicPath` (the image attached when approved).

### Calendar saves (15/12/2026)

Apply the additive `ours_calendar_save` table and its unique constraint before running the backend with its regenerated Prisma client. Update all backend workers before enabling the new editor. Older editors omit `calendarSaveId` and keep the previous behaviour without retry protection. There is no backfill.

The signed-in editor supplies a fresh lowercase UUID v4 per open editor and channel. Each channel commits its save record together with the post and replies. A failed transaction leaves the ID available. An earlier commit returns 409 on retry, even with different edits. This confirms an earlier write only. It does not confirm workflow delivery or publication.

Keep the record until organisation erasure, including after post deletion or channel disconnection. An open editor has no fixed retry deadline. Store only a generated row ID, organisation ID, integration ID and save ID. Never use a session, post content or settings as the key.

## AI calls (Milestone 2)

- Our AI calls use the official Anthropic SDK (`@anthropic-ai/sdk`, added as a root dependency). They do not go through upstream's `OpenaiService`.
- Every call logs its tokens and cost (USD list prices in `libs/ours/ai/ai.pricing.ts`) to `OursAiUsage` through `AiUsageService.logCall(orgId, feature, usage)`. Use it for every future generation call.
- Model: `OURS_AI_MODEL`, default `claude-opus-5-5`. Without `ANTHROPIC_API_KEY`, the business profile uses a deterministic demo extractor and the screen says so.
- Milestone 3 (captions) follows the same pattern: `CaptionWriter` adapter, Claude or a labelled demo writer, cost logged under the feature `captions`, and a check after the AI (`groundCaptions`) that drops any caption with a detail not in the profile.

## Approval before scheduling (Milestone 3)

Captions live in our own tables until the owner approves one. Approval calls upstream's `PostsService.createPost` (type `schedule`) for that single caption, so the normal scheduler and workflows take over from there. Approval accepts a Sandbox channel, or with `OURS_REAL_CHANNEL_POSTS=true` a channel of the caption's own platform, and nothing else in our code creates posts.

Milestone 5 (review screen) kept the Sandbox-only rule on purpose, until the developer apps were approved. Real channels came on 11/12/2026 behind `OURS_REAL_CHANNEL_POSTS` (off by default), still in one place, `CaptionService.getChannels`. The post settings each platform needs (for example Instagram's post type, X's "who can reply"), whether it needs a picture, and anything the owner picks from the channel's own list (a Discord channel, a Pinterest board, through upstream's `/integrations/function`) are data in our platform list (`CAPTION_PLATFORMS`), so no provider check appears in generic code. Upstream's `PostsService.validatePosts` still runs before anything is scheduled, and its message is shown to the owner. A caption is either waiting, approved (it has an upstream post and no longer changes in our tables) or rejected (never scheduled, can be brought back). Edits, rewrites and rejections only apply while a caption is waiting, enforced in the repository's `where` clause, so they can't race an approval.

## Post graphics (Milestone 4)

- Drawn on the server with `sharp`, which upstream already uses, so there is no paid image service and no new dependency. Shapes are SVG; text is rendered by Pango from our bundled Plus Jakarta Sans font files (`libs/ours/graphics/fonts`, OFL), so the output does not depend on fonts installed on the server.
- Four fixed layouts (`graphic.content.ts`): statement, card, contact details, name and logo. Sizes per platform: Instagram and Facebook 1080 × 1350 (4:5), LinkedIn 1200 × 1200.
- Every word on a graphic is a fixed label or a business profile value copied as it is. A value too long to fit is never shortened; a shorter fact or a simpler layout is used instead.
- Previews are drawn on demand (`GET /ours/captions/:id/graphic`) from the current profile and brand kit, so nothing is stored until approval. On approval the PNG is saved through upstream's `UploadFactory` storage and `MediaService.saveFile` (the same path upstream's generated images take) and attached to the post's `image` list.


## UK dates (Milestone 6)

- The dates are data in our code (`libs/ours/seasonal/uk.calendar.ts`), each with a source URL, not fetched at run time: the cloud and production networks may not reach GOV.UK, and a hand-checked list can't change under us. Bank holidays were copied from GOV.UK's JSON feed; occasions from Office Holidays, PublicHolidays.com and Small Business Saturday UK, and cross-checked by unit tests (Easter-based and weekday-based rules).
- Only the owner's choices are stored (`ours_seasonal_settings`: nation, on/off, skipped keys).
- Dates reach the caption writer as facts with the field `seasonal`, so the existing grounding and the "Based on…" line keep working. A caption still needs a profile fact; a date's numbers only support a caption that cites it.

## Plans and usage (Milestone 7)

- Our plans sit beside upstream's billing, not inside it. Upstream's tiers are a Prisma enum (`SubscriptionTier`) with USD prices in `pricing.ts`, and its limits only run when `STRIPE_PUBLISHABLE_KEY` is set (which also switches on upstream's billing screens). Changing either would be an upstream edit, so our prices (GBP, pence) and allowances are in `libs/ours/plans/plans.config.ts`, and which plan an organisation is on is in our own `ours_plan_subscription` table.
- Usage is counted in `ours_usage_counter`: one row per organisation, month (`YYYY-MM` in the business's time zone) and metric. A unit is taken with one conditional `updateMany` (`used < limit`) before the work starts, the same pattern as the M5 rewrite cap, and given back when the work fails. The trial uses one period (`trial`) for its whole length.
- The AI cost already logged in `ours_ai_usage` is a hidden fair-use cap per plan; the owner never sees an amount.
- The channel limit runs on upstream's own "add a channel" routes through a global guard in our module (`ChannelLimitGuard`, `APP_GUARD`), which reads upstream's existing `@CheckPolicies([Create, CHANNEL])` metadata. No upstream file changed. It skips the routes that finish a connection already counted (OAuth callback, page picker), as upstream's guard does, and also checks `POST /integrations/public/connect/:token` (connection links, which upstream checks in the handler). Disabled channels count, since they can be enabled again without connecting anything.
- Limits answer with HTTP 403, never 402: upstream's frontend answers 402 by opening upstream's billing page.
- Payment: `plan.payment.ts` is the seam, `plan.stripe.ts` the Stripe provider (`OURS_BILLING_MODE=stripe`), under our own `OURS_STRIPE_*` names so upstream's billing stays off. Checkout for a first plan, Stripe's customer portal for switching, cards and cancelling. Our own webhook (`/ours/stripe/webhook`, outside the sign-in middleware, upstream's `/stripe` untouched) sets `ours_plan_subscription` from the subscription read fresh from Stripe; `externalId` holds the subscription id. An ended subscription puts the row back on an ended trial (`paymentProvider` stays `stripe`, shown as "ended"). Webhooks handled at the same time, in any process, can finish in any order (12/12/2026): each decision locks the organisation's plan row first. Our own `billingRevision` on that row is noted before Stripe is read, and the decision is applied only if no other was saved in between. Otherwise nothing is applied, and the webhook reads Stripe again, at most three times, then answers 500 so Stripe retries. Decisions are applied in the order Stripe was read, not by any clock. Our own `ours_billing_subscription` keeps the latest decision per subscription, so an end is kept even before the first confirmation is saved, and a cancelled (or expired) subscription never gives the plan back. Unpaid and paused ones can come back. An end is dated from Stripe's own `ended_at` (or `canceled_at` once cancelled, or `trial_end` once paused), and from the first read that saw it otherwise (unpaid). Revision positions on the record (`liveRevision`, `endedRevision`) keep that date the same whichever delivery is saved first. Whenever an unapplied live sighting records new live evidence, `liveRevision` and `ours_plan_subscription.billingRevision` advance together in the same transaction without granting access (including on already-live records whose `liveRevision` matches `billingRevision`, clearing any tentative end date, while skipping redundant advances on already-sighted non-terminal ended records, blocked inserts, unsupported prices, or pre-end reads after a terminal end already known live). After a delivery has retried once, a fresh live read matching the already-active plan and subscription at the latest revision with no tentative end coalesces into an applied unchanged update (still advancing both revisions together) to avoid concurrent live-webhook storms; only when that subscription's record is already `decided` and the organisation isn't closed, so a sighting never applied can't settle a payment page. A causally valid stale end read (`from >= liveRevision`) on a still-live record keeps tentative date evidence (`endedAt`, `endedRevision`) without revoking access or advancing `billingRevision`, preserving the earlier end date across intervening unrelated subscription updates and clearing on real recovery. When the plan moves onto another subscription, the one it leaves goes on record for the organisation, as not over for good, unless it already is: plans from before these records were kept name a subscription nothing else knows about, which can still renew, or be unpaid or paused. If that subscription is on record for another organisation instead, the plan stays where it is and an error is logged for a person to look (`held`).
- Account deletion and payment pages (12/12/2026): each Checkout page gets a row in our own `ours_checkout_reservation`, made in one transaction with taking the plan row and only for an organisation not yet closed, before the page exists. It is tied to a SHA-256 digest of the page's Checkout Session id before the link is given out (no new field or metadata goes to Stripe, and the id is never stored or logged). That session's own signed `checkout.session.expired` settles the row. Its signed `checkout.session.completed` ties the row, once, to the subscription it started, and the row settles in the same transaction as a decision about that subscription, read fresh and applied for the same organisation and provider (`decided` on `ours_billing_subscription`), whichever of the two is saved second; both take the plan row first, so either order and a restart settle it the same way. A paid-up read kept without being applied, or a subscription the plan moved off, is no decision, and a subscription event settles only a row a completion tied to it. A page that can't be matched to its outcome keeps deletion refused until a person checks Stripe.
- Who owns what at deletion (12/12/2026): upstream's `getTeam` counts any other owner, so it is no longer used to choose. An organisation goes with the account unless another owner (`SUPERADMIN`) can still look after it: membership not disabled, account activated and not deleted. The deleting owner's own membership counts whether or not it is disabled. The last check (`PlanRepository.closeAccount`) takes the plan row of every organisation the user owns, sorted by id (making a missing one), and only then reads the owners, billing records and unsettled pages. In the same transaction it takes the user out of the ones that stay and marks the rest closed (`closedAt`), or does neither, so a page and a closure can't both get through, and two owners closing their accounts at once can't each leave the business to the other. If the organisations that would go aren't the ones upstream cancelled its own billing for a moment earlier, or the user is no longer an owner of one, deletion is refused (503) and the owner tries again. The same check runs under the same locks right before upstream's cancellation (`PlanRepository.holdAccount`), so no cancellation runs for a business whose owners or billing changed after the preview, and it holds the ones that go so no payment page or test-mode plan starts while upstream cancels; no transaction spans upstream's call. The hold belongs to one closure attempt: `closingBy` is that attempt's own random token, never the account's id, so a second tab of the same account is another attempt and is refused while the first holds a business, and an attempt lets go of (a refusal or a failed cancellation) or closes with only its own hold. The check runs again before each of upstream's cancellation calls and the hold must still be the attempt's. `closingUntil` lets a hold lapse after 10 minutes only until the first call starts; from then it is empty and the hold never lapses by itself, since a call may still be running however long it takes. One left behind by an attempt that stopped part-way waits for a person (ours/README.md). It also refuses (409) a business that would go while another owner's account isn't activated yet, since activating during the cancellation would leave a shared business cancelled, and the preview refuses the same, so checking again is honest. An organisation already closed counts as going, so a retry after a failed removal finishes it. A confirmation for a closed organisation is kept on record without giving the plan back.

## Learning from post performance (Milestone 8)

- Results come from upstream's own post analytics: `PostsService.checkPostAnalytics`, the call upstream's statistics window makes, which asks the channel's provider through the optional `postAnalytics` method of the provider interface. Every provider that implements it works without changes in our code. Labels are mapped to two numbers (`performance.insights.ts`): reach (Reach, then Unique Impressions, Impressions, Views) and interactions (reactions, likes, comments, shares, saves, replies, reposts, quotes, bookmarks, clicks). Ratios and breakdowns ("Engagement", "Clicks by Type") are left out.
- The Sandbox provider (our file) implements `postAnalytics` with made-up, repeatable numbers whose labels all start with "Simulated ". That prefix is how results are marked `simulated`, so no provider check appears in generic code. Simulated results are labelled on every screen, are left out as soon as any real result exists, and only steer captions while `SANDBOX_CHANNEL_ENABLED=true`.
- Stored in `ours_post_performance`, one row per approved caption draft. Collected when the owner opens "What worked" (`GET /ours/performance`): at most 10 provider calls a visit, one at a time, posts whose planned time has passed first; posts with nothing reported are asked again after an hour, measured posts after 6 hours, and none after 30 days from the planned time. No Temporal workflow, so no orchestrator change.
- Statistics: each post is scored against the median post on its own platform, on a log scale. A group (kind of post, weekday, graphic) is compared with all the other posts (Welch's t-test) and is "better" or "worse" only when the whole 99% interval is on one side (99% because one summary makes about twenty comparisons) and both sides have at least 5 posts; nothing is concluded below 20 measured posts. Days use the planned day of the caption, which is wrong if the owner moved the post in the calendar. Platforms are not compared with each other (each posts at its own fixed time, so "best time" would really mean "best platform").
- Kinds of post are worked out from the profile fields a caption cited (UK date, service, highlight, contact, location, about). Kinds that did clearly better or worse go to the caption writer as preferences (`<past_results>` for Claude, idea order for the demo writer). The profile stays the only source of claims and grounding is unchanged. The week stores what it leaned towards (`ours_caption_week.preferences`), shown on the weekly posts screen.

## Approval before posting from outside the app (Milestone 8)

Upstream's public API, CLI and MCP/agent tools all create posts through `PostsService.createPost` with their own `CreationMethod` (`API`, `CLI`, `MCP`). One marked line at the top of `createPost` refuses anything but drafts from those methods (403) unless `OURS_ALLOW_DIRECT_POSTING=true`. Drafts never publish by themselves. A global guard in our module (`DirectPostingGuard`) also refuses `PUT /public/v1/posts/:id/status` with `schedule`, the one API route that schedules without `createPost`. Upstream's autopost and clipping already create drafts only, and the signed-in calendar (`WEB`) is the owner's own action. Deliberately also refused: `type: 'update'` from those methods (it can change the content of an approved post, so `PUT /public/v1/posts/:id/settings` and the MCP post-settings tool answer 403), and upstream's in-app Agent page, whose schedule tool uses `MCP` (the owner gets the refusal as a tool error).

## Hidden upstream screens and data erasure (pre-launch, 16/11/2026)

- Upstream screens a customer shouldn't reach are hidden behind `NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS` (`apps/frontend/src/ours/developer-tools/developer.tools.ts`): Agent, Analytics, Billing and Affiliate leave the menu (one line in `top.menu.tsx`) and their addresses redirect to our screens (one block in `proxy.ts`); the Webhooks tab joins Agents / Dev in being hidden.
- Upstream "deletes" accounts and channels by setting `deletedAt` (plus hashing identifiers on account deletion). Our `ErasureService` (`libraries/nestjs-libraries/src/ours/erasure/`) finishes the job, so the data deletion page's promise holds. It runs from a global interceptor straight after upstream's delete routes succeed (`POST /user/delete-account`, `DELETE /integrations`, `DELETE /public/v1/integrations/:id`; upstream's unauthenticated enterprise delete route is left to the daily sweep), at start-up and daily (in-process timer rather than a Temporal workflow, to avoid three upstream edits in the orchestrator; safe with several backends because it is idempotent). A channel reconnected and disconnected again is erased again (its `deletedAt` is later than its erasure record). A disconnected channel keeps its name and internal id, so a reconnect revives it cleanly. Rows other rows point at are emptied rather than deleted, so no upstream foreign key blocks it. Each target is recorded in `ours_erasure` once done. Never erases an organisation that isn't marked deleted. The "what still needs erasing" and "which files still need removing" lookups are the only queries in our code not scoped to one organisation (system sweep); every write is. A stored file that couldn't be removed, or that another business still uses, is listed in `ours_file_removal` and looked at again by every full sweep; so are the channel pictures of an account that closes, written down in the closure's own transaction because upstream clears their links next.
