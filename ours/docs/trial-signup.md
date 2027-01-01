# Public trial sign-up (server side)

Off by default. Nothing in the deploy configuration turns it on. The public mode offers the ordinary free trial. The two private modes restrict admission to one inbox. Ordinary trials start on the first plan read. The local cap-2 fixture starts a scheduler trial during owner creation.

Nothing is stored for an address until its owner proves they can read its email: no account, no workspace, no password. Step one only emails a code. Step two takes the code with the business name and password, and only then creates the account, already verified.

## Step one: `POST /auth/trial`

Same-origin JSON with exactly `{"email": "..."}` and nothing in the query. The address is trimmed and lowercased, and must be valid. With `DISALLOW_PLUS` set, an address with `+` is refused.

- For a new address, the server attempts to email a one-time code of 8 random decimal digits to that address only. Subject "Your Kanosena verification code" (the brand name follows `NEXT_PUBLIC_BRAND_NAME`). The email says it expires in 10 minutes, not to share it, and to ignore the email if it was not expected. It has no link.
- For an address that already has an account, nothing is sent and the account is unchanged. The same attempt limits apply.
- Asking again is the resend: same route, same limits. Codes remain usable within their original admission scope until they expire or are spent. Typing the address again never voids a code already sent.
- An accepted request returns `200 {"sent": true}`. This does not confirm delivery. See the verification allowance rules below.

## Step two: `POST /auth/trial/complete`

Same-origin JSON with exactly `{"email", "code", "company", "password"}` and nothing in the query, plus an optional `from` (text of at most 64 characters, ignored unless `OURS_SIGNUP_SOURCE` is on; `signup-source.md`) and an optional `adClick` (text of at most 512 characters, ignored unless adverts are measured; `visitors.md`).

- `email` as in step one. `code` is a string of exactly 8 digits, not trimmed. `company` is trimmed and must be 3–128 characters. `password` is not trimmed and must be a string of 12–64 characters, counted as the form counts them, and at most 72 bytes in UTF-8 (bcrypt ignores anything longer). So 6 two-byte letters (12 bytes) and 65 ASCII characters are both refused. The step-two DTO states all three password checks itself: class-validator drops a parent class's checks on a property once the subclass adds its own. Invalid details are refused before the code is checked or any attempt is counted, and do not use the code up.
- The code is checked and spent in one Redis step, so of any simultaneous requests only one succeeds. Success spends every code sent to that address.
- Then the server creates one local account that owns a new workspace, through upstream's own nested create. The account is stored activated in the same write. Nothing joins a team, sends an activation email, starts tracking or the newsletter, records attribution, or calls another service. The one exception is an advert's click, sent by the form only after a yes: it is saved beside the account, and a failure there never stops the sign-up. No cookie, session or token is returned.
- Success is `200 {"created": true}`. The owner then chooses **Sign in** and uses the normal `POST /auth/login` flow with the same address and password.

## Channel access for new workspaces

The trial completion transaction records one signup in `OursUsageCounter` under the new organisation ID, period `lifetime`, metric `publicTrialSignups`, even when the service-wide cap is off. <!-- OURS (2026-12-19) --> On the hosted app, while Standard is recognised (`hostedStandardMode()`), the same transaction also records `schedulerTrialSignups`, so the workspace starts the Standard trial and can later buy Standard (`stripe-rollout.md`, "The first-customer journey"). A failed write rolls back the account and workspace. Preserve this row when maintaining counters. Its presence identifies the workspace across sign-ins, team members, plan changes and pauses in registration. The single-use onboarding reminder has no role in authorisation.

Ship the backend and matching UI before admitting public owners. Earlier workspaces and ordinary registration have no marker and keep their existing access. A private owner invitation records the same marker, so an invited owner gets the same channels <!-- OURS (2026-12-23): invitations used to have none -->. There is no automatic backfill. Keep ordinary registration closed for a trial-only release.

The app uses signed-in `GET /integrations/available`. The public provider directory remains general. New self-service workspaces may connect Facebook Pages, Instagram professional accounts linked to a Page, Tumblr, Discord, Bluesky, WordPress, Listmonk, Telegram, X and Threads <!-- OURS (2026-12-27): Telegram and X added; 2027-01-01: Threads added after Meta's approval --> (`publicChannels` in `trial.channel.service.ts`), subject to `HIDDEN_PROVIDERS` and the usual plan limits. Review-only providers, Instagram Standalone and Sandbox stay unavailable. Every workspace has 100 X posts and replies a month, and none with a link (`platform-review/x.md`, "What a workspace gets").

