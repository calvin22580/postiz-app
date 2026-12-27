# The owner's sign-off for a team member's posts

Off by default. `OURS_SIGN_OFF=true` for the backend switches it on. It also
needs `OURS_TEAM_INVITES=true`: without team invitations no screen asks for it.

The owner chooses, person by person in Settings, Teams, whose posts they want
to see first. What that person writes waits in Approvals until the owner says
yes, with notes back and forth on the post.

## What it promises

A waiting post never goes out, by any route.

A waiting post is a draft (`Post.state`), which nothing sends: the worker loads
only queued posts. `OursSignOffRequest` says that it waits, and for whom. So the
promise comes down to one thing: who can put a post in the queue. Two checks in
`libraries/nestjs-libraries/src/ours/sign-off/sign.off.ts` decide that, each in
the same transaction as the write:

| Write | Check | Reached from |
|-------|-------|--------------|
| `createOrUpdatePost` | `holdForSignOff`, in `prepareCalendarWrite` | the editor, the public API, AI assistants, the weekly posts, anything that saves a post |
| a stored post put in the queue by a new state or date | `assertSignedOff`, in `standardSchedule` | dragging in the calendar, `PUT /public/v1/posts/:id/status` and its date route |

A draft save can't get round them. When a waiting post is saved with its parts in
another order, or replaced by new ones, its request and notes move to the new
main post (`follow`), whoever saved it. A new date alone never queues a draft.

They fail closed. A route says who is asking with `writes(target, userId)`,
taken from the session and never from the request. While the owner checks
anyone's posts, a write that says nothing can leave only drafts: that is the
public API, AI assistants, and any route somebody adds later and forgets this
page. `OURS_ALLOW_DIRECT_POSTING=true` doesn't change that.

**Adding a route that schedules posts:** mark each post with `writes` and the
signed-in person's id, or it is refused in these businesses. **Adding a route
that publishes without saving a post** (as an automatic comment does): list it in
`OWNER_ONLY` (`apps/backend/src/ours/sign.off.guard.ts`).

## Who can do what

| | The owner | Someone whose posts wait | The rest of the team, admins too |
|---|---|---|---|
| Schedule or Post now | as before | becomes a draft that waits | as before |
| Schedule a waiting post | yes, which approves it as they saved it | sends it again | no |
| Change a waiting post | yes | yes, and it goes on waiting | yes, as a draft |
| Change a scheduled post | as before | it comes off the schedule and waits, one channel at a time: a channel they didn't change stays | as before |
| Drag a scheduled post | as before | no: they're told to open it and send it again | as before |
| Change a post that has gone out | as before | no | as before |
| Weekly posts, automatic comments and replies, invitations | as before | no | as before |
| Choose whose posts wait | yes | no | no |

- Approve in the list is a calendar save by the owner
  (`CalendarService.createPost`), so plan limits, switched-off channels and
  passed dates are checked as they are for Schedule. It names the version the
  owner saw: a post changed since then answers 409 and the list reloads.
- "Ask for a change" needs a note. The post stays a draft, the member sends it
  again when it is ready.
- "Take it back" makes it an ordinary draft. So does Save as draft in the
  editor by the person who sent it. Both still work once nobody checks them:
  what they sent before goes on waiting until the owner answers or they take it
  back.
- A post sent with Post now goes out as soon as it is approved. One whose time
  has passed is offered as "Approve and post now".
- A post for several channels is one card, unless something differs between
  them. Each channel's post is approved on its own, one after another.

## Plans

Choosing someone needs a plan with `teamMembers` (Team, Pro and Ultimate). A
choice made earlier goes on being kept on any plan, and can always be turned off.

## Emails

Sent by a check every minute in the backend, once each, and never with the
post's own words in them:

- to the owner, when posts have been waiting for five minutes (one email for
  all of them);
- to the owner, once, when a waiting post is due within three hours;
- to the other person, five minutes after a note.

An email the provider turns away is tried again for an hour. One it doesn't
answer in time isn't, because it may still arrive. A note or a request more than
a day old is never emailed about. The due-soon reminder is tried once.

## Switching it off again

While the setting is off nothing is checked, nothing about it shows, and posts
that were waiting are ordinary drafts that anyone in the team can schedule. The
choices and requests are kept, and count again if it is switched back on. Tell
owners who use it first.

## Data

Three tables: `ours_sign_off_member`, `ours_sign_off_request` and
`ours_sign_off_note`. A release that adds them needs a database backup first.
They go with the business's data, and a channel's requests and notes with the
channel (`ErasureRepository`).

## Tests

- `apps/backend/src/ours/sign.off.db.spec.ts`: every route, on PostgreSQL
  (needs `OURS_PLAN_TEST_DATABASE_URL`).
- `sign.off.guard.spec.ts`, `sign.off.email.spec.ts`, `sign.off.hooks.spec.ts`.
- `ours/e2e/tests/sign-off.spec.ts`: an owner and a team member, in the browser
  (the command is in `FORK_RULES.md`).
