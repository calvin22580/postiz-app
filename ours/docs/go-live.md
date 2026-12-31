# Go-live checklist: live payments through Autumn

Written 21/12/2026, after the local rehearsal, and changed on 22/12/2026 after two
reviews. **Changed again on 23/12/2026: the live site no longer goes through
billing's test side first.** Those three deploys proved test keys that were then
thrown away; what they checked is now in B (on a local copy), C and D, before
anyone but us can pay. This is the order to follow on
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
| 2 | **The free trial starts with a card and charges when it ends**, unless cancelled (Calvin's decision, 22/12/2026; PR 213, which did the opposite, isn't used). The plan screen, the sign-up form and the terms say so | Built, waiting for review and Calvin. The price list was pushed to Autumn's live side on 23/12/2026 (A2). The code must be merged and deployed in step 0 |
| 2a | **The other public wording is up to date** (below) | Being written. Published in D8, once sign-up is open |
| 2b | The rehearsal's steps 1, 4, 5 and 12 pass with the new trial (`autumn-billing.md`, "The rehearsal", part A) | Passed 22/12/2026, except Autumn's webhook arriving (see "Not proven") |
| 2c | **What the "Before you start" box promises is true** (`autumn-billing.md`, "What people are told before they start"): reminder emails are sent, a first payment can be refunded within 14 days, the only ways to pay on Stripe's page are a card or a wallet that pays with one (Apple Pay, Google Pay, Link), and the terms say the same | All built and off, the terms included (23/12/2026). They promise things to each other, so all of it goes out in step 0, before D2 |
| 2d | **The sign-up source label is switched on** (`signup-source.md`, "Switching it on"): its privacy wording and its setting go on together in D6, the day sign-up opens. An account made before that can never be given a label | Built, off. Calvin approved the wording and the assessment on 23/12/2026 |
| 3 | The trials that end by themselves behaved (see "Not proven") | Yes: five that shouldn't charge didn't, and the one that should took £29 (22/12 and 23/12/2026). The app's own notices for it were right too, on the evening of 23/12/2026 |
| 4 | Calvin has answered the four questions below | Question 2 answered 22/12/2026 and question 3 on 23/12/2026; 1 has the coordinating agent's answer unless Calvin says otherwise; 4 needs Calvin's yes at the time |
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

1. **How many free trials may be open?** 25, unless Calvin says otherwise
   (chosen by the coordinating agent, 23/12/2026). It counts every trial ever
   started, and two are used; our own supervised sign-up (D7) takes another, so 22
   new customers can sign up. Few enough to email by hand if our payment
   reminder fails. More than six needs `OURS_PUBLIC_TRIAL_CAP=25` in `vars` and
   `TRIAL_PLACES_CONFIRMED=25` on the deploy command. Before going above 25, see
   D7, a live trial ending by itself and one real payment, and give trials a
   sensible ceiling on posts: today a trial has Standard's, 1,000,000. A trial
   ending by itself is proved on the test side only (item 3). Sign-up also needs
   a ceiling on code emails (`OURS_TRIAL_CODE_CAP`, a lifetime total; 1 used so
   far).
2. **May new trials post to Facebook Pages from day one?** Answered on
   22/12/2026: **yes, after one supervised test**, which is D4. Under Autumn new
   trials are not held from Page posting, and no switch holds them: billing
   through Autumn lifts the hold by itself. So sign-up stays closed until the
   test has worked. `stripe-rollout.md` ("The first-customer journey") says Page
   posting stays off for every new business: true of the old path only. A
   workspace that already carries the hold keeps it (one does). New sign-ups can
   connect only Facebook, Instagram, X, Tumblr, Discord, Bluesky, WordPress and
   Listmonk, before and after paying (`trial.channel.service.ts`). X costs us per
   post, so each workspace has 100 a month, without links
   (`platform-review/x.md`, "What a workspace gets").
3. **Which ways to pay?** Answered on 23/12/2026: cards, Apple Pay, Google Pay
   and Link, set in A5. All four have been tried on the test side.
4. **Will Calvin make the first purchase himself** (£29, refunded after)? It is
   the only way to prove the live keys and notices before a customer pays.
   Stripe keeps its fee.

