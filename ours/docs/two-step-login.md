# Two-step login

An optional code from an authenticator app after the password, on every plan.
Off for everyone until `OURS_TWO_STEP=true`. Code: `ours/two-step` in
`libraries/nestjs-libraries/src` and `apps/frontend/src`, and
`apps/backend/src/ours/two.step.controller.ts`.

## How it works

Upstream signs every session in one place, `AuthService.jwt()`. One line there
passes the new session through `TwoStepService.hold()`. Someone who has
two-step login on gets a ticket instead, and swaps the ticket and a code for
the session. A new way of signing in is therefore covered without extra work,
as long as it uses `jwt()`.

| Way in | What happens |
| --- | --- |
| Email and password | The code screen takes the place of the form on `/auth/login`. |
| Approving an AI assistant, checkout, a settings link | They need a session, so a signed-out visitor goes through `/auth/login` and then back to where they were going. |
| Resetting a password | It doesn't sign anyone in. The next sign-in asks for the code. Someone who reads the owner's email can reset the password but still can't get in at once: they would have to wait out the 3 days below. |
| Phone apps | The same two requests as the website (below). |
| Google and other providers | Only people with a password can turn it on, because the provider has its own second step. |
| API keys and assistants already approved | They have their own keys, which carry on. |

It asks at every sign-in and not in between. A session lasts as long as before.

## What a client sends

`POST /auth/login`, as before. With two-step login on for that person, the
answer to a right password is 403, with no session:

    { "twoStep": true, "ticket": "…", "offAt": null, "message": "…" }

Ask for a code only when `twoStep` is `true` and `ticket` isn't empty. Then,
within 10 minutes:

`POST /ours/two-step/sign-in` with `{ "ticket", "code" }`. The code is the
6 digits, or a recovery code in the form `XXXXX-XXXXX`. Spaces, dashes and
capitals don't matter.

| Answer | Meaning |
| --- | --- |
| 200 `{ "login": true }` | Signed in. The session is in `Set-Cookie: auth=…`, as from `/auth/login`. |
| 400 `{ "message" }` | Wrong or used code. Ask again with the same ticket. |
| 410 `{ "message" }` | The ticket is over. Back to the password. |
| 429, 503 `{ "message" }` | Too many tries, or our side is away. |

`POST /ours/two-step/lost` with `{ "ticket" }` starts turning it off without a
code, and answers `{ "offAt" }`.

## A lost phone

1. A recovery code: 10 are shown once when it is turned on. Each works once.
2. Without one: "I've lost my phone" on the code screen, after the right
   password. We email the account, wait 3 days, and then for 7 days the
   password alone signs in and turns two-step login off.

The email comes first, and nothing changes if it can't be sent. The request is
over as soon as anyone signs in with a code, presses "Keep it on" in Settings,
or resets the password. So a thief needs the password and 3 days in which the
owner doesn't see an email. Someone who controls the owner's mailbox can manage
both: this protects against a stolen password, not a stolen mailbox. Nobody at support has to judge who is asking, and
support has no way to turn it off for someone.

## Limits

5 codes for each sign-in, and 10 app codes an hour and 30 a day for each
account. Recovery codes are too long to guess and don't count towards the hour
or the day, so someone who has the password can't use up the owner's tries and
keep them out. A right
code starts the hour and the day again, and so does a new password. A code
works once, and the ones 30 seconds either side are accepted for a phone whose
clock is a little out. The password itself keeps its own limits (`ours/sign-in`).

## The table

`ours_two_step` must be there from the first release with this code, even while
it is switched off: an administrator's swap of two logins and the daily erasure
use it. Back up the database and push the schema with that release (the hosted
app pushes it as it starts).

## Switching it on

1. Publish the privacy wording first (the policy doesn't mention it yet).
2. Check that `ENCRYPTION_KEY` is set and that email works.
3. Set `OURS_TWO_STEP=true` and release.

The accounts that Apple, Google and Meta review with must never have it on:
their reviewers can't get a code.

## Switching it off

Without `OURS_TWO_STEP` nobody is asked for a code and Settings hides it, so
passwords alone sign everyone in. This is the way out if anything goes wrong.
What people set up is kept, and applies again once it is back on.

## Keys

The authenticator secret is encrypted with `ENCRYPTION_KEY`, and recovery codes
are kept as digests made with `JWT_SECRET`. If `ENCRYPTION_KEY` were lost,
recovery codes would still work; if `JWT_SECRET` changed, authenticator codes
would. Never change both at once without switching this off first. While the app can't
encrypt (`ENCRYPTION_READ_ONLY`), people who have it on can't sign in, so switch
this off for that time too.
