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
  never shown or logged: callers get "Billing could not be reached" (503). The
  log line "Autumn billing.attach failed: 429 rate_limit_exceeded" gives the
  call, the status and Autumn's error code only.
- `customers.ts`: each workspace's Autumn customer, a free trial carried over
  from before the move, and the local copy of its plan.
- `subscription.ts`: the plan screen (step 5): the plan, the saved card,
  invoices, starting the free trial or Standard, cancelling and the billing
  page.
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
2. carries over the free trial of a workspace from before the move, if it has
   days left ("Bringing in workspaces from before the move");
3. saves the plan in the local copy and marks the row `ready`. A new sign-up
   has no plan yet: its owner starts the free trial on the plan screen.

A failed attempt is tried again after 1, 2, 4 … minutes, at most an hour
apart. Only one worker, in any container, handles a row at a time. If a
carried trial asks for payment or doesn't start, something is set up wrongly:
the row stays `pending` and the backend logs a warning every attempt.

Autumn records the fingerprint but, tested on its test side on 20/12/2026,
still gave a second customer with the same fingerprint a trial. Our code
keeps the rule itself: it checks Autumn's `trials_used`, and the workspace
that starts the trial holds the fingerprint in `ours_autumn_customer`
(unique), so two workspaces starting at the same moment can't both get one.
A workspace that opened Stripe's page and left keeps its hold on the address.
Changing `JWT_SECRET` changes every fingerprint, so an earlier sign-up
address could then get a second trial.

