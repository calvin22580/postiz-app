# Go-live checklist: live payments through Autumn

Written 21/12/2026, after the local rehearsal, and changed on 22/12/2026 after two
reviews. This is the order to follow on
the day. The reasons and the details are in `autumn-billing.md` ("Switching
on", "The rehearsal"), the gate's rules in `ours/deploy/cloudflare/README.md`
("Autumn stages"), backups in `ours/deploy/cloudflare/rollback.md`.

**Where things stand on 21/12/2026:** nothing is on sale and sign-up is closed.
The live site bills through the old Stripe path in test mode
(`standard-recognise`). No customer has ever paid.

## What must be true before starting

| | Item | State on 21/12/2026 |
|---|---|---|
| 1 | The rehearsal's fixes are merged (checkout currency, dispute email) | Merged 21/12/2026 (PR 207), not deployed |
| 2 | **The free trial starts with a card and charges when it ends**, unless cancelled (Calvin's decision, 22/12/2026; PR 213, which did the opposite, isn't used). The plan screen, the sign-up form and the terms say so | Built, waiting for review and Calvin. **Must be merged before A2 and B0** (which push it to Autumn) and deployed with B3 |
| 2a | **The other public wording is up to date** (below) | Being written. Published in D8, once sign-up is open |
| 2b | The rehearsal's steps 1, 4, 5 and 12 pass with the new trial (`autumn-billing.md`, "The rehearsal", part A) | Passed 22/12/2026, except Autumn's webhook arriving (see "Not proven") |
| 2c | **What the "Before you start" box promises is true** (`autumn-billing.md`, "What people are told before they start"): reminder emails are sent, a first payment can be refunded within 14 days, cards are the only way to pay on Stripe's page, and the terms say the same | All built and off, the terms included (23/12/2026). They promise things to each other, so all of it is deployed before D2 |
| 2d | **The sign-up source label is switched on** (`signup-source.md`, "Switching it on"): the privacy wording with D1, the setting with D2. An account made before that can never be given a label | Built, off. Calvin approved the wording and the assessment on 23/12/2026 |
| 3 | The trials that end by themselves behaved (see "Not proven") | Yes: five that shouldn't charge didn't, and the one that should took £29 (22/12 and 23/12/2026). The app's own notices for it are watched on the evening of 23/12/2026 |
| 4 | Calvin has answered the four questions below | Question 2 answered 22/12/2026, the others open |
| 5 | Live Stripe account "Kanosena" (`acct_1UmcEh4RsRca7lX4`) can take payments and pay out; statements say KANOSENA; the billing page cancels at period end with no plan switching | Checked 21/12/2026: ready |
| 6 | No paid AI key is stored on the Worker (the gate refuses open sign-up with one) | Checked 21/12/2026: none |

**The wording in item 2a.** The homepage says the trial has 3 channels and 15
posts, that access is by invitation and that checkout isn't open; the trade
guides, About and the sample week say access is by invitation too. All true
until launch, none after: under Autumn a trial has Standard's own limits (5
channels). The terms and the account closure help sent people to "Card, invoices
and cancelling"; item 2 names the real button, "Cancel plan". The site also says
"no card needed" and that nobody is charged automatically: both must go.

**Four questions for Calvin**

1. **How many free trials may be open?** Six places in all, for good, and two are
   used. Our own supervised sign-up (D7) takes another, so **three new customers
   can sign up** and the next is turned away. The number is now a setting (PR
   210): more than six needs `OURS_PUBLIC_TRIAL_CAP` and
   `TRIAL_PLACES_CONFIRMED=<the same number>` on the deploy command.
   Recommended: keep six for the first week, then raise it once D7, a live trial
   ending by itself and one real payment have been seen. Before raising it, give
   trials a sensible ceiling on posts: today a trial has Standard's, 1,000,000.
   Sign-up also needs a ceiling on code emails (`OURS_TRIAL_CODE_CAP`, a
   lifetime total; 1 used so far).