This controls connections, reconnections and manual reactivation. A refused connection explains that the channel is unavailable without asking the owner to upgrade. Existing channels, automatic refresh, analytics and posting are unchanged. Accounts already connected to X can still incur costs.

## First sign-in

<!-- OURS (2026-12-16): Calendar replaces the profile as the trial landing. -->
The first successful password sign-in for a new trial opens **Calendar** with channel setup (`/launches?onboarding=true`). Owners can continue without channels and explore Calendar. Scheduling their own post requires a supported connected account. **Business profile** and **Weekly posts** remain optional. Joining a team or following a valid same-site return address takes priority. An invitation already used by someone else leaves the Calendar step in place. Later sign-ins use the usual destination, except that with `OURS_BILLING_MODE=autumn` an admin of a business that has never had a plan goes to Plan and usage until the first one starts (someone in more than one business keeps the usual destination).

In Calendar, choose **Add Channel** if needed, then **Create Post**. Review the account, post, date and time before choosing **Schedule** (in the **Post** menu on phones). When the trial ends, new schedules and channel connections pause. Existing scheduled posts and repeats remain scheduled unless cancelled. No automatic charge applies. <!-- OURS (2026-12-22) --> With `OURS_BILLING_MODE=autumn` this differs: sign-in goes to Plan and usage, the trial starts there with a card, and it is charged when it ends unless cancelled.

The server remembers this first visit for up to 14 days from account creation, across browsers and even if sign-up closes. A failed password check leaves the reminder alone. On success the server removes it in a single Redis command, so only one simultaneous sign-in can receive the `business-profile` value (`plan` with `OURS_BILLING_MODE=autumn`) in the existing `onboarding` header. The app uses a fixed path for that value.

## Wrong and expired codes

A code lasts 10 minutes. Every wrong code for an address counts one wrong guess against each code then live for it, whatever the network. A code survives 4 wrong guesses; the 5th voids it. A new code (step one again, within the limits) starts at none. Wrong guesses never touch an account.

## Answers

| Status | Step one | Step two |
|---|---|---|
| 200 | `{"sent": true}`, for new and existing addresses alike | `{"created": true}` |
| 400 | Invalid address, extra fields, query data, wrong origin or a session | The same, invalid details, or a wrong, expired, used or voided code (one answer for all) |
| 403 | The cap is paused or full, or the wave's code allowance is used up. No email is sent | The cap is paused or full, or another request took the last place. No workspace is created |
| 404 | Sign-up is off | Sign-up is off |
| 409 | — | The code was right, but the address has an account (made since the code was sent) |
| 429 | Too many attempts. Try again later. With `"limit": "address"` when it is the address that has had its codes for the day: the page then says to try again tomorrow | — |
| 503 | Mail, Redis, the database or the first workspace is unavailable, delivery failed outside the first-five wave, or the cap or code allowance settings are invalid | Redis or the database is unavailable, or the cap or code allowance settings are invalid. An accepted code stays spent. Check sign-in first if creation was uncertain |

Validation errors keep Nest's usual 400 body, which names the field that failed. A wrong code gets a plain 400 without detail. Only someone holding a valid code for the address can see a 409.

Both steps are for signed-out browsers:

- A session (`auth`, as cookie or header, if not empty) is refused with 400.
- One of upstream's team invitations (`org`, as cookie or header) is ignored, as everywhere (`ours/README.md`, "Team invitations"). Nothing here joins a team.
- An organisation choice (`showorg`) or impersonation (`impersonate`), as cookie or header, is ignored. Both mean something only with a session, and logging out can leave the httpOnly cookies behind where the page cannot clear them. The sign-up never uses, honours or clears them.

The app's fetch helper sends JSON with credentials, and an `auth` header only when it can read one. The private owner invitation (`POST /auth/owner-invite`) is unchanged and stricter: any of the four, if not empty, is refused.

## Upstream's password reset and activation resend

Upstream's `POST /auth/forgot` emails a reset link to any local account, activated or not, and `POST /auth/resend-activation` emails any inactive account and says whether an address has one. Neither has a limit, and every trial account can use the reset. A global interceptor (`trial.recovery.interceptor.ts`, always registered) finds the two routes by Nest's own route metadata on upstream's `AuthController`. Whether or not sign-up is on, it counts each request against the route's own limits (below) and gives one answer for every account. While sign-up is on, for each request it:

