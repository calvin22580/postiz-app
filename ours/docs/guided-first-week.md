# The guided first week

Helps the owner of a small business get from sign-up to their first published post without help from a person. Built 22/12/2026, off by default. Plan: https://claude.ai/artifact/JHdTSmgyiXXQNYSZx2jRGC

## What the owner sees

1. **Your first week** (`/first-week`): five steps. Start the free trial, connect a channel, write and schedule a post, see it go out, plan posts on three days. A step is done when it has really happened. There is nothing to tick.
   - Each channel says what to have ready before connecting (a Page, a business account, a photo).
   - Four starter posts with gaps, and six more for each of the 48 lines of work with a guide on kanosena.com. The owner fills them in, then the usual editor opens with every channel that can take an ordinary post ticked (`apart` in `first.week.content.ts` names the others). Nothing is written for them and nothing is scheduled until they press Schedule. The line of work they choose isn't saved. Change these posts in `ours/site/pages/industries.mjs`, then run `node ours/site/build-pages.mjs`.
   - Above the starter posts, "Send your photos" (`photo-posts.md`), only while it is on and a connected channel can take its posts. Posts scheduled there tick the same steps.
   - A connection that didn't finish, a channel that needs signing in again, a post that didn't go out and a declined payment each say what to do next.
2. **A menu entry and a line in the footer** on every other screen, until the week is done or they choose "I don't need this guide".
3. **One welcome email** when the trial starts, and **up to three reminders** (days 1, 3 and 5) for owners who press "Yes, remind me".
4. **Two short questions**: "What nearly stopped you?" from day 3 ("What's making it hard to get started?" if no post is out yet), and "Why did you stay?" or "Why did you decide not to stay?" for 30 days after the first payment or a cancellation. One tap, an optional note, or Skip. Each is asked once, and only one of the last two. Someone who paid without a free trial isn't asked why they stayed.
5. **Help pages** without signing in: `/help.html` and one page per job (`help-facebook`, `help-instagram`, `help-tumblr-discord`, `help-bluesky-wordpress`, `help-first-post`, `help-post-problem`, `help-trial-payment`, `help-cancel-refund`, `help-delete-account`, all `.html`).

The help pages say how the trial, paying, cancelling and refunds work, in step with the terms and `autumn/agreement.ts`, but no price or date: those are on Plan and usage. When the terms, the plan screen's buttons or Delete Account change, change these pages too. Only the welcome email repeats the price and the date of the first charge, taken from the same plan data as Plan and usage.

## Who gets it

Only the owner (SUPERADMIN) of a workspace that came through the public sign-up or an owner invitation on or after the start day, with `OURS_BILLING_MODE=autumn`. Free trials carried over from before never see it. For everyone else the API answers `{ "on": false }` and the app is as it was.

## Settings (backend, frontend and orchestrator get the same ones)

| Variable | Default | Meaning |
|---|---|---|
| `OURS_FIRST_WEEK_FROM` | off | The first sign-up day that gets it, `YYYY-MM-DD`. Anything that isn't a date is off. Everything below needs it. |
| `OURS_FIRST_WEEK_WELCOME` | off | `true` sends the welcome email, through the app's own sender. |
| `OURS_FIRST_WEEK_REMINDERS` | off | `ses` or `resend`: asks about reminders and sends them through that provider. See "The emails". |
| `OURS_FIRST_WEEK_QUESTIONS` | off | `true` asks the two questions. |
| `OURS_FIRST_WEEK_HEARD` | off | `true` also asks "How did you hear about us?", once: after the first post is scheduled, or a day into the trial, only until day 3, and not over the First week page. Its words aren't approved yet. Needs `OURS_FIRST_WEEK_QUESTIONS`, and `heardQuestion` published in `legal.defaults.json` first. |

On the live site they are plain vars in `ours/deploy/cloudflare/wrangler.jsonc`, by pull request and a normal deploy. Nothing is set there yet.

### Switching on

