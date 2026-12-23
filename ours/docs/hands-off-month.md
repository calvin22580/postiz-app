# A hands-off month of posts

An owner asks for a month, and gets four weeks of posts for their text and video channels, with every picture and video finished, ready to approve in one go. Decided by the owner of Kanosena on 22/12/2026: one month at a time is part of the £29 plan, and it should need as little as possible from the customer.

**State:** the parts that write, check and draw a month are built and off. Nothing in the app calls them yet. The screen, the tables and the approval come next, in their own pull requests. `OURS_MONTH=true` will switch the feature on; until then nothing changes for customers.

## How a month is made

| Part | File | What it does |
| --- | --- | --- |
| The plan of a month | `ours/month/month.plan.ts` | Four weeks from a Monday, 14 ideas, 3 videos (6 when TikTok or YouTube is one of the channels), at most three channels. The caption platforms plus the video-only ones |
| Makers | `ours/month/makers/` | One adapter (`MonthMaker`) with three versions, below |
| Checks | `ours/month/month.check.ts` | The same hard rules as weekly captions, on posts, pictures and videos, and notes on what makes a page dull (repeated openings, near copies, machine wording) |
| Cards | `ours/month/month.card.ts` | Draws a card from its words, a small drawing or the owner's photo, in the business's colours |
| Videos | `ours/month/month.video.ts` | Turns a video idea's cards into an MP4 with ffmpeg, one scene at a time, each part coming in after the last. The owner's photo moves slowly under the words, or a short clip made from it plays there |

The three makers get the same facts, the same rules on truth and the same notes on writing (`month.prompts.ts`), so comparing them is fair:

- **`anthropic`** (`anthropic.month.maker.ts`, `--maker code` in the test runner): our own fixed steps on the Messages API. Plan, write, check every claim, edit the month as a whole, check what changed, draw, then look at the drawings and redraw the ones that failed. One retry to put a broken rule right, then the piece is left out. Once the posts are written and paid for, a later step that fails (the fact check, an edit, the drawings) never loses them: the month goes on and says what wasn't done, as a doubt for the owner. A month with nothing left in it is an error.
- **`managed`** (`managed.month.maker.ts`): one Claude Managed Agents session. The agent decides how to work, runs our checks itself as a program in its sandbox (`ours/eval/month/check.ts`, which also lays out its drawings, cards and video scenes for it to look at), and is sent back by a separate grader until the month meets a rubric. It has file and shell tools only: no internet, no tool of ours, no helpers, and a hard budget. What it hands in goes through our checks and the Checker like any other month. The session and its files are deleted afterwards, because Anthropic keeps them until they are. The one exception is a month we couldn't read: that session is kept, and its id is in the error.
- **`demo`**: free, labelled, used when there is no key.

Neither AI version can approve, schedule or publish. That stays with the owner.

## What makes a month worth reading

A blind practice round on 22/12/2026 showed what weekly posts get wrong: every post built the same way, website wording, no news and nobody talking. So both AI versions:

- are planned round the owner's own news, told in the days after it arrives, in nearly their own words. One photo and one line a week is worth more than any instruction we write, so the app should ask for that and nothing else;
- are a mix: everything the business sells, does and is proud of turns up, no more than four of the 14 ideas are advice, and the rest are good company (the trade, the place, the season). At least five are ones only it could post, and at most one is about something it doesn't do;
- copy the habits of the business's earlier posts (sentence length, openings, emoji, sign-offs), never their facts. Those habits win over our own rules about shapes and style;
- say it and stop: a last line that only rounds off or winks goes;
- never give the owner a view or a piece of disputed advice they haven't given. A month asks the owner instead;
- put dated things first, and fill the rest with posts that are good at any time;
- give each idea a shape (`MONTH_SHAPES`): a single line, a tip, a notice, a list. No shape more than four times, or twice running;
- keep to one idea a post, with prices leading only now and then, and rewrite any line a competitor could post unchanged.

The mix took several rounds to find, all written for free and marked blind on made-up businesses:

1. The first months won all six head-to-heads against today's weekly writer, but 55 of 99 posts said nothing about the business.
2. The second tied nearly every post to it (18 of 99 said nothing), and judges found those months duller and preferred the first ones.
3. The third asked for both, and wrote each month twice: from the facts alone, and with one short note a week from the owner. The months with the notes took 23 of 24 votes. Judges could still tell that a machine had written every month.
4. The fourth used real businesses, with their own earlier posts to learn from. The writers found that our general rules pulled a business away from how it really writes, so its own habits now come first.

The numbers are the checks' job, not the writer's: writers told to keep ten counts at once spent more effort counting than reading. The checks count shapes, openings, endings, closing questions, prices and posts that say how to get in touch, list the facts no post uses, and notice a channel with no post, a missing drawing or a card that repeats its post, and pass what they find to the editing step. These are notes: they never remove a post.

## Rules it keeps

- Facts come only from what the business has said and the owner confirmed. General advice is allowed, because it is what makes a page worth following, but each idea lists the advice it relies on so the owner can check it.
- A fact with a last day (`trueUntil`: an offer, an event) is never used after it. An earlier post can only take something away: if one says the phone is down, the month doesn't send people to it and the owner is asked.
- The hard rules run last, whoever wrote the month. The Checker's doubts are shown to the owner; they don't delete a post by themselves.
- Pictures are drawn cards or the owner's own photos. No realistic AI pictures of work that didn't happen.
- The AI describes a drawing as SVG. We rebuild it from an allowed list of shapes, numbers and colour names, so nothing else in it is ever drawn or served.
- A photo is left out when its note mentions a customer's face, name, number or screen.
- When the facts don't say something a customer needs (order ahead? what time?), the post says to ask first, and the owner is asked.
- Every month works with nothing more from the owner. Photos make it better; their absence never leaves a gap.

## What it can cost

Both AI versions take a limit in US dollars for one month. Our own steps give each call only as much room as the money left can pay for, and don't start one that would have too little. A Managed Agents session has it as its budget, less a dollar, because the request that crosses a budget still finishes and our own fact check comes after it. A call that broke off counts as all it could have cost. A session is asked for once only, so a lost reply can't start a second one. A model without a known price counts as the dearest one we know. Every maker returns what it spent whether it worked or not: the writer's calls, the Checker's calls (logged as `month-check`), and what a session costs beyond its tokens.

## Before it can be switched on

- The live container has no ffmpeg. Add it to `ours/deploy/cloudflare/Dockerfile`, or set `OURS_FFMPEG_PATH`, and look at the memory: making a 19-second video took 393 MB for ffmpeg and about 120 MB for Node on 23/12/2026, and about as many seconds as it runs. Make one at a time.
- Opus 5.6 and Sonnet 5.6 need Anthropic's 30-day data retention, and Managed Agents keeps sessions until they are deleted. Check the privacy policy covers whichever version is used.
- Compare the versions on the test set (`ours/eval/README.md`, "A hands-off month") and with real brands, blind.
