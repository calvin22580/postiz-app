# Cloudflare deployment (OURS)

Before a release read [rollback.md](rollback.md): back up the database first,
and never roll back by redeploying an older commit as it is.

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

- **One container, on 24/7.** A cron trigger calls the Durable Object every minute. It starts the container if it isn't running (first deploy, crash, Cloudflare host restart). After a deploy, it replaces the container when the image or any var or secret has changed, so a rotated key takes effect within a few minutes.
- **It runs in the EU.** The instance (`app-3` in `src/index.ts`) is created in Cloudflare's EU jurisdiction, close to the database in London. `app-2`, before it, had been created in the US, so every database query took about 75 ms longer. An instance never moves, so a move means a new instance name. On the deploy that brings this in, both run for a few minutes: `app-2` serves visitors until `app-3` is ready, then stops. Its image is from before the graceful stop, so it is ended after 4 minutes: deploy with no post due, as always. Check the location afterwards under Workers & Pages, Containers.
- **Nothing important lives on the container's disk.** The disk is wiped on every restart. Data lives in Postgres, scheduled posts in Temporal Cloud, and media in R2.
- **Start-up:** `start.sh` runs the pinned schema push (`prisma-push.sh`, Prisma 6.5.0 from the image, no download), then starts the three apps under PM2, which restarts one that crashes. If the push fails, no app starts and visitors keep seeing the holding page.
- **Cold start:** about 2 to 5 minutes, covering the schema push and three Node apps. Until it's ready, visitors see a "Just a moment" page that refreshes itself.
- **Size:** 1 vCPU, 3 GiB memory, 16 GB disk (`INSTANCE` in `src/index.ts`). The app uses about 2 GiB of memory. The disk must be at least the image size (about 8 GB). Changing the size replaces the running container within a minute or two of the deploy, like a changed secret.
- **Database connections:** `start.sh` gives the backend 8 and the orchestrator 5. The database (PlanetScale PS-5) takes 25 in all, so check that before raising them or running a second container.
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

The committed settings (`vars` in `wrangler.jsonc`) keep sign-up closed (`DISABLE_REGISTRATION=true`), keep the labelled Sandbox channel on for platform reviews (`SANDBOX_CHANNEL_ENABLED=true`) and use our own billing through Autumn with live keys (`OURS_BILLING_MODE=autumn`, `OURS_AUTUMN_ALLOW_LIVE=true`, `OURS_STRIPE_ALLOW_LIVE=true`). Which Autumn stage they make is printed by the gate (below). AI uses the `ANTHROPIC_API_KEY` stored on the Worker; without it, AI features use their demo fallbacks.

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

Deploys attach the `app.kanosena.com` and `app.steadylamp.com` custom domains (the Worker redirects the old one to `FRONTEND_URL`). After deploying, the cron replaces the running container, then the cold start runs. Allow up to about 10 minutes after `pnpm run deploy` finishes (19/12/2026: about 9 minutes, then about 2 minutes of 503 while the new container started).

<!-- OURS (2026-12-19): the local deploy is the one in use. -->
**This local deploy is the only working path today.** Since 18/12/2026 GitHub refuses to start this fork's workflows ("Actions has been disabled for this repository"), so "Deploy from GitHub" below is unavailable until that is resolved. A local deploy sends no secrets: the Worker keeps the ones already stored.

### Release checklist

1. Merge the release to `main` through a reviewed pull request, and deploy from a clean checkout of `main` at that commit.
2. Back up the database and wait for the backup to finish ([rollback.md](rollback.md), "Before every deploy").
3. Check that no post is due in the next 15 minutes (`Post.state = 'QUEUE'`, `publishDate`), with a read-only query.
4. `pnpm run deploy`. If an image layer push times out ("timeout awaiting response headers" or "Container application settings were not fully applied"), run it again: the rebuild is cached.
5. Wait for the container change-over (up to about 10 minutes, above). The old container keeps answering 200 until then, so look for a sign of the new version (a new route answering 401 rather than 404, or a new column) before calling the release live. The footer's "Source code" link is one: it opens `https://github.com/calvin22580/postiz-app/tree/<commit>`, where `<commit>` is the `git rev-parse HEAD` the deploy ran from.
6. Check the site: sign in, open the calendar, publish a Sandbox post, upload an image, and look at the first real posts after the release for duplicates or errors.
7. Check the app's own logs arrive: in the Cloudflare dashboard, Workers → `tidepost-app` → Observability shows `schema-push |`, `backend-out |` and `orchestrator-out |` lines with times after the change-over.