1. Takes same-origin JSON from the app only, with no query data and no fields beyond the app's own: `email` and `provider` for the reset, `email` for the resend. Anything else is refused with 400, uncounted.
2. Leaves an address upstream's validation would refuse (checked exactly as sent, untrimmed) to upstream's 400, uncounted.
3. Answers 503 if the email setup is not ready (as for step one) or the mail server cannot be reached (once it has been since the app started), then counts the request against the route's own limits (below), before upstream reads any account: 429 when full, 503 without Redis.
4. Lets upstream's handler do the work unchanged: the same lookup, reset link, 20-minute token, activation link and email.
5. Answers `{"forgot": true}` or `{"success": true}` whatever happened: unknown address, another sign-in method, already activated, sent, or failed.

With sign-up off, steps 2, 4 and 5 still apply, and step 3 counts the request without the email-setup check: 503 when the mail server cannot be reached (as in step 3) or without Redis, 429 when full. Requests are taken from anywhere and with any fields, as upstream takes them.

Trial accounts are never inactive, so they never need the resend. The owner invitation's verification and resends are unchanged. Other clients (anything but the app's own forms, such as a mobile app) cannot use these two routes while sign-up is on.

## Switches

All three must be exactly `"true"`, read at start-up (route registration) and on every request:

- `OURS_PUBLIC_TRIALS`: sign-up on or off.
- `OURS_TRIAL_ONLY`: new accounts start on a free trial and checkout stays closed.
  <!-- OURS (2026-12-19) --> On the hosted app, an open Standard sales switch
  (`OURS_STANDARD_TEST_SALES` or `OURS_STANDARD_LIVE_SALES`, with everything
  `hostedStandardSales()` needs) stands in for it, because sales need
  `OURS_TRIAL_ONLY=false`. New accounts still start on a free trial.
  <!-- OURS (2026-12-22) --> With `OURS_BILLING_MODE=autumn` they start with no
  plan, and the owner starts the free trial on Plan and usage with a card
  (`autumn-billing.md`, "The plan screen").
- `DISABLE_REGISTRATION`: upstream's unrestricted registration stays closed. `/auth/can-register` keeps returning `register: false`.

<!-- OURS (2026-12-22) --> `OURS_SIGNUP_SOURCE` is optional and off: it saves which page or advert each new account came from, sent as `from` in the second step (`signup-source.md`).

The private owner invitation (`OURS_OWNER_INVITE`, `ours/docs/owner-invite.md`) is separate. Keep it off while trial sign-up is open.

Before switching on, the same prerequisites as the invitation apply: a working email provider with all its settings, sender name and address, the canonical HTTPS `FRONTEND_URL`, `JWT_SECRET`, a ready `REDIS_URL` with Lua, at least one existing workspace, and `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_CLIENT_ID` and `NOT_SECURED` unset. Missing any of these gives 503. So does a mail server that can no longer be reached or signed in to, checked at most every 15 to 30 seconds. One that never could since the app started refuses nobody, so look in the backend's log for "The email provider check worked for the first time" (`ours/README.md`, "When email is down"). Check that request and response bodies are not logged or recorded.

Set non-secret switches only through `ours/deploy/cloudflare/wrangler.jsonc` and the approved deploy workflow, never in the dashboard. Switching on needs Calvin's explicit go, and the separate frontend form.

<!-- OURS (2026-12-14): reviewed hosted release modes and exact closure. -->
## Hosted release checklist

The checked-in app stays **closed**. The release gate (`pnpm run deploy`, and the **Deploy to Cloudflare (ours)** workflow when GitHub Actions works for this fork) checks the following string values in `ours/deploy/cloudflare/wrangler.jsonc`. Leave `DISABLE_REGISTRATION="true"` and `OURS_TRIAL_ONLY="true"` in every mode. <!-- OURS (2026-12-19) --> First five can also run beside a hosted Standard stage, and beside `autumn-live-sales`, and then `OURS_TRIAL_ONLY` is `"false"` while sales are open; see "First-five beside Standard" in `ours/deploy/cloudflare/README.md`. Both deploy paths (`pnpm run deploy` and the workflow) now take first five. Direct Wrangler deploys bypass the guard.

| Mode | `OURS_PUBLIC_TRIALS` | `OURS_PUBLIC_TRIAL_CAP` | Additional requirements |
|---|---|---|---|
| Closed | `"false"` | `"0"` | Leave the first-five confirmation off. |
| First five | `"true"` | `"6"`, or a larger number (below) | Explicit approved `OURS_TRIAL_CODE_CAP` in `vars`. `FIRST_FIVE_CONFIRMED=true` locally, or `confirm_first_five` on a fresh dispatch. No private settings. No automatic closing time. |