2. **May new trials post to Facebook Pages from day one?** Answered on
   22/12/2026: **yes, after one supervised test**, which is D4. Under Autumn new
   trials are not held from Page posting, and no switch holds them: billing
   through Autumn lifts the hold by itself. So sign-up stays closed until the
   test has worked. `stripe-rollout.md` ("The first-customer journey") says Page
   posting stays off for every new business: true of the old path only. A
   workspace that already carries the hold keeps it (one does). New sign-ups can
   connect only Facebook, Instagram, Tumblr, Discord, Bluesky, WordPress and
   Listmonk, before and after paying, so none can use X, which costs us per post
   (`trial.channel.service.ts`, checked 23/12/2026).
3. **Which ways to pay?** The live Stripe account has about 18 switched on,
   including Klarna, Clearpay and Bancontact. Only cards were rehearsed.
   Recommended for launch: cards, Apple Pay, Google Pay and Link.
4. **Will Calvin make the first purchase himself** (£29, refunded after)? It is
   the only way to prove the live keys and notices before a customer pays.
   Stripe keeps its fee.

## What only Calvin can do

- Say yes, at the time, to each deploy, each set of secret changes, the live
  plan push, clearing the test copy, any real payment or refund, and any
  public post.
- Sign in to Stripe and Autumn, and press Allow when a browser asks.
- Paste the secret values. `wrangler secret put` asks for each one; nobody
  else should see them.
- Approve items 2 and 2a, and answer questions 1, 3 and 4.

Everything else (pull requests, backups, deploys, checks) an agent does.

## Every deploy

1. The change to `vars` is merged by pull request. Deploy from a clean `main`.
2. A database backup has **finished**. No post is due for 15 minutes.
3. `cd ours/deploy/cloudflare`, then the command for the stage. It must print
   `Release gate passed:` and the stage's name.
4. Wait for the change-over (up to about 10 minutes after the command ends),
   then make the step's check.

Each secret change restarts the app for 2 to 5 minutes. Do them back to back, in
the same window as the deploy that follows, with the backup finished and no post
due until the deploy has changed over.

## A. Live accounts (nothing on the live site changes)

The order of 1 to 3 matters. When the test side was pushed first and connected
afterwards, every charge failed with "No such product".

1. In Autumn's **live** side, Settings, Stripe: connect the live account
   `acct_1UmcEh4RsRca7lX4`. Check the id: Steady Lamp's other live account must
   not sell Kanosena. Check the live side's default currency is GBP **before**
   step 2: the price is sent as a bare 29, in whatever that currency is.
2. In `ours/autumn`: `npx atmn push -p` and read the preview. It must create
   Standard at £29 a month with the 14-day trial and its two features (channels,
   scheduled posts), in GBP only, and delete nothing. Then apply it, and check
   that Standard's trial needs a card and says "Bill customer" on its end, and that
   the live side blocks plans with an unpaid renewal
   (`blockOverdueEntitlements`).
3. Back in Settings, Stripe: Standard must not show a missing product. In
   Stripe, Autumn's product has one price, £29.00 a month.
4. In Autumn's live side, Developer, Webhooks: add
   `https://app.kanosena.com/api/ours/autumn/webhook` with `billing.updated`,
   `balances.limit_reached` and `balances.limit_restored`. Until step C the
   site refuses these, which is harmless.
5. In live Stripe: switch the ways to pay to the ones chosen. Make a new
   restricted key with **read** access to Charges, Customers, Disputes and
   Invoices (the key made on 20/12/2026 was for the old path and can do more
   than is needed). Roll the signing secret of the existing webhook
   (`…/api/ours/stripe/webhook`), because its first one was seen by an agent.
   Its extra events are ignored under Autumn and are needed to go back, so
   leave them.
6. In live Stripe, Settings, Billing, "Subscriptions and emails": leave **off** the
   email that reminds customers 7 days before a free trial ends. Our own reminder
   does it (`autumn-billing.md`, "Reminders"), and both would be two emails.
   Turn on the emails about failed payments, payments that need the bank's
   approval and cards about to expire, and under "Customer emails" the one
   about successful payments: our app emails nobody about those. Note whether
   finalised invoices are sent as well: a trial starts with a £0 invoice, and a
   new customer shouldn't get a second email about it. One yes from Calvin covers
   all of this step.
