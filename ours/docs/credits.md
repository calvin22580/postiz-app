# Credits

One balance a business spends on extras that cost us money each time: AI photo
adverts and, later, extra X posts and another month of written posts. One credit is
a penny. Agreed by Calvin on 25/12/2026 (amounts, top-ups, refunds) and 27/12/2026
(X). Built on 27/12/2026, all of it switched off.

Code: `libraries/nestjs-libraries/src/ours/credits/`, the screen in
`apps/frontend/src/ours/plans/autumn.credits.tsx`.

## The rules

- A plan includes some credits each month: Standard 600, Team 1,200, Pro 2,000,
  Ultimate 4,500, and a free trial 100 altogether. What isn't used doesn't carry over.
- A paying business can buy more: 500 for 5, 1,000 for 10 or 2,500 for 25, in its own
  currency. Each is one payment that an admin makes by hand. Nothing repeats, and nothing is
  ever bought automatically. Not in the free trial, nor while a payment is late or the plan is set to end.
- The included credits come back on the day each paid month ends, also on a yearly plan. Each month is
  named after the month it ends in, so a customer billed on the 31st never gets two lots.
- Included credits go first, bought ones last. Scheduled work (X) takes bought credits only.
- At zero the paid tools stop and say so. Scheduling, posting and the free tools never depend on credits.
- A job that fails costs nothing. Its credits go back.
- Top-ups can cost at most 50 a calendar month (UK time) to start with. An admin can change that, up to 500.
  It counts what has been paid. A payment page left open isn't counted until it is paid, so an admin who opens
  several and pays them all can go over.
- Unused bought credits are refunded within 14 days of paying, or when the account is closed.
- A refund or a dispute takes its share of the credits with it. A business that has already spent
  them can't buy or spend bought ones until it is settled.