<!-- OURS (2026-12-19) --> The private rehearsal (cap `"1"`) and private scheduler pilot (cap `"2"`) were retired on 19/12/2026. The release gate refuses any other mode, and `OURS_TRIAL_PILOT_APPROVED`, `OURS_TRIAL_TEST_*` and a tester digest in vars and deploy inputs (a stored Worker secret of those names is refused only on first-five stages; the app no longer reads them). On a hosted app the service answers `503` while sign-up is on if the cap is missing, malformed or outside `"6"` to `"2147483647"`.

<!-- OURS (2026-12-21): the number of places is a setting. -->
**More than six places.** `OURS_PUBLIC_TRIAL_CAP` is the total ever admitted, places already used included, up to `"2147483647"`. For any number above six, the deploy must also name it, so a settings change alone never opens sign-up wider: with `"OURS_PUBLIC_TRIAL_CAP": "50"`, run `TRIAL_PLACES_CONFIRMED=50 FIRST_FIVE_CONFIRMED=true pnpm run deploy` (plus the sales confirmation of its stage). A different number, or any number named when the settings open six or none, is refused. The stage keeps the name `first-five`. There is no "unlimited" value: for no practical limit choose a very large number. `OURS_TRIAL_CODE_CAP` limits code emails separately and also needs to be large enough, with resends. The GitHub workflow doesn't send `TRIAL_PLACES_CONFIRMED`, so it opens six at most.

Keep project-funded provider bindings absent through closure and later releases. The opening check cannot verify future deployments, upstream helpers or queued jobs. Stop if this cannot be maintained while preserving reviewer access.

### Before a separate decision to open

1. Get independent review and explicit approval for the workflow, release, admissions and any spend. Verify the intended Cloudflare account, Worker, current app revision and database. While closed, check existing owners and review accounts can sign in and recover access. Verify the mail, Redis, workspace and security prerequisites above and the 14-day no-card terms. Check checkout is disabled and `OURS_STRIPE_ALLOW_LIVE` absent. <!-- OURS (2026-12-22) --> Opening beside `autumn-live-sales` is different: the trial starts with a card and is charged when it ends unless cancelled, checkout is open and `OURS_STRIPE_ALLOW_LIVE` is `"true"`. Follow `go-live.md`, D6, for that.
2. Recount the lifetime reservations described below immediately before opening. <!-- OURS (2026-12-21) --> On 21/12/2026 **two** were used, so six places leave four. Stop on any discrepancy. Never reset or refund the counter. Places cannot be held for named people. A verified applicant can lose the last place to another request, and an uncertain creation can consume one.
3. While closed, check for any retained tester restriction in repository secrets and variables, deploy inputs and the running Worker. Keep `OURS_PUBLIC_TRIAL_X` and the isolated test setting `OURS_CAPTION_WEEK_BUDGET` absent. Check the effective settings and any private Access rules. Verify both signup requests reach the canonical app. Freeze concurrent changes. The guard checks known repository settings and the current Worker secret inventory by name, including required bindings. It cannot prove account identity, values, inventory completeness, edge rules, the database count or spending limits. Stop if any check is uncertain.
4. Apply the provider check below. Rehearse manual details, labelled template drafts, factual checks, editing, reload and copying offline. Any separate paid writing test in an existing workspace needs its own approval and ceiling. It cannot authorise spend for new owners. Check channel access, the cost of X writes and lookups, mail and media quotas, and alerts. Redis attempt limits can restart with the container.
5. Check full-capacity behaviour and the support inbox. Public refusals at request, resend and completion, and the closed trial page, offer normal sign-in and a manual early-access email link. The link contains only the contact address and a fixed subject. It sends nothing and reserves no place. Private refusals stay generic. Keep the early-access invitation available until people can actually start.
6. Have the close change and a tested temporary edge block ready. Allow for a container restart and delays to other owners in both directions. Only after approval, set the two admission switches and the approved lifetime verification allowance in the table and dispatch with its confirmation. Wait through a cron tick and verify the replacement container, registration limits, login and recovery before directing traffic. Monitor reservations, spend and provider warnings.

### Provider check for both budgeted openings

