# Stripe rollout checklist

Keep checkout closed until all applicable checks pass. Get separate approval
for provider changes, hosted tests, spending and release. Record the mode,
API version and redacted results. Keep keys, signed payloads and customer
details out of the evidence.

## Before an authorised sandbox run

- [ ] Confirm the selected account, mode, application and endpoint. Match the
  endpoint version to the installed Stripe Node SDK (20.4.0 targets
  [2026-02-25.clover](https://docs.stripe.com/changelog/clover)).
  [Webhook versioning](https://docs.stripe.com/api/versioning?lang=node)
  is independent of the local package. Verify the actual event version.
- [ ] Check signature verification on the raw body at
  `POST /api/ours/stripe/webhook` on the app host. Require
  `checkout.session.completed`, `invoice.paid`, `customer.subscription.created`,
  `customer.subscription.updated` and `customer.subscription.deleted`. Verify
  `checkout.session.expired` for automatic closure of abandoned pages or keep
  manual expiry checks in place. A bad signature must cause no provider read
  or plan change.
- [ ] Confirm read access to the current subscription with
  `latest_invoice.payments` expanded and to credited invoices with `payments`
  expanded. Verify customer and subscription ownership, including
  `metadata.organizationId`. A lookup failure must request redelivery.
- [ ] Check the three [prices](https://docs.stripe.com/api/prices/object?api-version=2026-02-25.clover)
  against the offer and `plans.config.ts`. Each needs its own product and
  active price in the right mode and currency (`OURS_CURRENCY`, default GBP).
  Current monthly amounts before VAT are £79, £149 and £299 for
  `ours_plan_starter_monthly`, `ours_plan_growth_monthly` and
  `ours_plan_pro_monthly`. Require recurring `month`, interval count 1,
  `licensed`, `per_unit`, fixed amount, no quantity transform and quantity 1.
  Verify tax behaviour and the actual Checkout currency. Reject a two-month
  price before any page or reservation opens.

## Hosted portal acceptance

- [ ] Inspect the switch configuration in `OURS_STRIPE_PORTAL_CONFIGURATION`.
  [Stripe's portal](https://docs.stripe.com/customer-management) cannot offer
  two prices for the same product and interval together. Confirm it accepts
  the three distinct products and only their intended prices. Disable quantity
  changes, discounts and unsupported transitions. Verify the
  [switch confirmation](https://docs.stripe.com/customer-management/portal-deep-links)
  shows the expected immediate invoice and amount for each permitted switch.
- [ ] Verify read access to portal configurations. Check that the active
  default allows cancellation and disables subscription updates. Test
  invoices, card changes and cancellation through the ordinary management
  link with an invalid switch price, an unverified first payment and
  `OURS_TRIAL_ONLY=true`. Check that the hosted page offers no switch.
  If hosted settings cannot enforce this, hold the rollout.
- [ ] Verify the first paid month, both full-period upgrades (£70 then £150
  at the GBP amounts above, before VAT) and a real mid-period proration.
  Inspect the latest invoice and each credit's exact prior paid debit.
  Require one matching subscription item, complete lines, the same service
  period end and one successful Stripe allocation covering each bill.
  Hold unsupported cases for reconciliation, including unlinked credits,
  split payments without a full allocation, credit-only downgrades, extra
  lines and chains longer than two earlier invoices.

## Delayed payment and recovery

- [ ] At Starter 25/25, deliver an active Growth update with £70 outstanding.
  Schedule 26 must fail. Request Pro and check that only management opens.
  Repeat with an unpaid earlier credit. After payment, deliver only signed
  [`invoice.paid`](https://docs.stripe.com/billing/subscriptions/webhooks).
  Expect Growth 25/50, then 26/50 after one schedule. Repeat the same event
  and confirm usage and billing date stay unchanged. Replay after cancellation
  and confirm access stays ended.
- [ ] Exercise the [nested invoice reference and legacy equivalent](https://docs.stripe.com/changelog/basil/2025-03-31/adds-new-parent-field-to-invoicing-objects)
  with signed offline fixtures. Both only trigger fresh reads. Conflicting
  references, wrong mode, missing payment and mismatched prior debits must
  give no upgrade. Check declined, unpaid, paused and terminal states.
- [ ] Reconcile outstanding pages and pre-existing test and live records as
  described in [Payments with Stripe](../README.md#payments-with-stripe-ours_billing_modestripe).
  Verify rollback can close checkout while leaving management, cancellation
  and signed payment updates available. Obtain release approval separately.

## Local Standard subscription rehearsal

<!-- OURS (2026-12-17): optional isolated entitlement checks. -->
For a named test pilot, see the [Autumn scheduler rehearsal](autumn-scheduler.md).
Stripe still owns the only checkout and receipt.

<!-- OURS (2026-12-17): local only. No hosted sales approval. -->

Use an isolated database. Leave `OURS_SCHEDULER_STANDARD_MODE` unset for
normal operation. The local offer requires development or test, a loopback
`FRONTEND_URL`, no hosted guard, no four-plan test switch, configured Stripe
billing and `OURS_STRIPE_STANDARD_PRICE_ID` matching the Standard lookup
below. The explicit mode must match the key. Use `test` for sandbox rehearsal.
The `live` branch also requires the existing live interlock. Exercise it only
with fictional SDK responses in the offline tests. Never mix catalogues or
modes in this database. No deployment settings change.

Only admins of a [private pilot workspace](trial-signup.md) can start a
new Standard purchase at USD 29 monthly for five connections. Both lifetime
counters, `publicTrialSignups` and `schedulerTrialSignups`, must equal one.
The scheduler marker alone selects the restricted trial. Reviewers retain
their ordinary trial limits. The markers do not gate existing subscriptions
or billing management. Subscription grants require a signed
Checkout completion linked to this workspace, a fresh matching customer,
subscription, current period, pinned monthly price and paid invoice. Keep
the configuration and set `OURS_TRIAL_ONLY=true` to close new sales while
retaining management, cancellations and verified renewals. Removing the
selection stops new Standard grants and restores the default catalogue.

<!-- OURS (2026-12-17): retain Standard identity through mode changes and end. -->
Apply all three nullable columns to the disposable plan table and regenerate
Prisma before starting any consumer. Only a verified Standard invoice supplies
`standardPaidFrom` and `standardPaidThrough`. A partial interval needs a fresh
decision matching the surviving boundary. Never backfill from the billing
anchor. An unmarked Stripe Standard row requires proof in every mode.
`standardPeriodRequired` survives cancellation. Only an explicit four-plan
Stripe test purchase sets it to false and only that sandbox accepts the
exemption. Keep the databases separate and recreate old sandbox fixtures.
Reconcile any already-ended, undated Stripe trial rows before upgrade because
the old plan key is no longer available.

The end instant is exclusive. A missing or failed renewal pauses new
scheduling and added connections at that instant. It does not cancel the
subscription, restart the trial or move usage into a new month. A signed
delivery with fresh proof restores the invoiced interval. Existing queued
posts and repeats retain their normal behaviour. A schedule is checked
when saved, even if publication falls in a later month.

Hold sales pending review of the provisional scheduling limit, tax setup
and invoice totals, real renewal and delivery behaviour, queued posts,
refunds and disputes.

## Hosted Standard sales

Off by default. Without `OURS_STANDARD_LIVE_SALES` the hosted app behaves as before: checkout stays closed. The older Starter, Growth and Pro plans can never be bought on the hosted deployment, with or without the switch.

Standard ($29.00 a month) is sold on hosted only when all of these hold. Any one missing closes checkout again:

- `OURS_STANDARD_LIVE_SALES=true`
- `OURS_SCHEDULER_STANDARD_MODE` is `live` or `test` and matches the mode of `OURS_STRIPE_SECRET_KEY`. A live key also needs `OURS_STRIPE_ALLOW_LIVE=true`.
- `OURS_BILLING_MODE=stripe` and `OURS_STRIPE_WEBHOOK_SECRET` set
- `OURS_TRIAL_ONLY` is not `true` (it stays an independent stop: setting it back to `true` closes checkout at once)
- `OURS_STRIPE_STANDARD_PRICE_ID` is not set. The price is found by its lookup key, never by a pinned id.
- `FRONTEND_URL` is a public `https://` address
- `OURS_SCHEDULER_TEST_ONLY` is not set

In the Stripe account the key belongs to:

1. One active recurring price: USD 29.00, monthly, licensed, per unit, with lookup key `ours_plan_scheduler_standard_monthly`. Don't move the lookup key to another price while anyone subscribes.
2. A webhook endpoint for `POST /ours/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.funds_withdrawn`, `charge.dispute.closed`.
3. The customer portal with cancelling on and plan changes off.

What the app then does:

- One payment page per business. A second click, tab or visit goes back to the page already open. A page that ran out is replaced.
- A paid invoice gives the plan for the period it paid for, also with a coupon, credit from the customer's balance, several payments or an adjustment line on a renewal.
- An invoice Stripe calls paid that the app can't confirm (for example one covered entirely by a coupon, so nothing was collected) gives no access and is kept in `ours_billing_review` with a `Billing review needed` error in the log. Grant it by hand if it should count.
- A full refund or an opened dispute ends access at once. A partial refund or an inquiry keeps access and is recorded. A dispute that is won lets the next verified payment event restore the rest of the period.
- The app never cancels a subscription in Stripe. After a refund or a lost dispute, cancel it there if it shouldn't renew.
- Access ends at the paid-through date when a renewal isn't paid, whatever the account's retry settings are.

Unresolved entries have `resolvedAt` empty in `ours_billing_review`. Only pilot businesses (the ones allowed to buy today) are offered the plan.

## Isolated scheduler tests

<!-- OURS (2026-12-16): test-only monthly catalogue, separate from legacy Pro. -->

Use a disposable local database with fictional businesses, no production
bindings and no AI, search or publishing credentials. The default catalogue
is unchanged. Set `OURS_SCHEDULER_TEST_ONLY=true` only in this isolated
environment. `OURS_BILLING_MODE=test` simulates changes immediately without
a card. The existing `stripe` mode requires a test key and webhook secret.
The automated tests stub Stripe and sign fictional events locally. Do not
use a live account. A live key, even with live payments allowed, or missing
configuration closes new checkout with this flag. Autumn retains its own
catalogue. Registration, trial admission and deployment settings do not change.

The same Plan and usage screen and `PUT /ours/plan` serve both catalogues.
The API's existing `monthlyPence` field holds cents when currency is USD.
Use one fixed, licensed monthly price per product, quantity one. Never
reuse the legacy Pro price or switch portal.

| Test plan | USD per month | Channels | Monthly lookup key |
| --- | ---: | ---: | --- |
| Standard | 29 | 5 | `ours_plan_scheduler_standard_monthly` |
| Team | 39 | 10 | `ours_plan_scheduler_team_monthly` |
| Pro | 49 | 30 | `ours_plan_scheduler_pro_monthly` |
| Ultimate | 99 | 100 | `ours_plan_scheduler_ultimate_monthly` |

Prices and channels match the [official catalogue](https://postiz.com/pricing)
and [upstream configuration](../../libraries/nestjs-libraries/src/database/prisma/subscriptions/pricing.ts)
checked 16/12/2026. The public annual equivalents are rounded. The code lists
annual totals of $278, $374, $470 and $950. Annual checkout stays disabled
pending verification of actual invoices and the full renewal lifecycle.

The existing local trial defaults to 14 days, three channels and 15 new
channel schedules total. Switching on tests reuses the trial clock and usage.
The paid test ceiling of 1,000,000 new channel schedules per billing month
matches the upstream counter and is provisional. Keep the Calendar checks
and provider restrictions. The scheduler trial and plans grant no generation,
AI spend or paid search allowance. No other upstream benefits are implied.

For a separately authorised Stripe sandbox, require the signed events above
plus `checkout.session.async_payment_succeeded` and
`checkout.session.async_payment_failed`. An unpaid completion binds the
reservation. Only a fresh matching subscription and verified paid invoice
can activate a plan. Test first purchase, monthly renewal, management and
cancellation followed by a new purchase. Stripe plan switching and proration
are excluded from this test.

<!-- OURS (2026-12-17): exercise the Nest routes without the hosted stack. -->
### Offline loopback rehearsal

Use an empty environment with installed dependencies, a matching generated
Prisma client and external networking denied. Allow only loopback and the
private database socket. With PostgreSQL tools on PATH, run from the root
in Bash. This creates a fresh cluster and removes it on exit.

```bash
(
set -eu
socket=$(mktemp -d /tmp/kn-db.XXXXXXXX)
cleanup_checkout() {
  if [ -f "$socket/pg/postmaster.pid" ]; then
    pg_ctl -D "$socket/pg" -m fast -w stop
  fi
  if [ ! -f "$socket/pg/postmaster.pid" ]; then rm -rf -- "$socket"; fi
}
trap cleanup_checkout EXIT
initdb -U localqa -A trust --no-locale -E UTF8 -D "$socket/pg"
pg_ctl -D "$socket/pg" -l "$socket/server.log" -o "-h '' -k '$socket' -p 55737" -w start
export DATABASE_URL="postgresql://localqa@localhost:55737/postgres?schema=checkout_test&host=$socket"
node node_modules/prisma/build/index.js db push --skip-generate --schema libraries/nestjs-libraries/src/database/prisma/schema.prisma
OURS_CHECKOUT_TEST_SOCKET="$socket" node node_modules/vitest/vitest.mjs run \
  --config ours/vitest.config.mts --maxWorkers=1 apps/backend/src/ours/plan.http.spec.ts
)
```

Require one passing test, zero skipped. The fixture mounts the real plan and
webhook controllers, checkout guard and billing service on a random IPv4
loopback port. It seeds a fictional admin, simulates their session and an
empty channel list, and stubs Stripe API calls. No signup routes are mounted.
It checks the trial-only block, one open page, signed expiry, unpaid return,
raw-body signature rejection, paid activation and one debit after replay.
It cannot be switched to hosted Stripe by supplying keys.

<!-- OURS (2026-12-17): hosted scheduler return checks, pending separate approval. -->
### Manual scheduler sandbox checks

Use a fresh disposable database. Scheduler Stripe usage now includes a
subscription digest in the monthly counter key. Old date-only test counters
are not migrated. Keep signup and live checkout closed throughout.

After separate approval, use Stripe-hosted **test** Checkout from an isolated
copy of the normal app. Leave the controlled Cloudflare deployment untouched.

1. Start with a separate local PostgreSQL database, Redis and Temporal.
   Apply the same Prisma schema. **Before starting the app**, seed one
   organisation and an activated LOCAL user with ADMIN membership as in
   [the fixture](../../apps/backend/src/ours/plan.http.spec.ts). For normal
   login use a controlled test address and a disposable password hashed with
   the app’s `AuthService.hashPassword`. An empty installation allows its
   first registration even with `DISABLE_REGISTRATION=true`.
2. Use the [app setup](../../DEPLOYMENT.md) with fresh local bindings and
   private session and encryption keys. Expose only loopback, for example
   a trusted local HTTPS proxy at `https://localhost:8443` for frontend and
   `/api` to Nest on port 3000 with the prefix stripped. Set `MAIN_URL`
   and `FRONTEND_URL` to that origin and `NEXT_PUBLIC_BACKEND_URL` to its
   `/api`. Keep other providers, publishing and public tunnels off.
   Set `DISABLE_REGISTRATION=true`, `OURS_PUBLIC_TRIALS=false`,
   `OURS_OWNER_INVITE=false`, `OURS_TRIAL_ONLY=true`,
   `OURS_SCHEDULER_TEST_ONLY=true`, `OURS_BILLING_MODE=stripe` and
   `OURS_STRIPE_ALLOW_LIVE=false`. Leave generic OAuth off.
3. In a private terminal with the CLI authenticated to the **same isolated
   sandbox** as the backend, start signed forwarding directly to Nest.
   Keep the listener running. Do not capture its output.

   ```bash
   stripe listen --events-from @self \
     --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,invoice.paid,customer.subscription.created,customer.subscription.updated,customer.subscription.deleted \
     --forward-to http://127.0.0.1:3000/ours/stripe/webhook
   ```

4. Inject only into the backend process the sandbox test key as
   `OURS_STRIPE_SECRET_KEY` and that listener’s signing secret as
   `OURS_STRIPE_WEBHOOK_SECRET`. Recheck both after a restart. Start the
   app. Verify `GET /api/auth/can-register` returns `register: false`,
   trial signup is closed and the seeded admin’s `PUT /api/ours/plan`
   with `{"plan":"scheduler_standard"}` returns 403. After the catalogue
   and tax checks below, restart this backend with `OURS_TRIAL_ONLY=false`.
   Recheck signup. Require the test banner and four USD offers on `/plan`.
   Choose Standard and check the returned Checkout link in the browser.
   Expect signed deliveries to receive HTTP 200 and the app state to agree.
5. For same-day repurchase, cancel immediately in the sandbox and wait for
   the signed terminal update. For abandonment, return via Cancel, check the
   guidance and blocked second attempt, then wait for expiry or run
   `stripe checkout sessions expire "$TEST_SESSION_ID"` for precisely that
   open test session. Require signed `checkout.session.expired`, refresh
   and check the offers return. A successful CLI response alone is insufficient.
6. Run renewal and period-end cancellation separately. Keep Stripe, app,
   database and signing wall clocks aligned. Prefer real elapsed time.
   Advancing only a Stripe test clock can put the end in the app’s future
   or leave usage in the previous month. Never change the Mac clock or relax
   signature validation. If clocks diverge, record these checks as pending.

- [ ] Verify all four sandbox lookup keys, one USD monthly item and the
  cancellation-only default portal. Confirm the approved tax settings
  before paying. Compare `OURS_VAT_REGISTERED`, the displayed
  `OURS_VAT_RATE`, price tax behaviour, product tax code and sandbox Tax
  registrations. When enabled, check automatic tax, address collection,
  tax added to the listed amount and the resulting invoice total. When
  disabled, confirm no unexpected tax. Stop on any discrepancy.
- [ ] Pay with a test card. Confirm the signed events, paid invoice,
  correct channel cap and one Calendar allowance debit. Schedule
  cancellation at period end. Check access continues without a second
  purchase option. Confirm actual cancellation by webhook. Scheduling
  must stop, billing management must remain available and the admin
  must see the four offers again. Check a paused or unpaid subscription
  cannot start a new purchase.
- [ ] Open two tabs and request another plan. Confirm one Checkout for
  the same customer. Abandon it and confirm only its signed expiry
  releases the reservation. A browser return alone cannot do this.
  Reconcile any unbound reservation manually before retrying.
- [ ] Repeat with a decline and delayed payment. Check no access or new
  Checkout while pending. Confirm payment, a distinct subscription,
  one active bill, a fresh allowance even on the same day and a reset
  on its next billing date. Replay the old invoice and cancellation,
  then the new invoice. Usage and access must stay with the new plan.
  Record only redacted results, including event delivery and totals.

Set `OURS_TRIAL_ONLY=true` first to stop new purchases while keeping the test
catalogue, webhook processing and management available. Resolve open sessions
and cancel sandbox subscriptions before removing the scheduler flag. Stop
forwarding and discard the isolated app, keys and database after reconciliation.
Removing the flag stops new scheduler grants. Stored scheduler plans retain
scheduling-only limits and their USD display, and terminal updates still apply.
Do not mix legacy Stripe subscriptions into the disposable test database.