Workspaces created another way (owner invites) and existing workspaces get
their row the first time they are used in `autumn` mode (see "Bringing in
workspaces from before the move").

## The local copy

`ours_autumn_customer` holds the plan (an id from `offers.ts`, or none), a move that is booked (`nextPlanId`, `nextStartsAt`; "The bigger plans"), its status
(`trialing`, `active`, `past_due`, `canceling` or `none`), whether it is set to
end (`ending`: an unpaid plan that was cancelled stays `past_due`), trial end, period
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
plan changes by itself (a trial ends or is paid for, a cancelled plan stops,
a renewal is paid or fails). The check takes due rows, soonest first, and
claims each one, so containers don't check the same one. A failed read waits 1, 2, 4 … minutes,
at most an hour, and ends that minute's batch; a row that keeps failing
goes behind the others.

## Telling owners

`notices.ts`. When a save changes the plan's status in the local copy, or takes it from
its trial into its first paid month, whoever read Autumn first (a webhook, the check a minute after a trial or period ends,
the daily check or the plan screen), the business is told once:

| What happened | Bell | Our email | Stripe's email (go-live A6) |
| --- | --- | --- | --- |
| Standard or its trial started | yes | yes, to the owner, with everything agreed to (below) | receipt, if paid |
| A free trial or plan ended | yes | yes, to the owner | not relied on |
| Standard or its trial was cancelled, on the plan screen, on Stripe's page or after a refund or dispute: confirms it and gives the end date | yes | yes, to the owner | not relied on |
| A cancelled plan was kept, on the plan screen or on Stripe's page: when the next payment is and how much | yes | yes, to the owner | not relied on |
| A payment failed | yes, once | yes, once, to the owner: how much, what is paused, how to carry on, and what cancelling does | failed payment, at each try, with a link to change the card |
| Money was refunded, all of a payment or part of it | yes | yes, to the owner: how much, and when to expect it | not relied on |
| A payment is coming up that needs a reminder ("Reminders", below) | no | yes, to the owner | not relied on |
| A free trial became a paid plan (its first payment) | yes | yes, to the owner: only the notice of the 14 days for a full refund | receipt |
| They moved to another plan, booked a move or took one back ("The bigger plans") | yes | yes, to the owner: what was paid, what is next and when | receipt, if paid |
| A plan paid by the year renewed | yes | yes, to the owner: the notice of the new 14 days for a full refund | receipt |
| The owner cancelled a plan whose first payment, or one for a year, hadn't gone through ("Cancelling a payment that didn't go through") | yes | yes, to the owner: when they cancelled, that the plan has ended and that nothing will be charged | not relied on |
| The owner cancelled for a full refund (below) | yes | yes, to the owner: when they asked, and when the money comes back | not relied on |

The refund email goes when Stripe tells us the money has gone back (`reversals.ts`), whoever
refunded it, and again, with how much more, when more of the same payment follows,
also once the first one's entry in `ours_billing_review` is closed (it stays closed). The email about a
failed payment isn't sent for a plan already cancelled, or when the payment has gone through by then. The notice of the 14 days says nothing about the payment
beyond what comes back: the law wants it kept apart from other information, so Stripe's
receipt is what says a payment was taken.

Nothing is sent about a business that is closing or closed. A note or email that
fails is logged ("Autumn notices: …") and isn't tried again, except a payment
reminder, which is ("Reminders", below): don't send that one by hand while it's
still being tried. Keeping a trial from before
the move sends nothing, because it never charges.

## What people are told before they start

`agreement.ts` (23/12/2026). Kanosena is open to private customers as well as
businesses, so the UK's subscription contract rules apply from 01/01/2027
(Digital Markets, Competition and Consumers Act 2024, Part 4 Chapter 2 and
Schedule 23). Everyone is told the same thing; nobody is asked which they are.

- **Before you start**: a box above the button, in view without a click, with
  the key information: what is paid and when, the least they can pay, how to
  cancel, the two 14-day periods, when reminders come, how the price can change
  and how to pay.
- **The full details**, one click away in the same box.
- **The button** says that starting means paying ("Start free trial, then pay
  £29 a month"). There is no button without the box.
- **The email** sent when the plan starts carries both, word for word, but for
  “today”, which it gives as the date. It is sent once for each plan, told apart
  by when Autumn says it started (`planStartedAt`).

The server writes all of it from the real price, trial length and dates, so the
screen and the email can't differ. Every line is a promise: the 14-day refund
(`REFUND_DAYS`), the reminders 8 to 5 days before a payment (`REMINDER_DAYS`) and 4 to 2 days
before the one that ends a free trial (`trialReminders`),
paying by card and the 5-working-day reply to complaints all have to be true
before sales open.

## Reminders

23/12/2026. The same rules ask for a reminder before the first payment after a
free trial, then before the last payment in each six months. `reminderPayment`
(`autumn.repository.ts`) works out which payment is next; `reminderAt` holds when
to send it (`reminderLead`) and `reminderFrom` the last payment
reminded about, or the day a plan without a trial started. So a plan with a trial
gets one before its first payment, then six months after that, and so on.

Every minute the sweep takes the ones that are due, reads the plan from Autumn
again, and emails the owner: the payment, the last one, the next one, the least
they'll pay and how to cancel by when (`paymentReminder`). Nothing goes to a plan
that is cancelled, unpaid or closing, or for a trial from before the move, which
never charges. One server takes each one (`claimReminder`), and it is due again
half an hour later unless it was marked as sent, which happens only once the email
provider has accepted it. So a failure or a restart doesn't lose one while there is
still time before the payment. After that the tries stop, and it is logged once
Autumn shows the payment was taken. In a rare case (it was accepted but the answer
didn't come back in time) it goes twice. One that goes
later than promised is logged too. When this payment is more than the last full one,
because they moved to a bigger plan in between, the reminder must say what the last
one was and the difference: `paidPlanId` holds the plan it was for. **If the price of a
plan ever goes up**, `paymentReminder` must say the same about that.

A plan paid by the year gets two reminders before **every** payment: one 35 to 28
days before a renewal and one 8 to 5 days before. The rules ask for two when a plan renews for 12 months
or more. `earlyReminder` works out the first and `earlyReminderFor` holds the
payment it has been sent for. A booked move to another plan is reminded about like
any payment, at the new plan's price: twice when that one is paid by the year. Booked
too late for a reminder, the email that confirms it takes that reminder's place.

25/12/2026: the free trial is 7 days (`STANDARD_TRIAL_DAYS`), so 8 to 5 days before
its first payment would be before it began. The reminders of a payment that ends a
trial come nearer to it (`trialReminders`):

| Trial | By the month | By the year |
|---|---|---|
| 7 days (up to 10) | 4 to 2 days before, sent 3 before | 6 to 5 (sent 5 and three quarters) and 4 to 2 |
| Longer: started when it was 14 days | 8 to 5 days before, sent 7 and a half before | 12 to 10 (sent 11) and 8 to 5 |

The length is worked out from the plan's own dates, so a trial that was running when
this went live keeps its 14 days and the reminders its owner was promised. The law
sets no number of days: it must be soon enough to decide and cancel, and inside the
days we state before they start (Digital Markets, Competition and Consumers Act
2024, section 259). Mastercard's own rule (3 to 7 days before) [leaves out trials of
7 days or less](https://support.stripe.com/questions/guidance-for-mastercard-recurring-billing-compliance-updates).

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
plan" and a change of plan are refused. Not for the refund of a payment they asked
back on an earlier plan: they have bought this one since. A won dispute closes its entry, so the plan can be kept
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
- A full refund of a subscription that has already ended in Stripe: recorded
  only, so any plan the customer has now carries on. The Stripe key needs read
  access to Subscriptions for this.
- A partial refund, an inquiry and a won dispute are recorded only.

### A full refund in the first 14 days

Anyone who cancels within 14 days of their first payment gets all of it back
(Calvin, 23/12/2026; the law's own period for private customers). The row keeps
the day of that payment (`paidFrom`: the day the trial ended, or the day it was
paid if that payment first failed). Stripe takes the money up to about an hour after
the trial, so the plan can read as paid before that payment fails. Then the day is moved to when it
is paid, once, and the owner gets the notice of the 14 days again with the new dates (`firstPaidLate`), unless it is paid the same day, when the dates are the same. That
only happens while the plan is still in its first paid month or year, and less than 35 days after
the trial ended. A first payment made later than that leaves the day as it was, so the button can go too early: if
the owner asks within 14 days of paying, do the refund by hand. Until the end of the 14th day the plan screen
offers "Cancel for a full refund" in place of "Cancel plan" (`refund` in
`subscription.ts`). Pressing it:

- adds a `refund-asked` entry to `ours_billing_review`, emailed to
  `OURS_BILLING_REVIEW_EMAIL`. First, so a request is never lost;
- records when (`refundAskedAt`) and stops new work at once;
- sets the plan not to renew. If Autumn can't be reached the request still
  counts: every read of the plan tries again to stop the renewal (`keep` in
  `customers.ts`), after 5 minutes at first, then at most an hour apart;
- answers the owner by email with the time and the day the money is due back;
- voids a later payment that hasn't gone through, if there is one, because the plan is over.

**Nothing is refunded by itself.** The person who gets the email, that day if
they can and always within 14 days:

1. Refunds the amount in the entry in Stripe (the invoice is in the entry too). For
   a month taken off a year that is only part of the invoice. If it hasn't been taken
   yet, void the invoice instead. With no invoice in the entry,
   open the workspace in Autumn's dashboard (its id is in the email, "Organisation"),
   go to its Stripe customer from there and take the paid invoice from the day the
   14 days started: the plan's first one, or for a plan paid by the year the one for
   the year that has just begun. Refund any move up paid for since then too, and
   what that year's invoice took off for the month before it, from the month's own
   invoice. The weekly chase stops at the first refund, so check that every part went.
   Two entries for one customer, one without an invoice id, can be the same payment:
   check in Stripe what has already been refunded before refunding again.
2. Ends the plan there (next section), so they can start again if they want to.
   Until this is done they can't buy again, and the plan screen goes on saying the
   refund is coming.
3. Closes the `refund-asked` entry, and the `refund` entry the refund makes. If they
   start another plan first, the app closes both within a couple of minutes
   (`closeRefunded`, resolution `refunded`). It leaves them to a person when the
   request names no invoice or amount, when the refund names no invoice or is for
   less than was asked, when part of that payment had already been refunded before
   they asked, when the invoice was voided instead, and while a dispute is open.

The app doesn't do step 2 by itself. Autumn's way to end a plan at once can send
money back a second time, and our Stripe key may only read. A bank can also turn a refund down
later: Stripe then shows it as failed on the payment, and the closed entry says which one it was.

Someone who then buys again has the same 14 days on the new plan, from its first
payment.

Steps 1 and 2 can be done in one go when the entry asks for the whole of their last
payment. In Stripe open the plan's subscription, then "…", "Cancel now", with Cancel set to
"Immediately" and Refund to "Last payment". Check that the amount is the one in the entry.
"No refund" is chosen when the window opens, and "Pro-rated amount" is never the right one
here. Tried on Stripe's test side on 27/12/2026: the £29 went back, the plan ended, and the
plan screen offered the plans again.

If there is more than one entry, for example £29 for Standard and then £9.33 to move up to
Team, "Last payment" is only the £9.33. Refund the earlier payment first, on its own page in
Stripe ("Refund"), and then end the plan as above. In that order because the plan screen
stops mentioning the refund as soon as the plan has ended, even when money is still owed.

"Cancel for a full refund" isn't offered while a `refund` entry from this plan is open, or while a
`dispute` entry noted since this plan started is open, whatever payment that was
for. A refund they had asked for on an earlier plan isn't from this one, even
when Stripe tells us about it after the new plan started. That needs the invoice
in the earlier `refund-asked` entry: without one, the late refund hides the offer
until a person closes its `refund` entry. Nor is it once every payment it would
cover has been refunded in full. The days and the request are kept until
another plan starts, so a moment when Autumn lists no plan can't open a second
14 days.

If a week goes by with no full refund recorded and the entry still open, support
gets one more email (`refund-late`, `REFUND_CHASE_DAYS`), with a week left to pay.

Someone who emails instead has the same right from the moment they sent it. An
admin of ours can't press the button for them: do the same steps by hand (there is
no `refund-asked` entry then, so close the `refund` entry yourself), and
reply with the date it ended and the date the money is due back, within 3 working
days. During a free trial there is nothing to refund, so "Cancel plan" is enough.

For customers in the EU and EEA the buttons add "(withdraw from contract here)" and
the last step "Confirm withdrawal", from the start of the trial (Directive (EU)
2023/2673). Check those words against the Directive before `OURS_SELL_IN_EEA` is
turned on: we couldn't open its text on 23/12/2026.

**Plans paid by the year** have the same 14 days after every yearly payment, the
first and each renewal (Calvin, 24/12/2026: "Full refund for 14 days, every year").
After them nothing is refunded: the plan runs to the end of the year. `paidSince`
moves `paidFrom` on at each renewal, and once more if that renewal's payment failed
first, to the day it was paid. A move to a bigger plan inside the 14 days is
a second payment, with a `refund-asked` entry of its own: refund both. So is the month
before a change to paying by the year. The year cost less by the credit for the rest of
that month, so the entry for the month's invoice asks for that much of it back: a partial
refund (`refundable`). Within 14 days of their very first payment too, it asks for all of
it. One that was sent isn't chased. An entry
with no amount means Autumn couldn't be reached and they had moved up since paying (or it
is a year with VAT, which our price leaves out):
refund every invoice paid since the first payment or the renewal.
The 14 days after the very first payment count from the day its invoice was made. If it first failed and
was paid later, check whether they are still in them, and refund the whole month if so.

### Cancelling a payment that didn't go through

When a plan's first payment, or one that starts a year, is declined, cancelling ends
the plan at once and nothing is owed: it is the payment a full refund would cover
(`unpaidStart` in `customers.ts`). The plan screen says so before they confirm. The
same happens for one cancelled on Stripe's page, when the plan is next read. The app
(`endUnpaid`):

- adds a `cancelled-unpaid` entry to `ours_billing_review`, emailed like the others;
- records when (`refundAskedAt`), so new work stops at once. `paidFrom` keeps the day
  they last did pay, if ever, which is how the screen knows no refund is due (`owesRefund`);
- voids the unpaid invoice, so neither Stripe nor the customer can pay it. Stripe then
  calls the subscription active again, but the app counts the plan as over;
- sets the plan not to renew, and emails the owner that it has ended.

`settle` then sees it through, at that moment and at every later read of the plan, also
once the plan reads as paid again:

- While the invoice can't be voided, it is tried again after five minutes and then at most
  an hour apart. The owner is emailed when it is void, and nothing is promised before that.
- If it was paid before it could be voided, it is treated as a full refund: a `refund-asked`
  entry with that invoice, and the owner is told the money comes back. The same goes for a
  later invoice that is still paid after they cancelled, also after an ordinary full refund: the
  app keeps a note of each one that was unpaid when they did (`still-unpaid`). One
  that is refunded already isn't asked for again.
- The owner is told once how it ended, also when the app restarts in between: a `to-tell` note
  waits until then.
- If the plan has gone in Stripe while its invoice can still be paid, a second
  `cancelled-unpaid` entry (`still-unpaid`) asks a person to void it. The app doesn't look again.

A move to another plan that is paid for after they asked for a full refund belongs to the plan they gave
up: it goes back too, and that plan doesn't renew.

Only invoices since this plan started count, never one from a plan they had before. A plan
whose renewal a refund or dispute stopped isn't ended this way, also if that is closed later: the
owner may still want it. For one cancelled on Stripe's page the email gives the time they did.

The person who gets the email, that day if they can:

1. Checks the entry is still open. If it is closed (`not-cancelled`), the payment went through
   first and the plan carries on: nothing to do.
2. Opens the invoice in the entry in Stripe (the entry holds the organisation id; with no
   invoice in it, look at the customer's newest one). It should be void. If it is still open, void
   it. If it is paid, refund it in full first, as above.
3. Takes back a move to another plan if one is still booked (the app does this too, but may not have
   managed it yet), as in "Ending access by hand". Then ends the plan there: **Immediately**,
   **No refund**. Until then the customer can't choose a plan again.
4. Closes the `cancelled-unpaid` entry, and the `refund-asked` and `refund` ones if there
   are any. Left open, a `refund` one would stop them changing a plan they buy later.

A later month that is declined is different. Cancelling then stops the renewal, and
Stripe may still take that month, as the terms, the screen and the email say.

### A plan on a deleted account

When a read finds a running plan on a business that has closed, the app adds one
`closed-account` entry and emails it. The same day, a person:

1. Opens the customer whose id is "Organisation" in the email in Autumn's dashboard, and
   from there their Stripe customer. Checks when they paid against when the account was deleted.
2. If Autumn lists a move to another plan as booked, takes it back first: uncancels the plan
   there, as in "Ending access by hand", and checks the booked one is gone. Then ends the plan
   in Stripe: **Immediately**, **No refund** (the next step does that).
3. With Calvin's word, refunds in full what was paid after the account was deleted. An
   invoice that is still unpaid is voided instead.
4. Checks that Autumn lists no plan for them, running or booked (if it does, asks Autumn's
   support before changing anything there). Writes to the customer
   at the address Stripe has, to say the plan has ended and what was refunded, if
   anything was.
5. Closes the `closed-account` entry, and any `refund`, `refund-asked` or
   `renewal-not-stopped` one for the same plan.

### Two plans on one customer

A customer should never have Standard twice, but Autumn doesn't promise it. When a
read finds two, the app adds one `two-plans` entry and emails it: at Autumn's next
notice, or within a day. The app doesn't guess which is right, so the plan screen
says "We couldn’t reach billing" until a person ends one.

1. In Autumn's dashboard, open the customer whose id is "Organisation" in the
   email, and from there its Stripe customer. Look at both subscriptions: when
   each started, what each has paid, and whether either is already ending or
   unpaid.
2. Choose the one to keep: the one that is paid, or in its trial, and still
   renews. If both are, keep the older. If one is already ending and the other
   isn't, the customer may have meant to leave: ask them first.
3. In Stripe, end the other: Cancel subscription, **Immediately**, **No refund**.
   If it is a trial carried over from before the move, it has none in Stripe: use
   Autumn's cancel now.
4. Check Autumn lists one Standard, and Plan and usage shows it.
5. Only then, with Calvin's word, refund in full anything the ended one took. In
   this order the app sees from Stripe that the refunded subscription has ended,
   and leaves the other alone. Refunded first, it is asked again until one ends.
6. Check that the plan they keep still renews. Then close the `two-plans` entry,
   the `refund` entry if there was one, and any `renewal-not-stopped` one. While the `refund` one is open
   the customer can't use "Keep my plan" or "Cancel for a full refund".
7. Tell the customer what happened, and what was refunded.

### Ending access by hand

If a move to another plan is booked, take that back first ("Stay on …", or
uncancel the plan in Autumn's dashboard), or the plan they were moving to is left behind.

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
   open the subscription for the plan they have now.
2. Choose Cancel subscription, then **Immediately**, then **No refund**. Check
   the summary shows no refund and no credit before confirming.
   If the subscription has an unpaid invoice (status "Open"), void it: nobody
   owes it once the plan has ended, and Plan and usage shows it as "Due" until then.
3. In Autumn's dashboard (same side), open the customer whose id is the
   workspace's organisation id (`organizationId` in the review entry, "Organisation" in the email) and check that plan
   has ended. The plan screen reads Autumn directly, so it then shows no plan.
   If it is still there, Autumn hasn't ended it: our copy can't fix
   that, so ask Autumn's support before doing anything else in Autumn.
4. Close the review entry (`resolvedAt` now, `resolution` saying what you
   did), as in `stripe-rollout.md`, "Billing review entries".

A free trial has paid nothing, so there is nothing to refund. One started with
a card has a Stripe subscription: end it in Stripe as above. One carried over
from before the move has none, and there Autumn's cancel now is safe: its
preview on 21/12/2026 showed a total of 0 for such a trial.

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
| `pending` (a sign-up the sweep hasn't set up yet) | paused, or a carried trial's days | "We’re still setting up your account…" |
| `trialing`, `active` | allowed; a carried trial stops at its end | "You don’t have a plan at the moment…" |
| `canceling` | allowed until the period (or trial) ends | "You don’t have a plan at the moment…" |
| `past_due` | paused (Autumn blocks unpaid renewals too) | "Your last payment didn’t go through…" |
| cancelled when the first payment, or one for a year, hadn't gone through, until a person ends the plan in Stripe | paused | "You’ve cancelled, and your plan has ended, so new work is paused. Please get in touch…" |
| `none` (trial not started, or the plan ended) | paused | "You don’t have a plan at the moment…" |

A trial or paid period whose end has passed carries on until Autumn is read
again a minute later (the daily check), so the copy never ends a trial that
Autumn has just turned into a paid plan. A cancelled plan, and a trial carried
over from before the move (which never becomes a paid one), stop at their end
without waiting for that read.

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
messages while Standard is the only one on sale. With the bigger plans on sale, a
message about the channel limit names the next plan up, and says when it would start
if that isn't today. A plan can't be started with more channels connected than it has.

Each scheduled post (a new post in the calendar, a published post given a new
date, an approved weekly post) is counted for Autumn. A failed post retried on
the same channel is not counted again: it was counted when first scheduled, and
still counts: the save writes one `posts_scheduled`
row to the usage outbox in the post's own transaction, so a post that isn't
saved isn't counted. Nothing is held beforehand, so there is nothing to give
back. The check before saving reads the remaining posts from the copy,
without the uses not yet sent; at a ceiling of 1,000,000 a month that is
only a guard, not an allowance.

**The limit in a free trial** (Calvin, 27/12/2026). A trial can schedule 30 posts
for each channel its plan includes, for the whole trial: 150 on Standard, 300 on
Team, 900 on Pro, 3,000 on Ultimate. The number is `TRIAL_POSTS_PER_CHANNEL`
(`offers.ts`), saved on the workspace's row (`trialPostsPerChannel`) as the trial
is started, so the trial keeps the limit its owner was shown and one from before
the limit (null) has none. The app counts the `posts_scheduled` rows it has
recorded for Autumn since the trial started, sent or not, because its copy of
Autumn's own count can be a day old. It looks before the save and again inside
it. Requests sent all at once can still go over, once, by about as many as the
app saves at the same moment (18 over in a test of 80 at once, 27/12/2026), and
the next one is refused. A lock would stop that, but could fail an ordinary save
(`standard.write.ts`), and a few extra posts do no harm. It ends at the
trial's end date, whatever Autumn last said, and stays on a cancelled trial until
then. Autumn's own allowance is the plan's throughout, so nothing has to be
lifted there when the paid plan starts. The words are in the agreement
(`agreement.ts`), the terms (section 8) and on kanosena.com.

A screen that takes a whole batch off the calendar ("Undo all") gives its posts
back with `PlanService.giveBackUndone(orgId, postIds)`, called after they are
removed, with the id of each channel's post. The method reads the posts itself:
only one removed more than five minutes before its time, and that was never sent,
started or failed, comes back, once. (If the app stopped halfway through sending
a post and the owner later moved it, no record of the sending is left, and it
could come back too.) It adds a `posts_scheduled` row of -1 to the usage outbox.
Autumn is told as well, unless the trial has a day or less left or the use has
been waiting to be sent for an hour. Then the row is saved as sent, and
Autumn's own count stays that much too high. It does nothing outside a trial with the limit. Deleting one
post on the calendar gives nothing back by itself; "Undo all" on the pasted list
or the photo posts it came from still does, later. Both send every post of the
batch each time, also those already off the calendar, so pressing it again makes
up for a try that failed. For photo posts the sweep does so too, for 15 minutes.

Connected channels are counted from the workspace’s own channels, not sent to Autumn.

Paid AI (image, video, writing and assistant credits, checked with Autumn's
locks) comes with the first AI feature that is sold; Standard has none.

## The usage outbox

Work that uses an allowance writes one outbox row in its own transaction
(`AutumnRepository.recordUsage`, through `AutumnOutbox.record` or a usage
ticket's `track`), with a key of its own: a scheduled post's row gets a new
random key, made once when the row is written. The sweep sends each row to
Autumn's `balances.track` with that key as the idempotency key, so a retry
never counts twice, and marks it sent.
Counts only, never content. An "Undo all" in a free trial adds rows of -1 after
the posts are removed, with the key `undo:<the use's row id>`.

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
(brand and last four digits) and invoices. Autumn goes on calling a
refunded invoice paid, so the list goes by its `refunded_amount`: "Refunded",
or "Partly refunded" with how much. Only admins can change anything:

| The plan is | The screen offers | Which calls Autumn's |
| --- | --- | --- |
| No plan, free trial not used | "Start free trial, then pay £29 a month", under the "Before you start" box | `billing.attach` with the trial spelled out: Stripe's page takes a card and charges nothing. A card already saved is named, and no page opens |
| No plan, free trial used | "Choose Standard and pay £29 a month", under the same box | `billing.attach`: Stripe's payment page, or the saved card when there is one (the button names the card and the price) |
| In the free trial | Cancel, billing page | as for a paid plan |
| In a free trial from before the move | Nothing: it ends without charging | |
| Paid | Cancel, billing page | `billing.update` with `cancel_end_of_cycle`; `billing.open_customer_portal` |
| Set to end | Keep my plan, billing page | `billing.update` with `uncancel` |
| Payment failed | Cancel, billing page. Once cancelled: Keep my plan, billing page (neither for the first payment, or one for a year) | as for a paid plan. Cancelling stops the renewal, not the unpaid month: Stripe may still try that payment, and the screen and the email say so. The first payment, or one for a year: it ends now and the invoice is voided with `invoices.void` ("Cancelling a payment that didn't go through") |

A saved payment method is charged only if it's the one the screen showed:
the screen sends it back with "Choose Standard" (`paysWith`), and the server
refuses (409) if Autumn now holds a different one. A declined saved card is
reported, not retried. The screen also sends back whether it showed the free
trial or a payment (`trial`), and the server refuses if that isn't what would
happen, so nobody shown a free trial is ever charged at once. Checkout turns Stripe's promotion codes off, and its
currency conversion too: left on, Stripe showed a customer abroad 36.01 EUR
with a 4% fee instead of 29 GBP (21/12/2026). In the
rehearsal, pressing "Choose Standard" again, or in a second tab, opened the
same payment page while it was unpaid, and Autumn expired the old page when it
made a different one. Starting the free trial does the same, also from two
sign-ins at the same moment (22/12/2026). Autumn's changelog says so: it keeps
one page per customer for that page's whole hour, to stop two subscriptions.
So expiring a page early in Stripe by hand leaves "Start" opening the dead
page until the hour is up.

Autumn keeps its own copy of the saved cards and reads them again only on an
event it listens for, such as a finished or expired Stripe page. A card added
to the customer straight in Stripe doesn't show until then. Every
page a button opens must be Stripe's (or Autumn's) over https. With the
sales-off switch (`OURS_TRIAL_ONLY=true`) the screen offers neither the free trial
nor a payment, and `POST /ours/plan/subscription/start` is refused; cancelling,
keeping a plan and the billing page still work.

Cancelling doesn't take effect at once: Standard stays on until the period
already paid for (or the trial) ends, and nothing is charged again. Cancelling for a full
refund, or when the first payment or one for a year hadn't gone through, does end it at once. Stripe's
pages come back to `/plan?checkout=success` or `/plan?billing=updated`.
`PUT /ours/plan` (the old checkout) is refused in `autumn` mode, and
`GET /ours/plan/billing` opens Autumn's billing page instead of ours.

How a free trial turns into a paid plan (Calvin's decision, 22/12/2026; Postiz
does the same): the owner gives a card to start it, Stripe holds a
subscription in trial, and Standard is charged automatically when the 7 days
end, unless they cancelled first (`card_required`, `on_end: bill`). The screen,
the sign-up form and the terms all say so before a card is asked for. We
email a reminder before the first payment ("Reminders"). Stripe can send one too,
about 7 days before, with a link to cancel: a setting in its dashboard (Settings,
Billing, Subscriptions and emails). It stays off, so people get one email
and not two; ours is watched on the first real trial (`go-live.md`, D9). On the test side
Stripe only sends it to the address of one of the sandbox's own team members.

A trial from before the move was promised no card and no charge. It is carried
over with `on_end: revert`, offers no card, and ends by itself.

A trial keeps the ending it started with, whatever the plan says later. On
21/12/2026 a trial with a card, ended early, charged 29 GBP. Trials ending by
themselves are still to be checked ("The rehearsal").

## The bigger plans

24/12/2026, off until `OURS_BIGGER_PLANS=true`. Calvin's decision: the same plans
as Postiz, by the month and by the year.

| Plan | Channels | A month | A year, paid once | Autumn ids |
| --- | --- | --- | --- | --- |
| Standard | 5 | £29 | £278 | `standard`, `standard_year` |
| Team | 10 | £39 | £374 | `team_month`, `team_year` |
| Pro | 30 | £49 | £470 | `pro_month`, `pro_year` |
| Ultimate | 100 | £99 | £950 | `ultimate_month`, `ultimate_year` |

`offers.ts` is the app's list and `TIERS` in `ours/autumn/catalogue.ts` is what is
pushed to Autumn; `catalogue.spec.ts` checks they match. A plan differs from
Standard in its channels (and in team members, once inviting them is ready, which
no screen promises yet). None has AI features. **Never change an id or a price in
place** once someone pays it: add a new one.

The setting decides only what is **offered**. A plan somebody already has is
recognised, limited, reminded about and refunded with the setting off, so turning
it off stops new sales and moves and nothing else.

### Moving between plans

"Change plan" on the plan screen, for a plan that is running, paid and not set to end.
`quoteMove` asks Autumn for the price (`billing.preview_attach`) and the screen shows
it before the button; `move` asks again and refuses if it would now cost more or
happen on another day.

| The move | When | What is taken |
| --- | --- | --- |
| To a bigger plan paid the same way (month to month, year to year) | At once | The difference for the rest of the period, that day, to the card the screen named. The period stays as it is |
| To a smaller plan, or from yearly to monthly | When the period already paid for ends | Nothing until then, then the new price |
| From monthly to yearly, to any plan | At once | The full price of the year, less a credit for the rest of the month they had paid for. A new year starts that day |
| Any move in the free trial | Refused until the trial has ended | Nothing |

- No moves in the free trial. On Autumn's test side (24/12/2026) booking Pro during a
  trial of Standard ended the trial there and then and opened an invoice for Standard,
  although the preview said 0. The screen says so and offers the other way: cancel,
  then choose another plan when the trial ends.
- Monthly to yearly (`startsYear` in `offers.ts`) is attached with `billing_cycle_anchor:
  now`, so Stripe starts a whole year that day. Tried on Autumn's test side on 24/12/2026:
  Standard £250.90, then £278 on 24/12/2027. Never book one for the end of the month, in
  the app or by hand: Stripe then keeps the day the monthly plan started, so the first
  year is cut short (£254.39 for Standard where we say £278).
- The credit goes down by the minute, so the screen says "up to": what it would cost an
  hour later (`PRICE_HOLDS`). `move` asks again and never takes more than that; after the
  hour it shows the new price first. A first year that isn't a whole one at its full
  price, less a month at most, is refused and logged.
- A new 14 days for a full refund starts with the year (above).
- A booked move can be taken back until it happens ("Stay on …"). One move at a
  time. Cancelling takes a booked move back first (`stop` in `client.ts`), then
  sets the plan to end.
- With more channels than the smaller plan has, the move is refused and says how
  many to remove. Once it is booked, no channel can be connected past the smaller
  limit (`access.ts`), so nobody ends up over it on the day.
- The email about a move taken back goes out when "Stay on …" is pressed, not when
  the plan is next read, because cancelling takes a booked move back on its way.
- A price Autumn quotes that makes no sense (below nothing, more than the full
  price, or anything at all for a later move) is refused and logged, never charged.
- A declined card, or a bank that wants the owner's approval: Stripe's page opens to pay
  there, and the plan stays as it was until that is paid. Someone who gives up keeps the
  plan they had: Stripe never tries that invoice again by itself (`auto_advance` is
  false), Autumn voids it about ten minutes later, and doesn't call the plan unpaid
  (seen 24/12/2026). If they try again sooner, for any plan, we void it first
  (`dropUnpaid`), so nobody can pay for both. If it can't be voided, because it may
  have just been paid, nothing more is taken. While it is open Autumn leaves the credit
  for the rest of the month out of its quote (seen 24/12/2026: £374 shown, £345.11
  taken), so the price is checked again once it's void, and never goes over what they saw.
- A move is one agreement, not two: `planStartedAt` stays and `movedAt` is when
  the new plan began. So a move never gives a second free trial, and a move to a
  plan paid by the month never gives a second 14 days.
- **Undoing a move up.** The screen, the email and the terms say: within 14 days,
  email support, and we put them back on the plan they had and refund what they paid
  to move. A person does it: refund that invoice in Stripe, then in Autumn move the
  customer back to the old plan at once with no charge and no credit, and check
  Plan and usage. The refund adds a `refund` entry, and a `renewal-not-stopped` one
  that says `period-unknown`: a payment for part of a period doesn't tell us which
  one, so the plan is left renewing (`reversals.ts`), as it should here. Close both,
  because the plan can't be changed or refunded while they are open.

### Putting them on sale

In this order, each step with Calvin's yes at the time:

1. Push the plans to Autumn's **live** side (`ours/autumn/README.md`). The preview must
   add seven plans, change nothing about `standard` and delete nothing (done 26/12/2026;
   for a later push, see that README).
2. Terms and website, before the app: `"biggerPlans": true` in `legal.defaults.json`
   with that day's `lastUpdated`, and `LIVE_PLANS = 'all'` in
   `ours/site/build-pages.mjs`; run `node ours/site/build-pages.mjs`, commit what
   changes, deploy kanosena.com. The site shows the plans only once sign-up is open.
3. `"OURS_BIGGER_PLANS": "true"` in `wrangler.jsonc`, and deploy the app.

To stop selling them, undo step 3, then the website's part of step 2 (`LIVE_PLANS`).
Once anyone has one, leave `"biggerPlans": true` in the terms: they still need the
parts about paying by the year, moving and their refunds. Leave the plans in Autumn.

**Code from before 24/12/2026 doesn't know these plans.** It reads one as no plan,
emails that Standard has ended and pauses a business that is still paying. So:

- nobody starts or moves to one until the release with this code has finished its
  change-over and been checked. If step 3 goes out in that same release, sign-up
  opens only after that check;
- once anyone has or has booked one, never roll back past it, only forward
  (`ours/deploy/cloudflare/rollback.md`).

## Bringing in workspaces from before the move

Step 8. There is no one-off migration: in `autumn` mode, the first time a
workspace's plan is read (any page that checks the plan, or Plan and usage),
`AutumnRepository.importLegacy` looks at its plan from before the move
(`ours_plan_subscription`) and adds its row to `ours_autumn_customer`. The
minute sweep then makes the Autumn customer, as for a new sign-up. A
workspace nobody uses is never brought in and never billed.

| Plan before the move | What it gets |
|---|---|
| None (an owner invite, or never opened) | No plan, with the 7-day free trial there to start, by the one-trial-per-address rule |
| Free trial, still running | Standard with a no-card free trial of the days it had left that **never charges** (it was promised that), rounded up, at most 14. Kept even if the address had another trial, since it was already given (only this workspace's own trial in Autumn counts); the address is recorded so it gets no further one |
| Free trial, over | No plan (paused, "Choose Standard"). No new trial; the address is recorded |
| A paid plan, a trial with no end date on record, a hosted pilot, any trace of a payment provider (a payment id, a billing decision applied), or an account closure under way | Left for a person. It keeps the plan it had and is named in the start-up report |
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

## Customers abroad

23/12/2026: Kanosena is open to anyone, in any country (Calvin's decision), at
the same £29. The plan screen asks which country someone is in before they give
a card (`countries.ts`), and the answer is kept in `country`.

- **Closed for good:** Belarus, Cuba, Iran, North Korea, Russia and Syria
  (sanctions).
- **The EU, Iceland, Liechtenstein and Norway** stay closed at launch (Calvin,
  23/12/2026) and open once someone there asks: the screen says to email
  support@kanosena.com. They open with `OURS_SELL_IN_EEA=true`. Set it only once a data representative in the EU is
  appointed and named in the privacy policy (GDPR, Article 27), and the EU's
  "withdraw from contract" button exists. In a closed country the screen says so
  and there is no button; the server refuses too.
  Before that, also keep each payment's country with the payment itself: closing an
  account clears the country on `OursAutumnCustomer` when the last plan was never paid
  (`paidFrom` is empty), even if an earlier one was (`erasure.repository.ts`). Until then
  the card's country on each payment in Stripe is the record.
- **When a customer outside the UK starts**, an email goes to
  `OURS_BILLING_REVIEW_EMAIL` with their country and the date of the first
  payment. For a trial that is about 7 days' warning.
  - **EU, private customer or no valid EU VAT number:** VAT at their country's
    rate is due from the first payment, out of the £29. Register for the
    non-Union One Stop Shop (one registration for the whole EU; Ireland's is in
    English). It can cover the first sale if the country we register in is told
    by the 10th of the following month. Returns are quarterly and records are
    kept for 10 years.
  - **EU business with a valid VAT number** (check it on the EU's VIES site):
    they account for the VAT themselves.
  - **The EU's outlying parts** with their own code (Åland, Réunion, Martinique
    and so on) are outside its VAT area: look up the local rule.
  - **Norway:** VAT once sales there pass NOK 50,000 in 12 months.
  - **Anywhere else:** look up that country's rule for foreign sellers of online
    services before the first payment.

**Before setting `OURS_VAT_REGISTERED=true`:** anyone can buy now, so the price
shown must include VAT. Change “£29 + VAT” on the plan screen, in
`standardPrice` and on the plan page to the full amount, and settle with the
price list what Stripe charges.

The country is what the customer says. Stripe holds the billing address and the
card's country, which back it up as evidence for tax.

## Account closure

Step 8. Closing an account (`ours/erasure/account.deletion.ts`, with the
Autumn part in `ours/plans/autumn/closure.ts`) works as it does for Stripe,
with Autumn's plan added to each business that would go with the account:

- **A paid plan or an unpaid renewal** (`active` or `past_due` in the local
  copy) refuses closure, in the preview too: "An organisation you own still
  has a subscription". The owner chooses "Cancel plan" in Plan and usage
  first. A plan set to end charges nothing more, so it doesn't stop closure,
  unless its last payment failed: Stripe may still take that one, so closure
  waits until it is paid or the plan has ended.
  This check runs in every mode, since Autumn would keep charging a paid
  plan even with `OURS_BILLING_MODE` switched off. Out of `autumn` mode a
  running free trial refuses too ("We couldn't check billing"): it can't be
  ended from there and would charge.
- **A free trial** is ended by the closure itself. Once the businesses are
  held, and before any of upstream's cancellations, every one with a ready
  Autumn customer is read afresh from Autumn. Then:
  - a plan paid for since the copy was saved refuses;
  - anything unexplained (another plan, an add-on, a scheduled plan with none running) refuses
    with "We couldn't check billing";
  - otherwise each trial is set to end with its trial
    (`cancel_end_of_cycle`, never "cancel now"), then read again to be sure.

  Autumn not answering, or the trial not showing as ending, refuses with "We
  couldn't check billing" and lets the businesses go again. A trial ended
  this way by a closure that then fails at a later step can be kept again
  with "Keep my plan".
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
- **A page opened before closure** can still be finished on Stripe. A free
  trial started that way is set to end without charging. If a plan was paid
  for, the next read of the plan (at Autumn's next notice, or within a day) adds
  one `closed-account` entry and emails it. The app doesn't end or refund it: see
  "A plan on a deleted account".

Ending trials and the fresh reads run only in `autumn` mode, since the
client refuses otherwise. With the mode switched off, a trial in the local
copy refuses closure, and one the copy hasn't caught up with would be missed
and charge. So don't switch off after launch without checking the trials first.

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

**Sign-up.** First-five admission runs beside `autumn-live-sales` only, never
on the test side, nor on `autumn-live`, where nobody could start the trial. In autumn mode sign-up stays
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
   during the test stages can start a fresh trial.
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

1. Sign up a workspace. Within a minute it is a customer in Autumn's test
   dashboard with no plan, and scheduling is refused. Plan and usage offers the
   7-day free trial with £29 and the date of the first payment. Start it with
   Stripe's `4242 4242 4242 4242`: Stripe's page shows nothing due today. Back
   on Plan and usage the trial is running, Stripe has one subscription in
   trial and no payment, and Autumn's `trials_used` lists the workspace.
2. Schedule a post. Within a few minutes every row of `ours_usage_outbox`
   for it is sent, and Autumn shows one scheduled post.
3. Connect channels up to five. The sixth is refused with the plan message.
4. A second workspace starts its trial, then cancels it: Plan and usage says
   when it ends and that nothing will be charged. A sign-up with an address
   that had a trial is offered a payment, never a trial.
5. Both trial endings: end the first trial early (see the tips below; expect a
   charge and Standard paid), and end the second one's subscription in Stripe,
   **Immediately** with **No refund** (expect access to stop, no charge, and
   an offer to pay £29 with the saved card). Before opening Plan
   and usage, check that both rows of `ours_autumn_customer` already changed:
   that is Autumn's `billing.updated` webhook arriving (its log shows a 200).
6. Checkout on that second workspace (no plan, trial used). First remove its
   saved card on "Card and billing details", or it is charged without a
   payment page. Stripe Checkout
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
10. A dispute: another workspace with no plan, no free trial left and no saved
    card (remove it as in step 6) buys Standard with Stripe's dispute card
    `4000 0000 0000 0259`. Renewal stops at once and the review email arrives.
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
That was with trials that needed no card. Steps 1, 4, 5 and 12 changed on
22/12/2026, when trials began to start with a card, and were run again that day
without a webhook to the local backend (each plan was read on Plan and usage):
a new card, a card that asks for the bank's approval and a saved card each
started one trial with nothing taken; two starts at once gave one trial; cancel
and "Keep my plan" worked; trials ended early took £29; and closing an account
set its trial to end without a charge.
Not proven there:

- A trial with a card turning into a paid plan by itself while the app is
  running and sending its notices. Without the app it worked on 23/12/2026
  (`go-live.md`, "Not proven").
- Autumn's webhook arriving when a trial that started with a card changes
  (step 5's last part). Part B's webhooks go through the same code.
- Pressing "Choose Standard" in the seconds between paying and Autumn hearing
  about it.
- A real Facebook Page post by a new trial. New sign-ups are held from Page
  posting while hosted Standard is recognised, and not in `autumn` mode
  (checked with the sign-up and hold code on a local database, nothing posted).

Tips for running it again:

- To end a trial early, open the customer in Autumn's dashboard, then the
  plan's menu, Update, and switch Free Trial off (bills the saved card now).
  The shortest trial Autumn takes is one day. One with no card (carried
  over from before the move) has nothing in Stripe: cancel it immediately there
  with "No refund" (a total of 0).
- Ending a trial early in Stripe (`trial_end=now` on the subscription) also
  bills the saved card. With a card that asks for the bank's approval, Stripe
  then waits for the customer, because it takes the change as made by someone
  who is there: Plan and usage says the payment didn't go through. Pay that
  invoice with `off_session=true`, as Stripe does when a trial ends by itself,
  and the plan is active.
- Autumn keeps one payment page per customer for that page's full hour. Don't
  expire one by hand in Stripe: "Start" then leads to the dead page until the
  hour is up. Autumn also doesn't see a card added straight in Stripe until a
  payment page finishes or lapses.
- Ending a trial early on a card that declines leaves Autumn on "trialing"
  with an unpaid invoice, so it doesn't show step 7. Instead, on a workspace
  that has paid: put the declining card on its Stripe subscription, set the
  subscription's `trial_end` a minute ahead, then finalise and pay the draft
  renewal invoice. Paying it with a good card brings the plan back.

**Part B, on the live site's test side: not used.** Since 23/12/2026 the live
site goes straight to live billing with nothing on sale, and `go-live.md` (B to D)
says where each of these checks went. Kept for a later move that needs it. It
would check what a local copy can't: the deployed Worker, its secrets, and webhooks reaching
app.kanosena.com.

1. On `autumn-test`: the start-up import line. On 21/12/2026 the live
   database held one running free trial and two of our own test workspaces
   with old test-mode subscriptions (left for a person; they keep their old
   plans). Check the running trial belongs to us before going on: anything
   else is a real customer and stays out of the rehearsal. Plan and usage
   offers no checkout (trial-only).
2. On `autumn-test-sales`, with that workspace of ours only: end its trial in
   Autumn's test dashboard (cancel immediately, "No refund"), then choose
   Standard with Stripe's test card `4242 4242 4242 4242`. Autumn's webhook log shows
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