## What only Calvin can do

- Say yes, at the time, to each deploy, each set of secret changes, the live
  plan push, any real payment or refund, and any
  public post.
- Sign in to Stripe and Autumn, and press Allow when a browser asks.
- Paste the secret values. `wrangler secret put` asks for each one; nobody
  else should see them.
- Approve items 2 and 2a, and answer questions 1 and 4.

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

## 0. The code, at today's stage

One release from `main` with every billing pull request merged, still
`standard-recognise` in Stripe's test mode, so billing changes for nobody and a
fault in the code can't be mixed up with a fault in the billing. Try the exact
commit on a copy first: the start-up adds seven columns and one index to
`ours_autumn_customer`, and must give no data-loss warning. Watch the logs for a
few hours before C, and take a new backup before each.

## A. Live accounts (nothing on the live site changes)

Can be done alongside step 0. **1 to 6 were done with Calvin on 23/12/2026**,
except the check on finalised invoices in 6, which is still open. Calvin has four live
values in a password manager, and C2 needs all four: Autumn's live key
(`am_sk_live_…`), the signing secret of Autumn's webhook (4), Stripe's read-only
key and the new signing secret of Stripe's webhook (5). Nobody else has seen them.

The order of 1 to 3 matters. When the test side was pushed first and connected
afterwards, every charge failed with "No such product".

1. In Autumn's **live** side, Settings, Stripe: connect the live account
   `acct_1UmcEh4RsRca7lX4`. Check the id: Steady Lamp's other live account must
   not sell Kanosena. Check the live side's default currency is GBP **before**
   step 2: the price is sent as a bare 29, in whatever that currency is.
