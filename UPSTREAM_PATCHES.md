# UPSTREAM_PATCHES.md

Every upstream file that differs from the upstream release we are based on, one row per file. See FORK_RULES.md for the rules.

Based on upstream release: **v2.30.0** (commit 9b382b32, tagged 18/12/2026, merged 19/12/2026).

This file is checked. `ours/scripts/upstream-patches.spec.ts` runs with our unit tests and fails unless:

- every upstream file that differs from the tag above has exactly one row under "Current patches", and every row names a file that differs;
- every such file carries a dated `OURS (YYYY-MM-DD)` marker, except the few under "Files that cannot carry a marker";
- our Prisma models are one `OURS` block appended after upstream's `schema.prisma`, every model in it named `Ours…`.

The spec skips, saying why, when the tag isn't fetched (`git fetch upstream --tags`). `node ours/scripts/upstream-sync.mjs --check` runs the same check on its own.

How to keep it true:

- A row describes the patch as it is now, not a changelog. When you change a patch, rewrite its row and its "Last changed" date. Git history and the "History" section below keep the past.
- A file that goes back to matching upstream (for example after a merge) loses its row. Add one line to the history instead.
- After merging a new upstream release, update the "Based on" line above, then run the spec: it lists every row that needs adding, removing or updating. The full procedure is in `ours/README.md` ("Merging an upstream release").

## Current patches

Footprint at 19/12/2026: 85 files (83 text files and the two favicons), 2,255 changed lines (+1,733 −522): 888 are our schema block, 77 the lockfile and 1,290 the other 81 files. `git diff --stat v2.30.0 -- <file>` gives the size of each patch.

