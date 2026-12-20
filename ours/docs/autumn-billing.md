# Autumn billing

Kanosena is moving checkout, plans, free trials and usage to
[Autumn](https://useautumn.com), with Stripe still taking the money. The plan
of 20/12/2026 does it in steps, each behind `OURS_BILLING_MODE=autumn`, which
is off on the live site until the switch. This page describes what exists so
far (step 4). The pricing itself is in `ours/autumn/` (step 3).

## What runs

All Autumn calls are in `libraries/nestjs-libraries/src/ours/plans/autumn/`:

- `client.ts`: the only code that calls Autumn's API (fetch and zod, API
  version 2.6.0). A test key (`am_sk_test_…`) works in `autumn` mode; a live
  key (`am_sk_live_…`) also needs `OURS_AUTUMN_ALLOW_LIVE=true`. A customer
  from the other side (test or live) is refused. Autumn's own messages are
  never shown or logged: callers get "Billing could not be reached" (503).
- `customers.ts`: each workspace's Autumn customer, its free trial and the
  local copy of its plan.
- `outbox.ts`: usage on its way to Autumn.
- `autumn.repository.ts`: the two tables below.

## A workspace's Autumn customer

Autumn's customer id is the organisation's id. A trial sign-up writes an
`ours_autumn_customer` row marked `pending` in the transaction that creates
the workspace. Every minute the backend's sweep picks up pending rows and:

1. creates the Autumn customer with the business name, the active owner's
   email address and a trial fingerprint (a hash keyed with `JWT_SECRET` of
   the sign-up address, ignoring plus-tags and Gmail's dots);
2. starts Standard's free trial (14 days, no card, ends by reverting), unless
   a customer with the same fingerprint already had one;
3. saves the plan in the local copy and marks the row `ready`.

A failed attempt is tried again after 1, 2, 4 … minutes, at most an hour
apart. Only one worker, in any container, handles a row at a time. If the
trial asks for payment or doesn't start, the plan in Autumn is set up wrongly:
the row stays `pending` and the backend logs a warning every attempt.

Autumn records the fingerprint but, tested on its test side on 20/12/2026,
still gave a second customer with the same fingerprint a trial. Our code
keeps the rule itself: it checks Autumn's `trials_used`, and the workspace
that starts the trial holds the fingerprint in `ours_autumn_customer`
(unique), so two sign-ups swept at the same moment can't both get one.
Changing `JWT_SECRET` changes every fingerprint, so an earlier sign-up
address could then get a second trial.

Workspaces created another way (owner invites) and existing workspaces get
their row later in the move (the plan screen, and the import of step 8).

## The local copy

`ours_autumn_customer` holds the plan (`standard` or none), its status
(`trialing`, `active`, `past_due`, `canceling` or `none`), trial end, period
end, currency and each feature's granted and remaining balance. Autumn is the
source of truth; the copy lets posting carry on when Autumn can't be reached.
`AutumnCustomers.sync` refreshes it; later steps call it from the plan
screen, Autumn's webhooks and a nightly check.

## The usage outbox

Work that uses an allowance records its usage with `AutumnOutbox.record`
in the same transaction, with a key unique to that work (for example the
post's id). The sweep sends each row to Autumn's `balances.track` with that
key as the idempotency key, so a retry never counts twice, and marks it sent.
Counts only, never content.

Autumn remembers an idempotency key for 24 hours, so a row still unsent after
23 hours is no longer retried: it could count twice. The sweep logs how many
there are. To settle one, check the customer's usage in Autumn's dashboard,
then either send the count by hand or set the row's `sentAt`.

## Not yet

Checkout, the billing portal, cancelling and invoices (step 5), Autumn's
webhooks (step 6), the switch of limits and paid AI to Autumn (step 7) and
importing existing workspaces (step 8).