**Keep admission closed if a shared paid service is configured.** For first five, the [checker](../deploy/cloudflare/check-controlled-trial.py) refuses known project credentials for Anthropic, OpenAI, Tavily, Fal, EvoLink, ElevenLabs, RunPod, Deepgram or either part of DataForSEO access. It checks variable names, required names, non-empty incoming Worker inputs and retained secret names. An empty workflow input is omitted and cannot clear a retained binding. A name alone cannot establish actual use or a charge.

If existing owners need a binding, preserve it and their access. Keep the wave closed pending a separately reviewed, isolated trial without paid access or approved limits enforced before each request, including retries and concurrent jobs. A passing check cannot guarantee zero cost or restrict later jobs and configuration changes. Account for mail, hosting, storage, crawling, workflows and channel activity separately. An owner's own assistant or connected app may bill them directly. Imports and server-side helpers can still cost us.

### If a private test setting remains

Keep intake closed. Never edit Worker settings or secrets in the dashboard or through the settings API. That can detach the container and take the app offline. See the [deployment guide](../deploy/cloudflare/README.md).

Confirm the account, Worker and closed release before making any change. From `ours/deploy/cloudflare`, use `pnpm exec wrangler secret list --format json` to check names only. If the old private digest is present, obtain approval for its removal, remove the corresponding repository secret so it cannot be sent again, then run `pnpm exec wrangler secret delete OURS_TRIAL_TEST_EMAIL_SHA256` for that Worker only. Skip deletion if absent. Remove a deadline in the versioned configuration through the reviewed closed deployment. Stop for investigation on any unexpected binding.

Recheck secret names, the container binding, the running image and app health while still closed. Confirm sign-in and recovery work and both trial endpoints remain closed. Only then remove any approved temporary Access rules and recheck before considering intake.

### Close intake

At capacity, on an unexpected admission, payment or channel path, loss of owner access, or a provider warning, stop directing traffic. For an immediate stop, block `/auth/trial`, `/api/auth/trial` and `/api/auth/trial/complete` at the edge, including trailing slashes. Keep login and recovery reachable. The shared `/auth` form also needs those APIs.

On the **current** app revision restore `OURS_PUBLIC_TRIALS="false"` and `OURS_PUBLIC_TRIAL_CAP="0"`, removing `OURS_TRIAL_CODE_CAP`. Deploy with `pnpm run deploy` and no first-five confirmation (or the workflow from `main` with that box off). Never roll back to an image predating the billing schema. After the cron replacement and startup, verify the application itself refuses both POST routes, the form is closed, and login and recovery still work before removing any temporary block. Unused codes stop working. Existing owners, usage history and ongoing costs remain. A closed deploy omits the digest but cannot delete a retained Worker secret.

### Offline checks

From the repository root, run `python3 -B ours/deploy/cloudflare/test_controlled_trial.py -v` with Bash and jq installed. It exercises the real checker and workflow shell with local substitutes for inventory and deployment. With the project's test dependencies ready, run `pnpm exec vitest run --config ours/vitest.config.mts apps/backend/src/ours/trial-signup apps/frontend/src/ours/trial apps/frontend/src/ours/sign-in` without `OURS_TEST_REDIS_URL` for the in-memory tests. For the PostgreSQL race test only, point `OURS_TRIAL_CODE_TEST_DATABASE_URL` at an empty disposable database with the schema pushed, hostname `localhost`, an absolute local Unix socket directory in the `host` parameter and `schema=trial_code_qa`. Use a fresh cluster each time. The test writes the real service key and intentionally leaves it there until the cluster is discarded.

<!-- OURS (2026-12-15): proposal only. No mail allowance or deployment approved. -->
## Verification attempts for first five

**Keep admission closed.** The owner must separately approve a total and confirm provider entitlement, quotas, retry behaviour, costs and any necessary enforceable provider controls. No production total or spend is proposed here. The workspace limit cannot bound the number of requests for codes.