### Repository root

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `CLAUDE.md` | 15/11/2026 | 15/11/2026 | `@FORK_RULES.md` as the last line, with a dated OURS comment above it, so our rules load in every session. Upstream's own text is untouched. |
| `README.md` | 19/12/2026 | 19/12/2026 | A marked notice at the top: Kanosena is a modified version of Postiz by Gitroom under AGPL-3.0, modified by us since 15/11/2026, with pointers to this register and the `ours/` directories (AGPL section 5(a), see `AGPL_COMPLIANCE.md`). Upstream's text below it is untouched. On a conflict, keep upstream's README and put the block back at the top. |
| `.coderabbit.yaml` | 19/12/2026 | 19/12/2026 | Five marked lines plus a two-line header: automatic reviews on (upstream had them off, so CodeRabbit skipped every PR), `review_status: true` (it says when a review is skipped), `language: en-GB`, `poem: false`, and `FORK_RULES.md` added to the code guidelines. Our review rules live in our own `REVIEW.md`, which CodeRabbit reads by default. On a conflict, take upstream's file and reapply the five marked values. |
| `.gitignore` | 09/12/2026 | 09/12/2026 | One marked line: `node-compile-cache/` (Node's compile cache, which the dev tools write in the repo root). |
| `package.json` | 15/11/2026 | 15/11/2026 | Adds `@anthropic-ai/sdk` 1.8.0 for our AI calls. |
| `pnpm-lock.yaml` | 15/11/2026 | 19/12/2026 | Follows `package.json`. Side effect: upstream's `@copilotkit/runtime` has an optional peer on `@anthropic-ai/sdk`, which resolves to 1.8.0 instead of 0.57.0. No upstream code imports the Anthropic SDK. On a conflict, take upstream's lockfile and run `pnpm install` rather than hand-merging. |

### Backend (`apps/backend/src`)

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `apps/backend/src/app.module.ts` | 15/11/2026 | 15/11/2026 | Import plus `OursModule` in `imports` (our API routes, guards and interceptors). |
| `apps/backend/src/main.ts` | 09/12/2026 | 09/12/2026 | `await startConnector(app, startMcp)` in place of `await startMcp(app)`. With `OURS_MCP_CONNECTOR` unset it just calls `startMcp(app)`. With it on, our assistant connector serves `/connector`, and upstream's MCP routes stay off unless `OURS_UPSTREAM_MCP=true`. |
| `apps/backend/src/api/routes/auth.controller.ts` | 14/12/2026 | 14/12/2026 | Keeps `routeAuth`'s whole result so a successful first trial sign-in sends the existing `onboarding` header with `business-profile`. The body and reload header are unchanged. |
| `apps/backend/src/api/routes/enterprise.controller.ts` | 14/12/2026 | 14/12/2026 | One line: `trialChannels.assertAllowed` before enterprise OAuth. |
| `apps/backend/src/api/routes/integrations.controller.ts` | 14/12/2026 | 21/12/2026 | `GET /integrations/available`, the signed-in workspace's channel catalogue (`trialChannels.offered`: platforms in `OURS_RESTRICTED_PROVIDERS` are named "(limited until review)" with the connector's explanation as their tooltip). `assertAllowed` before OAuth, instance lookup and Telegram and Moltbook setup (four lines). `?review=1` on the channel list skips the background scope repair while an assistant draft is reviewed. |
| `apps/backend/src/api/routes/no.auth.integrations.controller.ts` | 14/12/2026 | 19/12/2026 | Two lines: `assertAllowed` rechecks the workspace from the saved state before authentication (before upstream's other-browser 428), and on extension reconnect. |
| `apps/backend/src/api/routes/oauth.controller.ts` | 14/12/2026 | 15/12/2026 | The assistant connector's consent: the `kanosena_connector` marker and choice go to `connectorConsent` and `reviewedApproval`, which check the displayed account, business, session and registered tools before a code is issued. The token request forwards `resource` and `scope`, checked only for connector codes. Denials and other OAuth clients are unchanged. |
| `apps/backend/src/api/routes/posts.controller.ts` | 12/12/2026 | 17/12/2026 | Signed-in group reads, saves and date changes go through our `CalendarService` (scheduling allowance, session-bound assistant drafts, approval of the original editor text). `Cache-Control: private, no-store` on group reads. |
| `apps/backend/src/api/routes/public.controller.ts` | 15/12/2026 | 15/12/2026 | Share links read `getPublicPreview` (the public thread policy) instead of every child row. |
| `apps/backend/src/api/routes/users.controller.ts` | 12/12/2026 | 19/12/2026 | Four marked lines in `cancelBillingAndDeleteAccount` (both deletion routes): hold the organisations before upstream's cancellation, recheck before each cancellation call, release this attempt's hold if one fails, and pass the checked organisations and hold to `deleteAccount`. Upstream's cancellation is untouched. |
| `apps/backend/src/public-api/routes/v1/public.integrations.controller.ts` | 14/12/2026 | 14/12/2026 | One line: `assertAllowed` before OAuth or instance lookup. |
| `apps/backend/src/services/auth/auth.service.ts` | 12/12/2026 | 19/12/2026 | Owner-invite activation: links sign a short-lived account binding while `OURS_OWNER_INVITE` is on, `activate()` uses our `verifiedActivation` (keeping upstream's type checks), matches the same inactive account and skips tracking and newsletter for private links, and those emails use private delivery. Login takes a new trial owner's one-use profile reminder. With the connector on, each login gets a distinct JWT ID. |
| `apps/backend/src/services/auth/public.auth.middleware.ts` | 09/12/2026 | 15/12/2026 | Import plus one marked block: while the connector is on, a token of a self-registered app (DCR) gets 401 from the public API, with an explanation. |

### Orchestrator (`apps/orchestrator`)

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `apps/orchestrator/src/activities/post.activity.ts` | 16/12/2026 | 21/12/2026 | No workflow and no activity signature changes. A missing platform ID fails only the unsent comment, never its published parent, and no blank release ID is looked up. The Facebook Page guard runs before dispatch, queued comments and pending finalisation, receipts are protected from late failures, approved media are not rewritten, comments pass their organisation to media refresh, and timeout notices use neutral wording. |
| `apps/orchestrator/tsconfig.build.json` | 17/12/2026 | 17/12/2026 | Excludes `src/ours/facebook.test.store.ts` (a Vitest helper) from the production build, avoiding TS4023. |

### Shared server code (`libraries/nestjs-libraries/src`)

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `libraries/nestjs-libraries/src/chat/tools/integration.schedule.post.ts` | 15/12/2026 | 15/12/2026 | `previewUrl` (same key) is `assistantReviewLink(...)`, a signed-in review link, instead of the public preview; its two descriptions say so. Upstream's widget fields are kept. |
| `libraries/nestjs-libraries/src/database/prisma/automations/automation.service.ts` | 17/12/2026 | 17/12/2026 | Skips automated replies and messages to a destination on hold (`ordinaryDeliveryAllowed`). |
| `libraries/nestjs-libraries/src/database/prisma/database.module.ts` | 12/12/2026 | 14/12/2026 | Registers our `PlanRepository` (shared with `UsersService` for account closure), `TrialChannelRepository` and `TrialChannelService`. |
| `libraries/nestjs-libraries/src/database/prisma/integrations/integration.repository.ts` | 17/12/2026 | 17/12/2026 | Connection create, page selection and upsert run inside `standardConnection` (Standard plan check, serialised with billing) and `connectionWrite` (rotates the supervised workspace generation). The repository type widens to the two extra models. |
| `libraries/nestjs-libraries/src/database/prisma/integrations/integration.service.ts` | 14/12/2026 | 14/12/2026 | Injects `TrialChannelService` as `trialChannels`. Checks the stored channel before manual reactivation and page lookups, and the channel on API, assistant and saved connection links. |
| `libraries/nestjs-libraries/src/database/prisma/oauth/oauth.repository.ts` | 15/12/2026 | 15/12/2026 | Connector-only reads and writes delegate to our helpers: grant revision, conditional replacement, enabled membership (ID and creation time only) and the cloud code exchange `where`. |
| `libraries/nestjs-libraries/src/database/prisma/oauth/oauth.service.ts` | 14/12/2026 | 16/12/2026 | Connector codes and tokens: bound to the consenting membership, the approved tools and the reviewed revision; never refreshed, never accepted for userinfo or upstream access. Cloud code exchange is conditional and keeps upstream's encryption, client and PKCE checks. Ordinary OAuth keeps upstream's behaviour. |
| `libraries/nestjs-libraries/src/database/prisma/organizations/organization.repository.ts` | 14/12/2026 | 14/12/2026 | Optional transaction client on the owner and organisation create, so public trial sign-up records its origin in the same commit. |
| `libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts` | 12/12/2026 | 17/12/2026 | Optional Calendar transaction for a channel save and a date change. Standard scheduling check and Page-approval fence on schedule, retry, status changes, media refresh and cancellation. Failed comment writes keep a confirmed parent published. Public preview and comment reads are team-scoped and policy-filtered. A web save that reuses another channel's group leaves that thread alone. |
| `libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts` | 16/11/2026 | 21/12/2026 | `assertDirectPostingAllowed` at the top of `createPost` (API, CLI and MCP can only make drafts unless `OURS_ALLOW_DIRECT_POSTING=true`). Optional Calendar callbacks around channel writes and date changes. Public preview and comments go through the policy above. Assistant reads don't write media repairs. Organisation passed to media refresh and public draft promotion; media refresh uses only that organisation's media records (`ownMedia`), a record not found is left out while the rest still refresh, and the refreshed list is saved only when the organisation is known. |
| `libraries/nestjs-libraries/src/database/prisma/schema.prisma` | 15/11/2026 | 21/12/2026 | One `OURS` block appended at the end with every model and enum of ours (`Ours…`, tables `ours_*`). No upstream model or column changed. Decisions: ARCHITECTURE.md ("Our database decisions"). |
| `libraries/nestjs-libraries/src/database/prisma/users/users.service.ts` | 12/12/2026 | 12/12/2026 | Injects `PlanRepository`. `getOrgsToDeleteForAccount` and `deleteAccount` run `ours/erasure/account.deletion.ts` (which organisations go is decided under lock), plus three marked methods for the controller's hold, recheck and release. |
| `libraries/nestjs-libraries/src/dtos/posts/providers-settings/all.providers.settings.ts` | 15/11/2026 | 15/11/2026 | One spread line in `allProviders()` so validation accepts `__type: 'sandbox'`. |
| `libraries/nestjs-libraries/src/dtos/posts/providers-settings/tumblr.dto.ts` | 11/12/2026 | 11/12/2026 | `@ValidateIf((o) => o.title)` on `title`: the form sends `""` for an empty title, which `@IsOptional` doesn't skip. Drop it if upstream fixes this. |
| `libraries/nestjs-libraries/src/emails/node.mailer.provider.ts` | 26/11/2026 | 26/11/2026 | The plain-text part is `emailPlainText(html)` instead of the raw HTML. |
| `libraries/nestjs-libraries/src/integrations/integration.manager.ts` | 15/11/2026 | 11/12/2026 | `...oursSocialProviders()` (Sandbox, env-gated), and our providers in place of upstream's with the same identifiers: LinkedIn Page (no OpenID Connect), YouTube (three scopes), TikTok (review scopes, "Only me" until audited), Discord (named after the owner's server) and Bluesky (asks for an app password). Upstream's imports are left in place. |
| `libraries/nestjs-libraries/src/integrations/social.abstract.ts` | 16/12/2026 | 16/12/2026 | An optional `checkResponseError` hook, called before generic HTTP retries. Providers without it are unchanged. |
| `libraries/nestjs-libraries/src/integrations/social/gmb.provider.ts` | 09/12/2026 | 09/12/2026 | Display name "Google Business Profile" instead of "Google My Business". The `gmb` identifier is unchanged. |
| `libraries/nestjs-libraries/src/integrations/social/instagram.provider.ts` | 19/11/2026 | 19/12/2026 | Profile picture `''` when Instagram has none. On `media_publish` only, errors 2207032 and 2207051 are reconciled by probing that container before any retry. A confirmed publish without a media ID is reported as such (no guessed IDs or links), and comments and insights need a media ID. Upstream's newest-media guess and its caption log (`igPublishedMediaId`, `igLogRecentMediaMatch`) are removed. |
| `libraries/nestjs-libraries/src/integrations/social/tumblr.provider.ts` | 11/12/2026 | 11/12/2026 | `TUMBLR_USER_AGENT` is our `appUserAgent()`, not "Postiz/1.0". |
| `libraries/nestjs-libraries/src/integrations/social/wordpress.provider.ts` | 11/12/2026 | 11/12/2026 | `WORDPRESS_USER_AGENT` is our `appUserAgent()`, not "Postiz/1.0". |
| `libraries/nestjs-libraries/src/integrations/social/x.provider.ts` | 11/12/2026 | 11/12/2026 | `like.read` is asked for only when `DISABLE_X_ANALYTICS` is unset (only the like-count plugs use it, and our deploy turns them off). |
| `libraries/nestjs-libraries/src/services/email.service.ts` | 15/11/2026 | 12/12/2026 | Subject and body through `rebrandText()`, our email frame (`oursEmailLayout`, upstream's if it returns null), and an optional `privateDelivery` flag that keeps recipients and provider errors out of logs. |

### Shared UI (`libraries/react-shared-libraries`)

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `libraries/react-shared-libraries/src/helpers/variable.context.tsx` | 12/12/2026 | 21/12/2026 | Four optional yes/no fields: `googleLoginHidden`, `registrationClosed`, `publicTrials` and `aiHelper` (upstream's OpenAI helpers can answer). A layout that doesn't pass the first three gets upstream's behaviour; one that doesn't pass `aiHelper` hides those helpers. |

### Frontend (`apps/frontend`)

| File | Since | Last changed | What our patch does |
|------|-------|--------------|---------------------|
| `apps/frontend/next.config.js` | 15/11/2026 | 15/11/2026 | The config is wrapped in `withOurs()` (build-time rebrand and our module aliases, see `ours/README.md`). |
| `apps/frontend/postcss.config.mjs` | 15/12/2026 | 15/12/2026 | Our PostCSS plugin runs before Tailwind to drop the wallet adapter's remote font import. |
| `apps/frontend/public/favicon.ico` | 15/11/2026 | 11/12/2026 | Asset swap: our brand mark (same name and size). |
| `apps/frontend/public/favicon.png` | 15/11/2026 | 11/12/2026 | Asset swap: our brand mark (same name and size). |
| `apps/frontend/public/postiz.svg` | 15/11/2026 | 11/12/2026 | Asset swap: our brand mark, with an OURS comment inside the SVG. |
| `apps/frontend/src/proxy.ts` | 16/11/2026 | 19/12/2026 | `keepMode` writes the light/dark choice to upstream's `mode` cookie. Signed-out Checkout and AI assistant returns go through login with only a fixed return path (`checkoutLogin`, `assistantsLogin`). Typed addresses of hidden upstream screens redirect to ours (`hiddenScreenRedirect`). |
| `apps/frontend/src/app/(app)/layout.tsx` | 15/11/2026 | 21/12/2026 | `<BrandStyle />` in `<head>`, the body's mode from the `mode` cookie (light by default) instead of a fixed `dark`, three yes/no props on `<VariableContextComponent>` from `ours/sign-in/sign.in.config.ts`, and `aiHelper` from our `openAiHelpersOn()` (`OPENAI_API_KEY` set). |
| `apps/frontend/src/app/(app)/(preview)/p/[id]/page.tsx` | 20/11/2026 | 21/11/2026 | `<LogoTextComponent />` (our wordmark) in place of the Postiz logo and inline wordmark, and `<SandboxPreviewMarker />` above the post. The unused `SafeImage` import is left in place. |
| `apps/frontend/src/app/(app)/auth/layout.tsx` | 15/11/2026 | 10/12/2026 | `<OursAuthPanel />` in place of upstream's user-count claim and testimonials, `<OursAuthLinks />` on phones, and a `dark contents` wrapper so the dark-only sign-in screens stay dark. |
| `apps/frontend/src/app/(app)/auth/page.tsx` | 10/12/2026 | 12/12/2026 | `<OursRegistrationClosed />` under "Registration is disabled", and `<TrialRegistration />` when public trials are on. |
| `apps/frontend/src/app/(app)/auth/return.url.component.tsx` | 14/12/2026 | 14/12/2026 | The login and trial forms keep their return address in this tab only: nothing copied to shared storage, and `takeLoginReturn()` on login. |
| `apps/frontend/src/app/(app)/integrations/connect/layout.tsx` | 09/12/2026 | 09/12/2026 | `dark` on the page wrapper (a dark-only screen in a light-by-default app). |
| `apps/frontend/src/app/(app)/integrations/social/layout.tsx` | 09/12/2026 | 09/12/2026 | `dark` on the page wrapper. |
| `apps/frontend/src/app/(app)/oauth/authorize/layout.tsx` | 09/12/2026 | 09/12/2026 | `dark` on the page wrapper. |
| `apps/frontend/src/components/auth/forgot-return.tsx` | 19/12/2026 | 21/12/2026 | Two marked changes. The reset form validates with our `OursForgotReturnPasswordDto` (12 to 64 characters, up to 72 bytes, as at sign-up) instead of upstream's 3-character minimum; `ResetPasswordRuleInterceptor` applies the same rule on the API. And the success message shows only when the API answers `reset: true`: upstream showed it before checking, so a used, replaced or expired link looked like a successful reset, and a network error or a reply that was not JSON left the button loading. The answer is now read by our `oursResetRefusal`, which never throws. Anything but a reset sets a root form error, clears the loading state and keeps the form, and our `OursResetLinkNotice` (one marked import, one marked element) explains it: for `reset: false`, the password has not changed, with a link to request a new one; for any other failure, something went wrong, please try again. |
| `apps/frontend/src/components/auth/login.tsx` | 12/12/2026 | 14/12/2026 | Google sign-in, the "Continue With" heading and the "or" divider sit in our wrappers (`OursIfGoogleSignIn`, `OursIfSocialSignIn`), and the sign-up link is `OursSignUpLink` with `OursSignUpLabel` ("Ask for early access" or "Start a free trial" while sign-up is closed). |
| `apps/frontend/src/components/auth/register.tsx` | 12/12/2026 | 12/12/2026 | The same Google, heading and divider wrappers as `login.tsx`. |
| `apps/frontend/src/components/autopost/autopost.tsx` | 16/12/2026 | 21/12/2026 | A failed create or edit request, including a network failure, shows a warning unless the layout already explains it (`needsSaveWarning`). A new autopost's "Autogenerate content" starts at `useAiHelper()` (our `ai/ai.helper.tsx`) instead of Yes, so without `OPENAI_API_KEY` it starts at No, which the API accepts. Without the key, "Autogenerate content" and "Generate Picture?" are wrapped in our `OursIfAiHelper` and left out (unless already saved as Yes, so they can be switched off), with our one-line `OursAiHelperOffNote` in their place. |
| `apps/frontend/src/components/billing/first.billing.component.tsx` | 15/11/2026 | 15/11/2026 | `<DeveloperIconComponent />` only when `showDeveloperTools()`. |
| `apps/frontend/src/components/launches/add.provider.component.tsx` | 14/12/2026 | 21/12/2026 | Channel choices from `/integrations/available`, and a message when there are none. OAuth links are checked by our `connectionLink` before opening or copying, and a failed copy says so. Channel tiles have a minimum height of 100px instead of a fixed one, so a long name such as "LinkedIn Page (limited until review)" makes its row taller instead of overflowing. |
| `apps/frontend/src/components/launches/calendar.tsx` | 21/11/2026 | 21/12/2026 | Sandbox badge on rows, the verified assistant draft highlighted in the day view, assistant cards kept out of drag and drop and the public preview, a reschedule that waits for the server, deletions confirmed per Calendar root (`deleteCalendarPosts`), and a post dropped on a Month day keeps its time of day (`calendarDropDate`; ten minutes from now if that time has passed today), and if that time passes while upstream's "already published" question is open, the new time is shown to accept before it is sent (`recheckDropDate`). |
| `apps/frontend/src/components/launches/helpers/date.picker.tsx` | 21/12/2026 | 21/12/2026 | One import line: `Calendar` and `TimeInput` come from our `ours/calendar/time.input`. Our `Calendar` is Mantine's; where upstream gives it no month (the desktop popover) it opens on the selected date's month instead of today's, and moves to it whenever the selected date moves to another month, so editing a January post in December no longer picks December days (the phone sheet, which passes its own month, is unchanged). Our `TimeInput` is Mantine's, left alone while the owner types, then redrawn from the stored time once focus leaves the box or a calendar day moves it, so the desktop "Pick time" box shows the time that will be queued (01:30 on the spring clock-change day shows 02:30). On a conflict, take upstream's line and swap the import back. |
| `apps/frontend/src/components/launches/helpers/isuscitizen.utils.tsx` | 15/11/2026 | 15/11/2026 | `defaultClock()` in the fallback chain: 24-hour clock from our default locale. |
| `apps/frontend/src/components/launches/helpers/use.integration.list.tsx` | 15/12/2026 | 15/12/2026 | The list path goes through `reviewListPath` (no scope repair while reviewing). |
| `apps/frontend/src/components/launches/tags.component.tsx` | 21/12/2026 | 21/12/2026 | Add New Tag hands the editor the post's tags as `{ label, value }` pairs, as ticking a tag does (one line). Upstream handed over the raw tag rows, which the save looks up by label, so updating a post after creating a tag lost the new tag and the ones already on it (QA R06-003; upstream main has the same bug). |
| `apps/frontend/src/components/launches/launches.component.tsx` | 21/12/2026 | 21/12/2026 | One marked import: `GeneratorComponent` is our `OursGeneratorComponent` (`ours/ai/generator.tsx`), upstream's post generator button inside `<OursIfAiHelper>`, so it is left out without `OPENAI_API_KEY`. Also: `<SandboxChannelName />` in place of the bare channel name in the calendar's channel sidebar: a Sandbox channel's name gets a truncating line of its own and a "Test only" badge under it, so a renamed Sandbox channel still says it is a test. Other channels render the plain name as before. |
| `apps/frontend/src/components/launches/menu/menu.tsx` | 21/12/2026 | 21/12/2026 | The channel menu's Delete confirmation is `deleteChannelWarning(t)` (`apps/frontend/src/ours/calendar/channel.delete.ts`): it says the channel's scheduled posts, drafts and published record leave the calendar for good, and that published posts stay on the platform. One import and one argument; the dialog and the deletion are unchanged. |
| `apps/frontend/src/components/launches/polonto.tsx` | 21/12/2026 | 21/12/2026 | The design tool's "AI Img" tab also needs `useAiHelper()` (our `ai/ai.helper.tsx`), so it is left out without `OPENAI_API_KEY`. |
| `apps/frontend/src/components/launches/select.channels.tsx` | 21/12/2026 | 21/12/2026 | The same `<SandboxChannelName />` inside the name cell of the calendar's channel filter dropdown (desktop). |
| `apps/frontend/src/components/layout/continue.provider.tsx` | 15/12/2026 | 15/12/2026 | The same `reviewListPath` as above. |
| `apps/frontend/src/components/layout/layout.context.tsx` | 18/11/2026 | 21/12/2026 | `showChannelLimit` explains a refused connection before upstream follows a missing link, and the `business-profile` onboarding signal opens Calendar channel setup. Also: `showChannelLimit` explains a refused connection before upstream follows a missing link, the `business-profile` onboarding signal opens Calendar channel setup, and on a 401 (both the usual path and the `NOT_SECURED` logout path) `afterSignedOut` (`ours/editor/signed.out.tsx`) first says the owner was signed out and shows any unsaved editor text to copy: "Stay on this page" keeps the page, "Sign in again" goes to `/auth/login` with a return URL. Without editor text, outside a 401 or in the extension editor, upstream's redirect is unchanged. |
| `apps/frontend/src/components/layout/new-modal.tsx` | 21/12/2026 | 21/12/2026 | One line: `DecisionEverywhere` removes its `decisionModalEmitter` listener when it unmounts. Upstream never did, so each remount of the app layout (for example the client-side round trip to `/integrations/social/...` when connecting a channel with custom fields) added a listener and every "Are you sure?" opened once per listener, the extra copies live but answering nothing. Also: `DecisionEverywhere` removes its decision listener when it unmounts, so the signed-out dialog only opens while a modal manager is mounted. |
| `apps/frontend/src/components/layout/set.timezone.tsx` | 15/11/2026 | 15/11/2026 | Our default time zone (`Europe/London`, `NEXT_PUBLIC_DEFAULT_TIMEZONE`) when the user hasn't picked one; the import also applies our date locale. |
| `apps/frontend/src/components/layout/settings.component.tsx` | 15/11/2026 | 15/11/2026 | `customerSettingsTabs(arr)` hides the Agents / Dev and Webhooks tabs and Apps shows only Approved Apps, unless `NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS=true`. |
| `apps/frontend/src/components/layout/top.menu.tsx` | 15/11/2026 | 09/12/2026 | `...useOursFirstMenu(t)` in the first menu, and both menus through `customerMenu()` (drops Agent, Analytics, Affiliate and Billing unless developer tools are shown). |
| `apps/frontend/src/components/media/media.component.tsx` | 21/12/2026 | 21/12/2026 | "Generate AI Image" (`<AiImage>`) sits in `<OursIfAiHelper>`, so it is left out without `OPENAI_API_KEY`. "Design Media" and AI video are unchanged. |
| `apps/frontend/src/components/new-launch/editor.tsx` | 09/12/2026 | 09/12/2026 | The emoji picker's theme reads the `mode` cookie instead of `localStorage`. |
| `apps/frontend/src/components/new-launch/manage.modal.tsx` | 15/12/2026 | 21/12/2026 | Saves go through `useCalendarSave` (one retry history per open editor, only outstanding channels written, unsaved edits kept), deletions through `deleteCalendarPosts`, a new post's button reads "Schedule", and upstream's chat assistant (`<CopilotPopup>`) sits in `<OursIfAiHelper>`, so it is left out without `OPENAI_API_KEY`. A single scheduled post saved with a passed date asks our `OursPastDateQuestion` (`ours/calendar/past.date.question.tsx`, naming the time "Just update" keeps) in place of "The date of this post already passed, so it will be posted now." |
| `apps/frontend/src/components/new-launch/picks.socials.component.tsx` | 21/12/2026 | 21/12/2026 | The same `<SandboxChannelName />` in place of the bare channel name in `IntegrationListRow` (the phone channel sheets of the editor and the calendar's channel filter). |
| `apps/frontend/src/components/new-launch/providers/continue-provider/instagram/instagram.continue.tsx` | 19/11/2026 | 19/11/2026 | `/no-picture.jpg` for an account with no profile picture. |
| `apps/frontend/src/components/new-launch/providers/show.all.providers.tsx` | 15/11/2026 | 10/12/2026 | `...OursProviders` (Sandbox), our TikTok settings panel for `tiktok`, and `<SandboxEditorMarker />` in the shared preview. |
| `apps/frontend/src/components/new-launch/store.ts` | 15/12/2026 | 15/12/2026 | `repeater` in the initial state, so dismissing the editor clears it. |
| `apps/frontend/src/components/new-layout/layout.component.tsx` | 15/11/2026 | 15/11/2026 | `<OursFooter />` under the main area (the "Source code" link). |
| `apps/frontend/src/components/new-layout/mobile.integration.tsx` | 14/12/2026 | 14/12/2026 | Channel choices from `/integrations/available`. |
| `apps/frontend/src/components/onboarding/onboarding.modal.tsx` | 15/11/2026 | 16/12/2026 | Skips "Connect Agents" unless developer tools are shown, "What happens next" (ours) in place of upstream's tutorial video, channel choices from `/integrations/available`, a reload when a channel is added in-app, and narrower padding plus scroll-to-top so it fits at 320px. |
| `apps/frontend/src/components/platform-analytics/platform.analytics.tsx` | 14/12/2026 | 14/12/2026 | Channel choices from `/integrations/available`. |
| `apps/frontend/src/components/preview/render.preview.date.tsx` | 20/11/2026 | 20/11/2026 | Publication date in locale formats (`'L LT'`) instead of a US format. |
| `apps/frontend/src/components/settings/delete-account.component.tsx` | 12/12/2026 | 19/12/2026 | The deletion check fails closed (`readDeletionInfo`). `useConfirmDeleteAccount` explains a blocked or unchecked deletion instead of confirming it and never promises a cancellation. Settings shows our billing help on a refusal (409 or 503) with a retry that only rechecks. |
| `apps/frontend/src/components/settings/metric.component.tsx` | 15/11/2026 | 15/11/2026 | The "Automatic" time zone names our default time zone. |
| `apps/frontend/src/components/third-parties/providers/heygen.provider.tsx` | 21/12/2026 | 21/12/2026 | "Generate Voice From My Post Text" starts hidden unless `useAiHelper()` (our `ai/ai.helper.tsx`), so it is left out without `OPENAI_API_KEY`. |

## Files that cannot carry a marker

Binary assets, and JSON and lockfiles that tools rewrite. The register row is their only record.

- `apps/frontend/public/favicon.ico`
- `apps/frontend/public/favicon.png`
- `package.json`
- `pnpm-lock.yaml`

## History

The full register before it was consolidated (162 dated rows, one per change) is in git: `git show c61c6dd4:UPSTREAM_PATCHES.md`.

- **Baselines.** v2.26.0 (132859f3), merged 13/11/2026 for the first build; upstream `main` 820a02f0 (09/12/2026), a one-off exception to tracking tags only for the 07-08/12/2026 security fixes (agreed by Calvin 09/12/2026); v2.26.4 (2174aebd), merged 16/12/2026; v2.30.0 (9b382b32), merged 19/12/2026 in PR #127.
- **11/12/2026: upstream commit `fe070b0af` cherry-picked ahead of a release** (X OAuth 2.0 behind `X_OAUTH_VERSION`) into `x.provider.ts`, `continue.integration.tsx`, `.env.example` and `docker-compose.yaml`. v2.30.0 contains it, so those files now match upstream, apart from our `like.read` line in `x.provider.ts`.
- **19/12/2026: v2.30.0 merge.** Upstream moved account deletion into `cancelBillingAndDeleteAccount` (shared with the admin-sent deletion link) and the confirmation into `useConfirmDeleteAccount`; our checks moved with them. Our `startConnector` import now follows upstream's `trustedOrigins` import. Upstream's new `igLogRecentMediaMatch` was left out of `instagram.provider.ts` (only our removed newest-media guess called it).
- **19/12/2026: register consolidated** to one row per file. Two patches moved into our own files with the code unchanged: the connection-link check (`add.provider.component.tsx` → `apps/frontend/src/ours/onboarding/connection.link.ts`) and the signed-out AI assistants redirect (`proxy.ts` → `apps/frontend/src/ours/sign-in/connect.return.ts`).
- **19/12/2026: offline maintenance prototype removed.** Nothing deployed it (no deploy set `OURS_MANAGED_BOOT`), so `apps/orchestrator/src/main.ts` (`prepareHostedWorkers`, patched since 16/12/2026) and `libraries/nestjs-libraries/src/temporal/temporal.module.ts` (`.map(managedWorker)`, since 16/12/2026) match upstream again, and their rows are gone.
- **New files beside upstream's** are ours, not patches, and are not listed: for example `apps/frontend/public/apple-touch-icon.png` (11/12/2026).
