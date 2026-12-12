# Public trial sign-up (server side)

Off by default. Nothing in the deploy configuration turns it on. When on, anyone can create a new business account on the ordinary free trial, without asking us, a code or an invitation. The trial starts the first time the workspace reads its plan, as it already does. Trial length, prices, billing and limits are unchanged.

## What the route does

`POST /auth/trial` takes same-origin JSON with exactly `company`, `email` and `password`, and nothing in the query.

- `company` is trimmed and must be 3–128 characters. `email` is trimmed, lowercased and must be valid. `password` must be 12–64 characters. Nothing is cut short. With `DISALLOW_PLUS` set, an address with `+` is refused.
- A browser carrying a session, a team invitation or an organisation choice (`auth`, `org`, `showorg`, `impersonate` as cookie or header) is refused.
- The route creates one inactive local account that owns a new workspace, through upstream's own account creation. It never joins a team, sets a cookie, signs in, starts tracking or a newsletter, or calls another service.
- It sends the normal "Activate your account" email with an address-free 24-hour link (`ours/owner-invite/owner.activation.ts`). Activation does not enrol the address in the newsletter or sign-up tracking.
- Success is always `200 {"activate": true}`. An address that already has an account gets the same answer, and nothing is sent to or changed on that account. The page should say "If you already have an account, sign in or reset your password."

| Status | Meaning |
|---|---|
| 200 | `{"activate": true}`: check your email (or, for an existing address, sign in) |
| 400 | Invalid details, extra fields, a session or team invitation, wrong origin |
| 404 | Sign-up is off (the route is not registered) |
| 429 | Too many attempts. Try again later |
| 503 | Not available: email or Redis not ready, the first workspace not yet created, a database error, or the verification email could not be sent |

A 503 after the account was created means the verification email failed after three tries. The account stays inactive. Use the existing resend form on `/auth/activate`, which also works after sign-up is switched off. Submitting the form again gives the generic answer and does not send another email.

## Switches

All three must be exactly `"true"`, read at start-up (route registration) and on every request:

- `OURS_PUBLIC_TRIALS`: sign-up on or off.
- `OURS_TRIAL_ONLY`: new accounts start on the ordinary free trial only. It also keeps every activation resend address-free and free of marketing enrolment, including after sign-up closes.
- `DISABLE_REGISTRATION`: upstream's unrestricted registration stays closed. `/auth/can-register` keeps returning `register: false`.

The private owner invitation (`OURS_OWNER_INVITE`, `ours/docs/owner-invite.md`) is separate. Either can be on without the other.

Before switching on, the same prerequisites as the invitation apply: a working email provider with all its settings, sender name and address, the canonical HTTPS `FRONTEND_URL`, `JWT_SECRET`, a ready `REDIS_URL`, at least one existing workspace, and `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_CLIENT_ID` and `NOT_SECURED` unset. Missing any of these gives 503; no live checks are made. Check that request and response bodies are not logged or recorded.

Set non-secret switches only through `ours/deploy/cloudflare/wrangler.jsonc` and the approved deploy workflow, never in the dashboard. Switching on needs Calvin's explicit go, and the separate frontend form.

To close sign-up, remove `OURS_PUBLIC_TRIALS` only and redeploy. Keep `OURS_TRIAL_ONLY` while any trial account may still be unverified. Accounts and links already sent are unaffected.

## Attempt limits

Every request that passes validation and the readiness checks counts once against all three limits before any database work. A refused attempt counts against none. Each window starts with its first attempt.

| Limit | Default | Window | Setting |
|---|---|---|---|
| Per source (IPv4 address, or IPv6 /64) | 10 | 1 hour | `OURS_TRIAL_SOURCE_LIMIT` |
| Per address | 3 | 24 hours | `OURS_TRIAL_EMAIL_LIMIT` |
| Whole service | 60 | 1 hour | `OURS_TRIAL_HOURLY_LIMIT` |

Settings take whole numbers from 1 to 100000; anything else keeps the default. The source is Cloudflare's `CF-Connecting-IP` when present, otherwise the address upstream's `RealIP` reads. Redis keys are `ours:trial-signup:v1:source:<digest>`, `ours:trial-signup:v1:email:<digest>` and `ours:trial-signup:v1:all`. The digests are HMACs keyed with `JWT_SECRET`, so neither an address nor an IP is stored. If Redis is not configured, not ready, fails or answers after 3 seconds, the route answers 503 and creates nothing. Upstream's in-memory stand-in is never used.

To reset, wait for the window to end. In an emergency, delete the matching `ours:trial-signup:v1:*` keys. (A `JWT_SECRET` change, which also signs everyone out, starts every count again.)

## Limits to know

- **Restart:** the live app runs Redis inside the container without persistence. A container restart or redeploy clears every count, so the limits bound bursts, not lifetime totals.
- **Anti-abuse:** there is no CAPTCHA or bot check. The per-source limit can be avoided by an attacker with many addresses; outside Cloudflare, the source header can be set by the client. The service-wide ceiling is the hard bound. An attacker can use it to block real sign-ups for up to an hour, or use up one address's three attempts for a day.
- **Address squatting:** anyone can start an account for an address they don't own. It stays inactive. The real owner can use "forgot password", then the resend form, to take it over.
- **Timing:** an existing address answers faster than a new one. The upstream resend form already reveals whether an address has an account.
- **Email:** the provider accepting a message is not proof of delivery. Upstream's resend form still says it worked when a private delivery fails; a fixed warning without the recipient is logged.
- **Other sign-in methods:** only local (email) accounts are checked for an existing address, as in upstream registration.
- **Upstream email paths:** password reset, team invitations and the orchestrator's queued emails are unchanged and still go through `sendEmailSync` without private delivery.
