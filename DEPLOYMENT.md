# DEPLOYMENT.md

What Kanosena needs in production: the services and the environment variables the code reads. **Nothing is deployed by this document.** First written against upstream **v2.26.0** (`docker-compose.yaml`, `Dockerfile.dev`, `var/docker/nginx.conf`, `.env.example`).

**How we deploy:** the live app runs on Cloudflare Containers at `https://app.kanosena.com`, with PlanetScale Postgres (London), Temporal Cloud (London) and R2. The runbook (release checklist, backup, secrets, the deploy command and the container change-over) is `ours/deploy/cloudflare/README.md`, and the live settings are in `ours/deploy/cloudflare/wrangler.jsonc`. That file's `HIDDEN_PROVIDERS` decides which platforms owners are offered. The rest of this document is the general requirements list.

Sizes marked *estimate* are ours, worked out from the compose file and build settings. They are not vendor figures. Check them against real load on a staging box.

## Services

| # | Service | What it does | Options | Minimum size (*estimate*) |
|---|---|---|---|---|
| 1 | **App container** (our image) | One container running nginx on port 5000 plus three Node processes under pm2: **frontend** (Next.js, :4200), **backend** (NestJS API, :3000, served under `/api/`) and **orchestrator** (Temporal workers). On start it runs `prisma db push` | Any Docker host or PaaS (Railway, Render, Fly, a VPS) | 2 vCPU, **4 GB RAM** for a small number of customers. The build alone needs 4 GB (`NODE_OPTIONS=--max-old-space-size=4096`), so build in CI rather than on a tiny box |
| 2 | **PostgreSQL** (app data) | All app data via Prisma | Managed Postgres in a UK or EU region. Upstream uses Postgres 17 | 1 vCPU, 1–2 GB RAM, 10 GB disk, daily backups |
| 3 | **Redis** | Cache, throttling, OAuth state, short-lived keys | Managed Redis (Upstash, Redis Cloud) or a container. Upstream uses 7.x | 256 MB is enough to start |
| 4 | **Temporal** | Runs scheduled posting workflows. **Posts don't publish without it** | **Temporal Cloud** (supported: `TEMPORAL_TLS=true` + `TEMPORAL_API_KEY`), or self-host `temporalio/auto-setup:1.28.1` with its own Postgres 16 and Elasticsearch 7.17 as in `docker-compose.yaml` | Self-hosted: about 2 GB RAM in total for Temporal, its Postgres and Elasticsearch (ES heap is 256 MB in the compose file). Temporal Cloud avoids running three more services |
| 5 | **Object storage** | Uploaded media and channel avatars | `STORAGE_PROVIDER=cloudflare` (Cloudflare R2, the only cloud option in the code) or `local` with a persistent volume | R2 pay-as-you-go. Use `local` only on a single server with backups |
| 6 | **Email** | Account activation, notifications, digests | `EMAIL_PROVIDER` = `resend`, `ses` or `nodemailer` (SMTP) | Our own account and verified sending domain |
| 7 | **TLS / domain** | HTTPS on the final domain | PaaS-managed TLS, or Caddy or Cloudflare in front | Required: OAuth callbacks need https (see `PLATFORM_APPROVALS.md`) |

Not needed for this milestone's scope: Temporal UI and admin tools (keep them internal if used), Spotlight (debug only), pgAdmin and RedisInsight (dev compose only), RunPod, Deepgram, Transloadit, Stripe.

**Single-server option for a pilot (*estimate*):** one VPS with 4 vCPU, 8 GB RAM and 80 GB SSD in a UK or EU region, running services 1–4 from a compose file like upstream's, with R2 for media and managed backups of both Postgres databases.

**Scaling later:** run extra orchestrator workers. `EXCLUDE_QUEUE` pins provider queues to particular workers and `WORKER_CONCURRENCY_DIVIDER` reduces concurrency per worker. Set `RUN_CRON` on exactly one instance, because it registers the infinite or cron workflows (`libs/temporal/infinite.workflow.register.ts`).

## Our own image

