# Test plans and AI credits with Autumn

Autumn ([useautumn.com](https://useautumn.com)) is part of our billing plans. Stripe is the checkout and payment processor today. Autumn handles scheduler entitlements ([`OURS_SCHEDULER_AUTUMN`](autumn-scheduler.md)) and the plans and AI-credits sandbox ([`OURS_BILLING_MODE=autumn-sandbox`](autumn-sandbox.md)), and pricing and credits are planned to move onto it later. For now both modes accept only an Autumn test key (`am_sk_test_…`) on a local test backend, and the code refuses any other setup (`libraries/nestjs-libraries/src/ours/plans/autumn/`). The hosted app can copy its scheduler workspaces to Autumn's sandbox as well, beside test-mode Stripe only ([`OURS_AUTUMN_ENTITLEMENTS`](autumn-hosted.md)).

Use this mode with a disposable local database, a fictional business and the
Kanosena **Sandbox** project in Autumn. The admin can start a 14-day trial and
simulate a plan change at **Plan and usage** (`/plan`). The test never needs
a payment card, a Stripe key or a connected social channel.

## Start a session

1. Create a local test business with no billing history or connected accounts.
   Use its organisation ID, not a user ID or an email address.
2. Set the following values in the **backend process only**. Keep the API key
   out of files, browser settings, screenshots and shell history.

   | Setting | Value for this session |
   | --- | --- |
   | `NODE_ENV` | `test` or `development` |
   | `FRONTEND_URL` | The local origin, for example `http://127.0.0.1:4200` |
   | `OURS_BILLING_MODE` | `autumn-sandbox` |
   | `OURS_AUTUMN_ORG_ID` | The local test organisation ID |
   | `AUTUMN_SECRET_KEY` | A test key from [Autumn’s sandbox API keys](https://app.useautumn.com/sandbox/dev?tab=api_keys), supplied by a secret manager |

3. Run one local backend process. Leave public sign-up, controlled trials,
   live payments and real posting disabled. Omit Stripe keys, the Stripe
   webhook secret, paid AI keys and search provider credentials. Leave
   `OURS_CAPTION_WEEK_BUDGET` unset. Even a blank value blocks the sandbox.
   Omit `ANTHROPIC_API_KEY` entirely. A value made of spaces still selects a paid writer.
   If a paid writer or checker appears after a test week is reserved, the job
   stops and returns the reservation before writing.
   Keep the defaults of GBP, 14 trial days and no added VAT for these tests.
4. Start the local app and sign in as the business admin. Check for **Autumn
   sandbox** before selecting **Start test trial**. A page visit alone must
   leave the trial unstarted. Other team members can view usage.

## What to verify

| Plan | Monthly test price | Shared AI credits |
| --- | ---: | ---: |
| Trial | Free for 14 days | 300 for the whole trial |
| Starter | £79 | 800 |
| Growth | £149 | 1,500 |
| Pro | £299 | 3,000 |

These amounts are provisional. An admin can try each paid tier without creating
a checkout. The server previews the switch, requests no billing changes and
reads the resulting plan from Autumn. Only the sandbox changes. The local paid
plan, Stripe subscription and checkout records must stay untouched.

* Try a week of drafts with the demo writer. Check that it uses one week and
  20 credits. A rewrite uses 1 credit, a website read uses 5 and a blog post
  uses 10 when that feature is enabled. Scheduling uses one place per new
  schedule and no AI credits. Test scheduling with fakes only.
* A failed operation should return both allowances. Attempting more work than
  either balance permits must fail before the work starts. Existing limits on
  connected channels, platforms and tracked searches still apply.
* Try Starter, Growth and a return to Starter. Verify the usage and reset date
  against the sandbox customer. The first paid simulation starts a new
  allowance. Switching between paid plans carries usage over. The sandbox
  rejects a plan change while work is using an allowance. Wait for the work
  to finish, then try again. A fresh trial must never be attached on expiry.
* Test with another local organisation and with a non-admin. Neither may change
  the nominated business’s plan. Remove the key and verify that the sandbox
  refuses work instead of silently granting a local plan.

## Boundaries and recovery

Autumn receives an opaque workspace reference, fictional test markers, plan
IDs and usage operations. It does not need customer names, email addresses,
prompts or drafts. The server uses Autumn API version `2.6.0`. Kanosena reads
balances directly and retains its own AI cost checks. Credits are product
allowances and cannot enforce a provider spending cap.

An operation reserves its feature allowance and, where applicable, shared
credits. If a reservation reply is lost, the server attempts to release
the requested locks. If only one part settles, the server keeps the original
action and retries just the remaining lock before the next reservation or
plan change. Reading the page never retries a write.

Unfinished holds expire after 15 minutes. Recovery is in memory. A restart
or a prolonged outage can leave a saved job only partly counted. Inspect
both balances before repeating work. This mode has no durable settlement
queue or production payment reconciliation.

If the server stops after creating a fictional customer but before starting
its trial, the page can show **No active test trial**. Check the customer in
Autumn. Use a fresh fictional organisation to repeat the initial trial. The
test plan buttons use a separate route so a tab left open after the server
changes billing modes cannot start a regular purchase.

End the session by removing the test settings and restoring the previous
billing mode before restarting the backend. The fictional Autumn customer
remains in the sandbox for inspection. Do not promote these settings to
production or reuse a real customer for this test.
