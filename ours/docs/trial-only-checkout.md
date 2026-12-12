# Trial-only checkout switch (`OURS_TRIAL_ONLY`)

Opt-in backend switch to stop all new in-app plan upgrades and checkouts while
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
  handling, and upstream `GET /billing/portal`, `GET /billing/invoices`,
  `GET /billing/renewal`, `GET /billing/`, `POST /billing/cancel`.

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

## Sibling branch compatibility

Kept independent from `07ac4c4c` (cancellation evidence) and `9122f162`
(account closure):

- `plans.config.ts`: `trialOnlyMode()` sits after `billingMode()`, away from
  `9122f162`'s `LOCAL_PAYMENT_PROVIDERS` addition.
- `plan.service.ts`: `changePlan()` guard sits at the top of the method, above
  `9122f162`'s `openCheckout` reservation block; `paymentWebhook()` and
  `applyBillingUpdate()` are untouched.
- `ours.module.ts`: `TrialOnlyCheckoutGuard` sits at the end of the `APP_GUARD`
  list, away from `9122f162`'s `PlanRepository` provider edit.
- Documentation lives in this dedicated file instead of `ours/README.md`, and
  new tests live in dedicated spec files (`plan.trial-only.spec.ts`,
  `trial.only.checkout.guard.spec.ts`, `plan.page.spec.ts`).