7. Leave the product and price made in live Stripe on 20/12/2026. Nothing sells
   them under Autumn. Archive them with the old path (step 9 of the move).

## B. The live site on the test side (no real money)

0. Push the pricing to Autumn's test side, so its Standard trial needs a card
   too. In `ours/autumn`: `pnpm run preview` first, which must delete nothing,
   then `pnpm run push`, which applies without asking.
1. Check Stripe's test mode lists no Standard subscription from the old path.
   Note which Stripe test account the site uses today: going back needs that
   account's key and webhook secret again, and Stripe shows a key only once.
2. Back to back: delete `OURS_STANDARD_LOCK_TEST`; store `AUTUMN_SECRET_KEY`
   (`am_sk_test_`), `OURS_AUTUMN_WEBHOOK_SECRET` (a new Autumn sandbox webhook
   to the live site), `OURS_STRIPE_SECRET_KEY` and `OURS_STRIPE_WEBHOOK_SECRET`
   (from the "Kanosena testing" account, the one Autumn's test side uses) and
   `OURS_AUTUMN_LOCK_TEST`. Give the test key the same read-only permissions as
   the live one in A5, to prove they are enough. The Stripe test webhook needs
   `charge.refunded` and `charge.dispute.created`, `.funds_withdrawn` and
   `.closed`.
3. **Deploy `autumn-test`**: `OURS_BILLING_MODE=autumn`, and
   `OURS_SCHEDULER_STANDARD_MODE` removed. `pnpm run deploy`. Check the start-up
   line "Autumn import still to come": it counts trials and names the
   workspaces left for a person (two of ours are expected). Check in the
   database that the counted trials are ours too. Plan and usage offers no
   payment. **The review account** (Meta's reviewers are using it): it still has
   its plan and its channels, and can schedule a post.
4. **Deploy `autumn-test-sales`**: also `OURS_TRIAL_ONLY=false`.
   `AUTUMN_TEST_SALES_CONFIRMED=true pnpm run deploy`. With our own workspace
   only, end its trial in Autumn's test side (cancel immediately, "No refund"),
   then these in turn. Before the last two, remove the saved card on "Card and
   billing details", or they charge it without a payment page.
   - **pay and refund:** choose Standard and pay with `4242 4242 4242 4242`.
     Autumn's notice is answered 200. Refund it in full: Stripe's notice is
     answered 200, the review email arrives as a `refund`, and the plan is set
     to end. End the subscription in Stripe (Immediately, No refund) and see
     Standard gone in Autumn;
   - **a saved card:** choose Standard again with that card still saved. The
     button names the card, and it is charged with no payment page. End it the
     same way;
   - **two tabs, with a bank check:** open "Choose Standard" in two tabs. Pay in
     one with a card that asks for approval (`4000 0025 0000 3155`), then at once
     press it in the other. Expect one subscription in Stripe. End it the same
     way;
   - **a dispute:** pay with `4000 0000 0000 0259`: it proves the key can read
     disputes. End that subscription the same way.

   A cancelled trial reaching its end is tried on the test side separately (see
   "Not proven").
5. **Deploy `autumn-test` again** to close test sales. Switch off the two test
   webhooks to the live site before step C, or they will be refused there.

## C. Switch to live, still selling nothing

1. Back to back: store the **live** `AUTUMN_SECRET_KEY` (`am_sk_live_`),
   `OURS_AUTUMN_WEBHOOK_SECRET`, `OURS_STRIPE_SECRET_KEY` and
   `OURS_STRIPE_WEBHOOK_SECRET`; delete `OURS_AUTUMN_LOCK_TEST`; store
   `OURS_AUTUMN_LOCK_LIVE`. Billing is off until step 3, by design.
2. Wait for the restart, then clear the test copy (`ours_autumn_customer`,
   `ours_usage_outbox`, and the rehearsal's rows in `ours_billing_review`).
   This deletes data: Calvin's word, and a finished backup, first.
3. **Deploy `autumn-live`**: `OURS_AUTUMN_ALLOW_LIVE=true`,
   `OURS_STRIPE_ALLOW_LIVE=true`, `OURS_TRIAL_ONLY=true`. `pnpm run deploy`.
   Check our own workspace appears in Autumn's live side on its free trial,
   that the trial says "Revert" on its end (it was promised no charge), and that no payment is offered and no "test mode" notice shows. Check the
   review account again, as in B3.

## D. Open sales to ourselves, then to everyone

1. Publish the terms first: `"paidPlans": true` and today's date in
   `legal.defaults.json`, as in `stripe-rollout.md` ("Live on", step 4). That
   also swaps the "no card, no automatic charge" trial wording for the new one. Not item 2a's
   wording yet: sign-up is still closed. Run `node ours/site/build-pages.mjs` and commit what it
   changes. Deploy kanosena.com and see the paid-plan section at
   kanosena.com/terms/.
2. **Deploy `autumn-live-sales`** with sign-up still closed:
   `OURS_TRIAL_ONLY=false`, `AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`.
   Only existing workspaces, all ours, can buy. Check `/terms.html` in the app
   shows the paid-plan section too.
3. Calvin buys Standard with his own card, on a workspace whose trial is over
   (ours ends on 28/12/2026; to go sooner, end it in Autumn's live side first:
   cancel immediately, "No refund"). During a trial the screen offers no
   payment. Stripe's page must show £29.00, the
   chosen ways to pay and no other currency. Check: the plan is active, one
   live subscription, Autumn's notice answered 200, the statement name.
4. **The supervised Facebook Page test, before the refund and before sign-up
   opens.** One post to Kanosena's own Page from the workspace of step 3, while
   its plan is running. On 22/12/2026 it had the Page connected and no hold, so
   its post goes out the way a new trial's will. Don't use the review account,
   which has the Page too: Autumn doesn't bill it, and Meta's reviewers use it.
   Calvin sees the exact words and picture, and says go at the time. Schedule it
   a few minutes ahead in Calendar, not "Post now", because that is what
   customers do. It has worked when the post is on the Page once, with the right
   words and picture, and Calendar shows it as published with a link that opens
   it. If not, carry on with step 5 but **not step 6**: find the cause, and
   either fix it and test again (a running plan and a new go from Calvin), or
   merge and deploy a code change that holds Page posting for new trials.
5. Refund it in full in Stripe. Check: Stripe's notice answered 200, the review
   email, and the plan set to end. Then end that subscription in Stripe
   (Immediately, No refund), see Standard gone in Autumn, and close the review
   entry.
6. **Open sign-up**, only once step 4 has worked or that hold is live: `OURS_PUBLIC_TRIALS=true`,
   `OURS_PUBLIC_TRIAL_CAP=6` (six is the lowest the app and the gate accept; only
   a higher number is named again on the command, question 1),
   `OURS_TRIAL_CODE_CAP`, then
   `FIRST_FIVE_CONFIRMED=true AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`.
   It must print `first-five+autumn-live-sales`.
   For the guided first week, the same pull request also publishes its privacy
   wording (`"firstWeek": true`, approved by Calvin 22/12/2026) and sets its
   first settings: `guided-first-week.md`, "Switching on". **Leave
   `OURS_FIRST_WEEK_WELCOME` unset**: the billing email about what they agreed to
   goes out at the same moment and has to. Deploy kanosena.com
   just before, so both sites say it. Its reminders can follow later.
7. One supervised sign-up (it uses a place for good). Use an email address that
   has never had a trial, not a `+tag` or dotted version of one that has: those
   count as the same address and get no trial. Start the trial with a real card:
   Stripe's page must show nothing due today and £29.00 a month from the date the
   screen showed, and Stripe must show a subscription in trial and no payment. A
   channel connects, a post goes out (a public post needs Calvin's word). If
   anything is wrong, close sign-up again. If all is well, do D8 straight away:
   until then the public site still says access is by invitation, with no card.
8. Publish item 2a's wording, without waiting for D9: bring its branch up to date
   with `main` (which now has D1's terms), change `LIVE` in
   `ours/site/build-pages.mjs` to `'open'` (until then the site says accounts are
   by invitation and leaves out the price), run `node ours/site/build-pages.mjs`,
   commit what changes, merge it, deploy kanosena.com from `main` and read the
   homepage.
9. Keep D7's trial for at least 8 days: it is the first live proof that our
   reminder arrives, 7 to 8 days before the first payment. If it doesn't come, email
   everyone on a trial by hand before theirs charges (few, while places are
   capped), and don't raise the number of places until it is fixed. After that
   Calvin cancels it, or keeps it to see the first automatic £29.

Watch daily for the first week:

- the billing review emails, and failed notices in Autumn and Stripe;
- "Autumn notices: one email could not be queued" in the logs. It names the
  organisation and the email, and nothing sends it again. If it is the one that
  says a plan or a free trial has started, that owner hasn't had the terms in
  writing: write them out from `autumn/agreement.ts` with that plan's own dates,
  and send them from support@kanosena.com the same day, with Calvin's word;
- "the payment reminder for … went out later than promised" or "… never went out"
  in the logs. Both name the organisation. The owner had less notice than we promise,
  or none: tell Calvin the same day. If none went, email the owner what was paid,
  when the next payment is and how to cancel, and ask Calvin about giving the
  money back;
- "the payment reminder for … could not be sent yet" in the logs: it is tried again
  about every half hour. If it is there more than twice for one organisation, email
  the reminder by hand before the payment. If a payment was refused first and taken
  later, this line is the only sign that no reminder went;
- "Email to … failed after 3 attempts" in the logs: the email service refused it, and
  nothing sends it again. Treat it like the one above that couldn't be queued;
- "Autumn usage: … need a person" and "Autumn customers:" warnings in the logs;
- **no customer in Stripe has two subscriptions.** That is a double payment: end
  one and refund it, with Calvin's word. The app shows such a customer "We
  couldn’t reach billing" and offers no changes until it is put right.

## Going back

**During A:** nothing on the site changed. Stop.

**The way back to the old path**, used by B, C and D below:

1. **Close sales and sign-up, if either is open.** Deploy `autumn-test` (in B) or
   `autumn-live` (in D: `OURS_TRIAL_ONLY=true`, `OURS_PUBLIC_TRIALS=false`, cap
   `0`, no code cap) and wait for the change-over. Changing the secrets first
   would leave checkout open meanwhile. In C sales were never open: skip this,
   because deploying `autumn-live` there would switch live billing on.
2. **Let every open payment page run out.** One opened before sales closed can
   still be paid for about 24 hours. Expire the open checkout sessions in
   Stripe, or wait 24 hours. Then check in Autumn and in Stripe that nobody but
   us has paid, saved a card or signed up. If anyone has paid or saved a card,
   stop and use the last part. If someone only signed up, decide with Calvin:
   on the old path they would start an ordinary trial again and not be offered
   Standard.
3. End any subscription of ours in Stripe (Immediately, No refund) and see
   Standard gone in Autumn.
4. Merge the old `vars` by pull request. The same pull request undoes what was
   published: `"paidPlans": false` if D1 was done, and the old site wording if
   D8 was, with the output of `node ours/site/build-pages.mjs`.
5. In one window, back to back: delete `AUTUMN_SECRET_KEY`,
   `OURS_AUTUMN_WEBHOOK_SECRET` and the Autumn lock (`OURS_AUTUMN_LOCK_TEST` in
   B, `OURS_AUTUMN_LOCK_LIVE` in C and D); store the Stripe **test** key and
   webhook secret the site used before B, and `OURS_STANDARD_LOCK_TEST`. Then
   `pnpm run deploy`. It prints `standard-recognise`. If the terms or
   the wording were published, deploy kanosena.com too.
6. After the change-over, clear `ours_autumn_customer`, `ours_usage_outbox` and
   our own rows in `ours_billing_review` (deletes data: Calvin's word, and a
   finished backup). Earlier, the running app would only fill them again. Left
   there, a paid plan stops that workspace from ever closing its account.
   Switch off Autumn's and Stripe's test webhooks to the live site if B made
   them. The import never changed the old plans.

**During B:** all six steps. **During C:** steps 2 to 6. **During D, before any
customer pays or saves a card:** all six steps.

**After the first customer pays or saves a card there is no way back to the old
path:** it would lose sight of the people Autumn bills. Do step 1 above to close
sales and sign-up, and fix forward. Existing customers keep their plans, and
their renewals carry on.

Never use `wrangler rollback`, `wrangler versions deploy` or the Cloudflare
dashboard: they skip the gate. To put back older **code** while on Autumn, close
sales and sign-up as in step 1 first, then follow `rollback.md`, keeping today's `vars`, gate
files and schema. Never go back past the commit deployed in B3: older code lacks
parts of Autumn billing.

## Not proven

The local rehearsal passed all 14 steps, on test sides only. These did not get
proved:

- **What the owner is told when a trial turns into a paid plan by itself.** The
  charge itself is proved: on 23/12/2026 a one-day trial with a working card
  ended at 08:00 London and by 08:13 Autumn listed Standard as active and one
  £29 test payment, taken at 08:01, with the next due on 23/01/2027. That
  customer was made in Autumn's dashboard, so the app wasn't involved. A
  workspace of the local app does the same on the evening of 23/12/2026.
  The trials that shouldn't charge are proved too: five ended by themselves on
  22/12 and 23/12/2026, and Autumn then listed no plan and no invoice for any of
  them. They were one that never charges (as trials from before the move will)
  with a working card saved, one that had been cancelled, one that charges but
  had no card, one with a card that declines, and one whose owner had closed
  their account. For the no-card and declining-card ones the app was running,
  and the owner got one note and one email.
  All of this was read in Autumn, not in Stripe itself.
- **Autumn's webhook when a trial that started with a card changes** (step 5's
  last part). The second rehearsal ran without one and read each plan on Plan
  and usage. The same webhook was seen working on 21/12/2026 with trials that
  needed no card, and Part B checks it reaches the live site.
- **Our reminder email before a trial's first payment**, on the live site: D7 is
  its first proof there. Stripe's own stays off (A6).
- **Two plans on one customer.** On 22/12/2026, with Stripe's test cards, paying
  from two tabs never took two payments or started two trials: both tabs got the
  same Stripe page, and pressing "Choose Standard" over and over while a payment
  went through was refused once it landed. That relies on Autumn sharing the page,
  which it doesn't promise. **Before the number of places is raised**, add a daily
  check that emails us when a customer has two Standard subscriptions. Today such
  a workspace's plan just can't be read ("one plan could not be checked" in the
  log), and the second payment would have to be refunded.
- **Bringing a workspace from before the move into Autumn** with the trial days it
  had left. Tested with a stand-in for Autumn only: B3 is the first real one.
- **A renewal on a card that asks for the bank's approval** (3D Secure), usual
  in the UK. On 22/12/2026 a free trial started with one, and its £29 test
  charge went through when collected as Stripe does with the customer away. B4
  tries the same card for a first payment.
- **The dispute email fix.** It has an automated test but wasn't tried against
  Stripe.
- **Anything on the live site**: its secrets, and notices reaching it. Part B.
- **Real money**: the live keys and notices, until D3 and D5. Those prove a
  card payment and a refund only, not Apple Pay, Google Pay, Link or a live
  dispute.
- **The daily check putting right a notice that never arrived.** It has
  automated tests only.
- **A real renewal** a month later. A renewal was only brought forward in
  Stripe's test mode.
- **A Facebook Page post under Autumn.** The hold's code was checked on a local
  database; nothing was posted. D4 proves one from a workspace of ours, not from
  a new sign-up.
- **The gate on the Worker itself.** Every stage above was run through the gate
  on a copy of the settings on 21/12/2026 and accepted, with the secret names
  made up.