1. The card-first trial is live and sign-up is open.
2. Publish the privacy wording (below). Everything here waits for it, because the guide notes how far each new owner gets.
3. Set `OURS_FIRST_WEEK_FROM` to the day sign-up opens, with `OURS_FIRST_WEEK_QUESTIONS=true`. Leave `OURS_FIRST_WEEK_WELCOME` unset at launch: under Autumn billing the owner already gets an email when the trial starts, with what they agreed to and a link to start (`autumn-billing.md`, "Telling owners"), so they would get two at once.
4. Once Amazon SES is ready (below), set `OURS_FIRST_WEEK_REMINDERS=ses`. This can follow later.

To switch off, remove the variable. Removing `OURS_FIRST_WEEK_FROM` hides everything and stops the emails. Saved progress stays. The stop link in old emails keeps working, unless `JWT_SECRET` changes: then the page asks them to use a newer email or write to us.

## The emails

**The welcome is a service message.** It says the trial has started, when it ends, what the card is then charged each month unless they cancel first, and where the plan, the steps and help are. It isn't sent once the trial is cancelled, and never for a trial that doesn't charge. It has no offer and nothing to buy. The ICO's test is purpose and tone: [identify direct marketing](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/direct-marketing-guidance/identify-direct-marketing/).

**The reminders are treated as marketing.** They encourage someone to use a service they are deciding whether to pay for, which is likely to be direct marketing, and sole traders have the same protection as individuals ([ICO on business-to-business marketing](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/business-to-business-marketing/)). So:

- They go only to the person who pressed "Yes, remind me". We keep who, when and the exact words (`REMINDER_WORDING`).
- Three at most, all in the first seven days of the trial, at least a day apart, 9am to 6pm London time. None once a post is out, or waiting on a channel that can take it. None after a cancellation, and none in the last 3 days of the trial (`QUIET_BEFORE_TRIAL_END`) when the email about a monthly plan's first payment goes. So on a 7-day trial only the first two are ever sent.
- "I don't need this guide" stops them too.
- If you change how many there are or when they go, change `REMINDER_WORDING` with it. People who said yes before then agreed to the old words.
- Every one has a stop link, and the mail app's own unsubscribe button works.

**They can't go through Cloudflare.** Cloudflare Email Service [takes transactional email only](https://developers.cloudflare.com/email-service/reference/faq/), and it carries our password resets. They go through Amazon SES instead (Calvin's choice, 22/12/2026). The code can also use Resend.

Each email is marked as sent before it goes and is never tried again, so a failed send can lose one but never repeat one.

## The privacy policy wording (approved, not published yet)

Calvin chose reminders and questions, with Amazon SES as the sender, and approved this wording (22/12/2026) to go live with the release that opens sign-up. Changing the words needs a new yes. It is in the pages already, behind `firstWeek` in `legal.defaults.json`. That is `false`, so neither the app nor kanosena.com shows it.

| Page | What `firstWeek` adds |
|---|---|
| Privacy s.2, what we collect | Their first steps, their answers, their choice about reminders |
| Privacy s.3, lawful basis | Legitimate interests for the first steps, the questions and the block list. Consent for the reminders |
| Privacy s.6, providers | Amazon SES |
| Privacy s.8, how long | Kept while the account is open. The block list stays until they ask |
| Data deletion | The answers and choice are deleted. The block list may be kept |

`legal.spec.ts` fails if `wrangler.jsonc` sets any `OURS_FIRST_WEEK_*` before the words are published, or a sender or region other than SES in Stockholm (the words name them, so Resend needs its own).

