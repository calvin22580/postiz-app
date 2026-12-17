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

<!-- OURS (2026-12-17): hosted scheduler return checks, pending separate approval. -->
### Manual scheduler sandbox checks

Use a fresh disposable database. Scheduler Stripe usage now includes a
subscription digest in the monthly counter key. Old date-only test counters
are not migrated. Keep signup and live checkout closed throughout.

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
and cancel sandbox subscriptions before removing the scheduler flag. Removing
it stops new scheduler grants. Stored scheduler plans retain scheduling-only
limits and their USD display, and terminal updates still apply. Do not mix
legacy Stripe subscriptions into the disposable test database.
