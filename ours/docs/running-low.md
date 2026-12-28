# When the posts are running out

An owner fills the calendar once, it empties, and nothing said so. With `OURS_RUNNING_LOW=true` the business is told a day or two before its last scheduled post goes out: a note in the bell for everyone, and an email to the owner. If the calendar then stays empty it is told twice more, 7 and 21 days after that post went out. Built 28/12/2026, off by default. The code is in `libraries/nestjs-libraries/src/ours/running-low/`. No table of its own.

| Variable | Default | Meaning |
|---|---|---|
| `OURS_RUNNING_LOW` | off | `true` sends them. Backend only. To stop, remove it and deploy. |

## Who is told, and when

A sweep every half an hour looks for businesses whose **last** waiting post, leaving out those that repeat, goes out between 12 and 48 hours from now, looking only at channels that work: not one that is off or needs signing in again, where nothing goes out, and not the Sandbox. All of this has to be true as well (the numbers are in `running.low.config.ts`):

- It is between 8am and 7pm on `OURS_DEFAULT_TIMEZONE` (London). The dates and times in the message use the same clock.
- Nobody has scheduled a post in the last 24 hours, so someone who adds a post a day isn't told. A draft doesn't count until it is scheduled. Changing a waiting post counts as well (`updatedAt`): nothing we do in the background touches one before it is due.
- Something has gone out before. While a post repeats on a channel that works, it has to be another one, in the last 30 days: someone who leaves it to their repeating posts isn't told about the odd one beside them.
- The business can post now, by the calendar's own check, and with Autumn still will when that post goes out: not after a plan has ended, nor when a cancelled one ends first. Not while the account is closing.
- It hasn't been told anything here in the last 6 days, nor twice about a last post in the last 20: someone who schedules one post a week would otherwise hear it every week.

A repeating post that failed counts as repeating until its interval and a day have passed without another try: we stop it after five failures in a row.

## While the calendar stays empty

The same sweep looks for businesses for which something last went out 7 or 21 days ago, and says so again: once in the two days from the 7th, once in the two days from the 21st, then never until something else has gone out. The hours, the closing accounts, the 6 days and "Success Emails" are as above, and:

- Nothing is waiting, on any channel, and nothing has been scheduled since that post, even if it failed or was deleted. Nor has one that was already waiting failed since: they did schedule it, and we have told them it failed. Drafts don't count.
- No post repeats, on any channel.
- At least one channel works.
- The business can post now and, with Autumn, its plan isn't cancelled, even if it has days left.

"Last went out" is the latest of all: a repeating post that has stopped and one deleted here since count too, the Sandbox doesn't.

**Switching it on** doesn't write to every business whose calendar emptied long ago. Only the two days after the 7th and the 21st count, so one that has been empty for months gets nothing, and one whose last post went out 15 days ago first hears on the 21st. If the sweep is off for the whole of those two days, that message isn't sent late.

## What it says

Facts about their own posts: the day, the time and the channels of the last one, that nothing is scheduled after it (or that only repeating posts go out then, and it is their last "new" post; or that what is left isn't on a channel that works), how many have gone out in the last 30 days (left out at none, and when a repeating post went out in that time), and one button to the calendar. No offer and no price, which is what keeps it a service message rather than marketing. The email follows the owner's "Success Emails" setting, and its last line links to that.

While the calendar stays empty: the day their last post went out, that nothing has been scheduled since, and the same button.

The button's address is `addPostsPage()` in the config file. Once photos into posts is on, send the owners who have it there.

## Said once

The note in the bell is the record, found again by its first words (`TOLD`, one for each message), so there is no table. It is written before the email goes. Before writing, a container claims the business in Redis for ten minutes and then looks at the bell again, so two containers during a release can't both send. In the worst case:

- Redis is away: nobody is told, and it is tried again half an hour later. The post stays in the 36-hour window, and an empty calendar in its two days.
- The container stops, or the email fails, after the note is written: the note stays and the email is lost. It is never sent again.
- A container is held up for more than ten minutes between its last look at the bell and writing to it: two notes and two emails. Nothing short of that repeats one.
- `TOLD` changes: a business told in the six days before can be told again.

## How posts are counted

A post on several channels at once is one post, though each channel has its own row. Rows saved together for the same time are one. So are rows with the same picture, on the same day (on the clock above), on different channels: posts made from photos are saved one channel at a time, with other words and another time for Facebook than for Instagram, and that feature tells the owner it is one post. Two things it can't see: a pair whose halves the owner has moved to different days counts as two, and two separate posts with the same picture on the same day on two channels count as one.

One that is out on one channel and still to come on another has gone out, and isn't in "more are scheduled" (`countMore`).

## Your posts so far

Plan and usage says, under the plan and its buttons, how many posts have gone out, on how many channels and how many more are scheduled (`GET /ours/posts-so-far`). It shows nothing until one has gone out, and doesn't need the setting. One deleted here since still counts: it did go out, and removing a channel deletes all of its posts. "More are scheduled" leaves out posts waiting on a channel that is off or needs signing in again.

A repeating post is one row with its first date, and nothing keeps a full record of each time it went out (`OursPostSend` is cleared when the owner saves the post again), so repeating posts are in none of the counts. While one is repeating the line says "Repeating posts aren’t counted." When one has gone out and no longer repeats, the total would be too low without a word about it, so nothing is shown.

Tests: `running.low.spec.ts`, and `running.low.db.spec.ts`, which needs `OURS_PLAN_TEST_DATABASE_URL`.
