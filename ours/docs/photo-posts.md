# Photos into posts

An owner chooses a pile of photos, presses "Create and schedule", and gets a post a day on their own channels. Built 27/12/2026, off by default. Asked for by Calvin the same day: a busy plumber should be able to do it in seconds, without a second thought.

## What the owner sees

1. **A bar above the calendar**, "Turn your photos into posts", and "Photo posts" in the menu (`/photo-posts`).
2. **Their photos**, uploading while they look, and a box for a few words that can stay empty. One line says where the posts go and how often, with the Pages by name when there is more than one on a platform. The channels are those of their last pile. One of those that can't be used now is named, and we never fall back to one they left out: with none left, they choose. "Change" opens the rest, with "Ask me before every post" for an owner who wants to read each one first (off to begin with; their last pile's choice is remembered, also for an app that doesn't send it).
3. **"Create and schedule."** While the photos are still being sent they can open any other page of the app: the photos carry on, a message says when they are in, and if it didn't work the photos, the note and the choices wait on "Photo posts". Closing the tab asks first. After that they can close the page. The bell says when it's done, with a link when a post waits for them.
4. **"Needs you"**, above the list: anything we weren't sure of waits, with its whole photos, one question and one button. A question is answered in a few words and "Write my post". Whatever they typed, the post then comes back written and waits for one press of "Schedule": there is no end to the ways of saying "not yet", so no answer schedules anything.
5. **The list**, in the order they go out: each post, its photos, its days, "Written by AI" (the privacy policy promises that label; not in a demo), and "Read it in full", or "Read the words for Facebook and Instagram" when each has its own. When the owner's note names a day, month, holiday or time that no post mentions, a line above the list says which. A post that isn't on one of the chosen channels says so and why, once above the list when several miss it for the same reason, with a button to try that channel again: it goes out there in the words, and without the photos, the owner has since changed in the calendar. Photos are shown as they go out, cropped to fit where that was needed. "Undo all" takes every one back.
6. **"Not used"**: near copies, blurred photos, pictures that aren't of the work, and photos already in a post made here (the same file, however long ago) or in one of the last three months of posts (told by how the whole photo looks, however it was saved, since the month keeps photos of its own; two photos from one spot, before and after, are two); we can't tell for posts made by hand. They ask nothing of the owner, who can still press "Use it anyway", with or without a few words, and then reads the post before it is scheduled. Without any, their first note is used. When the same photos are sent twice before the first are written, the second ones wait here with their words. A photo that waits under "Needs you" and has gone into another post since says so before it is posted again. The writer reads what the earlier posts said about the photo, so it can say something new.

A business we know nothing about is asked one question first: what it does.

## The rules no model decides

