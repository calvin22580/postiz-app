# Scheduling from an assistant, after a yes in the chat

Built 23/12/2026 for our own workspace. Off everywhere until a business is
named. Customers' assistants still can't schedule, and everything we tell
customers says so.

## What happens

1. The owner ticks **Schedule the drafts it saves, without you pressing
   Schedule** when they connect the app. Only businesses named in the setting
   see the tick. It's a permission level of its own, so no existing connection
   gains it or is cut off.
2. The assistant saves a draft with `saveDraftsForReview`, as before.
3. `showDraftForApproval` reads the whole draft back as it will be posted:
   words, replies, pictures, channel, settings and UK time. If nothing stands
   in the way it adds a code for exactly that version.
4. The assistant shows all of it to the owner and waits for their yes.
5. `scheduleApprovedDraft` takes the code and repeats the channel, time and
   opening words, so an app that asks before a tool runs shows the owner
   something they can check. The draft is saved through the calendar editor's
   own service, with its plan limits, Page holds and stale-copy checks.
6. The owner and whoever connected the app get an email at once, and the
   business gets a note in the app, with how to stop the post.

## What the server can't check

It can't see the chat. It can't tell whether the owner read the draft, or said
yes, or whether the assistant asked. It only knows that this connection read
the draft first. So this is a standing permission, and no message of ours says
"you approved this". What limits it:

- the tick, given once by a signed-in member
- a code that works for one version, one connection and one day
- only drafts that connection saved itself, one go at each
- at least 15 minutes ahead, up to 30 posts a day for the business
- only the platforms named, never a repeating post, one with an automation or
  a follow-up comment (its own, or one set on the channel for all its posts), or
  one that links to another post by its id
- words that would be posted exactly as shown: a draft is refused if it would
  be posted with formatting codes showing, HTML or markdown (`**bold**`)
- pictures and videos only from the media library, once finished processing,
  because a file elsewhere could change after it was shown
- the email and the note each time, and a row in `ours_connector_post`: which
  connection, who allowed it, the app's name, when it was shown and scheduled,
  and a hash of what was shown (the draft's part of the tool's answer, without
  the business and the code)

An app's name is whatever it called itself when it registered.

## Settings

| Setting | Value |
| --- | --- |
| `OURS_MCP_CONNECTOR_SCHEDULE` | Workspace ids, comma separated. Unset: the tick, the levels and both tools don't exist. There is no value for "every business" on purpose. |
| `OURS_MCP_CONNECTOR_SCHEDULE_PLATFORMS` | Platforms it works on, for example `facebook`. Unset: none. Leave out `x`, where each post costs money, and `tiktok`, whose rules need its own posting panel. |

To switch it on (Calvin's word first): set both in
`ours/deploy/cloudflare/wrangler.jsonc`, deploy, then connect the assistant
again and tick the box. Drafts saved before that can't be scheduled from the
chat: schedule them in the calendar, or delete them and save them again.

To switch it off without cutting the connection, set the first setting to
`none`: both tools then refuse. Removing it takes the levels away, so those
connections have to sign in again. Posts already scheduled stay scheduled.
Disconnecting the app stops it scheduling more; it doesn't stop posts already
scheduled. Only the member who connected an app can disconnect it. An owner who
didn't can delete the post in the calendar, or remove that member from the team,
which ends their connections.

A deploy adds the `ours_connector_post` table even while this is off.

## Before any customer gets it

This is a later step and Calvin's decision. Don't just add customers' ids.

- Approve on our own page: the assistant sends a link, and the signed-in owner
  presses Approve there. Then "nothing goes out without your approval" stays
  true, and the server can prove it.
- An hour's notice instead of 15 minutes, a pause switch, sign-ins that run
  out, and only apps from verified domains.
- Offer to unschedule waiting posts when an app is disconnected.
- Change the wording below. Privacy and terms need Calvin's yes on the exact
  words, and the privacy page also waits for Meta's review.

Wording that says an assistant can't schedule or publish, true for customers
today:

| Where | File |
| --- | --- |
| Privacy policy ("It can never publish or schedule a post.") | `apps/frontend/src/ours/legal/privacy.policy.tsx`, copied to `ours/site/public/privacy` |
| Terms, on approval and assistants | `apps/frontend/src/ours/legal/terms.of.service.tsx`, copied to `ours/site/public/terms` |
| kanosena.com guides and prompts for each assistant | `ours/site/pages/assistants.mjs`, copied to `ours/site/public/ai-assistants` |
| The app's own guide and prompts | `apps/frontend/src/ours/connector/assistant.setup.ts`, `connector.setup.tsx`, `connector.page.tsx` (`/connect-claude`, `/ai-assistants.html`, `/ai-assistants.txt`) |
| Consent screen | `apps/frontend/src/ours/connector/consent.page.tsx` (already changes with the tick) |
| Connector instructions and tool descriptions | `libraries/nestjs-libraries/src/ours/connector/connector.tools.ts` (already change with the level) |
| Claude and ChatGPT packages and review cases | `ours/assistant-distribution` (`SKILL.md`, `plugin-readme.md`, `generate.mjs`, `review.json`) |
| Directory listing copy | `ours/docs/assistant-directories.md`, and the submission pack |

The directory listings describe the connector without these two tools. That
stays right while only our own workspace has them: a reviewer's connection
never lists them. Declare both before a customer or a reviewer could.
