# Public trial sign-up (server side)

Off by default. Nothing in the deploy configuration turns it on. When on, anyone can create a new business account on the ordinary free trial, without asking us, an invitation or payment. The trial starts the first time the workspace reads its plan, as it already does. Trial length, prices, billing and limits are unchanged.

Nothing is stored for an address until its owner proves they can read its email: no account, no workspace, no password. Step one only emails a code. Step two takes the code with the business name and password, and only then creates the account, already verified.

## Step one: `POST /auth/trial`

Same-origin JSON with exactly `{"email": "..."}` and nothing in the query. The address is trimmed and lowercased, and must be valid. With `DISALLOW_PLUS` set, an address with `+` is refused.

- For a new address, the server emails a one-time code of 8 random decimal digits to that address only. Subject "Your Kanosena verification code" (the brand name follows `NEXT_PUBLIC_BRAND_NAME`). The email says it expires in 10 minutes, not to share it, and to ignore the email if it was not expected. It has no link.
- For an address that already has an account, nothing is sent, stored or changed. The answer is the same.
- Asking again is the resend: same route, same limits. Every code sent stays usable until it expires or is spent. Typing the address again never voids a code already sent.
- Success is always `200 {"sent": true}`.

## Step two: `POST /auth/trial/complete`

Same-origin JSON with exactly `{"email", "code", "company", "password"}` and nothing in the query.

- `email` as in step one. `code` is a string of exactly 8 digits, not trimmed. `company` is trimmed and must be 3–128 characters. `password` is not trimmed and must be 12–64 characters and at most 72 bytes in UTF-8 (bcrypt ignores anything longer). Invalid details are refused before the code is checked, and do not use it up.
- The code is checked and spent in one Redis step, so of any simultaneous requests only one succeeds. Success spends every code sent to that address.
- Then the server creates one local account that owns a new workspace, through upstream's own nested create. The account is stored activated in the same write. Nothing joins a team, sends an activation email, starts tracking or the newsletter, records attribution, or calls another service. No cookie, session or token is returned.
- Success is `200 {"created": true}`. The page then signs in through the normal `POST /auth/login` with the same address and password.

## Wrong and expired codes

A code lasts 10 minutes. Every wrong code for an address counts one wrong guess against each code then live for it, whatever the network. A code survives 4 wrong guesses; the 5th voids it. A new code (step one again, within the limits) starts at none. Wrong guesses never touch an account.

## Answers

| Status | Step one | Step two |
|---|---|---|
| 200 | `{"sent": true}`, for new and existing addresses alike | `{"created": true}` |
| 400 | Invalid address, extra fields, query data, wrong origin, a session or team invitation | The same, invalid details, or a wrong, expired, used or voided code (one answer for all) |
| 404 | Sign-up is off | Sign-up is off |
| 409 | — | The code was right, but the address has an account (made since the code was sent) |
| 429 | Too many attempts. Try again later | — |
| 503 | Not available: email, Redis or the database not ready, the first workspace not yet created, or the email was not sent | Not available: Redis or the database not ready. If it happens after the code was accepted, the code is spent: ask for a new one |

Validation errors keep Nest's usual 400 body, which names the field that failed. A wrong code gets a plain 400 without detail. Only someone holding a valid code for the address can see a 409.

A browser carrying a session, a team invitation or an organisation choice (`auth`, `org`, `showorg`, `impersonate` as cookie or header, if not empty) is refused with 400. The app's signed-out requests send none of them. Its fetch helper sends JSON with credentials, and an `auth` header only when it can read one.

## Upstream's activation resend

While sign-up is on, upstream's `POST /auth/resend-activation` would otherwise say whether an address has an account and email any inactive account without a limit. A global interceptor (`trial.resend.interceptor.ts`, registered only with the sign-up) puts it behind the same checks and the same attempt limits (shared with step one, so the two routes together send no more), then lets upstream's handler run and answers `{"success": true}` whatever the account's state. Upstream's own validation errors still answer 400. Trial accounts are never inactive, so they never need this route. With sign-up off, the route is exactly upstream's, and the owner invitation's verification and resends are unchanged.

## Switches

All three must be exactly `"true"`, read at start-up (route registration) and on every request:

- `OURS_PUBLIC_TRIALS`: sign-up on or off.
- `OURS_TRIAL_ONLY`: new accounts start on the ordinary free trial only.
- `DISABLE_REGISTRATION`: upstream's unrestricted registration stays closed. `/auth/can-register` keeps returning `register: false`.

