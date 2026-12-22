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
| Videos | `ours/month/month.video.ts` | Joins a video idea's cards into an MP4 with ffmpeg, each part coming in after the last |

The three makers get the same facts, the same rules on truth and the same notes on writing (`month.prompts.ts`), so comparing them is fair:

- **`code`** (`anthropic.month.maker.ts`): our own fixed steps on the Messages API. Plan, write, check every claim, edit the month as a whole, check what changed, draw. One retry to put a broken rule right, then the piece is left out.
- **`managed`** (`managed.month.maker.ts`): one Claude Managed Agents session. The agent decides how to work, runs our checks itself as a program in its sandbox, looks at its own drawings, and is sent back by a separate grader until the month meets a rubric. It has file and shell tools only: no internet, no tool of ours, no helpers, and a hard budget. What it hands in goes through our checks and the Checker like any other month. The session and its files are deleted afterwards, because Anthropic keeps them until they are.
- **`demo`**: free, labelled, used when there is no key.

Neither AI version can approve, schedule or publish. That stays with the owner.

## Rules it keeps

- Facts come only from what the business has said and the owner confirmed. General advice is allowed, because it is what makes a page worth following, but each idea lists the advice it relies on so the owner can check it.
- The hard rules run last, whoever wrote the month. The Checker's doubts are shown to the owner; they don't delete a post by themselves.
- Pictures are drawn cards or the owner's own photos. No realistic AI pictures of work that didn't happen.
- The AI describes a drawing as SVG. We rebuild it from an allowed list of shapes, numbers and colour names, so nothing else in it is ever drawn or served.
- Every month works with nothing more from the owner. Photos make it better; their absence never leaves a gap.

## Before it can be switched on

- The live container has no ffmpeg. Add it to `ours/deploy/cloudflare/Dockerfile`, or set `OURS_FFMPEG_PATH`, and measure the memory one video takes.
- Opus 5.6 and Sonnet 5.6 need Anthropic's 30-day data retention, and Managed Agents keeps sessions until they are deleted. Check the privacy policy covers whichever version is used.
- Compare the versions on the test set (`ours/eval/README.md`, "A hands-off month") and with real brands, blind.