Upstream's compose uses `ghcr.io/gitroomhq/postiz-app:latest`. **We must not use it.** It carries Postiz branding, and it is not our source, which breaks AGPL source-matching (see `AGPL_COMPLIANCE.md`). We build our own image from this repository with `ours/deploy/cloudflare/Dockerfile` (same steps as upstream's `Dockerfile.dev`: Node 22, pnpm 10.6.1, `pnpm install`, `pnpm run build`, then nginx and pm2). `pnpm run deploy` builds it locally and pushes it to Cloudflare's container registry. Deploy only commits that are pushed to the public repository.

## Environment variables

### Required
| Variable | Value / notes |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_SECRET` | Long random string, unique per environment |
| `FRONTEND_URL` | Public app URL, e.g. `https://app.kanosena.com`. **All OAuth callbacks are built from this** |
| `MAIN_URL` | Same as `FRONTEND_URL` in a single-domain setup |
| `NEXT_PUBLIC_BACKEND_URL` | Public API URL. With the bundled nginx: `{FRONTEND_URL}/api` |
| `BACKEND_INTERNAL_URL` | `http://localhost:3000` inside the container |
| `TEMPORAL_ADDRESS` | e.g. `temporal:7233`, or the Temporal Cloud endpoint |
| `IS_GENERAL` | `true` (upstream: "required for now") |
| `STORAGE_PROVIDER` | `cloudflare` (recommended) or `local` |
| `NODE_ENV` | `production` |

### Temporal Cloud (if used)
`TEMPORAL_NAMESPACE`, `TEMPORAL_TLS=true`, `TEMPORAL_API_KEY`.

### Storage
- **R2:** `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`, `CLOUDFLARE_BUCKETNAME`, `CLOUDFLARE_BUCKET_URL`, `CLOUDFLARE_REGION=auto`.
- **Local:** `UPLOAD_DIRECTORY=/uploads`, `NEXT_PUBLIC_UPLOAD_DIRECTORY=/uploads`, and a persistent volume.

