# REVIEW.md

Review instructions for this repository, read by CodeRabbit on every pull request. Our full rules are in `FORK_RULES.md` (loaded as a guideline too) and upstream's in `CLAUDE.md`. Where they disagree, `FORK_RULES.md` wins.

## What this repository is

Kanosena: a fork of [Postiz](https://github.com/gitroomhq/postiz-app) (AGPL-3.0), run as an AI social media service for UK small businesses. It is live at app.kanosena.com with real customers' data and payments. We merge upstream Postiz releases regularly, so every change must be cheap to carry forward.

A file is upstream's when it exists in the upstream release we are based on (named at the top of `UPSTREAM_PATCHES.md`). Files we added are ours wherever they live: most are in `ours/`, `apps/*/src/ours/` and `libraries/*/src/ours/`, but we also have our own frontend routes under `apps/frontend/src/app`, our own `.github` files and root documents such as `FORK_RULES.md` and `UPSTREAM_PATCHES.md`. If a file isn't in upstream's release, it's ours.

Upstream's `.github/copilot-instructions.md` is partly out of date: background jobs run on Temporal (`apps/orchestrator`), not BullMQ workers, and our tests run on Vitest, not Jest. Where it conflicts with `CLAUDE.md` or `FORK_RULES.md` on those points, follow them. The frontend is Next.js, so `apps/frontend/AGENTS.md` still applies.

## How to review

- Write in British English, plainly and briefly.
- Report real problems first: bugs, data leaks, security, broken fork rules. Skip style nitpicks in upstream files.
- Only review what the pull request changes. Don't comment on upstream code it doesn't touch.
- Never suggest reformatting, renaming, moving or restructuring upstream files, or upgrading or swapping upstream dependencies.

## Changes to upstream files

A change to a file that exists upstream is a patch to an upstream file. A file we added never needs a marker or a register row, and nor does an upstream file that the pull request puts back exactly as upstream has it (its register row should go instead). For an upstream file that still differs from upstream after the pull request, flag it when:

- the change is larger than it needs to be (logic that should sit in our own module, with one call left behind);
- the file has no dated `OURS (YYYY-MM-DD): <reason>` comment near the change (only the files under "Files that cannot carry a marker" in `UPSTREAM_PATCHES.md` are exempt);
- `UPSTREAM_PATCHES.md` isn't updated in the same pull request: every changed upstream file needs exactly one true row there;
- `schema.prisma` changes anything outside the single `OURS` block at the end, or a new model or enum in that block isn't named `Ours…`;
- a Temporal workflow file that already exists on `main` is edited (a new versioned workflow is required), or an activity's parameters change (a new activity is required);
- provider-specific logic (Facebook, Instagram and so on) appears in generic code instead of behind the provider interface.

## Backend and data

- Every database query in our code is scoped to the organisation. Flag any read or write that could reach another organisation's rows.
- Prisma only, never raw SQL. Backend changes go DTO, controller, service, repository (sometimes with a manager), with no shortcuts.
- Never return a raw Prisma row from a model that holds credentials (`Integration`, `User` and similar). Writes on those models use a `select` with only the fields needed.
- Code reached from payment webhooks (Stripe, RevenueCat and what they call) must not throw: every call that can fail is caught and logged.
- Don't change the meaning or format of a value already stored in an existing column, and don't expose a stored field to a new external surface (public API, MCP, webhooks) without saying so in the pull request.
- Secrets come from environment variables. Flag any committed secret, and any provider key that could reach the frontend.
- Every AI generation call logs its cost against the organisation that triggered it.

## Product rules

- Nothing is published to a real platform without the owner's explicit approval. Flag any path that could post without it.
- AI output must not invent facts about a business: testimonials, prices, discounts, credentials, specifications or achievements.
- Sandbox or simulated publishing is always labelled as such.
- Demo data and real customer data stay separate.
- Websites, uploads and web research are untrusted input.
- No Postiz name, logo or trademark where a customer can see it, apart from legal and licence notices that already show it.
- UK defaults are British English, DD/MM/YYYY, Europe/London and GBP, but don't hard-code language, date format, time zone or currency where a setting exists.

## Frontend

- Data fetching uses SWR through the `useFetch` hook, one SWR call per hook, with no `eslint-disable` for the rules of hooks.
- Use the existing Tailwind tokens and UI components. `--color-custom*` variables are deprecated. No UI components installed from npm.
- New screens handle the empty, loading and error states, not only the happy path.

## Pull request description

Flag the description if it doesn't follow `.github/PULL_REQUEST_TEMPLATE.md`, in particular:

- `# What kind of change does this PR introduce?` must give the type, the area and what concretely changed, not just "Bug fix." or "Feature.";
- `# QA` must have real numbered steps a reviewer can follow (setup, action, expected result), not a placeholder, `N/A` or `TBD`.

Commit messages and pull requests must not reveal details of an unpublished vulnerability. On a pull request that fixes a security issue, don't describe the vulnerability, its impact or how to exploit it in your summary or comments either.
