# Kanosena pricing in Autumn

`autumn.config.ts` is what Autumn sells for us: the features, the Standard plan
(29 a month in GBP, EUR and USD, with a 14-day free trial that needs no card
and stops access when it ends unpaid) and two organisation settings. It is
pushed to Autumn with Autumn's own CLI, [atmn](https://docs.useautumn.com/cli/getting-started) 2.0.400 (pinned to a release more than a day old, which pnpm's release-age check requires).

- `catalogue.ts`: what we sell. `catalogue.spec.ts` checks it against the limits
  the app enforces (`scheduler.plans.ts`, `plans.config.ts`) and the currencies
  the live site offers (`wrangler.jsonc`).
- `legacy.ts`: the sandbox catalogue from before the move, copied unchanged.
  A push makes Autumn match this config exactly and deletes anything left out,
  so these stay listed until the old billing path is removed (step 9 of the
  move), then they are marked `archived: true`.

This folder is its own package, outside upstream's pnpm workspace, the same
way `ours/e2e/` is, so upstream's `package.json` and lockfile stay untouched.

## Commands

From this folder:

```bash
pnpm install --ignore-workspace
```

```bash
pnpm run check
```

`check` type-checks the config. `npx atmn login` connects to Autumn and writes
`AUTUMN_SECRET_KEY` (test) and `AUTUMN_PROD_SECRET_KEY` (live) to this folder's
`.env`, which git ignores. It is a browser sign-in, so Calvin does it once.

```bash
pnpm run preview
```

`preview` (`atmn push`) shows what would change on Autumn's test side and
changes nothing. `pnpm run push` (`atmn push --yes`) applies it there. Changes
to a plan that already has customers are drafted as a migration, not applied
to them.

Live (production) pushes, `npx atmn push -p`, need Calvin's word at the time:
they change what real customers are sold.

The old sandbox plans in `legacy.ts` are sent only when the push is certainly
a test-side one: no live flag and a test key (`am_sk_test_…`). Any other push,
a live one included, sends Standard alone. On the test side that would delete
the old plans, so always run `pnpm run preview` first and read its list of
deletions.

## State on 20/12/2026

- The Standard plan exists on Autumn's test side, in GBP only, created from
  `catalogue.ts` through Autumn's API (the same request a push sends). The full
  push previewed clean: Standard created, every other plan and feature
  unchanged, nothing deleted.
- EUR and USD, and the two settings, wait for the first `atmn push` with a key
  that can change organisation settings. `multiCurrency` may still need Autumn
  to switch the preview on for us: Autumn refuses EUR and USD prices until it
  is on.
