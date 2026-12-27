# Approving posts by a link

Lets an owner send a client, partner or manager a private link to the week's waiting posts. They approve each one or ask for a change, without an account. Built 24/12/2026, off by default. It sends no emails and uses no AI: the owner copies the link and sends it themselves.

## What people see

1. **The owner**, on the weekly posts screen, "Ask someone else to approve": types who it's for, ticks the posts that person may approve (none is ticked for them) and makes a link. The button says how many, and the line above it says that a yes publishes without asking the owner again. The link and its code are shown once. Below, each link says whether it has been opened, how many posts were approved, what the person asked to change, and which posts it covers and where each one goes, and which posts changed since they were shared. Each changed post has its own tick, with the same words about what a yes does. "Switch off" stops a link straight away.
2. **The person with the link**, on `/p/approve`: types their name and the code, then sees the posts on that link: picture, words, channel and time. **Approve** asks "Publish this on … on …?" and only "Yes, approve it" approves. **Ask for a change** sends a note; another one joins it until the post has been changed. Posts the AI wrote say so, as on the owner's screen.
3. **The owner again**: a notification in the app for each answer (no email), and the notes beside the link.

## What makes a yes a real yes

- **Opening the link does nothing.** The page asks the API for nothing until the code is typed, and every address in the API is POST only. A mail scanner, a link preview or a forwarded link can't approve or even see a post.
- **Two things are needed**, sent apart: a link nobody can guess (43 random characters) and an 8-character code. Ten wrong codes stop the link for good, and one network can send 300 requests an hour to each address. The table keeps only hashes, and the code's hash needs the token, so a copy of the table opens nothing.
- **The token is after the `#`**, so browsers don't send it to any server when the page opens. After that it goes in the body of each request, never in an address, so it isn't in our logs. Sentry isn't set up on the live site. If it ever is, it can keep request bodies: leave these addresses out of it first.
- **A post at a time, with a question first**, naming the channel and time. The button waits until the picture has loaded.
- **Only what the owner shared.** The link keeps the version of each post the owner ticked. Any change afterwards (words, picture, brand kit, by anyone, the owner included) means it can't be approved by the link, and the person can't read the new words, until the person who made the link shares the new version. (If the owner approves it themselves in the app instead, the page shows what was approved.) Sharing again never changes where a post goes: that was settled when the link was made, and another channel needs a new link.
- **Only what they saw.** Approving goes through `CaptionService.approve`, the same call as the app's own button: the version shown is sent back, and a post changed since is refused. The plan's limits apply too, by the same policy on the route.
- **Only the posts on the link**, on the channels the owner chose when making it. Nothing else about the business can be read. A rejected post, or a week that has been replaced, disappears from the link.
- **It ends by itself** when the last of its posts is due, when it is switched off, and when the person who made it leaves the team, closes their account or stops being an admin. Every dead link gives the same answer.
- **The owner decides who, and for which posts.** Only an owner or admin can make a link. Making one is their approval for that person to say yes to those exact posts on their behalf. The owner isn't asked again when that person says yes: they get a notification, and can still delete the post in Calendar before its time. We can't check that the person is who they say: whoever has both the link and the code can answer, under any name.
- **After a yes, Calendar works as it does for any approved post.** Someone in the team can still edit it there, and the edited post goes out without asking the person with the link again. Their page says when the words have changed (not when only the picture was changed there), and the owner is told all this before sharing. If the post is pulled back (a draft, deleted, failed), their page stops showing what it says.

When the plan or a channel refuses a post, the visitor is told only that it couldn't be scheduled. The owner gets the notification, unless upstream's own plan check (`STRIPE_PUBLISHABLE_KEY`, which we don't set) stops it before it reaches our code. If something fails after a post is scheduled, nobody is told it wasn't: we look again first.

## Where it is

| Part | Place |
|---|---|
| Rules and checks | `libraries/nestjs-libraries/src/ours/approval-links/` |
| API | `apps/backend/src/ours/approval.link.controller.ts`: `/ours/approval-links` (signed in), `/ours/approve-by-link` (the link) |
| Letting the visitor in | `apps/backend/src/ours/approval.link.middleware.ts` |
| Screens | `apps/frontend/src/ours/approval-links/`, page `/p/approve` |
| Tables | `ours_approval_link`, `ours_approval_link_post` (deleted with the account) |

`/p/approve` sits under upstream's public `/p/` addresses, so no upstream file changes.

Browser test: start the usual stack with `OURS_APPROVAL_LINKS=true`, then `cd ours/e2e && E2E_APPROVAL_LINKS=on pnpm exec playwright test approval-links`. The database tests (`approval.link.db.spec.ts`) run when `OURS_PLAN_TEST_DATABASE_URL` names a throwaway database.

## Before switching it on

1. Calvin's yes to someone other than the owner approving posts this way.
2. A line in the privacy policy: we keep the name and any note typed by the person with the link, for the business that sent it, until its account is deleted. The words need Calvin's yes.
3. If photo touch-ups are on too, try one post with the owner's own photo.
4. A finished database backup before the release: it adds two tables. Nothing existing changes.
5. Weekly posts have to be available on the plans being sold. Standard covers scheduling the owner's own posts, so its owners have no weekly posts to share yet.

To switch it off again, remove the variable: every link stops working at once, and what was approved stays approved.

## Not built

- Emailing the link, or a weekly email with it.
- Links for posts the owner writes in Calendar.
- Approving all the posts at once.