- **Pressing the button is the owner's yes.** So nothing goes out before the next day in their time zone, and everything can be undone until it does. They read the whole list, not a sample.
- **It waits for the owner** when either model sees a child, a number plate, a house number or address, a private document, or a date the camera printed in a photo; something unsafe, such as bare wires; a fault in the finished work that a customer would see at a glance, such as torn icing; a face that can be recognised, unless they switched that off; or a photo it can't make out. Everything they saw is named together, because one yes covers all of it. We can't cover up part of a photo. After an answer the post waits for a press, with everything we had named said again, also when a model misses it the second time. A photo that waited in an earlier pile waits again in a later one, until the owner has pressed for it once (the same file, however long ago). It also waits when either model said nothing about one of its photos, and every post waits when they ticked "Ask me before every post". A photo we couldn't open, or too small to post, is never in a post.
- **Days and times come only from the owner's note.** Both models are told when the posts go out. "Quiz every Tuesday 8pm" stays; a single date ("New Year's Eve, music from 9pm") is left out, as a post that waited for the owner could go out after it, and the line above the list says so; a day or season from a photo or the business's facts doesn't.
- **Words are checked twice.** A second model checks each text against the photo and what we know of the business. Our own check then removes a text with a price, a number or one of the claims it knows (`caption.grounding.ts`, and `WORDED_CLAIM` here for "half price", "lifetime warranty", "Gas Safe" and the like) that nobody gave us. A price or a percentage has to be the very one in the facts, and a number of 100 or more a number of its own there, not a part of a phone number. A text the checker both passed and refused is refused. A claim in other words is only caught by the second model. A post with no text left waits for the owner.
- **Only the calendar schedules.** Posts go through the same checks, plan limits and save as any other post, and never on a day one of the chosen channels already has a post, or one of the owner's month of posts is waiting to go out there: for their yes, or for the paid plan after they said yes in a trial (`MonthService.dueOn`). The days of a post that repeats are kept free too, unless that would put these off by more than four weeks (a post every day). With fewer than one a day, they keep that distance from every photo post already in the calendar on the same channels, answers to questions included. The copies of a post for several channels belong together, so changing one in the calendar asks about the others.
- **Copies are cleaned.** Unless the file has nothing to clean, posts carry a copy without the camera's details (which can hold the location), the right way up, in a shape every feed takes. The models look at the photo in that shape. Google Business Profile shows only the first photo, so its words are about that one.
- **Channels that need choices of their own** (TikTok, Pinterest, Discord and so on) aren't offered: "Post to this one from the calendar".
- **Without an Anthropic key it is a labelled demo**, and only the Sandbox channel can be chosen.

## How it works

`PhotoPostsService` (`libraries/nestjs-libraries/src/ours/photo-posts/`) saves the batch in `OursPhotoBatch` and answers at once. The run then writes, checks and schedules. With business learning on, what we know of the business holds what the owner confirmed, without what they turned down and without anything that ends (`business-learning.md`; not tried on the real AI together). A price, number or claim that only one of those confirmed facts has is still taken out of a post, because it could be about another job. At most six batches are written at the same time, all businesses together; the others wait their turn. A save the calendar was too busy to take is tried twice more. The run keeps a sign of life every minute. If the app restarts, another run picks the batch up within a few minutes and never schedules a post twice (`calendarSaveId`). Photos nobody finished within a day are not scheduled any more. An "Undo all" that was cut short is finished by the same sweep, with the answers to its questions, and leaves what the owner has scheduled by hand since. When the answer to a question couldn't be written, the question is asked again. Deleting a business deletes its batches (`erasure.repository.ts`).

### The calls

The website and the phone apps make the same ones. All need a signed-in person, and the business comes from the session.