- For this mode only, set `OURS_TRIAL_CODE_CAP` as a reviewed string in the Worker’s versioned `vars`. Use a positive decimal integer within Prisma’s signed 32-bit range, with no leading zero, sign, whitespace or exponent. There is no default. The release check refuses a missing or malformed value, an alternative Worker input, an overlapping secret name or the setting in another mode. The container entrypoint sets `OURS_HOSTED_TRIAL_GUARD=true` itself. Never set it as a binding. Hosted public requests need both a workspace cap the table allows and a valid code allowance. A missing or invalid allowance blocks new requests and resends. On a hosted app a workspace cap that is missing, malformed or outside six to 2147483647 is refused with `503`. Ordinary self-hosts without either new setting keep their existing behaviour even with a workspace cap of six.
- Before opening, verify all instances use the same reviewed image, settings and PostgreSQL database. Read both lifetime counters and reconcile any prior activity before every reopening. The new key in `ours_usage_counter` uses organisation ID `ours:service:trial-signup`, period `lifetime`, metric `trialCodeAttempts`. The first claim creates the row. The total includes reservations from previous openings with this control. It excludes earlier uncapped mail. Never delete, reset, decrement or rotate the row. A missing row after earlier use, a database restore, a mixed rollout or uncertain history requires stopping and reconciling before reopening. The application cannot distinguish a deleted row from first use.
- Step one checks readiness, the Redis limits and workspace availability. Each qualifying request or resend must win one atomic PostgreSQL increment **before** the address lookup, code creation or sender call. Existing addresses spend the same unit and receive no code. Otherwise someone could test an address and observe whether the last place disappeared. An attacker can exhaust the allowance without receiving mail or creating a workspace. No automatic reset or refund applies, including on a refused send, timeout, lost reply, interruption or restart.
- `200 {"sent": true}` acknowledges a reserved request only. The server continues the lookup and possible send independently of the response. A stopped process may lose that work. Before issuing the code and again before sending, the worker checks that a workspace place is still available. If the check fails or the last place has gone, the worker stops and the attempt stays counted. A place can still be taken after the last read, including while an email is in transit. A failed lookup or unconfirmed code write stops delivery. One reservation sends one code. The sender is called again, with the same code, only after 5, 20 and 60 seconds and only when it certainly did not take the email (up to four calls); a send that timed out, lost its connection halfway or was refused for good is never repeated, and nothing is queued. A timed-out send may still arrive. A failed or uncertain reservation never starts a send.
- When exhausted, the next otherwise eligible request gets the usual generic `403` with sign-in and manual early access. There is no next opening time. People with an unexpired code can still enter it, subject to the normal workspace and admission checks. Completion never claims another send. Closing admission or losing Redis still invalidates pending access as before.
- This bounds calls for **signup verification only**. It does not cap provider-internal retries or charges, password recovery, activation resends, private invitations, team or queued emails, other sign-up routes, hosting or any other supplier use. Those need separate review before opening. Keep normal sign-in and recovery available.

## Optional durable workspace cap

`OURS_PUBLIC_TRIAL_CAP` caps the total number of new workspaces admitted through `/auth/trial`. The application supports an absent cap on other installations. The hosted release guard always requires an explicit cap.

- **Off when absent:** when `OURS_PUBLIC_TRIAL_CAP` is unset (absent, not an empty string), sign-up keeps its existing uncapped behaviour and never reads or writes the durable counter.
- **Strict configuration:** when present, only a canonical base-10 non-negative integer within Prisma `Int` range (`0` to `2147483647`, matching `/^(0|[1-9]\d*)$/`) is accepted. `0` pauses new trial sign-ups. Anything else — including an empty string `""`, spaces, `+`/`-` signs, leading zeros (`01`), decimals, exponents, separators, non-ASCII digits, or values above `2147483647` — fails closed with `503` on both `/auth/trial` and `/auth/trial/complete` before touching Redis, the database or email. Nothing is read or queried in the constructor, so start-up never breaks even when sign-up is off or the cap is misconfigured.
- **Storage and isolation:** stored in Postgres `ours_usage_counter` (`OursUsageCounter`) through `PlanRepository.getUsage` and `PlanRepository.claim`, under the fixed service-level key `organizationId = "ours:service:trial-signup"`, `period = "lifetime"`, `metric = "trialWorkspaces"`. That key sits outside real organisation UUIDs and real plan periods/metrics, so real organisations' usage and erasure sweeps never touch it.
- **Behaviour at capacity:**
  - Step one checks the workspace counter after the attempt limits and **before** reading any user account. If this initial check finds the counter full or set to `0`, every address gets the same plain `403`. There is no account lookup, code or email.
  - Step two reserves one slot atomically strictly **after** spending a valid verification code and confirming the address has no account, and strictly **before** `createOrgAndUser`. Two simultaneous valid verifications racing for the last slot cannot both win: Postgres's conditional increment admits one and refuses the other with a plain `403`. Step one, wrong or expired codes, duplicates (`409`), wrong requests, sessions, team invitations, private owner invitations, password resets and activation resends never reserve a slot.
  - If the initial counter read or the workspace reservation fails because of a database error, the route returns `503` without exposing database details or creating a workspace. Once the server has acknowledged a verification request with `200`, a later check cannot change that response. If either follow-up check fails or finds no places left, the worker sends no email and the attempt stays counted.
  - Existing sign-in (`POST /auth/login`), password reset (`POST /auth/forgot`), activation resend (`POST /auth/resend-activation`) and private owner invitations are never blocked by a full, zero or invalid `OURS_PUBLIC_TRIAL_CAP`.