The private owner invitation (`OURS_OWNER_INVITE`, `ours/docs/owner-invite.md`) is separate. Either can be on without the other.

Before switching on, the same prerequisites as the invitation apply: a working email provider with all its settings, sender name and address, the canonical HTTPS `FRONTEND_URL`, `JWT_SECRET`, a ready `REDIS_URL` with Lua, at least one existing workspace, and `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_CLIENT_ID` and `NOT_SECURED` unset. Missing any of these gives 503; no live checks are made. Check that request and response bodies are not logged or recorded.

Set non-secret switches only through `ours/deploy/cloudflare/wrangler.jsonc` and the approved deploy workflow, never in the dashboard. Switching on needs Calvin's explicit go, and the separate frontend form.

To close sign-up, remove `OURS_PUBLIC_TRIALS` and redeploy. Accounts already created are unaffected. Codes not yet used stop working with the route.

## Attempt limits

Every step-one request and every activation resend that passes the checks counts once against all three limits before any database work. A refused attempt counts against none. Each window starts with its first attempt. Step two is not limited by network: a code, once sent, can be used from anywhere, bounded by the wrong-guess rule.

| Limit | Default | Window | Setting |
|---|---|---|---|
| Per source (IPv4 address, or IPv6 /64) | 10 | 1 hour | `OURS_TRIAL_SOURCE_LIMIT` |
| Per address | 3 | 24 hours | `OURS_TRIAL_EMAIL_LIMIT` |
| Whole service | 60 | 1 hour | `OURS_TRIAL_HOURLY_LIMIT` |

Settings take whole numbers from 1 to 100000; anything else keeps the default. The source is Cloudflare's `CF-Connecting-IP` when present, otherwise the address upstream's `RealIP` reads (Express's own for the resend).

## What Redis holds

- `ours:trial-signup:v1:source:<digest>`, `ours:trial-signup:v1:email:<digest>`, `ours:trial-signup:v1:all`: attempt counts.
- `ours:trial-signup:v1:codes:<digest>`: one hash per address. Each field is a digest of the address and one code; its value is `<expiry in ms>:<wrong guesses>`. The key expires with its newest code and is deleted when a code is spent or the last one is voided.

The digests are HMACs keyed with `JWT_SECRET`, so no address, IP, code or password is stored, and a copy of Redis cannot be checked against guesses. Codes, addresses and passwords never appear in a URL, a log line or an error answer. If Redis is not configured, not ready, fails or answers after 3 seconds, the route answers 503 and creates nothing. Upstream's in-memory stand-in is never used.

To reset a limit, wait for its window to end. In an emergency, delete the matching `ours:trial-signup:v1:*` keys. (A `JWT_SECRET` change, which also signs everyone out, starts every count again and voids every code.)

## Limits to know

- **Restart:** the live app runs Redis inside the container without persistence. A container restart or redeploy clears every count and every code, so the limits bound bursts, not lifetime totals, and a code sent just before a restart stops working.
- **Anti-abuse:** there is no CAPTCHA or bot check. The per-source limit can be avoided by an attacker with many addresses; outside Cloudflare, the source header can be set by the client. The service-wide ceiling is the hard bound on emails. An attacker can use it to block real sign-ups for up to an hour, use up one address's three sends for a day, or void someone's live codes with five wrong guesses (a new code then works, if that address has sends left).
- **Guessing:** with the default limits an address has at most 3 codes a day, each allowing at most 5 guesses: well under one chance in a million a day of guessing a code.
- **Timing:** an existing address answers faster than a new one, which waits for the email. During an email outage a new address gets 503 and an existing one still gets 200. Upstream's `/auth/register` still answers "Email already exists" before "Registration is disabled", so it can tell whether a local account exists; that route is upstream's and unchanged here.
- **Email:** the code email is sent once, with a 10-second limit, through the configured provider with our usual frame, not through `sendEmailSync` (which retries for seconds and cannot report a failure). A provider accepting the message is not proof of delivery. A late send can still arrive after a 503; its code then works as normal.
- **Other sign-in methods:** only local (email) accounts are checked for an existing address, as in upstream registration.
- **Upstream email paths:** password reset, team invitations, activation resends (beyond the limits above) and the orchestrator's queued emails are unchanged.
