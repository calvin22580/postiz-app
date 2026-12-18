# Cloudflare deployment (OURS)

<!-- OURS (2026-12-18): the maintenance prototype is out of the deploy path. -->
The Worker, container start and deploy commands below are the live ones. The
[maintenance controller](maintenance.md) is an offline prototype kept in
`src/maintenance.ts` and `src/maintenance.worker.ts`. It is not deployed, and
`check-maintenance.mjs` refuses any deploy that wires it back in. Before a
release read [rollback.md](rollback.md): back up the database first, and never
roll back by redeploying an older commit as it is.

Runs the app on Cloudflare Containers at `https://app.kanosena.com`. The plan and costs are in `deployment-plan.md` in the project files.

```
visitor ─▶ Worker (src/index.ts) ─▶ Durable Object "app" ─▶ container :5000
                                                         nginx ─▶ frontend :4200
                                                               └▶ backend  :3000 (/api)
                                                         orchestrator (Temporal worker)
                                                         redis (cache only, in memory)
container ─▶ PlanetScale Postgres (London)   container ─▶ Temporal Cloud (London)
container ─▶ R2 bucket tidepost-media-eu (media.kanosena.com for new uploads; media.steadylamp.com stays attached for older links)
```

- **One container, on 24/7.** A cron trigger calls the Durable Object every minute. It starts the container if it isn't running (first deploy, crash, Cloudflare host restart). After a deploy, it replaces the container when the image or any var or secret has changed, so a rotated key takes effect within a minute or two.
- **Nothing important lives on the container's disk.** The disk is wiped on every restart. Data lives in Postgres, scheduled posts in Temporal Cloud, and media in R2.
- **Start-up:** `start.sh` runs the pinned schema push (`prisma-push.sh`, Prisma 6.5.0 from the image, no download), then starts the three apps under PM2, which restarts one that crashes. If the push fails, no app starts and visitors keep seeing the holding page.
- **Cold start:** about 2 to 5 minutes, covering the schema push and three Node apps. Until it's ready, visitors see a "Just a moment" page that refreshes itself.
- **Size:** 1 vCPU, 3 GiB memory, 16 GB disk (`INSTANCE` in `src/index.ts`). The app uses about 2 GiB of memory. The disk must be at least the image size (about 8 GB). Changing the size replaces the running container within a minute or two of the deploy, like a changed secret.
- **Redis** holds a cache and short-lived upload sessions in memory. A restart only interrupts uploads that are in progress.
- **Upstream sync:** the Dockerfile copies a fixed list of root files rather than everything, so a stray `.env` can never reach the image. When an upstream release changes `Dockerfile.dev` or adds a root file its build needs, update `Dockerfile` here to match.
- **Upstream files:** none changed. `Dockerfile` here is our own copy of upstream's `Dockerfile.dev` steps. It adds Redis, copies only the folders the build needs, and rewrites one header in the copied `nginx.conf` at build time.

## Settings

Plain settings are in `wrangler.jsonc` under `vars`. Secrets are set on the Worker and never committed. `wrangler deploy` refuses to run if one is missing.

| Secret | What |
|---|---|
| `JWT_SECRET` | `openssl rand -base64 48` |
| `ENCRYPTION_KEY` | `openssl rand -base64 32`. **Keep a copy in the password manager.** Losing it means every channel has to be reconnected |
| `DATABASE_URL` | PlanetScale Postgres connection string (`?sslmode=require`) |
| `TEMPORAL_ADDRESS` | Temporal Cloud gRPC endpoint, `host:7233` |
| `TEMPORAL_NAMESPACE` | Full namespace name, e.g. `tidepost.abc12` |
| `TEMPORAL_API_KEY` | Temporal Cloud API key |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID (used for the R2 endpoint) |
| `CLOUDFLARE_ACCESS_KEY` / `CLOUDFLARE_SECRET_ACCESS_KEY` | R2 API token, Object Read & Write on `tidepost-media-eu` only |
| `OURS_STRIPE_SECRET_KEY` / `OURS_STRIPE_WEBHOOK_SECRET` / `OURS_STRIPE_PORTAL_CONFIGURATION` | Stripe sandbox key, signing secret of the webhook at `https://app.kanosena.com/api/ours/stripe/webhook`, and the portal configuration id. Optional: see `ours/README.md` (Payments with Stripe) |

