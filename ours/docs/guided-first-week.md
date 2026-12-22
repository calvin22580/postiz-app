# The guided first week

Helps the owner of a small business get from sign-up to their first published post without help from a person. Built 22/12/2026, off by default. Plan: https://claude.ai/artifact/JHdTSmgyiXXQNYSZx2jRGC

## What the owner sees

1. **Your first week** (`/first-week`): five steps. Start the free trial, connect a channel, write and schedule a post, see it go out, plan posts on three days. A step is done when it has really happened. There is nothing to tick.
   - Each channel says what to have ready before connecting (a Page, a business account, a photo).
   - Four starter posts with gaps. The owner fills them in, then the usual editor opens. Nothing is written for them and nothing is scheduled until they press Schedule.
   - A connection that didn't finish, a channel that needs signing in again, a post that didn't go out and a declined payment each say what to do next.
2. **A menu entry and a line in the footer** on every other screen, until the week is done or they choose "I don't need this guide".
3. **One welcome email** when the trial starts, and **up to three reminders** (days 1, 3 and 5) for owners who press "Yes, remind me".
4. **Two short questions**: "What nearly stopped you?" from day 3 ("What's making it hard to get started?" if no post is out yet), and "Why did you stay?" or "Why did you decide not to stay?" for 30 days after the first payment or a cancellation. One tap, an optional note, or Skip. Each is asked once, and only one of the last two. Someone who paid without a free trial isn't asked why they stayed.
5. **Help pages** without signing in: `/help.html` and one page per job (`help-facebook`, `help-instagram`, `help-tumblr-discord`, `help-first-post`, `help-post-problem`, all `.html`).

Money questions are answered on Plan and usage and in the terms. Only the welcome email repeats the price and the date of the first charge, taken from the same plan data as Plan and usage.

## Who gets it

Only the owner (SUPERADMIN) of a workspace that came through the public sign-up on or after the start day, with `OURS_BILLING_MODE=autumn`. Free trials carried over from before never see it. For everyone else the API answers `{ "on": false }` and the app is as it was.

## Settings (backend, frontend and orchestrator get the same ones)

| Variable | Default | Meaning |
|---|---|---|
| `OURS_FIRST_WEEK_FROM` | off | The first sign-up day that gets it, `YYYY-MM-DD`. Anything that isn't a date is off. Everything below needs it. |
| `OURS_FIRST_WEEK_WELCOME` | off | `true` sends the welcome email, through the app's own sender. |
| `OURS_FIRST_WEEK_REMINDERS` | off | `ses` or `resend`: asks about reminders and sends them through that provider. See "The emails". |
| `OURS_FIRST_WEEK_QUESTIONS` | off | `true` asks the two questions. |

On the live site they are plain vars in `ours/deploy/cloudflare/wrangler.jsonc`, by pull request and a normal deploy. Nothing is set there yet.

### Switching on

1. The card-first trial is live and sign-up is open.
2. Set `OURS_FIRST_WEEK_FROM` to the day sign-up opens, and `OURS_FIRST_WEEK_WELCOME=true`. Neither needs a policy change.
3. Publish the privacy wording below, then set `OURS_FIRST_WEEK_QUESTIONS=true`.
4. Choose a sender for the reminders, publish its privacy wording, then set `OURS_FIRST_WEEK_REMINDERS`.

To switch off, remove the variable. Removing `OURS_FIRST_WEEK_FROM` hides everything and stops the emails. Saved progress stays. The stop link in old emails keeps working, unless `JWT_SECRET` changes: then the page asks them to use a newer email or write to us.

## The emails

**The welcome is a service message.** It says the trial has started, when it ends, what the card is then charged each month unless they cancel first, and where the plan, the steps and help are. It isn't sent once the trial is cancelled, and never for a trial that doesn't charge. It has no offer and nothing to buy. The ICO's test is purpose and tone: [identify direct marketing](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/direct-marketing-guidance/identify-direct-marketing/).

**The reminders are treated as marketing.** They encourage someone to use a service they are deciding whether to pay for, which is likely to be direct marketing, and sole traders have the same protection as individuals ([ICO on business-to-business marketing](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/business-to-business-marketing/)). So:

- They go only to the person who pressed "Yes, remind me". We keep who, when and the exact words (`REMINDER_WORDING`).
- Three at most, all in the first seven days of the trial, at least a day apart, 9am to 6pm London time. None once a post is out, or waiting on a channel that can take it. None after a cancellation, and none in the last 8 days of the trial (Stripe writes about the first charge about 7 days before it).
- "I don't need this guide" stops them too.
- If you change how many there are or when they go, change `REMINDER_WORDING` with it. People who said yes before then agreed to the old words.
- Every one has a stop link, and the mail app's own unsubscribe button works.

**They can't go through Cloudflare.** Cloudflare Email Service [takes transactional email only](https://developers.cloudflare.com/email-service/reference/faq/), and it carries our password resets. Amazon SES in Stockholm is already set up for email campaigns (`SES_REGION`, `SES_ACCESS_KEY`, `SES_SECRET_ACCESS_KEY`, not on the live Worker yet). Resend is the other choice.

Each email is marked as sent before it goes and is never tried again, so a failed send can lose one but never repeat one.

## Proposed privacy policy wording (not published)

Calvin decides. Nothing here is live, and the features that need it are off.

| Section | Needed for | Proposed words |
|---|---|---|
| 2. What we collect, "Information you give us" | Questions | **Answers to our questions:** if you choose to answer the short questions we ask during and after your free trial, what you pick and write. You can skip them. |
| 3. How we use it | Questions | *Ask what helped or got in your way when you started, and use the answers to improve the service.* Legitimate interests: making the service easier to use. Answering is optional |
| 3. How we use it | Reminders | *Email you up to three reminders about your first post, if you ask for them.* Consent. You can stop them at any time from the email or the app |
| 6. Who we share it with | Reminders by SES | *Amazon Web Services EMEA SARL (Amazon SES): sends the reminders you ask for.* Sweden (Stockholm) |
| 8. How long we keep it | Both | *Your answers to our questions, and your choice about reminders:* While your account is open, then deleted with it |

Check the SES company name and location against the AWS account before publishing.

## Reading the results

`DATABASE_URL="…" node ours/scripts/first-week-report.mjs [--days 30]` prints how many trials reach each step, the share with a first post out within 3 days (only trials that are at least 3 days old), and the answers. "Became a paying customer" counts from two days after the trial, so a declined first charge isn't counted. Read-only, no names or addresses. The notes are printed as people typed them. The people who stop before the trial are in "Signed up" but not in "Started the free trial".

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
