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

<!-- OURS (2026-12-19): selling and recognising are separate switches. -->
Off by default. Today's hosted settings sell nothing new and recognise no
Standard subscription. The older Starter, Growth and Pro plans can never be
bought on the hosted deployment, with or without these switches.

### Recognising Standard (keep set while anyone subscribes)

The hosted app reads Standard renewals, refunds, disputes and cancellations
when all of these hold:

- `OURS_SCHEDULER_STANDARD_MODE` is `live` or `test` and matches the mode of
  `OURS_STRIPE_SECRET_KEY`. A live key also needs `OURS_STRIPE_ALLOW_LIVE=true`.
- `OURS_BILLING_MODE=stripe` and `OURS_STRIPE_WEBHOOK_SECRET` set.

Closing sales, pinning a price id or changing `FRONTEND_URL` doesn't stop
this. Never unset `OURS_SCHEDULER_STANDARD_MODE` or change the key's mode
while anyone subscribes: renewals then go to the review list
(`standard-not-recognised`) instead of being applied, and refunds and
disputes aren't read at all, so access isn't taken back.

### Selling Standard (new payment pages)

Standard (29 a month in USD, or in GBP or EUR, below) is sold on hosted only when it is recognised (above)
and all of these hold. Any one missing closes checkout and changes nothing for
existing subscribers:

- Exactly one sales switch, matching the key:
  - `OURS_STANDARD_LIVE_SALES=true` with a live key (real payments), or
  - `OURS_STANDARD_TEST_SALES=true` with a test key (the supervised rehearsal;
    `/plan` keeps its "Test payments" notice).

  A switch is on only when it is exactly `true`; any other value counts as
  off. A switch with the other mode's key, or both switches set to `true`,
  closes checkout.
- `OURS_TRIAL_ONLY` is not `true` (the deploy gate wants exactly `false`).
  It is an independent stop: setting it back to `true` closes checkout at
  once.
- `OURS_STRIPE_STANDARD_PRICE_ID` is not set. The price is found by its lookup
  key, never by a pinned id.
- `FRONTEND_URL` is a public `https://` address.
- `OURS_SCHEDULER_TEST_ONLY` is not set.

Only pilot businesses are offered the plan: those with both lifetime
markers, `publicTrialSignups` and `schedulerTrialSignups`, each exactly 1.
On the hosted app the trial sign-up writes both when the business signs up
while Standard is recognised (OURS 2026-12-19, "The first-customer journey"
below). No other hosted path writes `schedulerTrialSignups`; never insert it
by hand.

### Stripe dashboard setup

In the Stripe account the key belongs to, in the same mode as the key:

1. Product "Standard" with one active recurring price: USD 29.00, monthly
   (interval count 1), licensed, per unit, fixed amount, lookup key
   `ours_plan_scheduler_standard_monthly`. Don't move the lookup key to
   another price while anyone subscribes; a renewal on an unknown price goes
   to the review list (`price-not-recognised`).
   To sell in pounds and euros too, give that same price currency options
   (below) and set `OURS_STANDARD_CURRENCIES`.
2. A webhook endpoint for `POST /api/ours/stripe/webhook` on the app host,
   API version 2026-02-25.clover, with exactly these events:
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `charge.refunded`,
   `charge.dispute.created`, `charge.dispute.funds_withdrawn`,
   `charge.dispute.closed`. Its signing secret is
   `OURS_STRIPE_WEBHOOK_SECRET`.
3. The customer portal (default configuration) with cancelling on (at period
   end), plan changes (switching) off, and invoice history and payment method
   updates on.
4. The key: a restricted key needs write access to Subscriptions as well as
   what checkout and the portal already use, because the app now cancels a
   subscription after a full refund or lost dispute. Confirm in the test-mode
   rehearsal that the cancel succeeds with the key you will use.

### Standard in pounds and euros