- **Actual count semantics, durability and why uncertain failed creation retains its slot:**
  - The counter uses a fixed `lifetime` period: it never resets monthly, survives container restarts, redeploys, Redis wipes and workspace deletions, and is never automatically refunded.
  - Raising `OURS_PUBLIC_TRIAL_CAP` permits additional admissions up to the new total; lowering it below the current count (or to `0`) pauses further admissions without altering the stored count.
  - The counter records **durable slot reservations made through `/auth/trial/complete` while `OURS_PUBLIC_TRIAL_CAP` was set**, not live workspaces or every workspace in the database. Pre-existing workspaces, owner-invited workspaces, and workspaces created while `OURS_PUBLIC_TRIAL_CAP` was absent are not included, and deleting a workspace does not free a slot.
  - **No automatic refunds:** if `createOrgAndUser` throws or returns an unexpected result after a slot was reserved, the slot is kept. A database timeout, dropped connection or mid-flight error cannot reliably distinguish a rollback from a write that committed before the reply was lost; automatically calling `giveBack` on failure could under-count a workspace that actually exists and breach the cap. The stored count is therefore an upper bound on cap-era admissions; if a genuine failure consumes a slot and extra headroom is wanted, inspect `ours_usage_counter` and raise `OURS_PUBLIC_TRIAL_CAP`.
- **Deployment across all instances:** every app instance serving `/auth/trial` must point at the same Postgres database and carry the same `OURS_PUBLIC_TRIAL_CAP` setting. Any instance running without `OURS_PUBLIC_TRIAL_CAP` skips the cap check altogether, and mixed values during a multi-instance rollout allow up to the highest configured value. (The live Cloudflare deployment runs a single container instance, `INSTANCE_NAME` in `ours/deploy/cloudflare/src/index.ts`, replaced on var changes through `ours/deploy/cloudflare/wrangler.jsonc`.)
- **Not a hard monetary cap or trial product limit:** `OURS_PUBLIC_TRIAL_CAP` bounds only how many new workspaces `/auth/trial` may admit. Apart from starting the Standard trial while hosted Standard is recognised, it does not change trial length, per-workspace allowances, prices or billing, and it is **not** a hard ceiling on total money spent across AI calls, email sending, search data or infrastructure (existing workspaces, other creation paths, retries and provider usage remain separate and still rely on per-workspace fair-use limits and provider-side billing limits).

## Attempt limits

There are three kinds of email, each with its own three counters: verification codes (step one), password resets and activation resends. They share the settings below but never each other's room: using up the resets for an address, a network or the service leaves the codes and resends untouched, and the other way round.

Every step-one request, reset and resend that passes the checks counts once against its kind's three counters, before any account is read, whether or not an account exists, the durable workspace cap is full (403), or an email is then sent or delivered. A request refused before counting (400, 404, 503) or by a full counter (429) counts against none. Step two is not limited by network: a code, once sent, can be used from anywhere, bounded by the wrong-guess rule.

| Limit | Default | Window | Setting |
|---|---|---|---|
| Per source (IPv4 address, or IPv6 /64) | 10 | 1 hour | `OURS_TRIAL_SOURCE_LIMIT` |
| Per address | 3 | 24 hours | `OURS_TRIAL_EMAIL_LIMIT` |
| Whole service | 60 | 1 hour | `OURS_TRIAL_HOURLY_LIMIT` |

