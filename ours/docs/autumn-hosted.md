# Autumn on the hosted app (sandbox mirror)

<!-- OURS (2026-12-20): hosted scheduler entitlements copied to Autumn. -->

Stripe takes the payments. Our database records what each business has paid
for, from Stripe's signed notifications, and decides whether a post or a new
channel is allowed. With `OURS_AUTUMN_ENTITLEMENTS=sandbox`, the hosted app also
copies every scheduler trial and Standard workspace to Autumn's **sandbox**:
the plan it is on, its period, its allowance and what it has used. The code is
in `libraries/nestjs-libraries/src/ours/plans/autumn/` (`hostedKey`, `follow`).

Autumn follows our records. It never refuses or delays work: when Autumn is
unreachable, posting carries on as normal and Autumn catches up at the next
change. This was decided on 20/12/2026 so that a paying customer never loses
scheduling because a third party is down. Making Autumn the gate instead is a
later, separate change.

It runs only beside **test-mode** Stripe (stages `standard-recognise` and
`standard-test-sales` with `OURS_SCHEDULER_STANDARD_MODE=test`). With a live
Stripe key, or beside the settings of either local Autumn sandbox
([scheduler](autumn-scheduler.md), [plans and credits](autumn-sandbox.md)),
the app sends nothing to Autumn. The release gate also refuses the mirror
beside any Standard stage but test, and beside the local sandboxes' settings
in vars, deploy inputs or stored secrets. It can't see a stored key's value,
so a live Stripe key stored while the vars say test is caught by the app.

## What Autumn receives

The same as the local scheduler rehearsal: one customer per trial or paid
period, with an opaque id (`ks_` and a hash), the plan id, the period's start
and end, and two balances (`ks_scheduler_channels`, `ks_scheduler_posts`). No
name, email, organisation id, Stripe id or post content. The customer is
created with `create_in_stripe: false`, so Autumn never touches Stripe.

| Plan in Autumn | Channels | Posts | From our records |
| --- | ---: | ---: | --- |
| `ks_scheduler_trial_v1` | 3 | 15 in total | A Standard trial (14 days, from the trial sign-up) |
| `ks_scheduler_standard_v1` | 5 | 1,000,000 | A paid Standard month |

## When it copies

In the background, after:

- a Standard trial starts (the first visit after sign-up);
- Stripe confirms a payment, a renewal or a change;
- a post is scheduled, or a channel is connected or refreshed.

Each copy rereads our database and sets absolute totals, so a missed copy is
repaired by the next one. Disconnecting a channel shows in Autumn at the next
change. After a refund, cancellation or the end of a trial nothing more is
copied: the old balances stay in Autumn until their end date, and our records
alone decide access. There is no background sweep.

Copies run one at a time for the whole app, so they never hold more than
two database connections at once (the copy's transaction and its intent
record). A failed copy logs `Autumn mirror is behind. The
next change retries it.` (`SchedulerMirror`). The workspaces outside these plans (older paid plans,
ordinary trials) are never copied.

## Switching it on

1. Check the Kanosena sandbox catalogue in Autumn still matches the table
   above and [the scheduler contract](autumn-scheduler.md#sandbox-contract).
2. In Autumn's sandbox, create a secret key (`am_sk_test_…`). In
   `ours/deploy/cloudflare`: `pnpm exec wrangler secret put OURS_AUTUMN_ENTITLEMENTS_SECRET_KEY`
   and paste it. Never put it in a file or a chat.
3. In a pull request, add `"OURS_AUTUMN_ENTITLEMENTS": "sandbox"` to `vars` in
   `wrangler.jsonc`. Merge it and deploy with the release checklist
   (`ours/deploy/cloudflare/README.md`). The gate refuses the deploy if the key
   isn't stored.
4. Check: schedule a test post with a test-mode Standard or trial workspace,
   then look in Autumn's sandbox for a new `ks_` customer whose posts balance
   moved.

To switch it off, remove the var and deploy. The stored key can stay.

## Before live sales

This mirror is sandbox only. Running it beside live Stripe needs: the two
`ks_scheduler` plans and features created in Autumn's live environment, a
live key (`am_sk_live_…`), a code change so the check accepts live beside a
live Stripe key (and a production `env` in the checks of Autumn's replies),
the matching gate rule, and one rehearsal. Until then, live sales run on our
records alone, exactly as rehearsed on 19/12/2026.
