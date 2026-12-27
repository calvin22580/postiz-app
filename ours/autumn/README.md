# Kanosena pricing in Autumn

`autumn.config.ts` is what Autumn sells for us: the features, the Standard plan
(29 a month in GBP, with a 7-day free trial that starts with a card and
pays for Standard when it ends, unless cancelled) and two organisation settings. Euros and dollars
are ready behind a switch (below). Since 24/12/2026 it also holds Team, Pro, Ultimate and
each plan paid by the year (`TIERS` in `catalogue.ts`), which the app sells only with
`OURS_BIGGER_PLANS=true` (`ours/docs/autumn-billing.md`, "The bigger plans"). It is
pushed to Autumn with Autumn's own CLI, [atmn](https://docs.useautumn.com/cli/getting-started) 2.0.400 (pinned to a release more than a day old, which pnpm's release-age check requires).

- `catalogue.ts`: what we sell. `catalogue.spec.ts` checks it against the limits
  the app enforces (`scheduler.plans.ts`, `plans.config.ts`) and the currencies
  that can be added (`wrangler.jsonc`).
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

`preview` shows what would change on Autumn's test side. In a terminal it may
then ask whether to apply it: answer no. `pnpm run push` applies it there without
asking. Use these two, not `npx atmn push`, on the test side (see below). Changes
to a plan that already has customers are drafted as a migration, not applied
to them.

Live (production) pushes, `npx atmn push -p`, need Calvin's word at the time:
they change what real customers are sold.

The old sandbox plans in `legacy.ts` are sent only by those two commands, which
set `OURS_AUTUMN_OLD_PLANS=true` for that one command. Never set it anywhere else,
in `.env` or a terminal included: a live push would then send them too, because
the config can't tell which side a push is for. The two commands end in `#`, so
anything added after them, `-p` included, is ignored.

Any other push, a live one included, sends the eight plans we sell, the three top-ups of credits (`TOP_UPS` in
`catalogue.ts`, `ours/docs/credits.md`) and nothing older. On the test side that
would delete the old plans, so always run `pnpm run preview` first and read its
list of deletions. For live, run `npx atmn push -p` as it is, and check the
preview shows only the change you mean to make and deletes nothing. The seven bigger plans went live on
26/12/2026. For the 7-day trial it is one change: `standard`'s free trial from 14 to 7 days, with no new
version and no migration. Don't add `--safe`, which skips it. For credits it adds only `credits_500`, `credits_1000`
and `credits_2500`, and leaves the plans and the two features as they are. Only Standard by the month has a
free trial of its own in Autumn: the app sends the trial with the others, so a move never starts one.

## Euros and dollars

Kanosena launches in GBP only (Calvin's decision, 21/12/2026). Autumn's
multi-currency is a preview it switches on per organisation on request, and
until it is on, Autumn refuses EUR and USD prices. A push sends GBP alone, leaving
`multiCurrency` as it is, unless it is run with the switch:

```bash
OURS_AUTUMN_CURRENCIES=gbp,eur,usd pnpm run preview
```

The switch takes `gbp` and, besides it, `eur`, `usd` or both. Anything else
stops the push. With it, Standard also costs 29 EUR and 29 USD
(`additionalCurrencies`) and the push turns `multiCurrency` on. Without it the
push leaves that setting as it is. A customer stays in the currency of their
first payment.

When Autumn has switched it on for us:

1. Preview, then push, on the test side with the switch.
2. Make the app choose each new customer's currency. Today every attach uses
   Autumn's default, GBP. Autumn's attach takes a `currency`; the app's trial
   start (`startTrial` in `client.ts`) and checkout
   (`client.ts`) don't pass one yet. Both run while the owner is on the plan
   screen, so the visitor's country is known then. `countryCurrency` in
   `plans.config.ts` maps the UK to GBP and the euro area to EUR and returns
   nothing elsewhere; decide what nothing means (the old Stripe path used the
   price's own currency). A small PR, tested on the test side.
3. Make the switch the default in `catalogue.ts` (`OURS_AUTUMN_CURRENCIES`
   unset then means gbp,eur,usd). Otherwise a later push without it would
   delete the EUR and USD prices.
4. The live push (`npx atmn push -p`), on Calvin's word.

## State on 20/12/2026

- The Standard plan exists on Autumn's test side, in GBP only, created from
  `catalogue.ts` through Autumn's API (the same request a push sends). The full
  push previewed clean: Standard created, every other plan and feature
  unchanged, nothing deleted.
- `blockOverdueEntitlements` waits for the first `atmn push` with a key that
  can change organisation settings. EUR, USD and `multiCurrency` wait for
  Autumn to switch the preview on for us, then the switch above.