Every string var and secret on the Worker is passed to the container as an environment variable, so a new app setting only needs `vars` or a new secret. No code change is needed.

This environment is a **demo for platform app reviews**: `SANDBOX_CHANNEL_ENABLED=true` (always labelled), `OURS_BILLING_MODE=stripe` with a Stripe sandbox key (test cards only, labelled "Test payments"), `DISABLE_REGISTRATION=true`. There are no Facebook, Instagram or LinkedIn keys until approvals land, and AI uses the `ANTHROPIC_API_KEY` sent by the GitHub deploy (see below). Without it, AI features use their demo fallbacks.

## One-time Temporal Cloud setup

With `TEMPORAL_TLS=true`, upstream skips creating its search attributes (`temporal.register.ts`), and Temporal Cloud rejects post workflows without them. Add them once to the namespace, as Keyword attributes:

```bash
brew install temporalio/brew/tcld
tcld --api-key "$TEMPORAL_API_KEY" namespace search-attributes add \
  -n "$TEMPORAL_NAMESPACE" --sa "organizationId=Keyword" --sa "postId=Keyword"
```

Or add them in the Temporal Cloud web UI (Namespace → Search Attributes).

## Deploy

Needs Docker running and a Wrangler login (`pnpm exec wrangler login`) on an account that has the Workers Paid plan.

```bash
cd ours/deploy/cloudflare
pnpm install                                 # uses this folder's own pnpm-workspace.yaml (pnpm 11 build approvals)
pnpm exec wrangler secret put JWT_SECRET   # repeat for each secret above (first time only)
pnpm run deploy                             # builds the image (needs about 4 GB RAM for Docker), pushes, deploys
```

Deploys attach the `app.kanosena.com` and `app.steadylamp.com` custom domains (the Worker redirects the old one to `FRONTEND_URL`). After deploying, the cron replaces the running container within a minute or two, then the cold start runs.