<!-- OURS (2026-12-19): one release gate on both deploy paths. -->
`pnpm run deploy` runs `deploy.sh`. It and the GitHub workflow run the same release gate on the same inputs, before anything is built:

1. `check-controlled-trial.py --before-inventory`: the `vars` in `wrangler.jsonc` and the confirmation variables must form exactly one stage (below). Nothing has called Cloudflare yet.
2. `pnpm exec wrangler secret list --format json` piped to `check-controlled-trial.py --locks`: the names of the secrets stored on the Worker (never their values) must fit that stage.
3. `wrangler deploy` with `OURS_DEPLOY_STAGE` set to the stage. Wrangler's build command (`wrangler.jsonc` `build`) runs `check-controlled-trial.py --build`, which checks the stage again. A bare `pnpm exec wrangler deploy` has no stage and is refused. `wrangler types` (`pnpm run check`) skips this check.

`deploy.sh` deploys `closed`, the Standard stages, the Autumn stages, `first-five` and first-five beside a Standard or Autumn live stage (below), and sends no secrets. For the first-five stages it runs the full check with the stored names as the workflow does, and tells the checker that no repository settings are read, which is true on this path. Any other stage name is refused. The private trial stages (`controlled`, cap 1, and `pilot`, cap 2) were retired on 19/12/2026: their settings (`OURS_TRIAL_PILOT_APPROVED`, `OURS_TRIAL_TEST_*`, a tester digest) are refused on both paths in vars and deploy inputs; as stored Worker secrets they are refused on first-five stages only, and the app no longer reads them.

<!-- OURS (2026-12-19): the Source code link names the deployed commit. -->
After the gate passes, `deploy.sh` also writes the commit it deploys (`git rev-parse HEAD`) to `source-commit.txt` (gitignored), only when `git status --porcelain` is empty and a branch on `origin` already contains the commit (as of the last fetch); otherwise it warns and leaves the file empty. The Dockerfile copies the file if present and builds the frontend with `NEXT_PUBLIC_SOURCE_COMMIT`, so the app's "Source code" link opens that exact commit (AGPL section 13). With the file empty or absent (a dirty tree, an unpushed commit, or the GitHub workflow, which does not write it yet) the link opens the repository. Deploy only merged `main`, as the release checklist says.

### A closed deploy (no trial wave, no live payments)

This is the ordinary release while nothing is sold. Locally run `pnpm run deploy` with no confirmation variable; in the workflow (when Actions works) leave every confirmation unticked. `python3 -B check-controlled-trial.py --before-inventory` prints the stage that the committed `wrangler.jsonc` deploys. `check-controlled-trial.py` must print `closed`, which needs `OURS_PUBLIC_TRIALS=false`, `OURS_PUBLIC_TRIAL_CAP=0`, `OURS_TRIAL_ONLY=true` and `DISABLE_REGISTRATION=true` in `wrangler.jsonc`, as committed.

