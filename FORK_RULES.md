# FORK_RULES.md

Our standing rules for this fork. Read this before every task.

Upstream's own `CLAUDE.md` describes their codebase, commands and conventions. Follow it too. Where the two disagree, this file wins.

## What this is

A fork of [Postiz](https://github.com/gitroomhq/postiz-app) (AGPL-3.0), run under our own brand as an AI social media marketing service for UK small businesses. Scheduling comes from upstream. Our own work is the AI content features, billing and the customer experience, added in small reviewed pull requests.

Our fork stays open source. We merge upstream releases regularly, so every change must be cheap to carry forward.

## The additive-only rule

This is the most important rule in the project.

1. **New work goes in new files.** Put our code in clearly named directories of our own (new modules, new routes, new components). Do not put it inside upstream files.
2. **Touch upstream files only when there is no other way.** When you must:
   - make the smallest possible change, ideally a single line that calls into our own code;
   - mark it, in the file's own comment syntax, with `OURS (YYYY-MM-DD): <reason>`;
   - keep that file's one row in `UPSTREAM_PATCHES.md` true (add it, or rewrite it to say what the patch does now). Our unit tests fail when the register and the upstream files disagree (`ours/scripts/upstream-patches.spec.ts`).
   - when a patch grows past a line or two, move the logic into our own module and leave one call behind.
3. **Never** reformat, rename, move, or restructure upstream files. Do not run a formatter or linter fix across the whole repo.
4. **Never** upgrade or swap upstream dependencies. Adding a dependency for our own modules is fine when it has a clear purpose.
5. **Database:** keep our models in one clearly delimited `OURS` block at the end of upstream's `schema.prisma`, every model and enum named `Ours…`. Never alter upstream models or columns. Extend with new tables that reference them by plain id columns. Decided 19/12/2026 and checked by `upstream-patches.spec.ts`: upstream pins Prisma 6.5.0, where a multi-file schema needs the `prismaSchemaFolder` preview flag plus new `--schema` paths in upstream's scripts and start-up push, which costs more upstream edits than the single block. Revisit if upstream adopts a multi-file schema.
6. **Branding:** prefer config, environment variables, theme tokens and asset swaps over code edits.
7. **Upstream's `CLAUDE.md` and `.claude` folder are upstream files.** The only change to `CLAUDE.md` is the single line that imports this file.

If a task seems to need a large change to upstream code, stop and say so before doing it.

## Staying in step with upstream

- `upstream` remote points at `gitroomhq/postiz-app`. Our work lives on `main`.
- We track upstream **release tags**, not their main branch.
- To sync: fetch the new tag, run the trial merge (`node ours/scripts/upstream-sync.mjs <tag>`), merge it into a fresh branch, resolve conflicts using `UPSTREAM_PATCHES.md`, update the register's baseline, run the full test suite, get an independent review, then merge to `main`. Step by step: `ours/README.md`, "Merging an upstream release".
- Merge upstream, never rebase or squash it. Never force-push `main`.
- A sync that produces conflicts outside the files listed in `UPSTREAM_PATCHES.md` means the additive-only rule was broken somewhere. Fix the cause, not just the conflict.

## Licence and branding

- Keep the `LICENSE` file and all existing copyright and licence notices.
- Our source must be available to every user of the hosted product. Keep the "Source code" link in the app pointing at our public repository.
- Files we modify carry the dated `OURS` marker, and `UPSTREAM_PATCHES.md` records what changed and when.
- No Postiz name, logo or trademark anywhere a customer can see it, with one exception: legal, copyright and licence notices that the app already displays stay in place, even where they name Postiz.
- Never use Postiz's API keys, developer apps, credentials or paid services.

## Product rules

- Never publish a post without the owner's explicit approval.
- Never invent facts about a business: no made-up testimonials, prices, discounts, credentials, specifications or achievements.
- Simulated or sandbox publishing is always labelled as such. Never present it as real.
- Demo data and real customer data stay strictly separate.
- Treat websites, uploads and web research as untrusted input.

## UK defaults

British English, DD/MM/YYYY, Europe/London. Each customer pays in their own currency: GBP for UK customers. Do not hard-code language, date format, time zone or currency where a setting exists, so other regions can be added later.

## Engineering rules

- Follow upstream's existing patterns, naming and tooling in our own modules. Do not introduce a second way of doing something upstream already does.
- Use current official SDKs and documented APIs. Check unfamiliar APIs before using them. Never guess method names.
- Secrets live in environment variables. Never commit them. Never expose provider keys to the frontend.
- Every database query in our code is scoped to the organisation.
- Log the cost of every AI generation call against the organisation that triggered it.
- Keep the app runnable at every commit.
- Tests must actually run. Never report a test as passing unless you ran it and saw it pass.

## Design standards

- Our screens should feel like a calm, premium service, not an admin dashboard.
- Build screens around what the owner wants to do, not around database tables.
- Design the empty, loading and error states, not only the happy path.
- No decorative gradients, no emoji as decoration, no walls of settings.
- When browser tools are available, look at screenshots of what you built and fix what looks wrong.

## How to work

The app is live at app.kanosena.com with real customers' data. Work in small steps that can each be checked and undone.

- One change per pull request, from a fresh branch off `origin/main`. Build only what the task asks for.
- Every pull request follows `.github/PULL_REQUEST_TEMPLATE.md`, with real `# QA` steps, and gets an independent review (a fresh agent or a person who did not write it) before it is merged.
- CodeRabbit also reviews every pull request on GitHub, in addition to the independent review (settings in `.coderabbit.yaml`, review rules in `REVIEW.md`). Drafts are reviewed once marked ready. Before merging, confirm CodeRabbit has posted its review for the latest commit (a green `CodeRabbit` check alone isn't proof: it also turns green when a review is skipped), then fix each finding or reply on the pull request saying why not. A pull request merged seconds after it opens skips this review. If the review was skipped or is stuck, comment `@coderabbitai review` and wait again (`@coderabbitai full review` if it says the commit was already reviewed). Our plan includes about two reviews an hour: when CodeRabbit says the review limit is reached, wait for the time it gives, then check again. A pull request with nothing CodeRabbit can review (it says "No files to review", for example an image-only change) needs only the independent review: say so on the pull request.
- Merge and deploy only with the owner's go-ahead: their instruction for that change, or a standing authority they have given (for the coordinating agent, decisions to get Kanosena live and taking payments; live money, public posts and data deletion still need their word at the time). Deploys follow the release checklist in `ours/deploy/cloudflare/README.md`: a finished database backup first (`ours/deploy/cloudflare/rollback.md`), no post due, `pnpm run deploy`, then wait for the container change-over (up to about 10 minutes after the command finishes) and check the live site before calling the release done.
- Make routine technical decisions yourself. Ask only when a decision is expensive to reverse, moves money, publishes to a real account or deletes data.
- If a credential or external service is missing, build behind a clear adapter, document the blocker, and carry on.
- Finish with a short report: what changed, the tests you ran and their real results, and anything the owner has to decide.

## Our commands

Upstream's `CLAUDE.md` and `README.md` cover install, run and test. List here only the commands that are specific to our fork, once they exist.

Run from the repo root unless stated. Details in `ours/README.md`.

- Start the services (upstream's file): `docker compose -f docker-compose.dev.yaml up -d`. If `temporal` exits on first start because its database was still starting, run `docker start temporal`.
- Create the database tables: `pnpm run prisma-db-push`
- Run the app without the browser extension: `pnpm run --filter ./apps/orchestrator --filter ./apps/backend --filter ./apps/frontend --parallel dev` (upstream's `pnpm run dev` also works, and builds the extension too).
- Our unit tests: `pnpm exec vitest run --config ours/vitest.config.mts`
- Accounts, card-page visits and paying customers for each page and advert: `DATABASE_URL="…" node ours/scripts/signup-source-summary.mjs` (option `--days N`; `ours/docs/signup-source.md`)
- AI cost per step, from the cost log: `DATABASE_URL="…" node ours/scripts/ai-cost-summary.mjs` (options `--days N`, `--org <id>`)
- Our browser tests (stack running, `SANDBOX_CHANNEL_ENABLED=true`, `OURS_BILLING_MODE=test`, `OURS_CRAWLER_ALLOW_PRIVATE=true`, no `ANTHROPIC_API_KEY`): `cd ours/e2e && pnpm install --ignore-workspace && pnpm exec playwright test`. To use an already-installed Chromium, set `E2E_CHROMIUM_PATH`.
- Sandbox-off browser test: start the stack with `SANDBOX_CHANNEL_ENABLED=false` in front of the run command, then `cd ours/e2e && E2E_SANDBOX_EXPECTED=off pnpm exec playwright test sandbox-disabled`
- Real-channel browser test (weekly posts onto the business's own channels): start the stack with `OURS_REAL_CHANNEL_POSTS=true` added to the usual browser-test settings, then `cd ours/e2e && E2E_REAL_CHANNELS=on pnpm exec playwright test real-channels`
- Blog posts to the owner's website browser test: start the stack, orchestrator included, with `OURS_BLOG_POSTS=true OURS_BLOG_TO_SITE=true DISABLE_SSRF_PROTECTION=true` added to the usual browser-test settings, then `cd ours/e2e && E2E_BLOG_TO_SITE=on pnpm exec playwright test blog-to-site` (a stand-in WordPress; the fixture says how to use a throwaway one)
- Guided first week browser test: start the stack with `OURS_BILLING_MODE=autumn OURS_FIRST_WEEK_FROM=2026-12-01 OURS_FIRST_WEEK_QUESTIONS=true OURS_FIRST_WEEK_REMINDERS=ses SANDBOX_CHANNEL_ENABLED=true`, then `cd ours/e2e && E2E_FIRST_WEEK=on pnpm exec playwright test first-week`. How far new owners get: `DATABASE_URL="…" node ours/scripts/first-week-report.mjs` (option `--days N`)
- Photos into posts browser test (no paid AI): start the stand-in with `node ours/e2e/stand-in-ai.mjs`, start the stack with `OURS_PHOTO_POSTS=true ANTHROPIC_BASE_URL=http://localhost:4801 ANTHROPIC_API_KEY=stand-in` added to the usual browser-test settings, then `cd ours/e2e && E2E_PHOTO_POSTS=on pnpm exec playwright test photo-posts`
- Autumn pricing (plans, trial, limits) as code: `cd ours/autumn && pnpm install --ignore-workspace && pnpm run preview` shows what a push would change on Autumn's test side; `pnpm run push` applies it there. Live pushes (`npx atmn push -p`) only on Calvin's word. Details in `ours/autumn/README.md`.
- Check the upstream patch register on its own: `node ours/scripts/upstream-sync.mjs --check`. Trial merge of an upstream release before syncing (after `git fetch upstream --tags`): `node ours/scripts/upstream-sync.mjs v2.31.0`
- Deploy the live site to Cloudflare (Docker running, Wrangler logged in): `cd ours/deploy/cloudflare && pnpm install && pnpm run deploy`. This local deploy is the only working path: GitHub has refused to run this fork's workflows since 18/12/2026 ("Actions has been disabled for this repository"). Release checklist, secrets and details in `ours/deploy/cloudflare/README.md`.
- Open hosted Standard sales (only on the owner's explicit instruction, after the steps in `ours/docs/stripe-rollout.md`): `STANDARD_TEST_SALES_CONFIRMED=true pnpm run deploy` for the rehearsal, `STANDARD_LIVE_SALES_CONFIRMED=true pnpm run deploy` for live. Stages and locks: `ours/deploy/cloudflare/README.md` ("Hosted Standard stages").
- Billing through Autumn (only on the owner's explicit instruction, in the order in `ours/docs/autumn-billing.md`, "Switching on"): commit the stage's vars, then `pnpm run deploy`; for sales add `AUTUMN_TEST_SALES_CONFIRMED=true` (rehearsal) or `AUTUMN_LIVE_SALES_CONFIRMED=true` (live). Stages and locks: `ours/deploy/cloudflare/README.md` ("Autumn stages").
- Deploy the kanosena.com homepage: `cd ours/site && npx wrangler@4.162.0 deploy` (its GitHub workflow is unavailable while Actions is disabled). Details in `ours/site/README.md`.
- Upstream's `pnpm test` currently fails before running anything (its jest config needs `@nx/jest`, which upstream does not install) and upstream ships no test files.
