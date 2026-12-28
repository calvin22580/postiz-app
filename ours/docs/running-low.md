# When the posts are running out

An owner fills the calendar once, it empties, and nothing said so. With `OURS_RUNNING_LOW=true` the business is told a day or two before its last scheduled post goes out: a note in the bell for everyone, and an email to the owner. Built 28/12/2026, off by default. The code is in `libraries/nestjs-libraries/src/ours/running-low/`. No table of its own.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_RUNNING_LOW` | off | `true` sends them. Backend only. To stop, remove it and deploy. |

## Who is told, and when

A sweep every half an hour looks for businesses whose **last** waiting post goes out between 12 and 48 hours from now, looking only at channels that work: not one that is off or needs signing in again, where nothing goes out, and not the Sandbox. All of this has to be true as well (the numbers are in `running.low.config.ts`):

- It is between 8am and 7pm on `OURS_DEFAULT_TIMEZONE` (London). The dates and times in the message use the same clock.
- No post repeats on a channel that works. One that failed counts until its interval and a day have passed without another try: we stop repeating it after five failures in a row.
- Nobody has scheduled a post in the last 24 hours, so someone who adds a post a day isn't told. A draft doesn't count until it is scheduled. Changing a waiting post counts as well (`updatedAt`): nothing we do in the background touches one before it is due.
- Something has gone out before.
- The business can post now, by the calendar's own check, and with Autumn still will when that post goes out: not after a plan has ended, nor when a cancelled one ends first. Not while the account is closing.
- It hasn't been told in the last 6 days.

## What it says

Facts about their own posts: the day, the time and the channels of the last one, that nothing is scheduled after it (or, when something is, that it isn't on a channel that works), how many have gone out in the last 30 days (left out at none, and when a repeating post went out in that time), and one button to the calendar. No offer and no price, which is what keeps it a service message rather than marketing. The email follows the owner's "Success Emails" setting, and its last line links to that. A post on several channels at once is one post.

The button's address is `addPostsPage()` in the config file. Once photos into posts is on, send the owners who have it there.

## Said once

The note in the bell is the record, found again by its first words (`TOLD`), so there is no table. It is written before the email goes. Before writing, a container claims the business in Redis for ten minutes and then looks at the bell again, so two containers during a release can't both send. In the worst case:

- Redis is away: nobody is told, and it is tried again half an hour later. The post stays in the 36-hour window.
- The container stops, or the email fails, after the note is written: the note stays and the email is lost. It is never sent again.
- A container is held up for more than ten minutes between its last look at the bell and writing to it: two notes and two emails. Nothing short of that repeats one.
- `TOLD` changes: a business told in the six days before can be told again.

## Your posts so far

Plan and usage says, under the plan and its buttons, how many posts have gone out, on how many channels and how many more are scheduled (`GET /ours/posts-so-far`). It shows nothing until one has gone out, and doesn't need the setting.

A repeating post is one row with its first date, and nothing keeps a full record of each time it went out (`OursPostSend` is cleared when the owner saves the post again), so repeating posts are in none of the counts. While one is repeating the line says "Repeating posts aren’t counted." When one has gone out and no longer repeats, the total would be too low without a word about it, so nothing is shown.

Tests: `running.low.spec.ts`, and `running.low.db.spec.ts`, which needs `OURS_PLAN_TEST_DATABASE_URL`.