- Repository secrets the workflow needs: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Every other repository secret in the table below is optional and is sent only if set.
- Worker secrets that must already exist (`secrets.required` in `wrangler.jsonc`; the deploy refuses without them): `JWT_SECRET`, `ENCRYPTION_KEY`, `DATABASE_URL`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`.
- Checkout stays closed because `OURS_TRIAL_ONLY=true` refuses every plan change, whatever Stripe settings exist. With no `OURS_STRIPE_SECRET_KEY` or no `OURS_STRIPE_WEBHOOK_SECRET` billing is `off` as well. A live key is ignored unless `OURS_STRIPE_ALLOW_LIVE=true`.
- The deploy replaces the running container within about 10 minutes, as every deploy so far has. The old container is asked to stop first (SIGTERM): it takes no new posts, finishes the ones it is publishing (3 minutes at most) and keeps serving visitors meanwhile. Posts that fall due during the change-over go out once the new container is up. The first deploy that brings this in waits 4 minutes for the older container, which doesn't know how to stop, and then ends it as before. Still deploy when no post is due for the next 15 minutes, and check the first posts afterwards for duplicates or errors.
- A deploy leaves Worker secrets it does not send as they are. Every deploy now reads the stored names and refuses a stored `OURS_SCHEDULER_STANDARD_MODE`, `OURS_STANDARD_TEST_SALES`, `OURS_STANDARD_LIVE_SALES`, `OURS_STRIPE_ALLOW_LIVE`, `OURS_STRIPE_STANDARD_PRICE_ID`, `OURS_SCHEDULER_TEST_ONLY`, `OURS_TRIAL_ONLY`, `OURS_BILLING_MODE`, `OURS_AUTUMN_ALLOW_LIVE` or `FRONTEND_URL`, and any `OURS_STANDARD_LOCK_*` or `OURS_AUTUMN_LOCK_*` (see below). The gate does not check the rest of the list, so before the release still check the names once with `pnpm exec wrangler secret list` (names only, no values): none of `OURS_REAL_CHANNEL_POSTS`, `OURS_ALLOW_DIRECT_POSTING`, `OURS_OWNER_INVITE` or any `OURS_TRIAL_*` name may be stored on the Worker.

### Hosted Standard stages

<!-- OURS (2026-12-19): selling hosted Standard goes through these stages only. -->
The order, the Stripe setup and the checks at each step are in `ours/docs/stripe-rollout.md` ("Before the first real sale"). This is what the gate enforces. Every stage in this first table also needs what `closed` needs (`OURS_PUBLIC_TRIALS=false`, `OURS_PUBLIC_TRIAL_CAP=0`, `DISABLE_REGISTRATION=true`, `OURS_BILLING_MODE=stripe`, `FRONTEND_URL=https://app.kanosena.com`, no trial settings), and the `vars` must hold exactly the settings shown, as exact strings. A setting not shown must be absent: `OURS_STANDARD_TEST_SALES=false` is refused, not read as off.

| Stage | `vars` in `wrangler.jsonc` | Confirmation at deploy | Stored on the Worker (names) |
|---|---|---|---|
| `closed` | none of the Standard settings; `OURS_TRIAL_ONLY=true` | none | no `OURS_STANDARD_LOCK_*` |
| `standard-recognise` (no sales) | `OURS_SCHEDULER_STANDARD_MODE=test`; `OURS_TRIAL_ONLY=true` | none | `OURS_STANDARD_LOCK_TEST` only, Stripe secrets, review email |
| `standard-recognise` (no sales) | `OURS_SCHEDULER_STANDARD_MODE=live`, `OURS_STRIPE_ALLOW_LIVE=true`; `OURS_TRIAL_ONLY=true` | none | `OURS_STANDARD_LOCK_LIVE` only, Stripe secrets, review email |
| `standard-test-sales` (rehearsal) | `OURS_SCHEDULER_STANDARD_MODE=test`, `OURS_STANDARD_TEST_SALES=true`; `OURS_TRIAL_ONLY=false` | `STANDARD_TEST_SALES_CONFIRMED=true` | `OURS_STANDARD_LOCK_TEST` only, Stripe secrets, review email |
| `standard-live-sales` (real money) | `OURS_SCHEDULER_STANDARD_MODE=live`, `OURS_STRIPE_ALLOW_LIVE=true`, `OURS_STANDARD_LIVE_SALES=true`; `OURS_TRIAL_ONLY=false` | `STANDARD_LIVE_SALES_CONFIRMED=true` | `OURS_STANDARD_LOCK_LIVE` only, Stripe secrets, review email |

<!-- OURS (2026-12-19): new businesses can join the trial while Standard is recognised or sold. -->
**First-five beside Standard.** The `first-five` admission (`OURS_PUBLIC_TRIALS=true`, `OURS_PUBLIC_TRIAL_CAP=6`, `OURS_TRIAL_CODE_CAP`) can run together with any one Standard stage above. The stage is then named after both, and needs both parts' rules and both confirmations:

| Stage | `vars` | Confirmation at deploy | Stored on the Worker (names) |
|---|---|---|---|
| `first-five` | first-five vars, no Standard settings, `OURS_TRIAL_ONLY=true` | `FIRST_FIVE_CONFIRMED=true` | no `OURS_STANDARD_LOCK_*`, no project-funded provider key (but see "Photo posts" and "The month of posts") |
| `first-five+standard-recognise` | first-five vars + a `standard-recognise` row | `FIRST_FIVE_CONFIRMED=true` | that row's lock and secrets, no project-funded provider key (but see "Photo posts" and "The month of posts") |
| `first-five+standard-live-sales` | first-five vars + the `standard-live-sales` row | `FIRST_FIVE_CONFIRMED=true` and `STANDARD_LIVE_SALES_CONFIRMED=true` | as `standard-live-sales`, no project-funded provider key (but see "Photo posts" and "The month of posts") |

