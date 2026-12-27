# Invite one business owner

This pilot is off by default. The owner gets a new local account and a new workspace. Never use the review login, share its workspace or use a team link. No existing role, subscription or channel is copied. Since 23/12/2026 the workspace gets the same channels as a public sign-up, so it can never connect X (`trial-signup.md`, "Channel access for new workspaces").

## Before enabling

- Confirm an existing, activated **platform administrator** can sign in directly. Workspace ownership alone is insufficient. Stop if none exists. Do not grant privileges for this pilot.
- Keep `DISABLE_REGISTRATION=true` with at least one organisation. Check that `/api/auth/can-register` returns `register: false`. Leave `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_CLIENT_ID` and `NOT_SECURED` unset.
- Require the canonical HTTPS `FRONTEND_URL`, existing session signing configuration, a functioning email provider with all required settings, sender name and address, and a ready shared `REDIS_URL` supporting expiry and Lua. Check that request and response bodies are excluded from logging and recording. Never record codes, credentials, addresses or activation links.
- After review and explicit deployment approval, set the non-secret `OURS_OWNER_INVITE` to `"true"` for backend and frontend via `ours/deploy/cloudflare/wrangler.jsonc` and the approved **Deploy to Cloudflare (ours)** workflow. Never use dashboard settings. Verify public registration is still closed.

## Issue, verify and close

1. In the administrator's own session, open `/admin/owner-invite`. Enter one fresh address. Issue displays a code once and sends nothing. Use **Revoke the pending invitation** before replacing any lost or misdirected code.
2. Give the owner the fixed path `/auth/owner` and convey the code separately through an approved private channel. Never put it in a URL. The code lasts 24 hours. Matching trims surrounding whitespace and lowercases the whole address. Dots and plus tags remain significant.
3. Use a clean, signed-out private window without team invitations. The owner enters the code, address, business name and a 12–64 character password. The server spends the code before creating the workspace. The owner must follow the normal verification email in that window before signing in. Check that only the new business appears.
4. Revoke any unused code, remove the flag and redeploy through the same approved route. Confirm both pilot pages and APIs are unavailable and registration remains closed. If Redis is unavailable, disable immediately and leave off past the original expiry. Disabling leaves created accounts and already-issued verification links intact.

## Recovery and limits

Redis holds one digest for 24 hours. Redemption atomically replaces it with a 24-hour spent marker that revoke cannot clear. A restart of the current in-memory Redis loses both. This limits pending invitations and replay, with no durable lifetime quota. Disable after this owner.

A lost response or mail failure can leave an inactive account. A verification link expires after 24 hours. If the page says the account is already active but sign-in still asks for activation, request a fresh link. Use the existing `/auth/activate` resend form before considering another invitation. During the pilot all activation resends use address-free 24-hour links. These links skip sign-up tracking and newsletter enrolment even after switch-off. After three failed delivery attempts the app logs a fixed warning without recipient or provider details. The mail helper retries but does not confirm delivery. If creation failed, confirm no account exists and wait for the spent marker to expire. Never bypass verification or clear Redis.
