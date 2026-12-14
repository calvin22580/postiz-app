# Public trial sign-up (server side)

Off by default. Nothing in the deploy configuration turns it on. When on, anyone can create a new business account on the ordinary free trial, without asking us, an invitation or payment. The trial starts the first time the workspace reads its plan, as it already does. Trial length, prices, billing and limits are unchanged.

Nothing is stored for an address until its owner proves they can read its email: no account, no workspace, no password. Step one only emails a code. Step two takes the code with the business name and password, and only then creates the account, already verified.

## Step one: `POST /auth/trial`

Same-origin JSON with exactly `{"email": "..."}` and nothing in the query. The address is trimmed and lowercased, and must be valid. With `DISALLOW_PLUS` set, an address with `+` is refused.

- For a new address, the server emails a one-time code of 8 random decimal digits to that address only. Subject "Your Kanosena verification code" (the brand name follows `NEXT_PUBLIC_BRAND_NAME`). The email says it expires in 10 minutes, not to share it, and to ignore the email if it was not expected. It has no link.
- For an address that already has an account, nothing is sent, stored or changed. The answer is the same.
- Asking again is the resend: same route, same limits. Every code sent stays usable until it expires or is spent. Typing the address again never voids a code already sent.
- An accepted request returns `200 {"sent": true}`.

## Step two: `POST /auth/trial/complete`

Same-origin JSON with exactly `{"email", "code", "company", "password"}` and nothing in the query.

- `email` as in step one. `code` is a string of exactly 8 digits, not trimmed. `company` is trimmed and must be 3–128 characters. `password` is not trimmed and must be a string of 12–64 characters, counted as the form counts them, and at most 72 bytes in UTF-8 (bcrypt ignores anything longer). So 6 two-byte letters (12 bytes) and 65 ASCII characters are both refused. The step-two DTO states all three password checks itself: class-validator drops a parent class's checks on a property once the subclass adds its own. Invalid details are refused before the code is checked or any attempt is counted, and do not use the code up.
- The code is checked and spent in one Redis step, so of any simultaneous requests only one succeeds. Success spends every code sent to that address.
- Then the server creates one local account that owns a new workspace, through upstream's own nested create. The account is stored activated in the same write. Nothing joins a team, sends an activation email, starts tracking or the newsletter, records attribution, or calls another service. No cookie, session or token is returned.
- Success is `200 {"created": true}`. The owner then chooses **Sign in** and uses the normal `POST /auth/login` flow with the same address and password.

## Channel access for new workspaces

The trial completion transaction records one signup in `OursUsageCounter` under the new organisation ID, period `lifetime`, metric `publicTrialSignups`, even when the service-wide cap is off. A failed write rolls back the account and workspace. Preserve this row when maintaining counters. Its presence identifies the workspace across sign-ins, team members, plan changes and pauses in registration. The single-use profile reminder has no role in authorisation.

Ship the backend and matching UI before admitting public owners. No schema migration or new setting is needed. Earlier workspaces, private owner invitations and ordinary registration have no marker and keep their existing access. There is no automatic backfill. Keep ordinary registration closed for a trial-only release.

The app uses signed-in `GET /integrations/available`. The public provider directory remains general. New self-service workspaces may connect Facebook Pages, Instagram professional accounts linked to a Page, Tumblr and Discord, subject to `HIDDEN_PROVIDERS` and the usual plan limits. Leave server-only `OURS_PUBLIC_TRIAL_X` unset. Only the exact value `true` permits X connections and can incur API charges. Review-only providers, Instagram Standalone and Sandbox stay unavailable.

This controls connections, reconnections and manual reactivation. It leaves existing channels, automatic refresh, analytics and posting unchanged. Removing the X setting later would stop new connections and reconnections but would not stop costs on accounts already connected.

## First sign-in

The first successful password sign-in for a new trial opens **Business profile**. The owner can choose **Enter my details instead** and save without a website or connected channels. Joining a team or following a valid same-site return address takes priority. An invitation already used by someone else leaves the profile step in place. Later sign-ins use the usual destination even if the owner left the profile empty.

The server remembers this first visit for up to 14 days from account creation, across browsers and even if sign-up closes. A failed password check leaves the reminder alone. On success the server removes it in a single Redis command, so only one simultaneous sign-in can receive the `business-profile` value in the existing `onboarding` header. The app uses a fixed path for that value.

## Wrong and expired codes

A code lasts 10 minutes. Every wrong code for an address counts one wrong guess against each code then live for it, whatever the network. A code survives 4 wrong guesses; the 5th voids it. A new code (step one again, within the limits) starts at none. Wrong guesses never touch an account.

## Answers