`pnpm run deploy` and the GitHub workflow both run `check-maintenance.mjs` first (so does Wrangler's own build step).

### A closed deploy (no trial wave, no live payments)

This is the ordinary release. In the workflow leave both confirmations unticked. `check-controlled-trial.py` must print `closed`, which needs `OURS_PUBLIC_TRIALS=false`, `OURS_PUBLIC_TRIAL_CAP=0`, `OURS_TRIAL_ONLY=true` and `DISABLE_REGISTRATION=true` in `wrangler.jsonc`, as committed.

- Repository secrets the workflow needs: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Every other repository secret in the table below is optional and is sent only if set.
- Worker secrets that must already exist (`secrets.required` in `wrangler.jsonc`; the deploy refuses without them): `JWT_SECRET`, `ENCRYPTION_KEY`, `DATABASE_URL`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`.
- Checkout stays closed because `OURS_TRIAL_ONLY=true` refuses every plan change, whatever Stripe settings exist. With no `OURS_STRIPE_SECRET_KEY` or no `OURS_STRIPE_WEBHOOK_SECRET` billing is `off` as well. A live key is ignored unless `OURS_STRIPE_ALLOW_LIVE=true`.
- The deploy replaces the running container within a minute or two, as every deploy so far has. That stops the background worker mid-task: a post being published at that moment is interrupted and Temporal retries it on the new container. Nothing here fences or drains publishing first (the unprovisioned controls in [maintenance.md](maintenance.md) and `ours/instagram-worker-rollout.md` were meant to). Deploy when no post is due for the next 15 minutes, and check the first posts afterwards for duplicates or errors.
- A deploy leaves Worker secrets it does not send as they are, and the closed path does not read the stored list. Before the release, check the names once with `pnpm exec wrangler secret list` (names only, no values): none of `OURS_STRIPE_ALLOW_LIVE`, `OURS_REAL_CHANNEL_POSTS`, `OURS_ALLOW_DIRECT_POSTING`, `OURS_SCHEDULER_STANDARD_MODE`, `OURS_OWNER_INVITE`, `OURS_MANAGED_BOOT` or any `OURS_TRIAL_*` name may be stored on the Worker.

- Logs: `pnpm run logs` for the Worker. Container logs are in the Cloudflare dashboard under Workers → Containers.
- Type check after changing `wrangler.jsonc`: `pnpm run types && pnpm run check`

## Costs (estimate)

About $26–29 a month for the container on 24/7 (memory is most of it), plus about $5–7 for PlanetScale and a few dollars for Temporal Cloud. See `deployment-plan.md`.

## Deploy from GitHub (no local Docker)

`.github/workflows/ours-deploy-cloudflare.yml` runs the same deploy on GitHub's machines. Start it from the repo's **Actions** tab ("Deploy to Cloudflare (ours)", Run workflow). It is manual only.

It needs two repository secrets (Settings → Secrets and variables → Actions):
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`: an account API token created from the "Edit Cloudflare Workers" template, plus **Containers: Edit** if it's listed separately, scoped to this account and the `kanosena.com` and `steadylamp.com` zones.

The app's secrets stay on the Worker. Apart from its own two Cloudflare secrets above, the workflow sees only the ones below: each repository secret that is set is sent with the deploy (`wrangler deploy --secrets-file`) under the Worker name shown, and the log lists the names it sent. Other Worker secrets are left as they are. Once one of these repository secrets is set, every deploy sends it again, so the repository secret is the one to change from then on.

| Repository secret | Worker secret |
|---|---|
| `ANTHROPIC_API_KEY` | `ANTHROPIC_API_KEY` |
| `EMAIL_SMTP_TOKEN` | `EMAIL_PASS` |
| `DATABASE_URL` | `DATABASE_URL` |
| `TEMPORAL_API_KEY` | `TEMPORAL_API_KEY` |
| `R2_ACCESS_KEY` / `R2_SECRET_KEY` | `CLOUDFLARE_ACCESS_KEY` / `CLOUDFLARE_SECRET_ACCESS_KEY` |
| `LINKEDIN_CLIENT_SECRET` | `LINKEDIN_CLIENT_SECRET` |
| `GOOGLE_GMB_CLIENT_ID` / `GOOGLE_GMB_CLIENT_SECRET` | `GOOGLE_GMB_CLIENT_ID` / `GOOGLE_GMB_CLIENT_SECRET` |
| `THREADS_APP_ID` / `THREADS_APP_SECRET` | `THREADS_APP_ID` / `THREADS_APP_SECRET` (the Threads app ID and secret from the Meta app's Threads use case, not the Facebook ones; see `ours/docs/platform-review/threads.md`) |
| `TIKTOK_CLIENT_ID` / `TIKTOK_CLIENT_SECRET` | `TIKTOK_CLIENT_ID` / `TIKTOK_CLIENT_SECRET` (TikTok app or its Sandbox, see `ours/docs/platform-review/tiktok.md`) |
| `OURS_STRIPE_SECRET_KEY` | `OURS_STRIPE_SECRET_KEY` |
| `OURS_DATAFORSEO_LOGIN` / `OURS_DATAFORSEO_PASSWORD` | the same names (DataForSEO API login and password, for "Searches that matter"; see `ours/README.md`) |
| `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` | `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` (OAuth client in the separate `kanosena-youtube` Google Cloud project, see `ours/docs/platform-review/youtube.md`) |
| `PINTEREST_CLIENT_ID` / `PINTEREST_CLIENT_SECRET` | `PINTEREST_CLIENT_ID` / `PINTEREST_CLIENT_SECRET` (Pinterest app ID and secret, see `ours/docs/platform-review/pinterest.md`) |
| `TELEGRAM_TOKEN` | `TELEGRAM_TOKEN` (bot token from @BotFather; once the bot exists, also add its username as a `TELEGRAM_BOT_NAME` var in `wrangler.jsonc`, see `ours/docs/platform-review/more-platforms.md`) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` / `DISCORD_BOT_TOKEN_ID` | the same names (Discord application and its bot token) |
| `MASTODON_CLIENT_ID` / `MASTODON_CLIENT_SECRET` | the same names (app registered on mastodon.social, upstream's default `MASTODON_URL`) |
| `X_CLIENT_ID` / `X_CLIENT_SECRET` | the same names (the X app's OAuth 2.0 client ID and secret; X gives new apps OAuth 2.0 only, used with `X_OAUTH_VERSION=2`; see `ours/docs/platform-review/x.md`) |
| `TUMBLR_CLIENT_ID` / `TUMBLR_CLIENT_SECRET` | the same names (OAuth consumer key and secret of the Kanosena app at tumblr.com/oauth/apps) |
| `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` | the same names (app in the Twitch developer console) |
| `KICK_CLIENT_ID` / `KICK_SECRET` | the same names (app in Kick's developer settings) |
| `DRIBBBLE_CLIENT_ID` / `DRIBBBLE_CLIENT_SECRET` | the same names (app in Dribbble's developer settings) |
| `MEWE_APP_ID` / `MEWE_API_KEY` | the same names (MeWe developer programme, application only) |
| `WHOP_CLIENT_ID` | the same name (Whop app; upstream uses no client secret) |
| `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` | the same names, only if Reddit approves the app |
| `SLACK_ID` / `SLACK_SECRET` | the same names (Slack app client ID and secret), only if we decide to offer Slack |
| `OURS_GEMINI_API_KEY` | `OURS_GEMINI_API_KEY` (photo touch-ups; only used once `OURS_PHOTO_EDITS=true`) |

To send another Worker secret this way, add a `WORKER_<Worker name>` line to the workflow's `env`.

### Rotating a key

1. Create the new key while the old one still works: a new PlanetScale role, Temporal API key or R2 token, a second LinkedIn client secret, or a Stripe roll with a delayed expiry. A database role that the app uses needs the `postgres` permission, because the app pushes the schema when it starts.
2. Put it in the repository secret without showing it, for example `pbpaste | gh secret set TEMPORAL_API_KEY -R calvin22580/postiz-app`, and in the Mac `.env` (`DEPLOY_*` lines).
3. Run "Deploy to Cloudflare (ours)" on `main`, wait for the cold start, and check that you can sign in, a Sandbox post publishes and an image uploads.
4. Only then switch off the old key.

`ENCRYPTION_KEY` and `JWT_SECRET` are not rotated this way: the app uses them to decrypt stored data, so changing either would break existing channels.

### App email

Password resets, account activation and notifications are sent from `no-reply@kanosena.com` through Cloudflare Email Sending, over SMTP with upstream's `nodemailer` provider (settings in `wrangler.jsonc`). Each email carries a readable plain-text part made from the HTML by `ours/email/plain.text.ts` (upstream sent the raw HTML as the text part). `kanosena.com` is onboarded under Email Service → Email Sending; its records live on `cf-bounce.kanosena.com`, `cf-bounce._domainkey.kanosena.com` and `_dmarc.kanosena.com`. DMARC is `p=none` with aggregate reports going to Cloudflare DMARC Management (dashboard → Email → DMARC Management, turned on 26/11/2026); the plan is to move to `p=quarantine` once a week of reports shows Cloudflare Email Sending, iCloud and Amazon SES (`news.kanosena.com`) all passing. Change the record only through DMARC Management or the DNS API, never by hand-editing in a way that drops the `rua` address. The iCloud MX and SPF records on the root are untouched. `EMAIL_SMTP_TOKEN` is a Cloudflare account API token with only **Email Sending: Edit**. Included in Workers Paid: 3,000 emails a month, then $0.35 per 1,000. Sending logs: dashboard → Email Service → Email Sending. Never change Worker settings in the dashboard or through the settings API: on 20/11/2026 that dropped the container and took the site down.