The company is Amazon Web Services EMEA SARL: AWS uses it for [accounts in the countries it lists](https://aws.amazon.com/legal/aws-emea-countries), the United Kingdom included ([contracting parties](https://aws.amazon.com/legal/aws-contracting-party/), read 22/12/2026). Check it against the first AWS invoice. Its data processing terms and the UK addendum apply by themselves ([Service Terms](https://aws.amazon.com/service-terms/) 1.14).

### Publishing the words

One pull request, before the settings or with them. `heardQuestion` is published the same way, before `OURS_FIRST_WEEK_HEARD`:

1. Set `firstWeek` to `true` and `lastUpdated` to that day in `legal.defaults.json`, and change the date in `legal.spec.ts` and the privacy and deletion pages' dates in `lastModified()` (`ours/site/build-pages.mjs`).
2. Run `node ours/site/build-pages.mjs` and commit what it changes.
3. Update the Amazon SES row in `apps/frontend/src/ours/legal/SOURCES.md`.
4. Deploy the app and kanosena.com. If there are customers by then, tell them first by email or in the app: the policy (s.14) and, for a new provider, the terms (s.10) promise it.

## Setting up Amazon SES for the reminders

The AWS account, the Stockholm region (`eu-north-1`) and the kanosena.com sender address are ready. What is left, the first two with Calvin:

1. **AWS account:** move it to the Paid plan (it asks for a card), then ask for SES production access in Stockholm. Until then SES only sends to addresses we have verified. The form asks for the mail type (Marketing, because these are reminders), the website and a promise that people asked for the email. AWS answers within about [96 hours](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html). It has [turned down accounts with no billing history](https://repost.aws/questions/QUmX1zW3R_RaikO2vGCGUdpA/ses-production-access-denied-due-to-no-billing-history-circular-limitation-issue), so ask early.
2. **Access key:** create one for the IAM user `kanosena-email-sender`, whose policy must allow sending from the address in `EMAIL_FROM_ADDRESS`. Put it on the Worker from `ours/deploy/cloudflare`, with no post due. Each command asks for the value:

   ```bash
   pnpm exec wrangler secret put SES_ACCESS_KEY
   pnpm exec wrangler secret put SES_SECRET_ACCESS_KEY
   ```
3. **Settings:** by pull request, add these to `vars` in `wrangler.jsonc`, then deploy. `EMAIL_PROVIDER` stays as it is, so every other email still goes through Cloudflare.

   ```jsonc
   "SES_REGION": "eu-north-1",
   "OURS_FIRST_WEEK_REMINDERS": "ses",
   ```

4. **One real reminder:** each is tried once and never again, so a wrong key, region or permission loses it with only a line in the log ("one email could not be sent"). On a test workspace of ours, start a trial, press "Yes, remind me" and schedule nothing. Check that the reminder arrives the next day between 9am and 6pm, and that its stop link works.

SES keeps addresses that don't exist, and ones whose email provider passed on a spam report (Gmail doesn't), on its own [block list](https://docs.aws.amazon.com/ses/latest/dg/sending-email-suppression-list.html) and doesn't send to them again. It is on by default for accounts as new as ours. Check that before switching on ("Suppression list" in the SES console). To take someone off, remove their address there.

## Reading the results

`DATABASE_URL="…" node ours/scripts/first-week-report.mjs [--days 30]` prints how many trials reach each step, the share with a first post out within 3 days (only trials that are at least 3 days old), and the answers. "Became a paying customer" counts from two days after the trial, so a declined first charge isn't counted. Read-only. It adds up every workspace, so only we run it. It prints no names, addresses or workspace ids, but the notes are printed as people typed them and can hold personal details: treat the output as private. The people who stop before the trial are in "Signed up" but not in "Started the free trial".

## Where it lives

| Part | Path |
|---|---|
| Rules, progress, emails | `libraries/nestjs-libraries/src/ours/first-week/` |
| API (`/ours/first-week`, `/ours/stop-reminders`) | `apps/backend/src/ours/first.week.controller.ts` |
| Screens, starter posts, help pages | `apps/frontend/src/ours/first-week/` |
| Routes | `apps/frontend/src/app/(app)/(site)/first-week/`, `apps/frontend/src/app/(legal)/help*.html/`, `…/stop-reminders.html/` |
| Tables | `ours_first_week`, `ours_first_week_answer` (deleted with the account) |
| Unit tests | `first.week.spec.ts` beside each part. `first.week.db.spec.ts` needs `OURS_PLAN_TEST_DATABASE_URL` |
| Browser test | `ours/e2e/tests/first-week.spec.ts` |

One upstream file is patched: `onboarding.tsx` reads the address through `useFirstWeekArrival`, which brings a new owner back here from checkout and from connecting a channel.

When a channel opens to new customers, add what it needs to `CHANNEL_NEEDS` (`first.week.content.ts`). Without an entry it can still be connected, just without the advice.