Settings take whole numbers from 1 to 100000; anything else keeps the default, and each applies to every kind. The source is Cloudflare's `CF-Connecting-IP` when present, otherwise the address upstream's `RealIP` reads (Express's own for the reset and the resend). Each window starts with its first attempt and ends with its key, so up to twice a limit can pass in a short time around the end of a window.

Counters live in the Redis behind `REDIS_URL`, so they are shared by every app instance using that Redis and by nothing else: instances with a Redis each would each allow the full limits.

## What Redis holds

- `ours:trial-signup:v1:<kind>:source:<digest>`, `ours:trial-signup:v1:<kind>:email:<digest>`, `ours:trial-signup:v1:<kind>:all`, where `<kind>` is `code`, `forgot` or `resend`: attempt counts. The digests are keyed per kind, so the same address or network has different keys in each.
- `ours:trial-signup:v1:codes:<digest>`: one hash per address. Each field is a digest of the address and one code; its value is `<expiry in ms>:<wrong guesses>`. The key expires with its newest code and is deleted when a code is spent or the last one is voided.
- `ours:trial-signup:v1:profile:<digest>` holds a single `1` under a keyed digest of the new owner ID. This optional reminder is written only after account creation. If Redis is unavailable at this point or during login, the account still works and sign-in uses the usual destination. A reminder left unread can still apply on a later sign-in before it expires.

The digests are HMACs keyed with `JWT_SECRET`, so no address, IP, code or password is stored, and a copy of Redis cannot be checked against guesses. Codes, addresses and passwords never appear in a URL, a log line or an error answer. If a required Redis check before the response fails, takes longer than 3 seconds or finds Redis unavailable, the route returns `503` and creates no workspace. If Redis cannot confirm a code write after the response, the worker skips delivery and the attempt stays counted. Upstream's in-memory stand-in is never used.

To reset a limit, wait for its window to end. In an emergency, delete the matching `ours:trial-signup:v1:*` keys. (A `JWT_SECRET` change, which also signs everyone out, starts every count again and voids every code.)

## Limits to know

- A container restart or redeploy clears Redis attempt counts, unused codes and first sign-in reminders. Codes sent just before a restart stop working. Owners can still sign in and open **Business profile** from the calendar. Redis limits cover bursts of requests. The lifetime count for `OURS_PUBLIC_TRIAL_CAP` lives in Postgres and survives restarts, redeploys and deletions. Signed reset and activation links keep working.
- **Recovery needs Redis:** with Redis down, password resets and activation resends answer 503 instead of being sent without a limit, whether or not sign-up is on. While sign-up is on, an incomplete email setup also answers 503.
- **Anti-abuse:** there is no CAPTCHA or bot check. The per-source limit can be avoided by an attacker with many addresses; outside Cloudflare, the source header can be set by the client. Redis limits attempts within each window and can lose counts on restart. Only cap-2 and first-five code requests have the extra durable limit. An attacker can use them to block real sign-ups, password resets or activation resends for up to an hour, use up one address's three of a kind for a day (including a real owner's resets), or void someone's live codes with five wrong guesses (a new code then works, if that address has sends left). The same-origin rule on the reset and resend is a check on browsers only: a script can send any `Origin`.
- **Guessing:** with the default limits an address has at most 3 codes a day, each allowing at most 5 guesses: well under one chance in a million a day of guessing a code.
- **Timing outside the two budgeted modes:** while room remains (or uncapped), an existing address answers faster than a new one, which waits for the email; during an email outage a new address gets 503 and an existing one still gets 200. Once `OURS_PUBLIC_TRIAL_CAP` is `0` or full, step one refuses before reading any account, so new and existing addresses take the same path and get the same 403. Upstream's `/auth/register` still answers "Email already exists" before "Registration is disabled", so it can tell whether a local account exists; that route is upstream's and unchanged here.
- **Email:** the code email is sent once, or in the two budgeted modes again after 5, 20 and 60 seconds when the provider certainly did not take it (no connection, or a refusal for now), with a 10-second limit each time, through the configured provider with our usual frame, not through `sendEmailSync` (which retries for seconds and cannot report a failure). A provider accepting the message is not proof of delivery. Outside the two budgeted modes a late send can still arrive after a 503; its code then works as normal.
- **Reset and resend email failures are private:** both use upstream's `sendEmailSync`, which tries three times and never tells its caller whether it worked. The answer is the same either way, so a person whose reset email failed is not told; they can ask again within the limits. The attempt is counted even so. The reset email is upstream's and unchanged here: its logs can include the provider's reply and, if every attempt fails, the address. The resend keeps the address out of its logs only while the owner invitation is on. A reset for an existing account, or a resend for an inactive one, takes longer to answer than one for any other address, as upstream's always has; the limits cap how many addresses can be tried this way. The reset form shows its "email sent" message only when the request was taken, and says why not when the answer is 429 or 503.
- **Other sign-in methods:** only local (email) accounts are checked for an existing address, as in upstream registration.
- **Upstream email paths:** password reset and activation resends (beyond the checks, limits and answers above), and team invitations are unchanged. The orchestrator keeps an email it could not send for a day (`ours/README.md`, "When email is down").