| Status | Step one | Step two |
|---|---|---|
| 200 | `{"sent": true}`, for new and existing addresses alike | `{"created": true}` |
| 400 | Invalid address, extra fields, query data, wrong origin, a session or a live team invitation | The same, invalid details, or a wrong, expired, used or voided code (one answer for all) |
| 403 | The cap is paused or full, or the rehearsal window or address does not qualify. No email is sent | The cap is paused or full, another request took the last place, or the rehearsal window or address does not qualify. No workspace is created |
| 404 | Sign-up is off | Sign-up is off |
| 409 | — | The code was right, but the address has an account (made since the code was sent) |
| 429 | Too many attempts. Try again later | — |
| 503 | Mail, Redis, the database or the first workspace is unavailable, delivery failed, or the cap or rehearsal settings are invalid | Redis or the database is unavailable, or the cap or rehearsal settings are invalid. An accepted code stays spent. Check sign-in first if creation was uncertain |

Validation errors keep Nest's usual 400 body, which names the field that failed. A wrong code gets a plain 400 without detail. Only someone holding a valid code for the address can see a 409.

Both steps are for signed-out browsers that are not joining a team:

- A session (`auth`, as cookie or header, if not empty) is refused with 400.
- A team invitation (`org`, as cookie or header) is refused with 400 when upstream's own check (`AuthService.getOrgFromCookie`) accepts it: correctly signed and not expired, so that upstream's sign-in would still join that team. The check only reads it; nothing joins a team. An invitation that has expired or does not verify is ignored, as upstream's sign-in ignores it.
- An organisation choice (`showorg`) or impersonation (`impersonate`), as cookie or header, is ignored. Both mean something only with a session, and logging out can leave the httpOnly cookies behind where the page cannot clear them. The sign-up never uses, honours or clears them.

The app's fetch helper sends JSON with credentials, and an `auth` header only when it can read one. The private owner invitation (`POST /auth/owner-invite`) is unchanged and stricter: any of the four, if not empty, is refused.

## Upstream's password reset and activation resend

Upstream's `POST /auth/forgot` emails a reset link to any local account, activated or not, and `POST /auth/resend-activation` emails any inactive account and says whether an address has one. Neither has a limit, and every trial account can use the reset. While sign-up is on, a global interceptor (`trial.recovery.interceptor.ts`, registered only with the sign-up) finds the two routes by Nest's own route metadata on upstream's `AuthController` and, for each request:

1. Takes same-origin JSON from the app only, with no query data and no fields beyond the app's own: `email` and `provider` for the reset, `email` for the resend. Anything else is refused with 400, uncounted.
2. Leaves an address upstream's validation would refuse (checked exactly as sent, untrimmed) to upstream's 400, uncounted.
3. Answers 503 if the email setup is not ready (as for step one), then counts the request against the route's own limits (below), before upstream reads any account: 429 when full, 503 without Redis.
4. Lets upstream's handler do the work unchanged: the same lookup, reset link, 20-minute token, activation link and email.
5. Answers `{"forgot": true}` or `{"success": true}` whatever happened: unknown address, another sign-in method, already activated, sent, or failed.

