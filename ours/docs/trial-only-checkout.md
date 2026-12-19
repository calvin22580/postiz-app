# Trial-only checkout switch (`OURS_TRIAL_ONLY`)

Opt-in backend switch to stop all in-app plan changes and new checkouts while
keeping existing trials, limits, plan grants, signed webhooks, billing
management and cancellations working. Default is **off** (unchanged unless
`OURS_TRIAL_ONLY=true`).

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `OURS_TRIAL_ONLY` | off | Only the exact string `true` turns it on. Independent from `OURS_BILLING_MODE` / `billingMode()`. |

Because `trialOnlyMode()` is independent from `billingMode()`, an environment
with `OURS_BILLING_MODE=stripe` (and existing subscribers) keeps Stripe signed
webhooks (`POST /ours/stripe/webhook`) and billing portal management
(`GET /ours/plan/billing`) running while stopping new checkouts and upgrades.

## What stops when `OURS_TRIAL_ONLY=true`

1. **`PlanService.changePlan()` and `PUT /ours/plan`**: refuses with `403`
   (`PLAN_LIMIT_STATUS`) before reading/creating trial rows, instantiating a
   payment provider or calling `TestModePaymentProvider` /
   `StripePaymentProvider`. Covers both test modes (`OURS_BILLING_MODE=test` and
   `OURS_BILLING_MODE=stripe` with a test key), live Stripe mode and `off`.
2. **Direct upstream checkout POSTs (`TrialOnlyCheckoutGuard`)**: global
   `APP_GUARD` in `apps/backend/src/ours/ours.module.ts` (no upstream file edits)
   blocks these `BillingController` routes with `403` before controller or
   provider side effects:
   - `POST /billing/subscribe`
   - `POST /billing/embedded`
   - `POST /billing/finish-trial`
   - `POST /billing/prorate` (also creates Stripe customers/products/prices upstream)
3. **Plan overview and UI (`GET /ours/plan`, `plan.page.tsx`)**:
   - Returns `billing.trialOnly: true`, `billing.canChange: false`,
     `billing.testPayments: false` and `plans: []` while preserving
     `billing.mode` and `billing.canManage`.
   - Hides paid plan cards, prices, upgrade buttons, test-mode and
     test-payments banners, checkout return banners, non-admin upgrade notices
     and "email us to change your plan" prompts.
   - Uses plain British English for active trial, expiry and limit/fair-use
     messages without promising in-app upgrades or asking owners to email us.

## What stays functioning regardless of flag

- **14-day free trial**, existing allowances, fair-use caps, channel limits,
  calendar guards, manual/existing plan grants and expiry enforcement.
- **Signed webhooks**: `POST /ours/stripe/webhook`, `POST /stripe`,
  `POST /payment/:provider`.
- **Existing subscriber management and cancellation**: `GET /ours/plan/billing`
  ("Card, invoices and cancelling" button on `/plan`), `?billing=updated` return
  handling. Upstream billing routes use separate configuration. They are not
  the route a Kanosena subscriber uses to manage billing.

## Out-of-scope paths checked and deliberately untouched

- `POST /billing/add-subscription` (upstream superadmin manual grant) and
  `POST /public/modify-subscription` (JWT-signed upstream admin grant): left
  open to preserve manual plan grants; neither is reachable by self-service
  customers.
- `POST /billing/sync` (mobile/RevenueCat subscription sync, inactive while
  `REVENUECAT_SECRET_KEY` is unset): syncs existing store state rather than
  starting a checkout.
- `POST /billing/apply-discount` / `GET /billing/check-discount` and superadmin
  billing ops (`refund-charges`, `cancel-subscription`, `grant-credits`,
  `apply-coupon`, `cancel-coupon`, `chatbase-refund`): upstream pricing/discount
  and support tools, out of scope.
- **Stripe Customer Portal hosted settings**: if live Stripe subscribers exist
  and plan switching is enabled inside Stripe's hosted Customer Portal
  configuration (`OURS_STRIPE_PORTAL_CONFIGURATION` or default portal), turning
  off plan switching inside Stripe's portal is an operational Stripe setting
  outside this repository.
- Upstream frontend `/billing` screens remain redirected to `/plan` by
  `hiddenScreenRedirect()` unless `NEXT_PUBLIC_SHOW_DEVELOPER_TOOLS=true`.
- Marketing site (`ours/site/`), Cloudflare deploy config
  (`ours/deploy/cloudflare/`), auth/registration screens, owner invitations and
  legal pages (`ours/legal/`) are untouched.

## Before opening trials

Keep the existing billing provider available to subscribers. Confirm the
billing portal lets them see invoices and cancel. Verify hosted plan changes
are disabled while checkout is closed. The switch stops both upgrades and
downgrades in the app. It does not control Stripe's hosted settings. Before
a separate paid release, complete the [Stripe rollout checklist](stripe-rollout.md),
including signed `invoice.paid` delivery and portal acceptance.

Review previously opened payment pages separately. Switching off new checkouts
does not invalidate links already issued. Reconcile outstanding sessions and
their subscriptions before opening access. Verify the trial length and
payment wording in the app, on the website and in the terms before release.

The checkout switch alone does not open registration. Keep it on while making
public sign-up available and while closing sign-up again, so the latter
cannot accidentally turn checkout back on.