2. In `ours/autumn`: `npx atmn push -p` and read the preview (it writes the price as
   "$29"; the currency is Autumn's default, checked in step 1). It must create
   Standard at £29 a month with the free trial (7 days since 25/12/2026, 14 before) and its two features (channels,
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
5. In live Stripe, Settings, Payments, Payment methods: switch the ways to pay to
   the ones chosen **in the configuration of type "Autumn account"**, which is the
   one Autumn's payment pages use, not "Your account". Set on 23/12/2026 to cards,
   Apple Pay, Google Pay and Link, which Stripe now lists as "Onelink". Make a new
   restricted key with **read** access to Charges, Customers, Disputes,
   Invoices and Subscriptions (the key made on 20/12/2026 was for the old path and can do more
   than is needed). Roll the signing secret of the existing webhook
   (`…/api/ours/stripe/webhook`), because its first one was seen by an agent.
   Its extra events are ignored under Autumn and are needed to go back, so
   leave them.
6. In live Stripe, Settings, Billing, "Subscriptions and emails": leave **off** the
   email that reminds customers 7 days before a free trial ends. Our own reminder
   does it (`autumn-billing.md`, "Reminders"), and both would be two emails.
   Turn on the emails about failed payments, payments that need the bank's
   approval (with its reminders after 3, 5 and 7 days) and cards about to expire, and under "Customer emails" the one
   about successful payments: our app emails nobody about those, except once when a
   payment fails, without a link to change the card. Note whether
   finalised invoices are sent as well: a trial starts with a £0 invoice, and a
   new customer shouldn't get a second email about it. "Payment method updates"
   links to Stripe's own page (Stripe says that can't be reversed): before, the
   emails about cards linked to kanosena.com, where nobody can change a card. The
   one-time "trial over" wording on bank statements is on, because the card
   networks ask for it. One yes from Calvin covers all of this step.
7. Leave the product and price made in live Stripe on 20/12/2026. Nothing sells
   them under Autumn. Archive them with the old path (step 9 of the move).

## B. Checks before the switch (test side only, nothing on the live site changes)

On a local copy joined to Autumn's test side and the "Kanosena testing" Stripe
account, as in the rehearsal. Push the pricing there first: in `ours/autumn`,
`pnpm run preview`, which must delete nothing, then `pnpm run push`, which applies
without asking.

1. **The read-only key is enough.** Make a restricted test key with the same
   read permissions as the live one in A5, and use it for the checks below.
2. **A saved card.** With a card saved and no plan, choose Standard. The button
   names the card, and it is charged with no payment page.
3. **A dispute.** Pay with `4000 0000 0000 0259`. The review email arrives with the
   right reason: it proves the key can read disputes.
4. **A full refund**, and buying again afterwards with the saved card. It proves the key can read subscriptions. Refund in full
   the payment of a plan that is still running: it is then set not to renew. End
   another plan by hand first and refund it after: a `refund` entry and no
   `renewal-not-stopped` one.
5. **A first payment that needs the bank's approval** (`4000 0025 0000 3155`), and
   one each with **Link, Apple Pay and Google Pay**. Apple Pay and Google Pay need
   a real wallet, so Calvin does those two; test mode takes no money. For Link,
   check what Plan and usage calls the saved payment method. Switch off in A5
   any that can't be tried.

   Tried on 23/12/2026 (see "Proved on the test side since the rehearsal"): 1, 3, 4
   and 5.
6. Stripe's test mode lists no Standard subscription from the old path. Before C the live
   site used the "Kanosena testing" account (`acct_1UdC4S6ZU9zbVTzz`, checked
   23/12/2026: its one webhook goes to `app.kanosena.com/api/ours/stripe/webhook`).
   So test payments made since then still send notices to the live site, which
   answers 400 and logs "Stripe webhook signature rejected". They are harmless.
   Nothing needs saving to go back: Stripe can show that webhook's secret again, and
   a new key can be made. **Leave that webhook switched on, and don't delete it, until
   the switch is settled.** After C the live site refuses its notices, and Stripe may
   switch off a webhook that keeps failing, so check it is still on before going back.

## C. Switch to live, still selling nothing

1. Count `ours_autumn_customer` and `ours_usage_outbox`: both must be empty (they
   were on 23/12/2026), so there is no test copy to clear. If either has a row,
   stop and find out why.
2. With the new image already uploaded, back to back: delete
   `OURS_STANDARD_LOCK_TEST`; store the **live** `AUTUMN_SECRET_KEY`
   (`am_sk_live_`), `OURS_AUTUMN_WEBHOOK_SECRET`, `OURS_STRIPE_SECRET_KEY`,
   `OURS_STRIPE_WEBHOOK_SECRET` and `OURS_AUTUMN_LOCK_LIVE`. The release
   script `swap-secrets.mjs live` (in the project's files, `launch-release/`, not in this
   repository) does all of it in one change and one restart;
   Calvin pastes the values, hidden, and nothing is saved to a file. The two
   webhook secrets look alike and it can't tell them apart: a swap shows as
   refused notices in Autumn and Stripe. Billing is off until step 3 has
   changed over, by design.
3. **Deploy `autumn-live`**: `OURS_BILLING_MODE=autumn`,
   `OURS_SCHEDULER_STANDARD_MODE` removed, `OURS_AUTUMN_ALLOW_LIVE=true`,
   `OURS_STRIPE_ALLOW_LIVE=true`, `OURS_TRIAL_ONLY=true`. `pnpm run deploy`.
   Then check:
   - the start-up line "Autumn import still to come": it counts trials and names
     the workspaces left for a person (two of ours are expected). The counted
     trials are ours too;
   - our own workspace appears in Autumn's live side on its free trial with the
     same end date, and the trial says "Revert" on its end (it was promised no
     charge);
   - Plan and usage offers no payment and shows no "test mode" notice;
   - **the review account** (Meta's reviewers are using it) still has its plan and
     its channels, and can schedule a post. A workspace set up like it kept both
     on a local copy on 23/12/2026;
   - if Autumn's webhook page can send an example `billing.updated`, the site
     answers it 200.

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
3. Calvin buys Standard with their own card, on Kanosena's own workspace, once
   its trial is over (it ends on 28/12/2026; to go sooner, end it in Autumn's live side first:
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
5. **The full refund, the way a customer asks for one.** In this order:
   1. Calvin presses "Cancel for a full refund" on Plan and usage. Check: the
      page says the plan has ended and gives the date the money is due by, the
      owner gets one email saying the same, and support gets the review email
      (`refund-asked`).
   2. Refund it in full in Stripe. Check: Stripe's notice answered 200 and the
      second review email (`refund`).
   3. End that subscription in Stripe (Immediately, No refund), see Standard gone
      in Autumn, and close both review entries.
   4. **Only then does Calvin buy Standard again** for the same workspace, which
      we keep: Plan and usage offers it with no trial, names the saved card and
      charges £29.00 at once. Check one live subscription, renewing, and "Cancel
      for a full refund" offered on it.
6. **Open sign-up**, only once step 4 has worked or that hold is live: `OURS_PUBLIC_TRIALS=true`,
   `OURS_PUBLIC_TRIAL_CAP=25` (question 1; six is the lowest the app and the gate
   accept), `OURS_TRIAL_CODE_CAP`, then
   `TRIAL_PLACES_CONFIRMED=25 FIRST_FIVE_CONFIRMED=true AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`.
   It must print `first-five+autumn-live-sales`.
   For the guided first week, the same pull request also publishes its privacy
   wording (`"firstWeek": true`, approved by Calvin 22/12/2026) and sets its
   first settings: `guided-first-week.md`, "Switching on". **Leave
   `OURS_FIRST_WEEK_WELCOME` unset**: the billing email about what they agreed to
   goes out at the same moment and has to. The same again for where sign-ups come
   from: `"signupSource": true` with `OURS_SIGNUP_SOURCE=true` (`signup-source.md`,
   "Switching it on"). Calvin approved its privacy lines (sections 2, 8 and 11)
   and accepted its legitimate interests assessment on 23/12/2026. `lastUpdated`
   is the day it goes out. Deploy kanosena.com
   just before, so both sites say it. Its reminders can follow later.
7. One supervised test sign-up (it uses a place for good), cancelled once its
   payment reminder has arrived. A workspace made by signing up can't connect
   TikTok or Threads. When
   connecting Facebook or Instagram, leave every tick already in Facebook's window
   as it is, or Meta's review account loses its access. Use an email address that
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
   Calvin cancels it, or keeps it: the first automatic £29 is then seen too. (That was
   a 14-day trial. A 7-day one, from after 25/12/2026, is reminded 3 days before.)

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
- **no customer in Stripe has two subscriptions** (a `two-plans` email says so
  too). That is a double payment: follow `autumn-billing.md`,
  "Two plans on one customer". The app shows such a customer "We
  couldn’t reach billing" and offers no changes until it is put right.

## Going back

**Step 0:** the older code with today's schema file, `vars` and gate files
(`rollback.md`).

**During A and B:** nothing on the site changed. Stop.

**The way back to the old path**, used by C and D below:

1. **Close sales and sign-up, if either is open.** Deploy `autumn-live` (in D: `OURS_TRIAL_ONLY=true`, `OURS_PUBLIC_TRIALS=false`, cap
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
   `OURS_AUTUMN_WEBHOOK_SECRET` and `OURS_AUTUMN_LOCK_LIVE`; store a new **full**
   test key from "Kanosena testing" (`sk_test_…`; the old path makes payments, so a
   read-only or restricted key isn't enough), the secret of that account's webhook
   (B6), and `OURS_STANDARD_LOCK_TEST` (`swap-secrets.mjs back` does all of it). Then
   `pnpm run deploy`. It prints `standard-recognise`. If the terms or
   the wording were published, deploy kanosena.com too.
6. After the change-over, clear `ours_autumn_customer`, `ours_usage_outbox` and
   our own rows in `ours_billing_review` (deletes data: Calvin's word, and a
   finished backup). Earlier, the running app would only fill them again. Left
   there, a paid plan stops that workspace from ever closing its account. The import never changed the old plans.

**During C:** steps 2 to 6. **During D, before any
customer pays or saves a card:** all six steps.

**After the first customer pays or saves a card there is no way back to the old
path:** it would lose sight of the people Autumn bills. Do step 1 above to close
sales and sign-up, and fix forward. Existing customers keep their plans, and
their renewals carry on.

Never use `wrangler rollback`, `wrangler versions deploy` or the Cloudflare
dashboard: they skip the gate. To put back older **code** while on Autumn, close
sales and sign-up as in step 1 first, then follow `rollback.md`, keeping today's `vars`, gate
files and schema. Never go back past the commit deployed in step 0: older code lacks
parts of Autumn billing.

## Proved on the test side since the rehearsal

- **Cancelling a plan whose last payment failed** (23/12/2026): Autumn and Stripe
  kept it to its end date, as our screen and email say. This needs Autumn's setting
  `void_on_subscription_deletion` off, which `ours/autumn/catalogue.ts` states.
- **Every way to pay** (23/12/2026): Apple Pay and Link each started a free trial,
  and Google Pay took a first £29 payment.
- **The read-only Stripe key is enough** (23/12/2026): with a test key that has only
  the five read permissions of the live one, a refund of a plan already ended made
  one review entry and left the newer plan alone, and a dispute set the plan to end
  and emailed the owner. The notices were signed on the Mac around real test
  objects, so Stripe's own delivery is still to be seen in D5.
- **The bank's approval, for a free trial and for a first £29 payment** (23/12/2026,
  `4000 0025 0000 3155`): refused, Stripe's page says so and nothing starts;
  approved, the trial or the paid plan starts, with the email and the 14-day refund.
- **Our reminder email** (23/12/2026): sent by the app to the test inbox, once.
- **Buying again after a full refund** (23/12/2026): once the payment was refunded
  and the plan ended in Stripe, the owner was offered £29 today with no second
  free trial, paid with the saved card, and Standard started at once. Done without
  Stripe's webhook, so the `refund` entry it makes wasn't part of this.

## Not proven

The local rehearsal passed all 14 steps, on test sides only. These did not get
proved:

- **A trial turning into a paid plan by itself, on the live site.** It is proved
  on the test side, twice on 23/12/2026. In the local app a trial with a working
  card ended at 22:09 London. By 22:11 the app showed Standard as active, and
  the owner had one note and one email, the notice of the 14 days for a full
  refund, and nothing saying the trial had ended. The £29 test payment came after
  that: it wasn't in the plan's invoices at 22:16, and was there, paid once, at
  23:27. So a refund can be asked for before the money is taken
  (`autumn-billing.md`, "A full refund in the first 14 days"). The app found the
  change by its own check, without a webhook. The other trial was made in
  Autumn's dashboard, and its £29 was taken a minute after it ended.
  The trials that shouldn't charge are proved too: five ended by themselves on
  22/12 and 23/12/2026, and Autumn then listed no plan and no invoice for any of
  them. They were one that never charges (as trials from before the move will)
  with a working card saved, one that had been cancelled, one that charges but
  had no card, one with a card that declines, and one whose owner had closed
  their account. For the no-card and declining-card ones the app was running,
  and the owner got one note and one email.
  All of this was read in Autumn and the app, not in Stripe itself.
- **Autumn's webhook when a trial that started with a card changes** (step 5's
  last part). The second rehearsal ran without one and read each plan on Plan
  and usage. The same webhook was seen working on 21/12/2026 with trials that
  needed no card. D3 is the first proof that it reaches the live site.
- **Our reminder email before a trial's first payment**, on the live site: D7 is
  its first proof there. Stripe's own stays off (A6).
- **Two plans on one customer.** On 22/12/2026, with Stripe's test cards, paying
  from two tabs never took two payments or started two trials: both tabs got the
  same Stripe page, and pressing "Choose Standard" over and over while a payment
  went through was refused once it landed. That relies on Autumn sharing the page,
  which it doesn't promise. If it ever happens, a billing review email
  (`two-plans`) comes at Autumn's next notice, or within a day. A person then
  ends one (`autumn-billing.md`, "Two plans on one customer").
- **Bringing a workspace from before the move into Autumn** with the trial days it
  had left, on the live site. On 23/12/2026 a workspace with an old trial was
  brought into Autumn's test side: it kept its end date and offered no charge. C3
  is the first real one.
- **A renewal on a card that asks for the bank's approval** (3D Secure), usual
  in the UK. On 22/12/2026 a free trial started with one, and its £29 test
  charge went through when collected as Stripe does with the customer away. B5
  tries the same card for a first payment.
- **Anything on the live site**: its secrets, and notices reaching it. C3, D3 and D5.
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