- <!-- OURS (2026-12-21) --> Six places is the default. A larger `OURS_PUBLIC_TRIAL_CAP` also needs `TRIAL_PLACES_CONFIRMED` set to the same number on the deploy command (`ours/docs/trial-signup.md`, "More than six places").
- Every first-five rule still applies: the cap, `OURS_TRIAL_CODE_CAP`, no private trial setting, `MAIN_URL` and routes, and no `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `TAVILY_API_KEY`, `FAL_KEY`, `EVOLINK_API_KEY`, `ELEVENSLABS_API_KEY`, `RUNPOD_API_KEY`, `DEEPGRAM_API_KEY` or DataForSEO name in `vars`, sent or stored. While one of those is stored, every first-five stage is refused, except `ANTHROPIC_API_KEY` while photo posts or the month of posts are on (below).
- `first-five` never runs beside `standard-test-sales`: sign-up is never open while test payments are.
- While a Standard lock is stored, plain `first-five` is refused like `closed`: admission never drops recognition.
- In the app, a business that completes the trial sign-up while Standard is recognised starts the Standard trial (14 days, scheduling only, no AI) and can buy Standard once sales are open. With sales open, sign-up stays on although `OURS_TRIAL_ONLY` is `false`.
- Locally: `FIRST_FIVE_CONFIRMED=true pnpm run deploy`, adding `STANDARD_TEST_SALES_CONFIRMED=true` or `STANDARD_LIVE_SALES_CONFIRMED=true` for a sales stage. In the workflow: "First five" plus the matching Standard box.

- "Stripe secrets" means `OURS_STRIPE_SECRET_KEY` and `OURS_STRIPE_WEBHOOK_SECRET` stored (`OURS_STRIPE_PORTAL_CONFIGURATION` is optional). "Review email" means `OURS_BILLING_REVIEW_EMAIL` set exactly once: stored as a secret (keeps the address out of this public repository) or as a var.
- Confirmations are environment variables on the deploy command, `true` or `false`; absent means `false`. Locally: `STANDARD_TEST_SALES_CONFIRMED=true pnpm run deploy`. In the workflow: the boxes "Standard test sales" and "Standard LIVE sales". A confirmation that does not match the stage is refused, so each sales deploy needs its own deliberate one, and a settings change alone never opens sales. Test and live sales can never be open together.
- `OURS_STRIPE_STANDARD_PRICE_ID` and `OURS_SCHEDULER_TEST_ONLY` are refused in every stage, from every source. The Stripe secrets are refused as `vars`. None of the Standard settings may come from a `WORKER_*` input, the deploy shell's own environment or `secrets.required`.
- If the workflow sends `OURS_STRIPE_SECRET_KEY` (the repository secret is set), its prefix must match the stage's mode (`sk_test_`/`rk_test_` or `sk_live_`/`rk_live_`). Otherwise the gate cannot see the key's mode: see the limits below.

**Recognition locks.** `OURS_STANDARD_LOCK_TEST` and `OURS_STANDARD_LOCK_LIVE` are Worker secrets the gate reads by name only (the value is not used; the date is a good one). Put the lock for a mode just before the first deploy that recognises Standard in that mode. While a lock is stored, every deploy on either path must recognise exactly that mode: going back to `closed`, starting a trial stage or switching mode is refused with "Standard recognition does not match the lock on the Worker". That is what stops a later deploy silently dropping recognition and stranding subscribers. Delete a lock only once Stripe shows no Standard subscription left in that mode (see `stripe-rollout.md`).

Operator commands for these secrets (run from this folder; each prompts for the value, and each `put` or `delete` makes a new Worker version at once with the settings already deployed):

```bash
pnpm exec wrangler secret put OURS_STRIPE_SECRET_KEY            # key in the stage's mode
pnpm exec wrangler secret put OURS_STRIPE_WEBHOOK_SECRET        # whsec_ of the endpoint in that mode
pnpm exec wrangler secret put OURS_STRIPE_PORTAL_CONFIGURATION  # optional, bpc_ in that mode
pnpm exec wrangler secret put OURS_BILLING_REVIEW_EMAIL         # or a var, not both
pnpm exec wrangler secret put OURS_STANDARD_LOCK_TEST           # or _LIVE
pnpm exec wrangler secret delete OURS_STANDARD_LOCK_TEST        # only when no subscription is left in that mode
pnpm exec wrangler secret list                                  # names only
```

<!-- OURS (2026-12-21): Autumn billing. -->
### Autumn stages

Billing through Autumn (`OURS_BILLING_MODE=autumn`) has its own four stages. The order and what each step checks are in `ours/docs/autumn-billing.md` ("Switching on"). Each stage also needs what `closed` needs apart from `OURS_BILLING_MODE`, and none of the Standard settings (`OURS_SCHEDULER_STANDARD_MODE`, `OURS_STANDARD_TEST_SALES`, `OURS_STANDARD_LIVE_SALES`).

| Stage | `vars` in `wrangler.jsonc` | Confirmation at deploy | Stored on the Worker (names) |
|---|---|---|---|
| `autumn-test` | `OURS_BILLING_MODE=autumn`; `OURS_TRIAL_ONLY=true` | none | `OURS_AUTUMN_LOCK_TEST` only, Autumn and Stripe secrets, review email |
| `autumn-test-sales` | `OURS_BILLING_MODE=autumn`; `OURS_TRIAL_ONLY=false` | `AUTUMN_TEST_SALES_CONFIRMED=true` | as `autumn-test` |
| `autumn-live` | `OURS_BILLING_MODE=autumn`, `OURS_AUTUMN_ALLOW_LIVE=true`, `OURS_STRIPE_ALLOW_LIVE=true`; `OURS_TRIAL_ONLY=true` | none | `OURS_AUTUMN_LOCK_LIVE` only, Autumn and Stripe secrets, review email |
| `autumn-live-sales` | as `autumn-live` but `OURS_TRIAL_ONLY=false` | `AUTUMN_LIVE_SALES_CONFIRMED=true` | as `autumn-live` |

- "Autumn and Stripe secrets" means `AUTUMN_SECRET_KEY`, `OURS_AUTUMN_WEBHOOK_SECRET`, `OURS_STRIPE_SECRET_KEY` and `OURS_STRIPE_WEBHOOK_SECRET`, all stored, all on the stage's side. If a deploy sends `AUTUMN_SECRET_KEY` or `OURS_STRIPE_SECRET_KEY`, the prefix must match that side.
- `OURS_AUTUMN_LOCK_TEST` and `OURS_AUTUMN_LOCK_LIVE` work like the Standard locks above. While one is stored, every deploy must bill through Autumn on that side. A stored Standard lock refuses every Autumn stage.
- `OURS_BIGGER_PLANS` (what is on sale, `ours/docs/autumn-billing.md`, "Putting them on sale") doesn't change the stage: the gate leaves it alone.
- `first-five` runs beside `autumn-live-sales` only (`first-five+autumn-live-sales`), with both confirmations. It never runs beside the test side, nor beside `autumn-live`: the free trial starts with a card, so with payments closed nobody who signed up could use it.
- Refused in every stage, from every source: `OURS_AUTUMN_ORG_ID` and `OURS_SCHEDULER_AUTUMN*` (the sandbox mirror and scheduler tests). `OURS_AUTUMN_ALLOW_LIVE`, `OURS_BILLING_MODE` and the Autumn locks never come from a `WORKER_*` input, the shell or `secrets.required`. `AUTUMN_SECRET_KEY` and `OURS_AUTUMN_WEBHOOK_SECRET` are refused as `vars`.
- Locally: `AUTUMN_TEST_SALES_CONFIRMED=true pnpm run deploy` or `AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`. In the workflow: the boxes "Autumn test sales" and "Autumn LIVE sales".

```bash
pnpm exec wrangler secret put AUTUMN_SECRET_KEY             # am_sk_ key of the stage's side
pnpm exec wrangler secret put OURS_AUTUMN_WEBHOOK_SECRET    # whsec_ of Autumn's webhook on that side
pnpm exec wrangler secret put OURS_AUTUMN_LOCK_TEST         # or _LIVE
pnpm exec wrangler secret delete OURS_AUTUMN_LOCK_TEST      # when going live, with the live keys and lock (autumn-billing.md, step 5)
```

<!-- OURS (2026-12-27): photo posts. -->
### Photo posts

Beside any stage above, `OURS_PHOTO_POSTS=true` lets owners turn photos into scheduled posts. The order is in `ours/docs/photo-posts.md` ("Switching on"). The gate enforces:

- Exactly `true`, in `vars` only: a stored secret or a `WORKER_*` input of this name is refused on every stage. So is one of `OURS_PHOTO_POSTS_CUSTOMER_MAX_USD`, `OURS_PHOTO_POSTS_MODEL` and `OURS_PHOTO_POSTS_CHECK_MODEL`, which decide what it costs us.
- `PHOTO_POSTS_CONFIRMED=true` on the deploy command exactly when it is set. The workflow has no box for it, so only `pnpm run deploy` can switch it on.
- `ANTHROPIC_API_KEY` stored on the Worker. While photo posts are on, this one key is allowed beside open sign-up; every other project-funded key is still refused there. Taking photo posts out while sign-up is open means deleting the key first, unless the month of posts stays on: it uses the same key.

<!-- OURS (2026-12-24): the month of posts. -->
### The month of posts

Beside any stage above, `OURS_MONTH` and `OURS_REAL_CHANNEL_POSTS` (both `true`) switch on a month of posts. `OURS_PHOTO_EDITS=true` may go with them. The order is in `ours/docs/hands-off-month.md` ("Switching on"). The gate enforces:

- Both settings or neither, exactly as written, in `vars` only: a stored secret or a `WORKER_*` input of these names is refused on every stage. So is one of `OURS_MONTH_MAX_USD`, `OURS_MONTH_CUSTOMER_MAX_USD`, `OURS_MONTH_IN_TRIAL`, `OURS_BUSINESS_LEARNING` and `OURS_LEARNING_FIRST_READ`, which decide what it costs us and who gets it.
- `MONTH_CONFIRMED=true` on the deploy command exactly when they are set. The workflow has no box for it, so only `pnpm run deploy` can switch the month on.
- `ANTHROPIC_API_KEY` stored on the Worker, or customers would get the demo's posts. While the month is on, this one key is allowed beside open sign-up; every other project-funded key is still refused there. Taking the month out while sign-up is open means deleting the key first, unless photo posts stay on: they use the same key.

Limits of the gate:

- Business learning needs `ANTHROPIC_API_KEY` too, so it goes on with the month or after it. The gate doesn't check that: without the key it would run as the labelled demo.
- It sees secret names, never values. It cannot tell whether the stored `OURS_STRIPE_SECRET_KEY` or `AUTUMN_SECRET_KEY` is a test or a live key (the app refuses an Autumn key from the other side, so a wrong one stops billing rather than mixing sides), or whether the webhook secret belongs to the right endpoint. A key in the wrong mode fails safe for sales (the app closes checkout) but also stops recognition, so put the key in the order `stripe-rollout.md` gives.
- A lock says recognition was deployed in that mode. It cannot count subscribers. Deleting it is the operator's statement that Stripe shows none.
- Changes made outside a deploy (`wrangler secret put`, the dashboard) are only checked at the next deploy. Never change Worker settings in the dashboard (see the end of this file).
- Rolling back a Worker version skips every check: `wrangler rollback`, `wrangler versions deploy <id>` and the dashboard's Rollback run no build command and restore that version's settings, which can reopen sales after an emergency close or drop recognition. Never use them; roll back only as in `rollback.md`.
- The gate checks settings, not results. After every Standard deploy, check the outcome on the site (the steps in `stripe-rollout.md` say what to look for).
- Each `wrangler secret put` or `delete` restarts the container (a 2 to 5 minute cold start, with nothing published meanwhile). Do them back to back in one window with no post due.
- Setting `OURS_DEPLOY_STAGE` by hand on a bare `wrangler deploy` passes the build-command check while skipping the stored-name check. The `vars` and confirmation checks still run. The workflow's trial stages are accepted at build time only when `GITHUB_ACTIONS=true`.
- On the workflow path, a set `OURS_STRIPE_SECRET_KEY` repository secret replaces the Worker's key on every deploy. Delete that repository secret before deploying a Standard or Autumn stage from the workflow, or keep it holding the key for that stage.

- Logs: `pnpm run logs` for the Worker. The app's own logs are among the Worker's in the Cloudflare dashboard, under Workers → `tidepost-app` → Observability: search for `backend`, `orchestrator` or `frontend` with `-out` or `-error` after it, or `schema-push`. The Worker copies them from the container every minute (`src/app.logs.ts`), because Cloudflare has kept nothing the container prints since it moved to the EU. Not copied: what nginx, Redis and `start.sh` itself print (such as its warning that it found no orchestrator to wait for), pm2's own log of restarts, and the app's last lines before it stops. Lines can hold customers' email addresses, and Cloudflare keeps them for 7 days.
- Type check after changing `wrangler.jsonc`: `pnpm run types && pnpm run check`

## Costs (estimate)

About $26–29 a month for the container on 24/7 (memory is most of it), plus about $5–7 for PlanetScale and a few dollars for Temporal Cloud. See `deployment-plan.md`.

## Deploy from GitHub (no local Docker)

<!-- OURS (2026-12-19): unavailable since 18/12/2026. -->
**Unavailable since 18/12/2026:** GitHub answers "Actions has been disabled for this repository" (HTTP 422) when the workflow is started, so use the local deploy above. The rest of this section describes the workflow for when it does.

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
2. Put it on the Worker without showing it: `pnpm exec wrangler secret put TEMPORAL_API_KEY` from this folder (it prompts for the value; the container restarts, so do it when no post is due). Also update the repository secret (`pbpaste | gh secret set TEMPORAL_API_KEY -R calvin22580/postiz-app`), because a workflow deploy sends the repository's value again once Actions works, and the Mac `.env` (`DEPLOY_*` lines).
3. Wait for the cold start, and check that you can sign in, a Sandbox post publishes and an image uploads. (With Actions working, step 2 can instead be the repository secret plus a "Deploy to Cloudflare (ours)" run on `main`.)
4. Only then switch off the old key.

`ENCRYPTION_KEY` and `JWT_SECRET` are not rotated this way: the app uses them to decrypt stored data, so changing either would break existing channels.

### Alerts

<!-- OURS (2026-12-21): how we hear that something is wrong. -->
Every minute the Worker's cron asks the app how it is (`GET /api/ours/health`, hidden from visitors) and emails `OURS_ALERT_EMAIL` when:

- the app hasn't answered, or keeps crashing, for 15 minutes (a deploy takes less);
- the database, Redis or the background worker (with Temporal) hasn't answered for 5 minutes;
- posts are more than 35 minutes late (a slow video can take 30), until they are two days late: one that will never go out would hide the next late one;
- posts failed to publish: straight away, then at most once an hour, counted by channel.

One email per problem, and one when all of them have been gone for 5 minutes. The code is `src/alerts.ts`. The emails go through the Worker's own `send_email` binding, so they don't need the container, and count towards the 3,000 a month in Workers Paid. The check runs in the same Durable Object that runs the container, so an outage of that, of Cloudflare or of the domain needs a monitor outside Cloudflare.

### App email

Password resets, account activation and notifications are sent from `no-reply@kanosena.com` through Cloudflare Email Sending, over SMTP with upstream's `nodemailer` provider (settings in `wrangler.jsonc`). Each email carries a readable plain-text part made from the HTML by `ours/email/plain.text.ts` (upstream sent the raw HTML as the text part). `kanosena.com` is onboarded under Email Service → Email Sending; its records live on `cf-bounce.kanosena.com`, `cf-bounce._domainkey.kanosena.com` and `_dmarc.kanosena.com`. DMARC is `p=none` with aggregate reports going to Cloudflare DMARC Management (dashboard → Email → DMARC Management, turned on 26/11/2026); the plan is to move to `p=quarantine` once a week of reports shows Cloudflare Email Sending, iCloud and Amazon SES (`news.kanosena.com`) all passing. Change the record only through DMARC Management or the DNS API, never by hand-editing in a way that drops the `rua` address. The iCloud MX and SPF records on the root are untouched. `EMAIL_SMTP_TOKEN` is a Cloudflare account API token with only **Email Sending: Edit**. Included in Workers Paid: 3,000 emails a month, then $0.35 per 1,000. Sending logs: dashboard → Email Service → Email Sending. Never change Worker settings in the dashboard or through the settings API: on 20/11/2026 that dropped the container and took the site down.