Trial accounts are never inactive, so they never need the resend. With sign-up off, both routes are exactly upstream's, and the owner invitation's verification and resends are unchanged. Other clients (anything but the app's own forms, such as a mobile app) cannot use these two routes while sign-up is on.

## Switches

All three must be exactly `"true"`, read at start-up (route registration) and on every request:

- `OURS_PUBLIC_TRIALS`: sign-up on or off.
- `OURS_TRIAL_ONLY`: new accounts start on the ordinary free trial only.
- `DISABLE_REGISTRATION`: upstream's unrestricted registration stays closed. `/auth/can-register` keeps returning `register: false`.

The private owner invitation (`OURS_OWNER_INVITE`, `ours/docs/owner-invite.md`) is separate. Either can be on without the other.

Before switching on, the same prerequisites as the invitation apply: a working email provider with all its settings, sender name and address, the canonical HTTPS `FRONTEND_URL`, `JWT_SECRET`, a ready `REDIS_URL` with Lua, at least one existing workspace, and `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_CLIENT_ID` and `NOT_SECURED` unset. Missing any of these gives 503; no live checks are made. Check that request and response bodies are not logged or recorded.

Set non-secret switches only through `ours/deploy/cloudflare/wrangler.jsonc` and the approved deploy workflow, never in the dashboard. Switching on needs Calvin's explicit go, and the separate frontend form.

To close sign-up, remove `OURS_PUBLIC_TRIALS` and redeploy. Accounts already created are unaffected. Codes not yet used stop working with the route.

## Optional durable workspace cap

`OURS_PUBLIC_TRIAL_CAP` is an optional, server-only launch safeguard that caps the total number of new workspaces admitted through `/auth/trial`. It has no default and is never set in the deploy configuration without Calvin's explicit go. All three switches above stay unchanged.

- **Off when absent:** when `OURS_PUBLIC_TRIAL_CAP` is unset (absent, not an empty string), sign-up keeps its existing uncapped behaviour and never reads or writes the durable counter.
- **Strict configuration:** when present, only a canonical base-10 non-negative integer within Prisma `Int` range (`0` to `2147483647`, matching `/^(0|[1-9]\d*)$/`) is accepted. `0` pauses new trial sign-ups. Anything else — including an empty string `""`, spaces, `+`/`-` signs, leading zeros (`01`), decimals, exponents, separators, non-ASCII digits, or values above `2147483647` — fails closed with `503` on both `/auth/trial` and `/auth/trial/complete` before touching Redis, the database or email. Nothing is read or queried in the constructor, so start-up never breaks even when sign-up is off or the cap is misconfigured.
- **Storage and isolation:** stored in Postgres `ours_usage_counter` (`OursUsageCounter`) through existing `PlanRepository.getUsage` (step one) and atomic conditional `PlanRepository.claim` (step two), under the fixed service-level key `organizationId = "ours:service:trial-signup"`, `period = "lifetime"`, `metric = "trialWorkspaces"`. That key sits outside real organisation UUIDs and real plan periods/metrics, so real organisations' usage and erasure sweeps never touch it.
- **Behaviour at capacity:**
  - Step one checks the counter read-only after the attempt limits and **before** reading any user account. Once full (or `0`), every address — new or existing, activated or not — gets the same plain `403` with no personal data, no account lookup, no issued code and no email.
  - Step two reserves one slot atomically strictly **after** spending a valid verification code and confirming the address has no account, and strictly **before** `createOrgAndUser`. Two simultaneous valid verifications racing for the last slot cannot both win: Postgres's conditional increment admits one and refuses the other with a plain `403`. Step one, wrong or expired codes, duplicates (`409`), wrong requests, sessions, team invitations, private owner invitations, password resets and activation resends never reserve a slot.
  - Any database error reading or reserving the counter fails closed with `503` without leaking database details and without creating a workspace.
  - Existing sign-in (`POST /auth/login`), password reset (`POST /auth/forgot`), activation resend (`POST /auth/resend-activation`) and private owner invitations are never blocked by a full, zero or invalid `OURS_PUBLIC_TRIAL_CAP`.
- **Actual count semantics, durability and why uncertain failed creation retains its slot:**
  - The counter uses a fixed `lifetime` period: it never resets monthly, survives container restarts, redeploys, Redis wipes and workspace deletions, and is never automatically refunded.
  - Raising `OURS_PUBLIC_TRIAL_CAP` permits additional admissions up to the new total; lowering it below the current count (or to `0`) pauses further admissions without altering the stored count.
  - The counter records **durable slot reservations made through `/auth/trial/complete` while `OURS_PUBLIC_TRIAL_CAP` was set**, not live workspaces or every workspace in the database. Pre-existing workspaces, owner-invited workspaces, and workspaces created while `OURS_PUBLIC_TRIAL_CAP` was absent are not included, and deleting a workspace does not free a slot.
  - **No automatic refunds:** if `createOrgAndUser` throws or returns an unexpected result after a slot was reserved, the slot is kept. A database timeout, dropped connection or mid-flight error cannot reliably distinguish a rollback from a write that committed before the reply was lost; automatically calling `giveBack` on failure could under-count a workspace that actually exists and breach the cap. The stored count is therefore an upper bound on cap-era admissions; if a genuine failure consumes a slot and extra headroom is wanted, inspect `ours_usage_counter` and raise `OURS_PUBLIC_TRIAL_CAP`.
- **Deployment across all instances:** every app instance serving `/auth/trial` must point at the same Postgres database and carry the same `OURS_PUBLIC_TRIAL_CAP` setting. Any instance running without `OURS_PUBLIC_TRIAL_CAP` skips the cap check altogether, and mixed values during a multi-instance rollout allow up to the highest configured value. (The live Cloudflare deployment runs a single container instance behind Durable Object `app-2`, replaced on var changes through `ours/deploy/cloudflare/wrangler.jsonc`.)
- **Not a hard monetary cap or trial product limit:** `OURS_PUBLIC_TRIAL_CAP` bounds only how many new workspaces `/auth/trial` may admit. It does not change trial length, per-workspace allowances, prices or billing, and it is **not** a hard ceiling on total money spent across AI calls, email sending, search data or infrastructure (existing workspaces, other creation paths, retries and provider usage remain separate and still rely on per-workspace fair-use limits and provider-side billing limits).

## Private rehearsal with one tester

Keep normal registration disabled and checkout closed. Restrict the trial page and both API routes to the tester at the edge before enabling this window. A person who knows the address could otherwise request a code for that inbox. The code is still required to finish.

- Set `OURS_TRIAL_TEST_UNTIL` to an absolute UTC deadline such as `2030-05-21T11:15:00Z`. Exactly three fractional digits are also allowed. Offsets, extra spaces and invalid dates are refused.
- Supply `OURS_TRIAL_TEST_EMAIL_SHA256` as a private runtime secret. Use 64 lowercase hexadecimal characters from SHA-256 of the trimmed, lowercased address in UTF-8 without a trailing newline. Keep the digest and address out of source, logs and browser data. The frontend reads only public settings.
- Both settings absent preserves the ordinary trial flow. If either is present, even empty, both must be valid and `OURS_PUBLIC_TRIAL_CAP` must be `1` for one place or `0` to pause. Invalid combinations return a generic `503`.
- With a deadline set, normal sign-up links stay hidden. The direct page at `/auth/trial` requires the three public trial switches, one place configured and a valid future deadline. The server checks the address on every request, resend and completion. Dot and plus aliases do not match. Ordinary sign-in and account recovery continue to work.
- A different inbox, an expired window or a pause at entry returns `403` before any attempt is counted, code is used, account is checked or message is sent. The server checks again after waiting for each operation. If the window closes after a code has been spent, the code stays spent. If it closes after the lifetime place has been reserved, no account is created and the place stays used. Stop and reconcile before any further attempt.
- Close admission before removing either setting. Check the running Worker for retained secrets. Omitting a secret from deployment input can leave its previous value in place. A leftover digest with no deadline blocks the API even if the frontend shows public sign-up. Verify both settings are absent before any later public launch.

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

The digests are HMACs keyed with `JWT_SECRET`, so no address, IP, code or password is stored, and a copy of Redis cannot be checked against guesses. Codes, addresses and passwords never appear in a URL, a log line or an error answer. For required limits and code checks, if Redis is not configured, not ready, fails or answers after 3 seconds, the route answers 503 and creates nothing. Upstream's in-memory stand-in is never used.

To reset a limit, wait for its window to end. In an emergency, delete the matching `ours:trial-signup:v1:*` keys. (A `JWT_SECRET` change, which also signs everyone out, starts every count again and voids every code.)

## Limits to know

- A container restart or redeploy clears Redis attempt counts, unused codes and first sign-in reminders. Codes sent just before a restart stop working. Owners can still sign in and open **Business profile** from the calendar. Redis limits cover bursts of requests. The lifetime count for `OURS_PUBLIC_TRIAL_CAP` lives in Postgres and survives restarts, redeploys and deletions. Signed reset and activation links keep working.
- **Recovery needs Redis while sign-up is on:** with Redis down or the email setup incomplete, password resets and activation resends answer 503 instead of being sent without a limit. With sign-up off they are upstream's again, with no limit.
- **Anti-abuse:** there is no CAPTCHA or bot check. The per-source limit can be avoided by an attacker with many addresses; outside Cloudflare, the source header can be set by the client. The service-wide ceilings are the hard bound on emails of each kind. An attacker can use them to block real sign-ups, password resets or activation resends for up to an hour, use up one address's three of a kind for a day (including a real owner's resets), or void someone's live codes with five wrong guesses (a new code then works, if that address has sends left). The same-origin rule on the reset and resend is a check on browsers only: a script can send any `Origin`.
- **Guessing:** with the default limits an address has at most 3 codes a day, each allowing at most 5 guesses: well under one chance in a million a day of guessing a code.
- **Timing:** while room remains (or uncapped), an existing address answers faster than a new one, which waits for the email; during an email outage a new address gets 503 and an existing one still gets 200. Once `OURS_PUBLIC_TRIAL_CAP` is `0` or full, step one refuses before reading any account, so new and existing addresses take the same path and get the same 403. Upstream's `/auth/register` still answers "Email already exists" before "Registration is disabled", so it can tell whether a local account exists; that route is upstream's and unchanged here.
- **Email:** the code email is sent once, with a 10-second limit, through the configured provider with our usual frame, not through `sendEmailSync` (which retries for seconds and cannot report a failure). A provider accepting the message is not proof of delivery. A late send can still arrive after a 503; its code then works as normal.
- **Reset and resend email failures are private:** both use upstream's `sendEmailSync`, which tries three times and never tells its caller whether it worked. The answer is the same either way, so a person whose reset email failed is not told; they can ask again within the limits. The attempt is counted even so. The reset email is upstream's and unchanged here: its logs can include the provider's reply and, if every attempt fails, the address. The resend keeps the address out of its logs only while the owner invitation is on. A reset for an existing account takes longer to answer than one for an unknown address, as upstream's always has.
- **Other sign-in methods:** only local (email) accounts are checked for an existing address, as in upstream registration.
- **Upstream email paths:** password reset and activation resends (beyond the checks, limits and answers above), team invitations and the orchestrator's queued emails are unchanged.
