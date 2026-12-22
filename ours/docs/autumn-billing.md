# Autumn billing

Kanosena is moving checkout, plans, free trials and usage to
[Autumn](https://useautumn.com), with Stripe still taking the money. The plan
of 20/12/2026 does it in steps, each behind `OURS_BILLING_MODE=autumn`, which
is off on the live site until the switch. This page describes what exists so
far (steps 4 to 8). The pricing itself is in `ours/autumn/` (step 3).

## What runs

All Autumn calls are in `libraries/nestjs-libraries/src/ours/plans/autumn/`:

- `client.ts`: the only code that calls Autumn's API (fetch and zod, API
  version 2.6.0). A test key (`am_sk_test_…`) works in `autumn` mode unless
  `OURS_AUTUMN_ALLOW_LIVE=true`; a live key (`am_sk_live_…`) works only with
  it. A customer
  from the other side (test or live) is refused. Autumn's own messages are
  never shown or logged: callers get "Billing could not be reached" (503).
- `customers.ts`: each workspace's Autumn customer, its free trial and the
  local copy of its plan.
- `subscription.ts`: the plan screen (step 5): the plan, the saved card,
  invoices, and checkout, cancelling and the billing page.
- `outbox.ts`: usage on its way to Autumn.
- `webhooks.ts`: Autumn's webhooks (step 6).
- `reversals.ts`: refunds and disputes from Stripe's webhook (step 6).
- `autumn.repository.ts`: the two tables below.

## A workspace's Autumn customer

Autumn's customer id is the organisation's id. A trial sign-up writes an
`ours_autumn_customer` row marked `pending` in the transaction that creates
the workspace. Every minute the backend's sweep picks up pending rows and:

