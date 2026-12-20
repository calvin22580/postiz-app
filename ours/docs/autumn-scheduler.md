# Test scheduler access in the Kanosena sandbox

<!-- OURS (2026-12-17): local scheduler entitlements with one Stripe checkout. -->

Autumn ([useautumn.com](https://useautumn.com)) is part of our billing plans. Stripe is the checkout and payment processor today. Autumn handles scheduler entitlements ([`OURS_SCHEDULER_AUTUMN`](autumn-scheduler.md)) and the plans and AI-credits sandbox ([`OURS_BILLING_MODE=autumn-sandbox`](autumn-sandbox.md)), and pricing and credits are planned to move onto it later. For now both modes accept only an Autumn test key (`am_sk_test_…`) on a local test backend, and the code refuses any other setup (`libraries/nestjs-libraries/src/ours/plans/autumn/`). The hosted app can copy its scheduler workspaces to Autumn's sandbox as well, beside test-mode Stripe only ([`OURS_AUTUMN_ENTITLEMENTS`](autumn-hosted.md)).

Use one disposable local database and one fictional private pilot organisation.
Never copy live records into this database. The existing receipt rows do not
store a separate Stripe environment identifier. Use the
[local Standard rehearsal](stripe-rollout.md#local-standard-subscription-rehearsal)
with test settings throughout. Keep every backend worker on the same settings.
Do not enable hosted sales, real posting, paid writers, search providers or
upstream Stripe billing. The separate [GBP simulation](autumn-sandbox.md)
uses different keys, customers, plans and features.

Stripe remains the only checkout and payment processor. The backend verifies
the signed receipt and saves the paid interval without contacting Autumn.
Opening Plan and usage, receiving an invoice and managing a subscription
do not provision balances. The plan screen shows the local receipt and
committed usage. A new schedule or connection also requires successful
Autumn verification. A failed verification can therefore pause new work
even while the receipt shows a paid plan.

## Configuration

Use a development or test backend on loopback. Select `OURS_BILLING_MODE=stripe`
and `OURS_SCHEDULER_STANDARD_MODE=test`, with the test Stripe configuration and
pinned monthly Standard price from the rehearsal. Leave the hosted guard,
four-plan switch, live interlock, `OURS_CAPTION_WEEK_BUDGET`,
`OURS_AUTUMN_ORG_ID` and `AUTUMN_SECRET_KEY` unset.

Supply all three scheduler settings to the backend process only.

| Setting | Value |
| --- | --- |
| `OURS_SCHEDULER_AUTUMN` | `sandbox` |
| `OURS_SCHEDULER_AUTUMN_ORG_ID` | Exact organisation ID of the fictional pilot |
| `OURS_SCHEDULER_AUTUMN_SECRET_KEY` | Kanosena sandbox test key supplied by a secret manager |

Keep keys out of files, browser code, shell history, logs and screenshots.
Remove all three settings together to disable this integration. A missing
or invalid key with the switch still present blocks new work. Other
organisations continue using their existing paths.

## Sandbox contract

The project slug must be `kanosena`. Both plan definitions are version 1
in group `ks_scheduler`. Use free, active, non-automatic main plans with no
trial, prices, rollovers, AI, overages or other items. Keep all other plans
non-automatic. No other plan or credit system may use these features.

| Reference plan | ks_scheduler_channels | ks_scheduler_posts | Local authority |
| --- | ---: | ---: | --- |
| `ks_scheduler_trial_v1` | 3 | 15 total | Original private trial, up to 14 days |
| `ks_scheduler_standard_v1` | 5 | 1,000,000 | Verified USD 29 monthly invoice interval |

Both features are metered. Channels are non-consumable with no reset. Posts
are consumable with a one-off grant. Both lifetime markers must equal one.
For Standard the exact subscription must also have a decided, nonterminal
live billing record, settled completion and a current paid interval. A
cancelled trial-shaped row cannot start a fresh trial.

The backend validates the reference catalogue using
[Autumn's 2.8.0 API contract](https://useautumn.com/openapi.json).
It creates a pseudonymous customer per local period with Stripe creation
and email receipts disabled. It never attaches a plan. Two
[standalone balances](https://docs.useautumn.com/documentation/customers/managing-balances)
use deterministic IDs and the exact exclusive end in milliseconds. No
Autumn cycle can reset the ceiling early. Cancellation and replacement
immediately invalidate local access to earlier balances. They remain in
the sandbox until expiry.

## Reconcile one current period

First open the pilot's local plan to create the original trial row or
use an existing verified paid period. With the settings above, the local
database URL, project dependencies and matching generated Prisma client,
run this from the repository root.

```sh
TS_NODE_PROJECT=apps/backend/tsconfig.json node \
  -r ts-node/register/transpile-only -r tsconfig-paths/register \
  libraries/nestjs-libraries/src/ours/plans/autumn/reconcile.ts
```

This command makes sandbox writes. It prints only the plan, period,
limits and totals on success. It cannot start a trial, settle a receipt,
charge a customer or publish a post. Run it again after a restart or a
failed synchronisation. It also runs as part of the next access check
and after a successful schedule or connection. Disconnects are reflected
on the next reconciliation. There is no background sweep of old periods.

Pending schedule reservations last 15 minutes. The calendar transaction
consumes one reservation and increments the original local counter together
with the saved post. A rollback leaves the reservation releasable. A late
release cannot decrement a committed post. Reconciliation serialises
per organisation, reads active and exhausted balances and sets absolute
usage. Both counters are acknowledged only after a matching readback.
A delayed read can pause the next write. Recheck after the provider catches
up. Never retry a committed post to repair a balance.

If a balance has disappeared after acknowledgement, or usage matches
neither the previous acknowledgement nor current local totals, inspect
the sandbox ledger and local records. Do not issue another grant or
reset counters. When a period changes during an outage the former
customer can retain incomplete usage. Local receipts and committed
counters remain authoritative.

## Offline regression

Use a disposable local PostgreSQL with the current schema pushed.
Set `OURS_PLAN_TEST_DATABASE_URL` to that database and omit all real
credentials. The PostgreSQL cases skip when the URL is absent. The tests
use fictional Stripe responses and replace Autumn fetches locally.

```sh
pnpm exec vitest run --config ours/vitest.config.mts --maxWorkers=1 \
  libraries/nestjs-libraries/src/ours/plans/plan.billing.db.spec.ts \
  libraries/nestjs-libraries/src/ours/plans/autumn/autumn.spec.ts
```