### Email
`EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, then one of:
- Resend: `RESEND_API_KEY`
- SES: `SES_REGION`, `SES_ACCESS_KEY`, `SES_SECRET_ACCESS_KEY`
- SMTP: `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASS`

Setting `EMAIL_PROVIDER` turns on account activation by email.

### Security (strongly recommended)
| Variable | Notes |
|---|---|
| `ENCRYPTION_PROVIDER=local` + `ENCRYPTION_KEY` | Encrypts channel tokens at rest. Create the key with `openssl rand -base64 32` and **keep it safe**: losing it means every customer reconnects every channel. `aws-kms` is the alternative (`ENCRYPTION_KMS_*`) |
| `DISABLE_REGISTRATION` | `true` until we open sign-ups |
| `API_LIMIT` | Public API requests per hour (default 30 in `.env.example`) |

### Social platforms (first platforms)
| Variable | Platform |
|---|---|
| `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Facebook Pages and Instagram (Facebook Business) |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | Instagram (Standalone). **Not used by us:** Meta no longer offers Instagram Login to new apps (17/11/2026), so this channel is hidden with `HIDDEN_PROVIDERS`. **Not in upstream `.env.example`**, but read by `instagram.standalone.provider.ts` |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn and LinkedIn Page |
| `TIKTOK_CLIENT_ID`, `TIKTOK_CLIENT_SECRET` | TikTok (`tiktok` channel, our `OursTiktokProvider`). Hidden with `HIDDEN_PROVIDERS` until TikTok's app review and audit pass. Pack: `ours/docs/platform-review/tiktok.md` |
| `OURS_TIKTOK_AUDITED` | `true` only once TikTok has approved our Content Posting API audit. Until then every TikTok post is "Only me" (TikTok's rule for unaudited apps) |
| `HIDDEN_PROVIDERS` | Comma-separated identifiers to hide from the add-channel screen. Use it to show only the platforms we support, e.g. everything except `facebook,instagram,instagram-standalone,linkedin,linkedin-page` and the Sandbox |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | YouTube (our `OursYoutubeProvider`: three scopes only). OAuth client from a Google Cloud project of its own (`kanosena-youtube`), so YouTube's sensitive-scope verification never holds up Google Business Profile. Hidden until Google verifies the scopes. Pack: `ours/docs/platform-review/youtube.md`. Note: `gmb` falls back to these if `GOOGLE_GMB_*` is unset, so keep `GOOGLE_GMB_*` set. Upstream's "Continue with Google" sign-in uses this same client on the backend. Setting these never puts a Google button on our hosted sign-in page: that is `OURS_GOOGLE_SIGN_IN` (under "Ours") |
| `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET` | Pinterest. Hidden until Pinterest grants Standard access (Trial pins are visible only to us). Pack: `ours/docs/platform-review/pinterest.md` |
| `TELEGRAM_TOKEN`, `TELEGRAM_BOT_NAME` | Telegram (a bot the owner adds to their channel). No review. See `ours/docs/platform-review/more-platforms.md` |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID` | Discord (our `OursDiscordProvider`: each connected server is named after the server, not our app). No review for our use |
| `MASTODON_URL`, `MASTODON_CLIENT_ID`, `MASTODON_CLIENT_SECRET` | Mastodon, one server only (upstream default `https://mastodon.social`). Not offered yet |
| `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_OAUTH_VERSION` | X (OAuth 2.0 client ID and secret; `X_OAUTH_VERSION=2` switches upstream's X channel to OAuth 2.0, which X requires for apps made from 01/12/2026). No review, but X charges per call (pay-per-use credits). Upstream commit fe070b0af, which this needs, is part of v2.30.0. Pack: `ours/docs/platform-review/x.md` |
| `TUMBLR_CLIENT_ID`, `TUMBLR_CLIENT_SECRET` | Tumblr (no review; 250 posts a day per user). Pack: `ours/docs/platform-review/more-platforms.md` |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` | Twitch (chat messages and announcements in the owner's own channel). Not offered yet |
| `KICK_CLIENT_ID`, `KICK_SECRET` | Kick (chat messages in the owner's own channel). Not offered yet |
| `DRIBBBLE_CLIENT_ID`, `DRIBBBLE_CLIENT_SECRET` | Dribbble (shots). Not offered yet |
| `MEWE_APP_ID`, `MEWE_API_KEY`, `MEWE_HOST` | MeWe (developer programme by application; `MEWE_HOST` defaults to `https://mewe.com`). Not offered yet |
| `WHOP_CLIENT_ID` | Whop forums (no client secret in upstream's code). Not offered yet |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` | Reddit (every new app needs Reddit's approval, commercial use needs a contract). Not offered |
| `SLACK_ID`, `SLACK_SECRET` | Slack (commercial apps go through the Slack Marketplace). Not offered |
| `DISABLE_X_ANALYTICS` | `true` on our live site: switches off X statistics and upstream's X auto-repost and auto-reply plugs, which read likes at our cost. Posting is unaffected |
| Bluesky | Nothing to set: the owner connects with their handle and an app password (our `OursBlueskyProvider`). Hidden until we choose to offer it |

How to get these: `PLATFORM_APPROVALS.md`.

### Ours
- `SANDBOX_CHANNEL_ENABLED`: turns on the Sandbox channel (off by default, `libs/ours/sandbox/sandbox.config.ts`). Keep it off in production unless the environment is deliberately a demo. Sandbox posts are always labelled.
- `OURS_REAL_CHANNEL_POSTS`: lets owners approve weekly AI posts onto their own channels, not only Sandbox ones (off by default, `libs/ours/captions/caption.plan.ts`). Turn it on only after a test post on each live platform. Each post is still published only after the owner approves it.
- `OURS_FIRST_WEEK_FROM` (a `YYYY-MM-DD` day), `OURS_FIRST_WEEK_WELCOME`, `OURS_FIRST_WEEK_REMINDERS` and `OURS_FIRST_WEEK_QUESTIONS`: the guided first week for new owners. Off by default. They need a privacy policy change first, and the reminders also need the SES settings above (`ours/docs/guided-first-week.md`).
- `OURS_PHOTO_POSTS`: `true` lets owners turn a pile of photos into scheduled posts with one press. Off by default. It needs `ANTHROPIC_API_KEY` (without it, only labelled examples on the Sandbox channel) and a privacy policy line first. `OURS_PHOTO_POSTS_CUSTOMER_MAX_USD` (default 4) is the most it may cost one business in 28 days (`ours/docs/photo-posts.md`).
- `OURS_TEAM_INVITES`: `true` lets owners invite people on a plan with team members (Team, Pro and Ultimate). Off by default: without it nobody can be invited or join, and only the deletions below still run. Publish the privacy wording first (`teamInvites` in `legal.defaults.json`, once the owner has approved it): we keep an invited person's address until they join, or 30 days after the invitation runs out, and delete an account made by an invitation 30 days after it was last in a business. How it works, and what switching it off again leaves behind: `ours/README.md`, "Team invitations".
- `OURS_PHONE_APPS`: `true` lets our iPhone and Android apps sign up for notifications and tells them what each channel needs. Off by default: the apps then say they aren't open yet, and no notification leaves the server. Publish the privacy wording about notifications first. `OURS_PHONE_APPS_OLDEST` (default `1.0.0`) is the oldest app version that may still be used. Apple's notifications need `OURS_APPLE_PUSH_KEY` (the `.p8` key, a secret), `OURS_APPLE_PUSH_KEY_ID`, `OURS_APPLE_TEAM_ID` and `OURS_IPHONE_APP_ID`; Google's need `OURS_GOOGLE_PUSH_ACCOUNT` (a service account's JSON, a secret). The backend and the orchestrator need the same ones (`ours/docs/phone-apps.md`).
- `OURS_POSTHOG_KEY` (PostHog's EU project key, public by design), `OURS_OPENAI_ADS_PIXEL_ID` and `OURS_OPENAI_ADS_API_KEY` (a secret): how people use the website and app, and what our ChatGPT adverts led to, each only after a yes. Off by default, and the adverts part needs both of its settings. Publish the privacy wording first (`ours/docs/visitors.md`).
- `NEXT_PUBLIC_DEFAULT_LOCALE` (default `en-GB`) and `NEXT_PUBLIC_DEFAULT_TIMEZONE` (default `Europe/London`): date format and calendar time zone for users who haven't chosen their own. Leave them unset for UK defaults; an empty string switches back to the browser. Frontend build time. See `ours/README.md`.
- `NEXT_PUBLIC_LEGAL_*`: company facts printed on the privacy, terms and data deletion pages (company number, registered address, ICO number, last-updated date, reviewed). Frontend build time. List and defaults in `ours/README.md` ("Legal pages").
- `OURS_GOOGLE_SIGN_IN`: leave unset. On our hosted app (the host of `FRONTEND_URL` is exactly `app.kanosena.com`) the sign-in and sign-up pages leave out upstream's "Continue with Google" button unless this is `true` (`apps/frontend/src/ours/sign-in/sign.in.config.ts`). It is a decision of its own, separate from YouTube and Google Business Profile review: setting `YOUTUBE_CLIENT_*` for a channel or a test never shows the button. Turn it on only once Google sign-in has been tested and its consent screen is ready for the public. The frontend server reads it when a page is requested and needs no Google ID or secret of its own. Every other host keeps upstream's button and ignores this setting. It only hides the button: the backend's Google sign-in route is unchanged.
- `OURS_LOGIN_ACCOUNT_LIMIT` (default 10), `OURS_LOGIN_CEILING` (default 50) and `OURS_LOGIN_SOURCE_LIMIT` (default 30): sign-in attempts allowed in 15 minutes at one account from one network, at one account from anywhere, and from one network. Leave unset. See `ours/README.md` ("Sign-in attempt limits").
- `OURS_OAUTH_REGISTER_SOURCE_LIMIT` (default 60) and `OURS_OAUTH_REGISTER_HOURLY_LIMIT` (default 1000): AI assistant client registrations (`POST /api/oauth/register`) allowed in 15 minutes from one network, and in an hour in total. Leave unset unless assistants connecting are refused. See `ours/README.md` ("Assistant registration limits").
- `COPILOTKIT_TELEMETRY_DISABLED` and `MASTRA_TELEMETRY_DISABLED`: set both to `true` wherever the backend runs. They stop upstream's AI helper (CopilotKit, with Mastra behind it) reporting usage from the server to CopilotKit, Segment and PostHog US, none of which is in our privacy policy. The live site sets them in `wrangler.jsonc`, and its release gate refuses a deploy without them. See `ours/README.md`.
- `NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS`: leave unset in production. `true` shows upstream's developer screens (Agents / Dev, OAuth apps, Connect Agents onboarding step), which point at upstream's docs and tools. Hiding them does not turn off the public API, but no new OAuth app can be created.

### Leave unset in production
These are upstream or third-party extras we haven't chosen to use. Leaving them unset disables the feature.

- **Upstream billing:** `STRIPE_*`, `REVENUECAT_*`, `FEE_AMOUNT`. Note that **without `STRIPE_PUBLISHABLE_KEY` upstream's plan limits are off**. Our own billing uses `OURS_STRIPE_*`, `OURS_BILLING_MODE` and the Autumn settings instead (`ours/README.md`, "Plans and usage").
- **AI:** `OPENAI_API_KEY`, `FAL_KEY`, `EVOLINK_API_KEY`, `ELEVENSLABS_API_KEY`, `TAVILY_API_KEY`. Setting `OPENAI_API_KEY` turns on upstream's AI features, including the agent that can schedule posts directly. Keep it unset until our approval-first AI milestones decide how to handle those features.
- **Analytics and tracking:** `NEXT_PUBLIC_GTM_ID`, `NEXT_PUBLIC_FACEBOOK_PIXEL`, `FACEBOOK_PIXEL_ACCESS_TOKEN`, `DATAFAST_*`, `CHATBASE_TOKEN`, `LEADJOURNEY_*`. Add only with our own accounts and a cookie notice (UK GDPR / PECR).
- **Other third-party features:** `NEXT_PUBLIC_POLOTNO` (needs our own commercial licence), `RUNPOD_*`, `DEEPGRAM_API_KEY`, `TRANSLOADIT_*`, `DUB_*` / `SHORT_IO_*` / `KUTT_*` / `LINK_DRIP_*`, `NEYNAR_*`, `HUBSPOT_*`, `MCP_*`, `OPENAI_OAUTH_CLIENT_ID`, `APPLE_*`, `GITHUB_CLIENT_*`, `POSTIZ_GENERIC_OAUTH` and `POSTIZ_OAUTH_*`.
- **Other platforms' credentials** until we support them.
- `NOT_SECURED`: must never be `true` in production.
- `DISABLE_SSRF_PROTECTION`: must never be `true` in production.

### Optional monitoring
`NEXT_PUBLIC_SENTRY_DSN` with our own Sentry project.

## UK and data notes

- Host the database, Redis and storage in a UK or EU region, and record the region in the privacy policy.
- `TZ` can be set on the container. Scheduling uses each user's own timezone setting, so leave `TZ=UTC` on servers and set **Europe/London** as the user default in the app. Milestone 1a records where that is possible.
- Back up both the app Postgres and (if self-hosted) the Temporal Postgres. Losing Temporal's database loses scheduled-but-unsent posts' timers. The posts stay in the app database. Upstream also has a `missing.post.workflow` that searches for missed posts.

## Before each release

The first deploy is done (16/11/2026), so its one-off checklist is gone (it is in git history). Follow the release checklist in `ours/deploy/cloudflare/README.md`: a finished database backup, no post due, `pnpm run deploy`, then wait for the container change-over and check the live site. Two settings still need a deliberate choice whenever they change:

- [ ] `SANDBOX_CHANNEL_ENABLED` (off unless it's a demo environment)
- [ ] `OURS_REAL_CHANNEL_POSTS` (on only after a test post on each live platform)