1. creates the Autumn customer with the business name, the active owner's
   email address and a trial fingerprint (a hash keyed with `JWT_SECRET` of
   the sign-up address, ignoring plus-tags and Gmail's dots);
2. starts Standard's free trial (14 days, no card), unless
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
their row the first time they are used in `autumn` mode (see "Bringing in
workspaces from before the move").

## The local copy

`ours_autumn_customer` holds the plan (`standard` or none), its status
(`trialing`, `active`, `past_due`, `canceling` or `none`), trial end, period
end, currency and each feature's granted and remaining balance. Autumn is the
source of truth; the copy lets posting carry on when Autumn can't be reached.
`AutumnCustomers.sync` refreshes it for Autumn's webhooks and the daily
check. The plan screen saves the copy from its own read of Autumn.

Each save records when Autumn was read (`syncedAt`). A save from an older
read than the one already saved is dropped, so two reads at the same moment
can't leave the older plan in the copy.

The daily check is part of the minute sweep: up to 10 ready workspaces a
minute that are due are read again, so a missed webhook is put right within
a day. A save sets the row's `nextAttemptAt` a day after the read, or a
minute after the trial or paid period ends if that is sooner: the moments a
plan changes by itself (a trial ends, a cancelled plan stops,
a renewal is paid or fails). The check takes due rows, soonest first, and
claims each one, so containers don't check the same one. A failed read waits 1, 2, 4 … minutes,
at most an hour, and ends that minute's batch; a row that keeps failing
goes behind the others.

## Autumn's webhooks

Autumn sends `billing.updated`, `balances.limit_reached` and
`balances.limit_restored` to `POST <backend>/ours/autumn/webhook` (public app
path `https://app.kanosena.com/api/ours/autumn/webhook`). No sign-in: each
delivery is signed through Svix, and checked against
`OURS_AUTUMN_WEBHOOK_SECRET` (the endpoint's `whsec_…` signing secret) using
Svix's documented method, within 5 minutes of its timestamp.

An event only says which workspace changed. Its plan is then read from Autumn
itself, so a replayed, late or out-of-order event can't put an old plan in
the copy. Events for customers that aren't ready workspaces of ours, and other
event types, are acknowledged and ignored. If Autumn can't be read, the
answer is 500 and Autumn (Svix) sends the event again later. Outside
`autumn` mode the route answers 404.

To set it up on a side (test or live), add the endpoint in Autumn's dashboard
(Developer, Webhooks) with those three events, then store its signing secret
as `OURS_AUTUMN_WEBHOOK_SECRET`. Send an example event from the endpoint's
Testing tab to check it arrives.

## Refunds and disputes

Autumn handles Stripe's subscription and invoice events itself. In `autumn`
mode our Stripe webhook (`POST <backend>/ours/stripe/webhook`, signed with
`OURS_STRIPE_WEBHOOK_SECRET`) only acts on `charge.refunded` and
`charge.dispute.created`, `.funds_withdrawn` and `.closed`; other events are
acknowledged and ignored. It reads Stripe with `OURS_STRIPE_SECRET_KEY`, which
must be on the same side (test or live) as Autumn's key; a live Stripe key also
needs `OURS_STRIPE_ALLOW_LIVE=true`. Without the webhook secret, or with keys
on different sides, events are refused with a 500 so Stripe sends them again
once it's fixed.

Each event is traced, all read fresh from Stripe, from the charge to its Stripe
customer and the invoice it paid. Autumn tags its Stripe customers with our
organisation's id as `autumn_id`. Charges of other customers, or of workspaces
without an `ours_autumn_customer` row, are ignored. A charge of a Stripe
customer that has been deleted has lost that tag, so it is logged as an error
("Billing review needed") for a person to check in Stripe. Each one is
recorded once in `ours_billing_review` with provider `autumn`, the Stripe
customer id as `externalId`, and emailed to `OURS_BILLING_REVIEW_EMAIL` (kinds
as in `stripe-rollout.md`, "Billing review entries"). The entry is kept up to
date: a second partial refund updates the amount, a dispute's new status
updates the reason and is emailed again, a dispute lost after its entry was
closed opens it again, and a won dispute closes the open dispute entry.

Standard is set to end at the close of its period (`cancel_end_of_cycle`), so
the customer isn't charged again, after:

- a full refund of the payment for Standard's current period (an invoice
  Autumn lists for Standard whose period ends when the plan's current period
  does, outside a trial);
- a real dispute (a chargeback, not an inquiry) as soon as it opens, whatever
  payment or month it was for, also during a trial.

Nothing here moves money. Autumn's immediate cancel would refund the unused
part on top of a refund already made, so the customer keeps access until the
period ends, unless the person who reads the review ends it sooner (below).
There is no automatic hold on access either: the plan stays usable (see
"Limits and access") until Standard ends or a person ends it.

While a `refund` entry or a `dispute` entry (open or lost) is open, "Keep my
plan" is refused. A won dispute closes its entry, so the plan can be kept
again: the customer presses "Keep my plan" before the period ends, or a
person does it for them in Autumn's dashboard. Stripe's own billing page can
still take a cancellation back, so the person reviewing checks the plan in
Autumn.

Closing an entry by hand lifts that hold. So don't close an open `dispute`
entry when you send evidence: leave it open until the dispute closes (a win
closes it by itself) or you have ended access by hand. A dispute lost after
its entry was closed opens it again.

The review email adds advice for two cases:

- A dispute the bank marked as fraud (`fraudulent`): "end access today", by
  hand as below.
- An inquiry waiting for an answer (`warning_needs_response`): recorded only;
  replying to the bank with evidence, or refunding in full, can stop it
  becoming a dispute. Other inquiry statuses (`warning_under_review`,
  `warning_closed`) are recorded without advice.

The other outcomes:

- Already ending, or no plan: nothing more to do.
- A refund for an earlier period: the plan is left alone and a person decides
  (`renewal-not-stopped`, `earlier-period`, or `period-unknown` when the
  invoice or plan shows no period).
- A refund not of an invoice Autumn lists for Standard: a person decides
  (`unapplied`, `not-a-standard-invoice`).
- Autumn can't be read or won't cancel: a person is asked
  (`renewal-not-stopped`, `cancel-failed`) and Stripe sends the event again.
  A later try that works closes that entry (`stopped-on-retry`). Stripe
  sends a dispute's `created` and `funds_withdrawn` together, so one
  workspace's renewal stops run one at a time.
- A partial refund, an inquiry and a won dispute are recorded only.

### Ending access by hand

End it in Stripe, as below. Checked in the rehearsal on 21/12/2026 with a paid
test customer: Stripe's **Immediately** with **No refund** took nothing back,
and Autumn ended the plan within seconds.

Don't use Autumn's "Cancel immediately" for this. Its dashboard starts on
"Invoice credits", whose preview for another paid test customer credited the
unused time, on top of any refund or chargeback. It does have a "No refund"
choice (the preview then showed a total of 0), but one missed click there
moves money. Our code never calls `cancel_immediately`.

1. In Stripe's dashboard (the same side, test or live, as the event), open
   Customers, find the customer by the `cus_…` id in the review entry, and
   open its Standard subscription.
2. Choose Cancel subscription, then **Immediately**, then **No refund**. Check
   the summary shows no refund and no credit before confirming.
3. In Autumn's dashboard (same side), open the customer whose id is the
   workspace's organisation id (`organizationId` in the review entry, "Organisation" in the email) and check Standard
   has ended. The plan screen reads Autumn directly, so it then shows no plan.
   If Standard is still there, Autumn hasn't ended it: our copy can't fix
   that, so ask Autumn's support before doing anything else in Autumn.
4. Close the review entry (`resolvedAt` now, `resolution` saying what you
   did), as in `stripe-rollout.md`, "Billing review entries".

A workspace still in its free trial without a card has no Stripe
subscription, and nothing has been paid, so there is nothing to refund.
There, Autumn's cancel now is safe: its preview on 21/12/2026 showed a total
of 0 for such a trial.

In Stripe, the webhook endpoint for this side then needs only those four
events.

## Limits and access

In `autumn` mode, a workspace with a row in `ours_autumn_customer` gets its
access and limits from that row (`PlanService`, `autumnPlan`). Autumn itself
is never asked on the way, so scheduling, the calendar and connecting
channels carry on while Autumn can't be reached. A workspace with no row yet
gets one the first time its plan is read (the import below), unless it is left
for a person: then it keeps the plan it had.

| The copy says | New work | Message when refused |
| --- | --- | --- |
| `pending` (a sign-up the sweep hasn't set up yet) | allowed for 14 days | "We couldn’t finish setting up your free trial…" |
| `trialing` | allowed until the trial ends | "Your free trial or plan has ended…" |
| `active` | allowed | |
| `canceling` | allowed until the period (or trial) ends | "Your free trial or plan has ended…" |
| `past_due` | paused (Autumn blocks unpaid renewals too) | "Your last payment didn’t go through…" |
| `none` (no plan) | paused | "Your free trial or plan has ended…" |

A paid period whose end has passed carries on until Autumn is read again a
minute later (the daily check), so a renewal is never cut off. A free trial and
a cancelled plan stop at their end without waiting for that read: neither
becomes a paid plan by itself. For the same reason a trial that is over but
that Autumn still lists is read as no plan (`standardPlan`), never as a paid one.

Paused means the same as an ended plan before the move: no new posts or
channels, while posts already waiting still go out and can be edited or
cancelled. As before, the check runs again as each write commits
(`standard.write.ts`): a schedule reads the copy, and a channel connection
locks it and counts the workspace's channels against Autumn's grant, so a
login that finishes later, a page picker or two connections at once can't
pass the limit.

Standard is scheduling only. Its channels and posts a month are what Autumn
grants (`channels` and `posts_scheduled`, falling back to 5 channels and the
1,000,000-post ceiling), and AI work, search data and tracked searches are
refused as on the scheduler Standard. No other plan is suggested in limit
messages, because Standard is the only one on sale.

Each scheduled post (a new post in the calendar, a published post given a new
date, an approved weekly post) is counted for Autumn. A failed post retried on
the same channel is not counted again: it was counted when first scheduled, and
still counts: the save writes one `posts_scheduled`
row to the usage outbox in the post's own transaction, so a post that isn't
saved isn't counted. Nothing is held beforehand, so there is nothing to give
back. The check before saving reads the remaining posts from the copy,
without the uses not yet sent; at a ceiling of 1,000,000 a month that is
only a guard, not an allowance. Connected channels are counted from the
workspace's own channels, not sent to Autumn.

Paid AI (image, video, writing and assistant credits, checked with Autumn's
locks) comes with the first AI feature that is sold; Standard has none.

## The usage outbox

Work that uses an allowance writes one outbox row in its own transaction
(`AutumnRepository.recordUsage`, through `AutumnOutbox.record` or a usage
ticket's `track`), with a key of its own: a scheduled post's row gets a new
random key, made once when the row is written. The sweep sends each row to
Autumn's `balances.track` with that key as the idempotency key, so a retry
never counts twice, and marks it sent.
Counts only, never content.

Autumn remembers an idempotency key for 24 hours, so a row still unsent after
23 hours is no longer retried: it could count twice. The sweep logs how many
there are. To settle one, check the customer's usage in Autumn's dashboard,
then either send the count by hand or set the row's `sentAt`.

## The plan screen

In `autumn` mode the plan screen asks `GET /ours/plan/subscription` first
(every other mode answers `{ mode: 'other' }` and the usual screen shows).
Each read fetches the customer from Autumn with its saved cards and invoices
and refreshes the local copy; when Autumn can't be reached it shows the saved
copy, marked out of date, and offers no changes. A workspace still `pending`
is set up there and then. Only admins (the same rule as before) see the card
(brand and last four digits) and invoices, and only they can change anything:

| The plan is | The screen offers | Which calls Autumn's |
| --- | --- | --- |
| No plan (trial over, or never had one) | Choose Standard | `billing.attach`: Stripe's payment page, or the saved card when there is one (the button names the card and the price) |
| In the free trial | Nothing to pay or add (the billing page too, if a card is somehow saved) | |
| Paid | Cancel, billing page | `billing.update` with `cancel_end_of_cycle`; `billing.open_customer_portal` |
| Set to end | Keep my plan, billing page | `billing.update` with `uncancel` |
| Payment failed | Billing page | |

A saved payment method is charged only if it's the one the screen showed:
the screen sends it back with "Choose Standard" (`paysWith`), and the server
refuses (409) if Autumn now holds a different one. A declined saved card is
reported, not retried. Checkout turns Stripe's promotion codes off, and its
currency conversion too: left on, Stripe showed a customer abroad 36.01 EUR
with a 4% fee instead of 29 GBP (21/12/2026). In the
rehearsal, pressing "Choose Standard" again, or in a second tab, opened the
same payment page while it was unpaid, and Autumn expired the old page when it
made a different one. That is what Autumn did on 21/12/2026: its documentation
doesn't promise it, and our code doesn't add a check of its own. Every
page a button opens must be Stripe's (or Autumn's) over https. With the
sales-off switch (`OURS_TRIAL_ONLY=true`) the screen offers no checkout, and `POST /ours/plan/subscription/start` is refused; cancelling,
keeping a plan and the billing page still work.

Cancelling never takes effect at once: Standard stays on until the period
already paid for ends, and nothing is charged again. Stripe's
pages come back to `/plan?checkout=success` or `/plan?billing=updated`.
`PUT /ours/plan` (the old checkout) is refused in `autumn` mode, and
`GET /ours/plan/billing` opens Autumn's billing page instead of ours.

A free trial never turns into a paid plan by itself (decided 21/12/2026).
Standard's trial is set to `revert` when it ends (`ours/autumn/catalogue.ts`),
so access stops and the owner chooses Standard and pays then, on Stripe's page.
Autumn's default is `bill`, which charges a card saved during the trial; the
terms, the sign-up form and kanosena.com all promise that won't happen. The
screen takes no card during a trial, and `POST /ours/plan/subscription/start`
is refused until it ends. A trial keeps the ending it started with: the test
customers made on 20 and 21/12/2026 with `bill` would still be charged if they
had a card. A no-card trial has no Stripe subscription behind it (checked on
the test side, 20/12/2026).

To bring the automatic charge back later: a reminder email before the charge,
a test run with a card that works, new wording in all of those places, and
then `bill`. The code also takes it that a trial never becomes a paid plan by
itself: `standardPlan` (`customers.ts`) and `ranOut` (`access.ts`) end it at its
end date, so they would need changing first.

## Bringing in workspaces from before the move

Step 8. There is no one-off migration: in `autumn` mode, the first time a
workspace's plan is read (any page that checks the plan, or Plan and usage),
`AutumnRepository.importLegacy` looks at its plan from before the move
(`ours_plan_subscription`) and adds its row to `ours_autumn_customer`. The
minute sweep then makes the Autumn customer, as for a new sign-up. A
workspace nobody uses is never brought in and never billed.

| Plan before the move | What it gets |
|---|---|
| None (an owner invite, or never opened) | Standard's own 14-day free trial, with the one-trial-per-address rule |
| Free trial, still running | Standard with a no-card free trial of the days it had left, rounded up, at most 14. Kept even if the address had another trial, since it was already given (only this workspace's own trial in Autumn counts); the address is recorded so it gets no further one |
| Free trial, over | No plan (paused, "Choose Standard"). No new trial; the address is recorded |
| A paid plan, a hosted pilot, any trace of a payment provider (a payment id, a billing decision applied), or an account closure under way | Left for a person. It keeps the plan it had and is named in the start-up report |
| Closed | Left alone and not reported |

The scheduler sandbox workspace (`OURS_SCHEDULER_AUTUMN*`) is never brought in.

The carried trial's end is stored in `carriedTrialEndsAt` and sent to Autumn
as a custom free trial (`customize.free_trial`, card not required, `revert`
when it ends). Until Autumn has the customer, the row counts as a running
trial, or as no plan once that end has passed, so nobody waits on the sweep.

**The dry run.** At start-up in `autumn` mode the backend logs one line:
how many workspaces are still to come in a free trial, how many with the
trial over, and the ids of any left for a person. It reads at most 5,000
workspaces and says so if there were more. It changes nothing. Check that line in the first deploy with the switch on, and
handle anything left for a person before opening sales (at launch there
should be none: hosted Standard has never been sold).

## Account closure

Step 8. Closing an account (`ours/erasure/account.deletion.ts`, with the
Autumn part in `ours/plans/autumn/closure.ts`) works as it does for Stripe,
with Autumn's plan added to each business that would go with the account:

- **A paid plan or an unpaid renewal** (`active` or `past_due` in the local
  copy) refuses closure, in the preview too: "An organisation you own still
  has a subscription". The owner chooses "Cancel plan" in Plan and usage
  first. A plan set to end charges nothing more, so it doesn't stop closure.
  This check runs in every mode, since Autumn would keep charging a paid
  plan even with `OURS_BILLING_MODE` switched off.
- **A free trial** is ended by the closure itself. Once the businesses are
  held, and before any of upstream's cancellations, every one with a ready
  Autumn customer is read afresh from Autumn. Then:
  - a plan paid for since the copy was saved refuses;
  - anything unexplained (another plan, an add-on, a scheduled plan) refuses
    with "We couldn't check billing";
  - otherwise each trial is set to end with its trial
    (`cancel_end_of_cycle`, never "cancel now"), then read again to be sure.

  Autumn not answering, or the trial not showing as ending, refuses with "We
  couldn't check billing" and lets the businesses go again. A trial ended
  this way by a closure that then fails at a later step simply ends on
  the day it would have ended anyway.
- **Before the businesses close**, after upstream's cancellations, Autumn is
  read once more. A plan started in the meantime refuses closure.
- **While held or closed**, Plan and usage won't start or keep a plan, or
  open Stripe's billing page ("This business is being closed..."). Cancelling
  still works. Starting or keeping a plan first writes a short fence on the
  copy row (`changingUntil`, two minutes at most, cleared when done), then
  checks for a closure. The closure takes that row under its lock and
  refuses with "A payment ... hasn't finished yet" while the fence stands, so
  the two can't miss each other.
- **A pending row** (no Autumn customer yet) needs nothing, since it has no
  card. The sweep sends nothing to Autumn while its business is being closed
  and tries again later, checking again just before it starts a trial. Once
  the business has closed, the row is set aside for good (`state` `closed`):
  out of both sweeps, never overwritten by a read of Autumn, and shown as no
  plan.
- **A payment page opened before closure** can still be paid on Stripe. If
  that happens, the next read of the plan logs "closed business … has a plan
  (…); a person should check it". Refund it by hand (see "Ending access by
  hand").

Ending trials and the fresh reads run only in `autumn` mode, since the
client refuses otherwise. Switching the mode off while businesses have
Autumn trials or plans would skip them, so don't switch off after
launch without checking those first.

## Switching on

Step 8. The live site moves to Autumn only through the release gate's Autumn
stages (`ours/deploy/cloudflare/check-controlled-trial.py`; the table is in
`ours/deploy/cloudflare/README.md`, "Autumn stages"). Each stage is one exact
set of vars in `wrangler.jsonc`, with `OURS_BILLING_MODE=autumn` and none of
the Standard settings:

| Stage | Side | Sales | Confirmation at deploy |
|---|---|---|---|
| `autumn-test` | test | closed (`OURS_TRIAL_ONLY=true`) | none |
| `autumn-test-sales` | test | open to test cards (`OURS_TRIAL_ONLY=false`) | `AUTUMN_TEST_SALES_CONFIRMED=true` |
| `autumn-live` | live (`OURS_AUTUMN_ALLOW_LIVE=true`, `OURS_STRIPE_ALLOW_LIVE=true`) | closed | none |
| `autumn-live-sales` | live | open, real money | `AUTUMN_LIVE_SALES_CONFIRMED=true` |

Every Autumn stage needs these stored on the Worker (names only are checked):
`AUTUMN_SECRET_KEY`, `OURS_AUTUMN_WEBHOOK_SECRET`, `OURS_STRIPE_SECRET_KEY`,
`OURS_STRIPE_WEBHOOK_SECRET`, `OURS_BILLING_REVIEW_EMAIL` (or that as a var),
and the lock of its side. A key sent with the deploy must be on the stage's
side (`am_sk_test_`/`am_sk_live_`, `sk_`/`rk_` test or live).

**Locks.** `OURS_AUTUMN_LOCK_TEST` and `OURS_AUTUMN_LOCK_LIVE` work like
Standard's. While one is stored, every deploy must bill through Autumn on
that side. Going back to Stripe or switching sides is refused with "Autumn
billing does not match the lock on the Worker". A Standard lock still stored
refuses every Autumn stage.

**Sign-up.** First-five admission runs beside `autumn-live` and
`autumn-live-sales` only, never on the test side. In autumn mode sign-up stays
on with sales open, as it did for hosted Standard (`publicTrialsOn`).

**Order, each deploy with Calvin's word at the time:**

0. Run "The rehearsal", part A, on a local copy. Nothing on the live site
   changes until it passes.
1. Hand over from Standard. The live site recognises Standard in test mode
   and holds `OURS_STANDARD_LOCK_TEST`. Check that no Standard test
   subscription is left in Stripe's test mode, then delete that lock.
2. Store the test side's secrets: an `am_sk_test_` key, the Autumn sandbox
   webhook's `whsec_` (events in "Autumn's webhooks"), the Stripe test key and
   a test webhook with the refund and dispute events. Store
   `OURS_AUTUMN_LOCK_TEST`. Do all of the secret changes back to back, with
   no post due.
3. Commit `autumn-test` and deploy. Existing workspaces come over as they are
   used ("Bringing in workspaces from before the move"). Do "The rehearsal",
   part B, step 1.
4. The live check: commit `autumn-test-sales` and deploy with
   `AUTUMN_TEST_SALES_CONFIRMED=true` and do part B, step 2. Then deploy
   `autumn-test` again and do part B, step 3.
   Before step 5, connect Autumn's live side to the live Stripe account
   **before** pushing the plans to it, then check Autumn's Settings, Stripe:
   Standard must not show a missing Stripe product. Autumn keeps the product
   ids of the account it was connected to when the plans were pushed, so on
   the test side every charge failed with "No such product" after the account
   was changed, until Standard was set to "No Stripe product" and Autumn made
   a new one (21/12/2026).
5. Going live. Autumn's test-side customers can't be used on the live side
   (the client refuses a customer from the other side), so:
   1. store the live keys and webhooks, delete `OURS_AUTUMN_LOCK_TEST` and
      store `OURS_AUTUMN_LOCK_LIVE`, back to back. Until `autumn-live` is
      deployed the app has a live key without `OURS_AUTUMN_ALLOW_LIVE`, so it
      refuses to call Autumn and creates no new test-side rows;
   2. wait for the container to restart with the new keys;
   3. clear the local copy (`ours_autumn_customer`, `ours_usage_outbox`);
   4. commit `autumn-live` and deploy.

   Clearing deletes data, so it needs Calvin's word. Workspaces from before
   the move then come over again with their days left. A workspace made
   during the test stages starts a fresh trial.
6. Open sales: commit `autumn-live-sales` and deploy with
   `AUTUMN_LIVE_SALES_CONFIRMED=true`.

The old Standard stages stay in the gate until step 9 removes the old path.
Step 9 waits until Autumn is live: it is the largest change in the move, and
the start-up import line on the live site shows whether anything still needs
the old path. The way back is not the same before and after the first real
payment:

- Before any live payment or saved live card, go back to `standard-recognise`:
  delete the Autumn lock, store the Standard one, put back Stripe's own
  webhook events, and deploy. The import never changes
  `ours_plan_subscription`, so every workspace is as it was.
- After that, `standard-recognise` would strand the customers Autumn bills
  (it ignores `ours_autumn_customer`, and Autumn's webhooks would 404). Close
  sales instead (`autumn-live`, trial-only) and fix forward.

### The rehearsal

There is no browser test for `autumn` mode, so this list stands in for one.
All of it uses Autumn's and Stripe's test sides and Stripe's test cards. Each
step says what to expect; stop at the first that doesn't match.

**Part A, on a local copy.** The live site can't make new workspaces on the
test side (sign-up runs only beside the live side, and owner invites never
run hosted), so the full flow runs locally. Run the stack with
`OURS_BILLING_MODE=autumn`, `OURS_TRIAL_ONLY=false`, Autumn's test key,
Stripe's test key, an Autumn sandbox webhook and `stripe listen` forwarding
the refund and dispute events, through a tunnel to the local backend. Push
the pricing to the test side first (`pnpm run push` in `ours/autumn`), so
`blockOverdueEntitlements` is on. Use separate sign-up addresses, not
aliases of one, so each workspace gets its own trial.

1. Sign up a workspace. Plan and usage shows the 14-day free trial; within a
   minute it is a customer in Autumn's test dashboard with Standard
   trialing, and Autumn's `trials_used` lists it with its `customer_id`.
2. Schedule a post. Within a few minutes every row of `ours_usage_outbox`
   for it is sent, and Autumn shows one scheduled post.
3. Connect channels up to five. The sixth is refused with the plan message.
4. During the trial, Plan and usage says "You won’t be charged automatically"
   and has no payment or card button.
5. The trial's end: give one workspace a one-day trial with a test card saved
   on its Stripe test customer, and another a one-day trial with no card (see
   the tips below). When they
   end by themselves, expect no charge, no Stripe subscription, access to stop
   and "Choose Standard" for both. Before opening Plan and usage, check that
   both rows of `ours_autumn_customer` already changed: that is Autumn's
   `billing.updated` webhook arriving (its log shows a 200).
6. Checkout on the workspace with no plan and no card. Stripe Checkout
   shows 29 GBP a month and no promotion code box; after paying, Plan and
   usage shows Standard, paid.
7. A failed renewal: on a workspace that has paid, put Stripe's card
   `4000 0000 0000 0341` (it saves, then every charge fails) on the
   subscription and bring the renewal forward (see the tips below). Expect
   `past_due`, the plan's limits stopped, and the "Update your card"
   message.
8. Cancel from Plan and usage (ends at the period end, access until then),
   then resume (renews again).
9. A partial refund in Stripe: the billing review email arrives and the plan
   keeps renewing. Then refund the rest: the plan stops renewing.
10. A dispute: another workspace with no plan checks out with Stripe's
    dispute card `4000 0000 0000 0259`. Renewal stops at once and the review
    email arrives.
11. Ending access by hand: first preview a cancel with proration off in
    Autumn (it should show no refund), then in Stripe cancel a paid
    subscription **Immediately** with **No refund**. Autumn ends the plan
    straight away.
12. Account closure: refused while the workspace has a paid plan. With only a
    trial, Autumn shows the trial set to end (`canceling`) and the account
    closes.
13. Autumn unreachable: run with a wrong Autumn key for a few minutes, with
    a post due in that time. It still publishes. Schedule another post: it
    is accepted, and its `ours_usage_outbox` row waits. Plan and usage says
    "We couldn’t reach billing just now, so this may be out of date" and
    hides its buttons. Once the key is right again the waiting row is sent.
14. `ours_usage_outbox` has nothing left unsent, and the logs show no
    "Autumn customers:", "Autumn usage:", "Autumn webhook" or "Stripe … could
    not be read" warnings beyond the step 13 ones.

**Part A was run on 21/12/2026** and all 14 steps passed, with two fixes (currency
conversion at checkout, and a false "renewal not stopped" email after a dispute).
Steps 4 and 5 were then different: a card could be saved during the trial, and
its end charged it. They were rewritten on 22/12/2026 with the change to
`revert`. On 22/12/2026 the new screens were run on the local copy, with sales on and off:
a trial, a trial set to end, no plan and a paid plan all read as they should, a
trial offers no payment button, and an account closed during a `revert` trial
(step 12), with Autumn showing that trial set to end.

Not proven there:

- A trial ending by itself. Three on the test side end on 22/12/2026, to be
  read in Autumn's dashboard: with `revert` and a working card saved
  (`rehearsal-revert-card`, after 23:02 London; expect no charge), and from
  before the change with `bill` and no card (after 21:51) or a declining card
  (after 22:01).
- Step 5 in the app itself, since the change to `revert`: a trial was ended by
  hand there, not by time.
- Pressing "Choose Standard" in the seconds between paying and Autumn hearing
  about it.
- A real Facebook Page post by a new trial. New sign-ups are held from Page
  posting while hosted Standard is recognised, and not in `autumn` mode
  (checked with the sign-up and hold code on a local database, nothing posted).

Tips for running it again:

- To end a trial early, open the customer in Autumn's dashboard and cancel the
  plan immediately with "No refund" (a total of 0). Switching Free Trial off in
  the plan's menu, Update, charges a saved card at once instead. The shortest
  trial Autumn takes is one day: attach Standard to the customer in Autumn's
  dashboard with a one-day trial that ends in "Revert". The app offers no way to
  save a card during a trial, so save the test card in Stripe's test mode.
- Ending a trial early on a card that declines leaves Autumn on "trialing"
  with an unpaid invoice, so it doesn't show step 7. Instead, on a workspace
  that has paid: put the declining card on its Stripe subscription, set the
  subscription's `trial_end` a minute ahead, then finalise and pay the draft
  renewal invoice. Paying it with a good card brings the plan back.

**Part B, on the live site's test side.** This checks what a local copy
can't: the deployed Worker, its secrets, and webhooks reaching
app.kanosena.com.

1. On `autumn-test`: the start-up import line. On 21/12/2026 the live
   database held one running free trial and two of our own test workspaces
   with old test-mode subscriptions (left for a person; they keep their old
   plans). Check the running trial belongs to us before going on: anything
   else is a real customer and stays out of the rehearsal. Plan and usage
   offers no checkout (trial-only).
2. On `autumn-test-sales`, with that workspace of ours only: end its
   trial early in Autumn's test dashboard (see the tips above), then choose
   Standard and pay with Stripe's test card `4242 4242 4242 4242`. Autumn's
   webhook log shows
   `billing.updated` delivered to app.kanosena.com with a 200. Refund the
   test payment in full in Stripe's test mode: Stripe's webhook log shows
   `charge.refunded` delivered with a 200, and the review email arrives.
   Then cancel that test subscription in Stripe (**Immediately**, **No
   refund**).
3. Back on `autumn-test`. Clearing the test side's local copy before going
   live (step 5) also removes this workspace's test-side customer; delete
   any `ours_billing_review` rows the rehearsal made, with Calvin's word.

## Not yet

Paid AI with Autumn's locks (with the first AI feature for sale).
