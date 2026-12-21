# Go-live checklist: live payments through Autumn

Written 21/12/2026, after the local rehearsal. This is the order to follow on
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
| 2 | **The public wording is corrected** (below). Several pages promise that a trial is never charged automatically. With Autumn that is true only without a card: an owner who adds a card during the trial is charged when it ends, as the plan screen tells them before they add it | **Not done. Must be live before sales open.** Calvin approves the wording |
| 3 | The two trials that end by themselves behaved (see "Not proven") | Read on 22/12/2026 after 22:05 |
| 4 | Calvin has answered the four questions below | Open |
| 5 | Live Stripe account "Kanosena" (`acct_1UmcEh4RsRca7lX4`) can take payments and pay out; statements say KANOSENA; the billing page cancels at period end with no plan switching | Checked 21/12/2026: ready |
| 6 | No paid AI key is stored on the Worker (the gate refuses open sign-up with one) | Checked 21/12/2026: none |

**The wording in item 2:**

- "No automatic charge": the terms (section 8), the sign-up form's agreement
  (`trial.registration.tsx`), the homepage, About, the sample week and all six
  trade guides (`ours/site/build-pages.mjs`, `ours/site/pages/`).
- The terms send people to "Card, invoices and cancelling" to cancel. The new
  button is "Cancel plan".
- The homepage says the trial has 3 channels and 15 posts, that access is by
  invitation and that checkout isn't open. Under Autumn a trial has
  Standard's own limits (5 channels).

**Four questions for Calvin**

1. **How many free trials may be open?** The app and the deploy gate both accept
   six places only, for good, and two are used. Our own supervised sign-up
   (D6) takes another, so **three new customers can sign up** and the next is
   turned away. A change that makes the number a setting is in review. Sign-up also needs a ceiling on code
   emails (`OURS_TRIAL_CODE_CAP`, a lifetime total; 1 used so far).
2. **May new trials post to Facebook Pages from day one?** Today new trials are
   held from Page posting. Under Autumn they are not. That is the expected
   behaviour here, pending Calvin's answer and a supervised post on Kanosena's
   own Page. There is no switch for it: a "no" needs a small code change before
   sign-up opens. `stripe-rollout.md` ("The first-customer journey") says Page
   posting stays off for every new business: true of the old path only.
   Workspaces that already carry the hold keep it (one does).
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
- Approve the wording in item 2, and answer the four questions.

Everything else (pull requests, backups, deploys, checks) an agent does.

## Every deploy

1. The change to `vars` is merged by pull request. Deploy from a clean `main`.
2. A database backup has **finished**. No post is due for 15 minutes.
3. `cd ours/deploy/cloudflare`, then the command for the stage. It must print
   `Release gate passed:` and the stage's name.
4. Wait for the change-over (up to about 10 minutes after the command ends),
   then make the step's check.

Each secret change restarts the app for 2 to 5 minutes, so do them back to back.

## A. Live accounts (nothing on the live site changes)

The order of 1 to 3 matters. When the test side was pushed first and connected
afterwards, every charge failed with "No such product".

1. In Autumn's **live** side, Settings, Stripe: connect the live account
   `acct_1UmcEh4RsRca7lX4`. Check the id: Steady Lamp's other live account must
   not sell Kanosena.
2. In `ours/autumn`: `npx atmn push -p` and read the preview. It must create
   Standard at £29 a month with the 14-day trial and its two features (channels,
   scheduled posts), in GBP only, and delete nothing. Then apply it, and check
   the live side's default currency is GBP and that it blocks plans with an
   unpaid renewal (`blockOverdueEntitlements`).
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
6. Leave the product and price made in live Stripe on 20/12/2026. Nothing sells
   them under Autumn. Archive them with the old path (step 9 of the move).

## B. The live site on the test side (no real money)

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
   payment.
4. **Deploy `autumn-test-sales`**: also `OURS_TRIAL_ONLY=false`.
   `AUTUMN_TEST_SALES_CONFIRMED=true pnpm run deploy`. With our own workspace:
   add a test card, end its trial early in Autumn so it is charged, and see
   Autumn's notice answered 200. Refund it in full: Stripe's notice is answered
   200, the review email arrives as a `refund`, and the plan is set to end. Then end the test subscription in Stripe (Immediately, No
   refund) and see Standard gone in Autumn. If a second workspace of ours is
   free, pay with the dispute card `4000 0000 0000 0259` too: it proves the key
   can read disputes.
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
   and that no payment is offered and no "test mode" notice shows.

## D. Open sales to ourselves, then to everyone

1. Publish the terms first: `"paidPlans": true` and today's date in
   `legal.defaults.json`, with the corrected wording, as in `stripe-rollout.md`
   ("Live on", step 4). Deploy kanosena.com and see the paid-plan section at
   kanosena.com/terms/.
2. **Deploy `autumn-live-sales`** with sign-up still closed:
   `OURS_TRIAL_ONLY=false`, `AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`.
   Only existing workspaces, all ours, can buy. Check `/terms.html` in the app
   shows the paid-plan section too.