- Bought credits last while there is a plan and for 12 months after. **Nothing removes them yet**:
  the first could only run out in January 2028.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OURS_AI_CREDITS` | off | `true` gives every plan and trial its included credits (`INCLUDED` in `credit.config.ts`). Before 27/12/2026 this held a number; a number now counts as off. |
| `OURS_CREDIT_SALES` | off | `true` sells top-ups. Needs `OURS_BILLING_MODE=autumn`, new plans on sale (`OURS_TRIAL_ONLY=false`), the three top-ups in Autumn and at least one tool that is on and takes credits (`creditUses`): with nothing to spend them on, none are sold. `paused` sells no more, and everyone still sees and can use what they have. |
| `OURS_AI_TOOLS_DAILY_USD` | 0 | The most the paid AI tools may cost us in a day, across every business. See the README. |

**Once anyone has bought credits, never turn `OURS_CREDIT_SALES` off. Use `paused`**, or they
can neither see nor use what they paid for.

`check-controlled-trial.py` refuses both credit settings on the live site. The pull request that switches
them on takes them out of its list, with Calvin's yes.

## Where the numbers are kept

Our own database is the book. Autumn takes the payment for a top-up, and is asked about nothing else,
so a tool or a scheduled post never waits for Autumn, and the plans live customers are on don't change.

- `ours_credit_hold`: one row for each job, with what it took (`credits`) and how much of that was
  bought (`bought`). `reference` names the piece of work for scheduled work.
- `ours_credit_purchase`: one row for each paid top-up, once by its invoice.
- `ours_credit_account`: the monthly limit (empty until an admin changes it), and when to look for a payment.

The balance is added up from these rows each time. No total is stored, so none can drift.

## Finding a payment

With a saved card Autumn charges it at once. Without one the admin pays on Stripe's page and comes back
to `/plan?credits=success`. The credits are added when the plan screen next reads billing. If nobody comes
back, the billing sweep looks after 2 minutes, then less and less often, with one last look 25 hours after they
went to pay (Stripe's page closes after 24). That last look happens even when a payment was found, for another page left open. The invoice id is unique, so a payment can't be added twice. The owner gets one bell notice and one email as a receipt.

## For a tool that takes credits

Write its price lines in the tool's own config and add them to `creditUses`, as `advertCreditUses` does (shown on Plan
and usage only while the tool is on). A tool that uses `hold` also adds its name in the cost log to `CREDIT_TOOLS`.

A job that runs now:

```ts
const hold = await credits.hold(orgId, PHOTO_ADVERT_FEATURE, 20, 0.09);  // refuses in plain words
// ... do the work
await credits.confirm(orgId, hold);   // it worked
await credits.release(orgId, hold);   // it failed: the credits go back
await credits.releaseLost(orgId, hold); // nobody knows: they go back, and the cost is logged
```

`hold` counts included credits first. The fourth number is the most it should cost us in US dollars. A hold
stops counting after 15 minutes: a slower tool passes its own time as the last argument. One confirmed later than that
only takes the bought credits still there, so a balance never goes below nothing.

Work that is scheduled now and done later (bought credits only). Nothing calls these yet: they are for extra X posts.

```ts
await credits.charge(tx, orgId, { tool: 'x-post', reference: postId, credits: 45 });
await credits.giveBack(orgId, 'x-post', postId);
const paid = await credits.taken(orgId, 'x-post', postIds); // Map of reference to credits
```

`charge` says what the work costs altogether, not what to add: again with the same number takes nothing, a smaller
one gives the rest back, 0 gives it all back. It runs in the transaction that saves the post, so a refusal saves
nothing. Where that transaction reads from a snapshot (the calendar's `RepeatableRead`), two paid saves for one business at
the same moment can end in `P2034` for one of them: try that save again. `giveBack` never throws and only works once.

## Refunds

A customer emails support within 14 days of paying:

1. See what is left of each payment:
   `DATABASE_URL="…" node ours/scripts/credit-refunds.mjs --org <id>`
2. In Stripe, open that invoice's payment and refund the amount in the `refund` column.
3. The credits come off by themselves when Stripe's event arrives. If they can't be taken off then, Stripe is asked to
   send it again. Check Plan and usage shows it.

A refund of a top-up doesn't touch the plan. A dispute does, as any dispute (`autumn-billing.md`, "Refunds and disputes"),
and its credits come off until it is won.

When a business closes with bought credits left, a `credits-unused` entry is written for each payment and emailed
to `OURS_BILLING_REVIEW_EMAIL`, with the amount. Refund it in Stripe within 14 days. The rows for its purchases and what it
spent of them are kept with its other payment records, with its `ours_credit_account` row, which says when to look again
for a payment made just before it closed. Everything else about its credits is erased.

## Seen on Autumn's test side (27/12/2026)

- A £10 top-up charged to a saved payment method is paid at once, with no page, and leaves the plan alone.
- With no saved payment method, Stripe's page opens to pay on.
- A £5 refund of that £10 showed as the invoice's `refunded_amount` within seconds, still with status `paid`, which is
  what `record` in `credit.top.ups.ts` reads.
- A saved card that declines (£5) leaves an open invoice and Autumn answers with its Stripe page and `payment_failed`,
  so the owner can pay there another way, as when moving plan. No credits arrive until it is paid. Stripe doesn't try it
  again by itself (`auto_advance` is false), and Autumn had voided it within 15 minutes. "Your card couldn't be charged" shows only if there is no page to open.

## Switching on

Each step needs Calvin's yes at the time.

1. The words for customers: the buying screen, the email receipt, the terms and the price list on the website. The terms
   are written and hidden: `credits` in `legal.defaults.json`, then rebuild the website's copy (`ours/site/build-pages.mjs`).
2. A database backup, then the release (it adds two tables, and two columns to `ours_credit_hold`; no other column changes).
3. Live Autumn: `npx atmn push -p` from `ours/autumn`. The preview must add only `credits_500`, `credits_1000` and
   `credits_2500`, change nothing and delete nothing.
4. `OURS_CREDIT_SALES=true`, with the gate's list changed in the same pull request.
5. One real top-up of £5 on our own account, then its refund, before anyone else is told.
6. `OURS_AI_CREDITS=true` comes later, with the first AI photo tool.

## Not built yet

A notice at 80% and 100% of a month's credits, removing bought credits 12 months after a plan ends, a "not right?" button
that gives credits back, and automatic top-ups (left out on purpose).