| Call | What it does |
|---|---|
| `GET /ours/photo-posts` | `{ on: false }`, or the channels (each with `why` when it can't be used, `chosen` as for the last posts, also when it can't be used now, and then `missing`: say so by the button), the usual choices, `next` (the day the first post would go out with them, `YYYY-MM-DD`, or null) and the last six piles in short, with any older one that waits for the owner or still has posts to go out. The posts and questions of their answers are counted. Ask for a channel when none of those `chosen` works. |
| `POST /ours/photo-posts` | Starts a batch. The app makes `id` (UUID v4) first and sends the same one until it is answered: the same id with the same request is the same batch. `media` holds media library ids, up to 20. Only JPEG, PNG and WebP. Optional: `note`, `about`, `channels` (without it those of the last pile; 400 when none of them works, and when only some do, each post says which it isn't scheduled on and can be tried there again), `everyDays` (1, 2 or 7), `askPeople`, `askAll` (every post waits), `replaces`, `instead` (an earlier batch of the same photos whose answer was lost, when the owner has changed something since: it is undone once this one can be made, and stays when this one is refused, as it is with 409 once the owner has approved, answered, left out or changed one of its posts). With `replaces`, `media` holds photos of that post only, and `channels`, `everyDays`, `askPeople` and `askAll` are those of the first batch unless sent; 404 or 409 when that post isn't waiting, and nothing is made. |
| `GET /ours/photo-posts/:id` | The batch: `state` is `writing`, `done`, `failed` or `undone`. Dates and words are read from the calendar, so a change made there shows here. `again` lists the batches with which the owner answered one of its questions, by id, without any that were undone: show their posts with these. A waiting post's `held` has a `reason`, `question: true` when it needs words, and `unused: true` for a photo we left out that needs no answer. To use such a photo, send it again with `replaces` when `question` is true, and schedule it when it isn't: its words are written already. The post of an answer always waits like that. `replaces` is the first batch's id in such an answer, otherwise null (always null in the short list). |
| `POST /ours/photo-posts/:id/undo` | Takes back every post that hasn't gone out, those of the batches in `again` included. `gone` counts those that had. 503 when one wouldn't come off the calendar: ask the owner to press it again. Until then the batch is `undone` with `still` above 0. |
| `POST /ours/photo-posts/:id/posts/:key/schedule` | Schedules a post that waited. |
| `POST /ours/photo-posts/:id/posts/:key/leave` | Leaves it out. 503 as for undo. |

After no answer to a start, ask for the batch by its `id` before sending anything changed: it may have arrived.

Answers other than success: 400 (`message` says what to put right), 402 (the plan's posts are used up), 403 (no active plan, or our own cost limit for the business is reached), 404 (off, or not theirs), 409 (sent another way, or changed a moment ago), 429 (three piles, or twenty answers, are still being written), 503 (a model without a price is set, so nothing is written).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OURS_PHOTO_POSTS` | off | `true` shows the screen and opens the calls. |
| `OURS_PHOTO_POSTS_CUSTOMER_MAX_USD` | 4 | The most the AI may cost one business in 28 days. `0` stops all writing. |
| `OURS_PHOTO_POSTS_MODEL` | `claude-opus-5-6` | Looks at the photos and writes. Needs a price in `ai.pricing.ts`, as the limit depends on it. |
| `OURS_PHOTO_POSTS_CHECK_MODEL` | `claude-sonnet-5-6` | Checks. |

## What it costs

Measured on 28/12/2026, the third time, with 50 real photos of five made-up businesses (`ours/eval/photo-posts`): US$0.10 for 6 photos on one channel, US$0.30 for 16 on two, in 30 to 104 seconds a pile. Every call that answers is logged against the business (`photo-posts` and `photo-posts-check` in `ours/scripts/ai-cost-summary.mjs`). An answer that breaks off is logged with what the AI had reported by then: all of the reading, little of the writing. A batch undone while it is written counts against both limits until the AI has ended. US$4 is about 11 full batches in 28 days. Read strictly, 20 of the 23 posts it scheduled without asking were good enough to go out unread (18 of 29 the first time, 13 of 15 the second), with nothing made up, and 17 of its 18 questions were worth asking. The instructions changed a little after that: look harder for faults, no town a job wasn't said to be in, more varied Google posts, Google's words about its one photo. That hasn't been tried on the real AI.

## Switching on

Only with the owner's word on each of these:

1. That one press counts as the customer's yes.
2. Which plans get it. **Decided by Calvin on 28/12/2026: all four plans, and free trials.** The code gives it to every active plan, trials included.
3. The new words customers read, and a line in the privacy policy: photos chosen here are sent to Anthropic to write the posts.
4. The free trial's post limit, once it is on: posts taken back by "Undo all" must not count as used (`PlanService.giveBackUndone`, from pull request 297, called in `takeBack` with the ids it removed). A post over a plan's limit waits under "Needs you" with the plan's own words.
5. That the posts are good enough to go out unread. Three paid runs on the same 50 photos, read strictly: "What it costs" above.

Then:

1. Take a database backup: there is a new table, `OursPhotoBatch`.
2. Store the key: `pnpm exec wrangler secret put ANTHROPIC_API_KEY`. Weekly posts and every other AI feature that is on stop being demos at the same moment, so check those first.
3. Merge the pull request that puts `"OURS_PHOTO_POSTS": "true"` in `ours/deploy/cloudflare/wrangler.jsonc`, with the privacy policy's words. From then on every deploy from `main` needs the key and the confirmation, so merge it only on release day. Set the legal pages' date (`legal.defaults.json`) to that day and rebuild the website's copy.
4. Deploy with `PHOTO_POSTS_CONFIRMED=true` beside the usual confirmations. The release check refuses the setting without it, and refuses it without the key.

### The check on release day

About five minutes and US$0.10, in our own workspace on the live app. The posts are real, so finish with "Undo all". Nothing can go out before the next day.

Take three photos of your own, with no people: something you made or did, almost the same photo again, and one with a car number plate that can be read.

1. Open the calendar. The yellow bar "Turn your photos into posts" is above it, and "Photo posts" is in the menu.
2. Press the bar and choose the three photos. Press "Change" and leave only one channel ticked, our Facebook Page.
3. Press "Create and schedule", and leave the page.
4. Within about two minutes the bell says how many posts are scheduled. Open "Photo posts".
5. At least one post is listed for tomorrow or later, with its own photo, words about what is really in it, and "Written by AI". It must not say "Example posts" anywhere.
6. The number plate is under "Needs you", and not in the calendar. The near copy is under "Not used", or in the same post as the first photo.
7. Open the calendar: the same post is there, on the same day and channel, and our other scheduled posts haven't moved.
8. Go back and press "Undo all", then "Yes, undo all". The posts have left the calendar, and our other scheduled posts are still there.
9. `node ours/scripts/ai-cost-summary.mjs --days 1` shows `photo-posts` and `photo-posts-check`, under US$0.20 together.
10. `https://app.kanosena.com/privacy.html` and `https://kanosena.com/privacy/` both say "Photos to posts".

**Switch it off again if** a post is dated today, the number plate post is scheduled by itself, a post is scheduled twice or on a channel that wasn't ticked, "Undo all" leaves a post in the calendar or takes one that isn't from the photos, words name a price, a customer or a fact nobody gave, or the page says "Example posts". Words that are only dull, or "We couldn't write your posts, so nothing was scheduled" once, are not reasons: try again first.

**The quickest stop** is to switch the live key off in Anthropic's console: no new photos are looked at or written about, and no deploy is needed. The month of posts uses the same key, so it stops too while it is on: a day an owner says they are closed is then not checked against their approved posts. Posts written already can still be scheduled: a pile that is past its writing carries on, and an owner can still press "Schedule" on one that waits. Then go back properly:

**Going back:** take the setting out and delete the key (`wrangler secret delete ANTHROPIC_API_KEY`), then deploy without the confirmation. Leave the key where it is if the month of posts (`OURS_MONTH`) stays on: it uses the same one. Posts already scheduled stay in the calendar and still go out.

## Trying it without paid AI

`ours/e2e/stand-in-ai.mjs` answers in place of Claude, for four made-up businesses. Its first lines say how to start it and which words in the note make things go wrong. Remove any `ANTHROPIC_` variable of your own from the shell that starts the backend, or it may reach the real service. The browser tests:

`cd ours/e2e && E2E_PHOTO_POSTS=on pnpm exec playwright test photo-posts`

## From ChatGPT and Claude (not built)

The assistants can hand files to a connector: ChatGPT through [`openai/fileParams`](https://developers.openai.com/apps-sdk/reference.md), Claude through [file uploads for connectors](https://claude.com/docs/connectors/building/files.md). One tool could upload the photos and call `PhotoPostsService.start`. It waits for three things: both plugins' first submissions, which mustn't change; the owner's yes to customers scheduling, not only drafting, from an assistant; and a fix for [uploads in ChatGPT's phone app](https://community.openai.com/t/mcp-file-uploads-broken-on-mobile-app/1372060).