3. Calvin buys Standard with his own card, on a workspace whose trial is over
   (ours ends on 28/12/2026; to go sooner, end it in Autumn's live side first,
   with no card saved). During a trial the screen only saves a card, and the
   charge comes when the trial ends. Stripe's page must show £29.00, the
   chosen ways to pay and no other currency. Check: the plan is active, one
   live subscription, Autumn's notice answered 200, the statement name.
4. Refund it in full in Stripe. Check: Stripe's notice answered 200, the review
   email, and the plan set to end. Then end that subscription in Stripe
   (Immediately, No refund), see Standard gone in Autumn, and close the review
   entry.
5. **Open sign-up**: `OURS_PUBLIC_TRIALS=true`, `OURS_PUBLIC_TRIAL_CAP=6`
   (or Calvin's number, once that change is merged, named again on the command:
   `trial-signup.md`), `OURS_TRIAL_CODE_CAP`, then
   `FIRST_FIVE_CONFIRMED=true AUTUMN_LIVE_SALES_CONFIRMED=true pnpm run deploy`.
   It must print `first-five+autumn-live-sales`.
6. One supervised sign-up (it uses a place for good). Use an email address that
   has never had a trial, not a `+tag` or dotted version of one that has: those
   count as the same address and get no trial. The trial starts, a
   channel connects, a post goes out. If the answer to question 2 is yes, this
   workspace makes the supervised post on Kanosena's own Page, with Calvin's
   word for the post. If anything is wrong, close sign-up again.

Watch daily for the first week: the billing review emails, failed notices in
Autumn and Stripe, and
"Autumn usage: … need a person" in the logs.

## Going back

**During A:** nothing on the site changed. Stop.

**During B** (test money only):

1. If test sales are open, deploy `autumn-test` first and wait for the
   change-over.
2. End any test subscription in Stripe (Immediately, No refund). Clear
   `ours_autumn_customer` (Calvin's word): a paid plan left there stops that
   workspace from ever closing its account.
3. Back to back: store the Stripe test key and webhook secret the site used
   before B; delete `OURS_AUTUMN_LOCK_TEST`; store `OURS_STANDARD_LOCK_TEST`.
4. Put the old `vars` back by pull request and `pnpm run deploy`. It prints
   `standard-recognise`. The import never changed the old plans.

**During C, or D before any customer pays or saves a card:**

1. Close sales and sign-up first: deploy `autumn-live` (`OURS_TRIAL_ONLY=true`,
   `OURS_PUBLIC_TRIALS=false`, cap `0`, no code cap) and wait for the
   change-over. Changing the secrets first would leave checkout open meanwhile.
2. Check in Autumn's live side and in Stripe that nobody but us has paid, saved
   a card or signed up. If anyone has paid or saved a card, stop: use the next
   part. If someone only signed up, they would start an ordinary trial again on
   the old path and not be offered Standard, so decide with Calvin.
3. End our own live subscription, then steps 2 to 4 above, with
   `OURS_AUTUMN_LOCK_LIVE` as the lock to delete. If the terms were published
   in D1, put `"paidPlans": false` back and deploy kanosena.com.

**After the first customer pays or saves a card there is no way back to the old
path:** it would lose sight of the people Autumn bills. Do step 1 above to close
sales and sign-up, and fix forward. Existing customers keep their plans, and
their renewals carry on.

Never use `wrangler rollback`, `wrangler versions deploy` or the Cloudflare
dashboard: they skip the gate. To put back older **code** while on Autumn, close
sales as in step 1 first, then follow `rollback.md`, keeping today's `vars`, gate
files and schema. Never go back past the commit deployed in B3: older code lacks
parts of Autumn billing.

## Not proven

The local rehearsal passed all 14 steps, on test sides only. These did not get
proved:

- **A trial ending by itself**, with no card, with a good card (the automatic
  charge) or with a card that declines. They were ended early instead. Two are
  set to end on 22/12/2026: one with no card, one with a card that declines.
  The good card is still to be arranged.
- **A trial that was cancelled**, then reaching its end.
- **Paying twice from two tabs.** An unpaid page was shared by both tabs every
  time we tried, and an old one was expired. That is what Autumn does today,
  not a promise in its documentation, and our code has no check of its own.
  Pressing "Choose Standard" just after paying in the other tab wasn't tried:
  it needs Calvin at the Mac. A double payment would show in Stripe as two
  subscriptions for one customer and could be refunded.
- **A card that asks for the bank's approval** (3D Secure), usual in the UK.
- **The dispute email fix.** It has an automated test but wasn't tried against
  Stripe.
- **Anything on the live site**: its secrets, and notices reaching it. Part B.
- **Real money**: the live keys and notices, until D3 and D4. Those prove a
  card payment and a refund only, not Apple Pay, Google Pay, Link or a live
  dispute.
- **The daily check putting right a notice that never arrived.** It has
  automated tests only.
- **A real renewal** a month later. A renewal was only brought forward in
  Stripe's test mode.
- **A Facebook Page post by a new trial under Autumn.** The hold's code was
  checked on a local database; nothing was posted.
- **The gate on the Worker itself.** Every stage above was run through the gate
  on a copy of the settings on 21/12/2026 and accepted, with the secret names
  made up.