Standard is 29 USD, 29 GBP and 29 EUR a month. Stripe holds the amounts: one
price, USD by default, with
[currency options](https://docs.stripe.com/payments/checkout/localize-prices/manual-currency-prices)
for GBP and EUR. The app reads them from Stripe and never from its own code.
With `OURS_STANDARD_CURRENCIES` unset everything stays in USD, as before.

1. Add the options to the Standard price, in the sandbox first and in live
   mode only when live sales are approved. Do it before setting the variable.
   - Dashboard: Product catalogue, Standard, the monthly price
     (`ours_plan_scheduler_standard_monthly`), Edit price, "Add currency".
     Add GBP 29.00 and EUR 29.00 and save. Keep the same tax behaviour as
     the USD amount ("Include tax in price" set the same way).
   - API: `POST /v1/prices/{price id}` with
     `currency_options[gbp][unit_amount]=2900`,
     `currency_options[gbp][tax_behavior]=<the price's tax_behavior>`, and
     the same two for `eur`. Don't create a new price, and don't move the
     lookup key.
   - Check: `GET /v1/prices/{price id}?expand[]=currency_options` lists
     `gbp` and `eur`, each `unit_amount` 2900 with the price's
     `tax_behavior`, and no `custom_unit_amount` or `tiers`.
2. Set `OURS_STANDARD_CURRENCIES=gbp,eur,usd` (a Worker `var`; the deploy
   gate doesn't check it). It lists the currencies a new business may be
   offered. The price's own currency is always allowed.

Which currency a business sees and pays in, in this order:

1. The currency of its Stripe customer, if it has one. Stripe allows one
   currency per customer for subscriptions, so an existing USD subscriber
   stays in USD.
2. The currency recorded for the business (`billingCurrency` on
   `OursPlanSubscription`), written when it first asks for Standard's payment
   page. After that it changes only to match the Stripe customer's currency
   (1).
3. Its country, from Cloudflare's `CF-IPCountry`: the UK, Jersey, Guernsey
   and the Isle of Man get GBP, the euro countries get EUR, everywhere else
   gets the price's own currency. A business that has had a Stripe
   customer, a subscription or a payment page before this change gets the
   price's own currency too.

`/plan` and the payment page always show the same currency and amount: the
page carries what `/plan` showed, and the app refuses (409, "The price has
changed…") when that no longer matches. The page then reloads with the
current price.

If a listed currency has no usable option in Stripe (missing, a different
tax behaviour, a custom amount), new businesses that would get it see and
pay the price's own currency instead and the app logs a warning
(`Standard has no usable gbp price`). A business already recorded in that
currency, or a Stripe customer in it, gets no payment page until the option
is fixed. Every payment is checked against the option for the
subscription's own currency: a GBP invoice must be exactly the GBP option
amount, and any other currency or amount goes to the review list
(`price-not-recognised`, `period-line`, `invoice-identity`) instead of
giving access.

**Stopping or changing currencies once anyone has paid in one.** Treat GBP
and EUR like the recognition locks: roll forward only.

- To stop offering GBP or EUR to new businesses, set
  `OURS_STANDARD_CURRENCIES=usd`. Never unset it: with it unset, existing
  GBP and EUR subscribers are shown "$29 in US dollars" and a returning GBP
  customer can't open a payment page.
- Never remove a currency option, change its amount or change its tax
  behaviour while any subscription is billed in it. Renewals in that
  currency would no longer match and go to review, and the customer loses
  access. To change a price, make a new price and move subscribers
  deliberately.
- A business held to a currency (by Stripe or by its first checkout) whose
  option is missing is offered no payment page rather than a different
  currency. Fix the option in Stripe.
- Checkout turns Stripe's Adaptive Pricing off, so a visitor is always
  charged the currency and amount shown on `/plan`, never a converted price.

### What the app then does

- One payment page per business. A second click, tab or visit goes back to the
  page already open. A page that ran out is replaced. If Stripe refuses to
  make the page (a bad request, a refused key, too many requests), the owner
  can try again at once. If the answer was lost (a timeout), the app waits up
  to an hour for that page to show up in Stripe before offering a new one.
- A paid invoice gives the plan for the period it paid for, also with a
  coupon, credit from the customer's balance, several payments or an
  adjustment line on a renewal.
- Renewal grace: access continues for `STANDARD_RENEWAL_GRACE_MS` (3 hours,
  `standard.period.ts`) after the paid-through time, while the last thing
  Stripe told us was a paid, active subscription. Stripe makes the renewal
  invoice at the period end, holds it as a draft for about an hour, then
  charges it, and the paid event can take a little longer to arrive. Three
  hours covers that with room for a few webhook retries. As soon as a renewal
  is seen unpaid (`past_due` or `unpaid`), a refund, a dispute or a
  cancellation, the grace is gone and access ends at the paid-through time
  (immediately, if that has passed). It comes back only with the next
  verified paid period, which also gives the next renewal its grace again. A
  failed renewal can never extend access past paid-through plus 3 hours.
- A full refund or a lost dispute ends access at once and cancels the
  subscription in Stripe straight away (no proration, no final invoice, a
  fixed idempotency key per subscription), after a fresh read confirms it is
  this business's Standard subscription and still on the refunded period. An
  opened dispute ends access but doesn't cancel; a won dispute lets the next
  verified payment event restore the rest of the period. A partial refund or
  an inquiry keeps access and is recorded. A business ended this way can buy
  again.
- If that cancel fails, or the money was for an earlier month, the
  subscription isn't touched and a `renewal-not-stopped` entry is written:
  cancel it in Stripe by hand if it shouldn't renew.
- Anything paid that the app can't apply is never silently dropped: it gets a
  review entry (below).

### Billing review entries

Every outcome that needs a person goes once into `ours_billing_review`, keyed
by provider, kind and reference (a redelivered event never adds a second
entry). Each new entry is logged at error level as `Billing review needed for
org=… stripe sub_…: <kind> <reference> (<reason>)`. When
`OURS_BILLING_REVIEW_EMAIL` is set, one email per new entry goes to that
address through the app's normal email sender. It holds identifiers only, no
customer details. If the email fails or the address is empty, the entry and
the log line are still there.

| Kind | Means | What to do |
|---|---|---|
| `invoice` | Stripe says paid but the app couldn't confirm it: `standard-not-recognised` (Standard mode not set), `price-not-recognised`, `pending-update`, `collection-paused`, or the payment chain didn't add up. No access was given. | Check the invoice in Stripe. If it should count, fix the cause (mode, price) and resend the event from Stripe, or grant by hand. |
| `payment-unconfirmed` | A paid invoice that couldn't be matched for 24 hours (`purchase-unconfirmed`, `renewal-unconfirmed`). Written when redelivery runs out. | Usually closes itself (`resolution = 'paid'`) once the matching completion or a later paid event arrives. Otherwise check in Stripe and grant or refund. |
| `unapplied` | Paid, but not applied: `checkout-link-unknown`/`checkout-link-conflict` (no or a clashing payment page on record), `held`, `other-organisation`, `closed` (business deleted), `scope-mismatch`, `plan-not-applied`, or `reversal-not-on-record` (a refund or dispute for a subscription not on record). | Decide by hand: refund the customer in Stripe, or apply the plan. |
| `refund`, `partial-refund`, `dispute`, `dispute-inquiry`, `dispute-won` | Money going back, as recorded. | For information; a won dispute closes itself (`dispute-won`). |
| `renewal-not-stopped` | After a full refund or lost dispute the subscription couldn't be cancelled (`cancel-failed`) or the money was for an earlier month (`earlier-period`). | Cancel the subscription in Stripe if it shouldn't renew. |
| `refund-asked` | Autumn billing only: a customer cancelled within 14 days of their first payment. | Refund it in full and end the plan, as in `autumn-billing.md`, "A full refund in the first 14 days". |
| `refund-late` | Autumn billing only: a week after a `refund-asked` entry, no full refund is recorded and that entry is still open. | Do the refund today, then close both entries. |
| `cancelled-unpaid` | Autumn billing only: a customer cancelled a plan whose first payment, or one for a year, hadn't gone through. The entry holds the organisation id, not a `cus_…` id. | Check its invoice is void in Stripe and end the plan there, as in `autumn-billing.md`, "Cancelling a payment that didn't go through". |
| `still-unpaid`, `to-tell` | Autumn billing only: the app's own notes, closed from the start and never emailed. | Nothing. Don't delete them. |
| `closed-account` | Autumn billing only: a business that has closed has a running plan. | End the plan today, then refund it in full or void an unpaid invoice, as in `autumn-billing.md`, "A plan on a deleted account". The entry holds the organisation id, not a `cus_…` id. |
| `two-plans` | Autumn billing only: Autumn lists Standard twice for one customer, so they would pay twice. | Follow `autumn-billing.md`, "Two plans on one customer", before ending or refunding anything. The entry holds the organisation id, not a `cus_…` id. |

While Autumn bills (`OURS_BILLING_MODE=autumn`), refunds and disputes are
recorded the same way with provider `autumn` and the Stripe customer id
(`cus_…`) in place of the subscription ([`autumn-billing.md`](autumn-billing.md),
"Refunds and disputes"). There `renewal-not-stopped` means Autumn couldn't
set Standard to end, and `unapplied` with `not-a-standard-invoice` means the
money wasn't for a Standard invoice Autumn lists.

To close an entry once handled, set `resolvedAt` to now and `resolution` to a
short code saying what you did (for example `refunded`, `granted`,
`cancelled-by-hand`, `no-action`), with Prisma Studio or a one-off Prisma
script. Open entries are those with `resolvedAt` empty. There is no admin
screen.

### Before the first real sale

<!-- OURS (2026-12-19): the deploy gate now has Standard stages. -->
The deploy gate (`ours/deploy/cloudflare/check-controlled-trial.py`, run by
`pnpm run deploy` and by the workflow) allows Standard only through four
exact stages: `closed` (today), `standard-recognise`, `standard-test-sales`
and `standard-live-sales`. The rules, the recognition locks and the limits are
in `ours/deploy/cloudflare/README.md` ("Hosted Standard stages"). The steps
below use the local path (`pnpm run deploy`), because GitHub Actions is
disabled for the repository. With Actions back, run "Deploy to Cloudflare
(ours)" on `main` instead, ticking the matching sales box; first delete the
`OURS_STRIPE_SECRET_KEY` repository secret or make it hold the key for that
mode, because the workflow sends it on every deploy.

Every deploy below: take a database backup first (`rollback.md`), have Docker
running and Wrangler logged in, run from a clean checkout of `main` at the
reviewed commit, `cd ours/deploy/cloudflare && pnpm install`, deploy when no
post is due for 15 minutes, and wait for the cold start before checking.
Every `vars` change goes through a pull request into `main` first. Each
`wrangler secret put` or `delete` changes the running Worker at once and
restarts the container (2 to 5 minutes, publishing paused), so do the
secret steps back to back in one quiet window. The gate checks settings, not
results: always do the check on the site that each step gives.

Never roll back the Worker with `wrangler rollback`, `wrangler versions
deploy` or the dashboard's Rollback: they skip the gate and can reopen sales
or drop recognition. Roll back only as `ours/deploy/cloudflare/rollback.md`
says.

**Rehearsal on (`closed` → `standard-recognise` test → `standard-test-sales`)**

1. In Stripe **test mode**, set up the product, price, webhook endpoint and
   portal as in "Stripe dashboard setup".
2. Store the test-mode secrets and the test lock. Sales stay closed, because
   the deployed `vars` still say `OURS_TRIAL_ONLY=true` with no Standard
   settings:

   ```bash
   pnpm exec wrangler secret put OURS_STRIPE_SECRET_KEY            # sk_test_ or rk_test_
   pnpm exec wrangler secret put OURS_STRIPE_WEBHOOK_SECRET        # the test endpoint's whsec_
   pnpm exec wrangler secret put OURS_STRIPE_PORTAL_CONFIGURATION  # optional, test-mode bpc_
   pnpm exec wrangler secret put OURS_BILLING_REVIEW_EMAIL         # unless set as a var
   pnpm exec wrangler secret put OURS_STANDARD_LOCK_TEST           # value: today's date
   ```

   From here a `closed` deploy is refused until the lock is deleted.
3. Recognise first, no sales: add `"OURS_SCHEDULER_STANDARD_MODE": "test"`
   to `vars` (keep `"OURS_TRIAL_ONLY": "true"`), merge, then
   `pnpm run deploy`. It must print `Release gate passed: standard-recognise`.
   Check the app starts and `/plan` offers no Standard checkout.
4. Open test sales: in `vars` add `"OURS_STANDARD_TEST_SALES": "true"` and
   change `"OURS_TRIAL_ONLY"` to `"false"`, merge, then

   ```bash
   STANDARD_TEST_SALES_CONFIRMED=true pnpm run deploy
   ```

   It must print `Release gate passed: standard-test-sales`. Then sign in as
   a pilot business and open `/plan`: it must offer Standard at 29 in the
   business's currency (£29 from the UK with `OURS_STANDARD_CURRENCIES` set,
   $29 without it) with the "Test payments" notice. If it doesn't, the
   stored key isn't in test mode (the app then neither sells nor
   recognises): close sales as in the emergency steps and fix the key before
   going on.

   Currency check, when `OURS_STANDARD_CURRENCIES` is set: use a pilot
   business that has never opened a payment page, signed up with an email
   ending `+location_GB` (for example `tester+location_GB@example.com`;
   Stripe's test Checkout then behaves as if the buyer is in the UK), and
   open the app from a UK connection (the app reads the country from the
   connection, not the email). `/plan` must show £29 a month (with "+ VAT"
   when VAT registered), and choosing Standard must open a Checkout page
   showing £29.00. Back on `/plan`, still £29. Repeat from a euro-country
   connection for €29 if a second pilot business is spare.
5. Rehearse with a pilot business and a test card: buy, renew (test clock),
   fail a renewal, fully refund, lose a dispute. Check access, the cancel in
   Stripe, the review list and the email each time. Confirm with a test clock
   what cancelling does to a draft renewal invoice in its first hour.

**Rehearsal off (`standard-test-sales` → `standard-recognise` test)**

1. In `vars` remove `OURS_STANDARD_TEST_SALES` and set `"OURS_TRIAL_ONLY":
   "true"`; keep `OURS_SCHEDULER_STANDARD_MODE=test`. Merge, then
   `pnpm run deploy` (no confirmation). It must print `standard-recognise`.
   Rehearsal subscriptions are still applied.
2. In Stripe test mode, cancel every rehearsal Standard subscription
   immediately. Check each business loses Standard in the app, and that
   Stripe lists no Standard subscription in test mode other than `canceled`
   or `incomplete_expired`.
3. Then either go live (below), or go back to `closed`:
   `pnpm exec wrangler secret delete OURS_STANDARD_LOCK_TEST`, remove
   `OURS_SCHEDULER_STANDARD_MODE` from `vars`, merge, `pnpm run deploy`
   (prints `closed`).

**Live on (`standard-recognise` test → `standard-recognise` live → `standard-live-sales`)**

Start from "Rehearsal off" step 2 done, with the review item above fixed.

1. In Stripe **live mode**, set up the product, price, webhook endpoint and
   portal as in "Stripe dashboard setup". Use a restricted live key with
   write access to Subscriptions.
2. Swap the secrets. Nothing sells meanwhile: the deployed `vars` still say
   `OURS_TRIAL_ONLY=true`, and a live key without `OURS_STRIPE_ALLOW_LIVE`
   turns billing off. Test-mode recognition stops here, which is why no test
   subscription may be left.

   ```bash
   pnpm exec wrangler secret delete OURS_STANDARD_LOCK_TEST
   pnpm exec wrangler secret put OURS_STRIPE_SECRET_KEY            # sk_live_ or rk_live_
   pnpm exec wrangler secret put OURS_STRIPE_WEBHOOK_SECRET        # the live endpoint's whsec_
   pnpm exec wrangler secret put OURS_STRIPE_PORTAL_CONFIGURATION  # optional, live-mode bpc_
   pnpm exec wrangler secret put OURS_STANDARD_LOCK_LIVE           # value: today's date
   ```

3. Recognise live, no sales: in `vars` set
   `"OURS_SCHEDULER_STANDARD_MODE": "live"` and add
   `"OURS_STRIPE_ALLOW_LIVE": "true"` (keep `"OURS_TRIAL_ONLY": "true"`),
   merge, `pnpm run deploy`. It must print `standard-recognise`. Check the
   app starts and `/plan` offers no Standard checkout.
4. Open live sales: in `vars` add `"OURS_STANDARD_LIVE_SALES": "true"` and
   change `"OURS_TRIAL_ONLY"` to `"false"`. In the same pull request set
   `"paidPlans": true` and today's `lastUpdated` in
   `apps/frontend/src/ours/legal/legal.defaults.json` (the terms' paid-plan
   section), update the pinned date in `legal.spec.ts`, run
   `node ours/site/build-pages.mjs` from the repository root and commit its
   output. Check that
   `NEXT_PUBLIC_LEGAL_PAID_PLANS` is unset or `true` wherever the frontend is
   built (`false` there overrides `paidPlans`). Merge, deploy the kanosena.com
   site (`ours/site/README.md`) and check that `https://kanosena.com/terms/`
   shows the paid-plan section ("renews automatically"), so the public terms
   are up before checkout opens. Then, back in `ours/deploy/cloudflare`:

   ```bash
   STANDARD_LIVE_SALES_CONFIRMED=true pnpm run deploy
   ```

   It must print `Release gate passed: standard-live-sales`. Check that
   `/terms.html` on the app shows the same paid-plan section. Then sign in as
   a pilot business and open `/plan`: it must offer Standard at 29 in its
   currency with no
   "Test payments" notice. If it shows the notice or no offer, close sales at
   once as in the emergency steps and check the key before anyone pays.

From the first live subscription on, `OURS_STANDARD_LOCK_LIVE`,
`OURS_SCHEDULER_STANDARD_MODE=live`, `OURS_STRIPE_ALLOW_LIVE=true` and the
live key stay for as long as anyone subscribes.

**Emergency: sales off (either sales stage → `standard-recognise`)**

1. In `vars` remove `OURS_STANDARD_TEST_SALES` or `OURS_STANDARD_LIVE_SALES`
   and set `"OURS_TRIAL_ONLY": "true"`. Keep `OURS_SCHEDULER_STANDARD_MODE`,
   `OURS_STRIPE_ALLOW_LIVE`, the key and the lock. Merge (or, if it can't
   wait, deploy the commit from a branch and merge right after).
2. `pnpm run deploy` with no confirmation. It must print
   `standard-recognise`. Checkout closes once the new container is up (the
   image build, then a minute or two). Existing subscribers keep being
   applied.
3. Never stop sales by removing `OURS_SCHEDULER_STANDARD_MODE`, deleting the
   lock, rotating the key to the other mode, rolling back the Worker version,
   or editing settings in the Cloudflare dashboard: each of those strands
   subscribers, can reopen sales or, for the dashboard, has taken the site
   down before.

Known limits:

- Test mode retries webhooks for only a few hours, so the 24-hour
  `payment-unconfirmed` entries never appear in a sandbox rehearsal.
- If `invoice.created` deliveries fail, Stripe can hold a renewal invoice for
  up to 72 hours before charging it. Access pauses after the 3-hour grace and
  comes back when the renewal is paid.
- A customer who cancelled at period end can keep access for up to 3 hours
  more if Stripe's `customer.subscription.deleted` arrives late.
- If a refund of a month lands after Stripe has moved the subscription on to
  the next month, nothing is cancelled: a `renewal-not-stopped` entry with
  reason `earlier-period` asks a person to decide (OURS 2026-12-19).
- Roll forward only once any billing review entry or `standardNoGraceAt`
  value exists. An older image's start-up `db push` refuses to drop a table or
  column holding data, and `start.sh` stops on that error, so the app would
  not start. See `ours/deploy/cloudflare/rollback.md`.


### The first-customer journey

<!-- OURS (2026-12-19): sign up through the trial, then buy Standard. -->
A new business signs up through the free trial, uses it, then buys Standard.
The trial sign-up is the `first-five` admission; it can now run beside a
Standard stage (`ours/deploy/cloudflare/README.md`, "First-five beside
Standard"). What the app does:

- A business that completes the trial sign-up while Standard is recognised
  (`OURS_SCHEDULER_STANDARD_MODE` set and matching the key) gets both
  lifetime markers in the same write as its account, so it is a pilot: the
  Standard trial (14 days, 3 channels, 15 scheduled posts, no AI or paid
  search) and, once sales are open, the Standard offer on `/plan`. A sign-up
  while Standard is not recognised stays an ordinary trial and is never
  offered Standard.
- With a sales switch on, `OURS_TRIAL_ONLY` is `false`; sign-up stays open
  then because the hosted app can only sell Standard, and only to pilots.
  `OURS_TRIAL_ONLY=true` still closes sales at once and leaves sign-up on.
- Pilot workspaces can connect Instagram (through a Page), Tumblr, Discord,
  Bluesky, WordPress and Listmonk, subject to `HIDDEN_PROVIDERS`. Facebook Page posting stays fenced for every
  pilot workspace (`ours/facebook-pilot.md`). X and Sandbox are unavailable.

Before either sequence below:

1. The first-five check refuses any stored project-funded provider key. List
   the names with `pnpm exec wrangler secret list`. If `ANTHROPIC_API_KEY` (or
   another name the README lists) is there, admission can't open until the
   owner decides to delete it, which switches existing owners' AI writing to
   its demo fallback for as long as sign-up is open. Not a step to take
   without that decision.
2. Read (never write) the service counters in `ours_usage_counter` with
   `organizationId = 'ours:service:trial-signup'`, `period = 'lifetime'`:
   `trialWorkspaces` (W, must be below 6; each sign-up uses one place for
   good, the rehearsal included) and `trialCodeAttempts` (C). The wave's
   `OURS_TRIAL_CODE_CAP` is a lifetime total: set it to C plus the number of
   code emails this opening may send.
3. Every deploy: the usual checks at the top of "Before the first real
   sale" (backup, clean `main`, no post due for 15 minutes, `vars` changes
   merged by pull request first, check the site after the cold start).

**Supervised rehearsal (test mode, from today's `standard-recognise` test)**

Use a tester the operator controls: an inbox the operator reads, a business
name that says what it is ("TEST rehearsal, not a customer"), and a Discord
server or Tumblr blog the operator owns for the channel. Record the
organisation id, Stripe test customer and subscription ids in the QA run.

1. Admission on, sales closed. In `vars` add `"OURS_PUBLIC_TRIALS": "true"`,
   `"OURS_PUBLIC_TRIAL_CAP": "6"` and `"OURS_TRIAL_CODE_CAP": "<C+4>"` (one
   code, one resend and two spare, so a stray request cannot use up the
   tester's), keep `"OURS_SCHEDULER_STANDARD_MODE": "test"` and
   `"OURS_TRIAL_ONLY": "true"`. Merge, then

   ```bash
   FIRST_FIVE_CONFIRMED=true pnpm run deploy
   ```

   It must print `Release gate passed: first-five+standard-recognise`.
   `/auth` now offers the trial to every visitor, not only the tester, so
   deploy this only when the tester is ready and go straight on to step 3.
   Note the time the gate passed.
2. Signed out, `/auth` offers the free trial. The tester requests a code,
   enters it with the business name and a password, then signs in: Calendar
   opens with channel setup. Check: the new organisation has
   `publicTrialSignups = 1` and `schedulerTrialSignups = 1` (lifetime),
   `trialWorkspaces` is W+1, and `/plan` shows the free trial with no
   checkout. The tester connects the test channel and schedules a post a few
   minutes ahead; it publishes.
3. Before this deploy, list every business that joined while admission was
   open (read-only, with the time from step 1):

   ```sql
   SELECT "organizationId", "createdAt" FROM ours_usage_counter
   WHERE period = 'lifetime' AND metric = 'schedulerTrialSignups'
     AND "createdAt" >= '<step 1 time, UTC>';
   ```

   It must list only the tester's organisation. If anyone else signed up,
   do not open test sales: close admission (remove the three first-five
   `vars`, set `OURS_PUBLIC_TRIALS` back to `"false"` and the cap to `"0"`,
   merge, `pnpm run deploy`, which prints `standard-recognise`), treat that business as a real trial
   customer and contact them. Nothing records which mode a business joined
   under, so it would be offered Standard in test mode now and live mode
   later; leave the payment steps until it has closed or until live sales.
   The tester's place and any stranger's stay used for good.

   Admission off, test sales on, in one deploy (sign-up is never open while
   test payments are, and the gate refuses `first-five` beside
   `standard-test-sales`). In `vars` set `"OURS_PUBLIC_TRIALS": "false"` and
   `"OURS_PUBLIC_TRIAL_CAP": "0"`, remove `OURS_TRIAL_CODE_CAP`, add
   `"OURS_STANDARD_TEST_SALES": "true"` and set `"OURS_TRIAL_ONLY": "false"`.
   Merge, then `STANDARD_TEST_SALES_CONFIRMED=true pnpm run deploy`. It must
   print `standard-test-sales`. `/auth` no longer offers the trial; the
   tester's `/plan` offers Standard at 29 in its currency (£29 from the UK
   with `OURS_STANDARD_CURRENCIES` set) with the "Test payments" notice.
4. Buy: the tester chooses Standard and pays with the test card
   4242 4242 4242 4242 (any future expiry, any CVC). Back on `/plan` the plan
   is Standard with its paid-through date. Stripe test mode shows one active
   subscription with `metadata.organizationId` of the test business, and no
   billing review entry exists. Rehearse the other cases in "Rehearsal on"
   step 5 here if not done before.
5. Refund: in Stripe test mode fully refund the payment. The app ends access,
   Stripe shows the subscription cancelled at once, a `refund` review entry
   exists and its email arrives. Close the entry (`resolution` `rehearsal`).
6. "Rehearsal off" above: back to `standard-recognise` (test) and check
   Stripe test mode lists no Standard subscription other than `canceled` or
   `incomplete_expired`.
7. Close the test business: the tester signs in and deletes the account
   (Settings, Delete account; allowed once the subscription is cancelled for
   good). Check the organisation is closed (`closedAt` on its plan row,
   renamed "Deleted organisation") and erased. Its lifetime place stays used;
   never reset a counter. It must be gone before live sales, or it would be
   offered Standard in live mode.

**First real customer (live)**

1. The owner has answered the open questions (who may sign up, how many
   places, provider keys, Facebook).
2. "Live on" steps 1 to 3 above (live secrets, live lock, `standard-recognise`
   live). Before step 3, check no open organisation has a
   `schedulerTrialSignups` marker (the rehearsal business is deleted).
3. Admission on, live recognised: add the first-five `vars` as in rehearsal
   step 1 with `OURS_TRIAL_CODE_CAP` at C plus the emails this wave may send,
   keep live recognition and `"OURS_TRIAL_ONLY": "true"`, merge,
   `FIRST_FIVE_CONFIRMED=true pnpm run deploy` (prints
   `first-five+standard-recognise`). The customer signs up and uses the
   14-day trial. Check their markers as in rehearsal step 2.
4. Live sales on, admission still on: add `"OURS_STANDARD_LIVE_SALES": "true"`
   and set `"OURS_TRIAL_ONLY": "false"`, with the terms' `"paidPlans": true`
   as in "Live on" step 4. As there, rebuild the site pages, check
   `NEXT_PUBLIC_LEGAL_PAID_PLANS`, merge, deploy the kanosena.com site and
   check that `https://kanosena.com/terms/` shows the paid-plan section
   before checkout opens. Then, from `ours/deploy/cloudflare`:

   ```bash
   FIRST_FIVE_CONFIRMED=true STANDARD_LIVE_SALES_CONFIRMED=true pnpm run deploy
   ```

   It must print `first-five+standard-live-sales`. With the customer, check
   `/plan` offers Standard at 29 in their currency (£29 for a UK business
   with `OURS_STANDARD_CURRENCIES` set) without the "Test payments" notice before
   they pay; if it shows the notice or no offer, close sales at once.
5. After the payment: the plan is active, Stripe live mode shows the
   subscription, no review entry. From here the live lock and recognition stay.
6. To stop admissions and keep selling: remove the first-five `vars`
   (`OURS_PUBLIC_TRIALS` `false`, cap `0`, no code cap) and deploy with
   `STANDARD_LIVE_SALES_CONFIRMED=true` (prints `standard-live-sales`). To
   stop sales and keep admissions: remove the sales switch, set
   `OURS_TRIAL_ONLY` to `true` and deploy with `FIRST_FIVE_CONFIRMED=true`
   (prints `first-five+standard-recognise`). The emergency steps above still
   apply.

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
The API's existing `monthlyPence` field holds the amount in the currency's
smallest unit (cents for USD, pence for GBP, cents for EUR).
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
