# Content engine: system map

The one place that describes every AI step that writes or checks posts, what it reads, and what it may change. Every content-engine milestone updates this file in the same pull request. If a change doesn't fit this map, change the map first, on purpose.

Design and reasoning: the "Kanosena content engine and brand memory: design" doc (21/11/2026). Milestones are E1 to E7 there.

## Principles

1. **Our code runs the steps; models do one job each.** The engine is a fixed workflow, not an open-ended agent loop. Anthropic's guidance is to start with the simplest tier that works, and to use autonomous agents only for open-ended work. Our steps are known in advance, and the fact check and approval must sit between them. One exception is being measured: a Managed Agents version of the hands-off month, which our checks and the owner's approval still follow.
2. **Facts come only from the sourced business profile, the learned facts the owner has confirmed** (`business-learning.md`, when on) **and our checked UK dates.** Brand memory, results and owner signals change how we choose and phrase. They never add claims.
3. **Nothing is published without the owner's approval.** No AI step can reach the scheduler. Approval stays in `CaptionService.approve` (and `BlogPostService.approve` for blog posts, which only marks the post approved for the owner to copy). It schedules on a Sandbox channel, or with `OURS_REAL_CHANNEL_POSTS=true` on the owner's own channel for the post's platform.
4. **Every step follows the same shape:**
   - an adapter interface with an Anthropic version and a labelled demo version (like `CaptionWriter`), so the app and tests run with no key;
   - structured JSON output (`output_config.format`);
   - its own cost feature name, logged through `AiUsageService.logCall` against the organisation;
   - untrusted input (website text, owner notes) passed as data, never as instructions.
5. **The cheapest model that passes the test set.** Model choice is per step, set in one place, and only changed after a test-set comparison.
6. **Hard rules run last.** `groundCaptions` (numbers, links, handles, claim words) checks every caption after any AI check, whatever the AI said.
7. **Memory is shown to the owner.** Anything the engine learns can be seen, edited, switched off and erased.

## Steps

| Step | Status | Model | Reads | Writes | Cost feature |
| --- | --- | --- | --- | --- | --- |
| Profile reader | Live (M2) | `OURS_AI_MODEL` (Opus 5.5) | Website pages | Business profile, every claim with a source | `business_profile` |
| Business learner: facts | Built, off (business learning) | `OURS_AI_LEARNING_FACTS_MODEL` (Sonnet 5.6), in batches | The pages and posts of the owner's website | Suggested facts in `ours_business_fact`, after `groundFacts`. Used only once the owner says yes | `learning-facts` |
| Business learner: voice | Built, off (business learning) | `OURS_AI_MODEL` (Opus 5.5), one call | A sample of those pages and posts, posts the owner pasted in, lessons already settled | Starting lessons in `ours_brand_memory` after `groundLessons`, and suggested facts about what the business stands for | `learning-voice` |
| Week writer | Live (M3) | `OURS_AI_MODEL` (Opus 5.5) | Profile facts, confirmed learned facts (when on), UK dates, results preferences, brand brief (E4, when on), the style and limits of the week's platforms | Draft captions | `captions` |
| Rewriter | Live (M5) | `OURS_AI_MODEL` (Opus 5.5) | Profile facts, confirmed learned facts (when on), current caption, owner note, brand brief (E4, when on; the note wins), the platform's style and limits | One draft caption | `caption-rewrite` |
| Hard rules | Live (M3) | none (code) | Caption, facts, the platform's limits | Keep or drop | none |
| Owner signals | Live (E1) | none (code) | Owner actions | `ours_brand_signal` | none |
| Checker | Built, off (E2) | `OURS_AI_CHECKER_MODEL` (Sonnet 5.5 until the test set decides) | Captions, profile facts, brand memory `avoid` and `phrases` lessons (E4, when on) | Pass, fix or drop per caption, before the hard rules | `caption-check` |
| Strategist | Planned (E3) | Opus 5.5 | Profile, brand brief, UK dates, results, recent themes | Week plan (ideas and facts) | `captions.plan` |
| Writer | Planned (E3) | Sonnet 5.5 | Week plan, brand brief, platform rules | Draft captions | `captions.write` |
| Memory keeper | Built, off (E4) | `OURS_AI_MEMORY_MODEL` (Haiku 5.5), one structured call | Owner signals since its last run, current lessons | `ours_brand_memory`, only through `MemoryWorkspace`, which checks every change | `memory-update` |
| Blog writer | Built, off (B1) | `OURS_AI_MODEL` (Opus 5.5) | Profile facts, confirmed learned facts (when on), the owner's news for the month, titles of recent posts, brand brief (E4, when on) | One draft blog post (title, search description, sections) and the facts it used | `blog-post`, and `blog-rewrite` for a rewrite (current post and owner note) |
| Blog Checker | Built, off (B1) | `OURS_AI_CHECKER_MODEL` (Sonnet 5.5 until the long-post test set decides) | The post, profile facts, the owner's news, brand memory `avoid` and `phrases` lessons (E4, when on) | Pass, small exact edits, or drop, before the blog hard rules | `blog-check` |
| Photo editor | Built, off (photo touch-ups) | `OURS_PHOTO_EDIT_MODEL` (Google's Nano Banana 3, `gemini-nano-banana-3`, Gemini API; Claude can't edit images) | One of the owner's own photos, a touch-up kind and, for "remove" and "ask", the owner's words | A touched-up copy the owner can choose; never a new photo | `photo-edit` |
| Photo request check | Built, off (photo touch-ups) | `OURS_AI_CHECKER_MODEL` (Sonnet 5.5) | A change the owner asks for in their own words, never the photo | Goes ahead, or refused for one of eight reasons, before the photo editor | `photo-request-check` |
| Photo reader | Built, off (needs photos and the month switched on) | `OURS_AI_MONTH_CHECK_MODEL` (Sonnet 5.6) | A small copy of one of the owner's photos it hasn't seen in that version | What can be seen in it, in a sentence or two, or why it shouldn't be posted | `photo-read` |
| Month makers | Built, off ([hands-off-month.md](hands-off-month.md)) | `OURS_AI_MONTH_MODEL` (Opus 5.6) plans, writes and edits, `OURS_AI_MONTH_DRAW_MODEL` (Sonnet 5.6) draws; or one Managed Agents session on the same model | Confirmed facts, UK dates, tone, lessons, the business's own earlier posts, posts the owner turned down or liked, what the owner's photos show, from the photo reader (the app doesn't pass on the earlier posts or the liked ones yet, only the test runner does), the channels' styles and limits | A month of draft posts with their cards, drawings and video scenes, and what was held back and why | `month` (`month-check` for the Checker's part) |
| Month Checker | Built, off | `OURS_AI_MONTH_CHECK_MODEL` (Sonnet 5.6) | The month and the facts | Doubts, for the editor and the owner, never a deletion; and what the posts say that came from neither the facts nor the owner, which the owner is shown | `month-check` |
| Month news | Built, off | `OURS_AI_MONTH_MODEL` (Opus 5.6) | One line the owner typed during the month, the facts, and the posts still to come as they stand now | One more draft post or the one question that stands in its way, and which posts it makes wrong; an approved one comes off the calendar until the owner has looked | `month` (`month-check` for the Checker's part) |
| Month hard rules | Built, off | none (code) | Posts, cards and scenes, facts, the platform's limits | Keep, put right once, or leave out | none |
| Blog hard rules | Built, off (B1) | none (code) | Title, search description and body, facts | Keep or drop: the caption hard rules over the whole post, a profile fact must be used, and length and placeholder checks | none |

## Platforms

`CAPTION_PLATFORMS` (`caption.plan.ts`) is the one list of platforms a week can be written for: Facebook, Instagram, LinkedIn, X, Threads, Bluesky, Google Business Profile, Pinterest, Tumblr, Mastodon, Telegram and Discord. Each entry holds:

- the posting time and the channel types (provider identifiers) that post to it;
- the character limit, counted with upstream's `countLength`, so an X caption is counted the way X counts it;
- the style line the writer and the rewriter follow;
- the limits `groundCaptions` enforces: the hashtag maximum (Instagram allows five), no links (X, where a post with a link costs US$0.20 to send instead of US$0.015; Google Business Profile; Pinterest) and no phone numbers or email addresses (Google Business Profile, which may remove posts with them).

The styles go in the user message, only for the week's platforms, so the system prompt is the same for every call and stays cached. The order is the fallback order when a plan allows more platforms than the business has connected (`weekPlatforms`), with Facebook, Instagram and LinkedIn first. Adding a platform means one entry here, a graphic size (`GRAPHIC_SIZES`), a demo voice (`DEMO_VOICE`) and a label on the screen; it is never a new step. Blogs, email lists and the video-only channels (YouTube, TikTok) are not on the list; a hands-off month adds those two channels itself (`MONTH_PLATFORMS` in `month.plan.ts`). The test-set runners stay on Facebook, Instagram and LinkedIn so their results stay comparable.

## Entry points

Each entry point requires the owner's decision in the app. The steps before review depend on where the draft came from.

| Entry point | Status | Goes through | Notes |
| --- | --- | --- | --- |
| Weekly posts screen | Live | Week writer, Checker (when on), hard rules | |
| Rewrite on the review screen | Live (M5) | Rewriter, Checker (when on), hard rules | |
| Blog post card on the weekly posts screen | Built, off (B1) | Blog writer, Blog Checker (when on), blog hard rules | Only with `OURS_BLOG_POSTS=true`. One post waits for approval at a time. Approved posts are copied to the website by the owner (HTML or plain text); publishing is B2 |
| Upstream public API, MCP and CLI | Live, limited | None of ours | `assertDirectPostingAllowed` keeps these to upstream drafts; they never reach our review screen |
| Claude or ChatGPT connector | Drafts only | Connector input checks and calendar draft save | Each draft contains one post. The AI assistants page shows partial previews. The owner checks the words, replies, media, destination and time in the calendar editor and schedules there. No assistant tool can approve, schedule or publish. |

## Data

- `ours_business_profile`: the business's main details, each with its source.
- `ours_business_fact` (business learning): one fact each, with its page, quote, the date on the page and the last day it is true. `status` is `suggested`, `confirmed`, `turned-down` or `replaced`; writers get only confirmed facts that are still true. A changed fact is a new row, so an id always means the same words. Runs only with `OURS_BUSINESS_LEARNING=true`. Erased with the organisation.
- `ours_business_reading` (business learning): the latest read of the owner's website: its progress, the pages read (address, title, kind and date, never their text), and who confirmed we may read it. `ours_writing_sample`: posts the owner pasted in for the voice. Both erased with the organisation.
- `ours_caption_week` / `ours_caption_draft`: the week and its drafts. `rejectReason` holds the owner's latest reason.
- `ours_brand_signal` (E1): an append-only log of owner actions, written by code, never by AI. Kinds:
  - `approved`: the scheduled text, and whether the owner had changed it (`edited`);
  - `edited`: the text before and after the owner's own change;
  - `rejected`: the text that was rejected;
  - `reject-reason`: the one-tap reason (`topic`, `tone`, `untrue`, `salesy`, `other`);
  - `restored`: a rejected post brought back;
  - `rewrite`: the text before, the new version (empty if none could be kept), and the owner's note.
  Recording a signal never blocks the owner's action: a failure is logged only. Signals are erased with the organisation.
- `ours_brand_memory` (E4): lessons about how the owner likes posts written and chosen, one row per memory-tool file (`/memories/{voice,phrases,likes,topics,avoid}/<name>.md`). Each cites the signals behind it (`evidence`, `against`: first 8 characters of signal ids). Our code sets the status: evidence minus against of 2 or more is `active` (used in the brief), 1 `tentative`, 0 or less `retired`. At most 30 lessons of 200 characters. `source` owner means the owner wrote or edited it, and the keeper can't change it; `website` means business learning found it in how the owner already writes, with the passages in `examples`, and it counts as two agreeing actions until the owner's own say otherwise; `offAt` means the owner switched it off, and it can't come back. Erased with the organisation.
- `ours_brand_memory_run` (E4): one row per keeper run: the newest signal covered (the next run starts after it), what changed, what was refused and why.
- Brand memory (E4) runs only with `OURS_BRAND_MEMORY=true`. Before a week is written, the keeper runs if there are new signals (Haiku 5.5, one structured call that gets every current lesson and returns the changes; `OURS_MEMORY_KEEPER=memory-tool` swaps in the memory tool version, which the test set compared with it and with a Managed Agents memory store; the labelled demo keeper runs without an AI key). `MemoryWorkspace` refuses paths outside the folders, lessons without real evidence, business details (the caption hard rules plus fact patterns), switched-off lessons and changes to owner lessons; refused changes are dropped (the memory tool version gets them back as tool errors). Accepted changes are saved only when the run ends. If the run fails, writing goes ahead with the lessons as they were. Rewrites read the brief but never run the keeper. The brief is a preference for wording and choice of post, never a source of claims; the Checker and hard rules still check every claim against the profile.
- The owner sees and controls the lessons on "What we've learned" (E5, `/learned`, `BrandMemoryController`). Edited, switched-back-on and owner-written lessons become `source: owner` and are in use straight away; switched-off and deleted ones keep their row (`offAt`, and `deletedAt` for deleted) so `MemoryWorkspace` refuses them if the keeper tries again. Owner text goes through `lessonProblems` too.
- The Checker (E2) runs only with `OURS_CAPTION_CHECKER=true`, after the writer and the rewriter. One call checks a whole week. A fixed caption still goes through the hard rules. If the check call fails, the captions go on to the hard rules unchanged and the failure is logged: the hard rules and the owner's approval still apply.
- `ours_blog_post` (B1): one blog post each, with its status (`WRITING`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `FAILED`), the owner's news for that post (`news`), `title`, `description` (the search description) and `body` (plain text: `## ` headings, `- ` list items, blank lines between paragraphs; turned into HTML only when copied), the facts it used, rewrites used, the version before the AI rewrites (`previous*`, so the owner can go back to it, as for captions), and the reject reason. The owner's news becomes facts with the field `news` for that post only; a post still has to use a profile fact. Owner actions on a post are recorded as signals with platform `blog`, like captions, with only the title and search description as the text so long posts don't swamp the keeper. `openKey` (unique) holds the organisation id while a post is open, so only one can be written or waiting at a time even when two requests race. A post counts towards the plan's monthly `blogPosts` (Starter 2, Growth 4, Pro 8, trial 1) when writing starts and is given back if writing fails; rewrites count towards `rewrites`, at most 3 a post. Erased with the organisation.
- The blog Checker (B1) runs only with `OURS_BLOG_CHECKER=true`. It fixes a post with small exact find-and-replace edits rather than writing it out again; an edit that doesn't match exactly once drops the post. If the check call fails, the post goes on to the blog hard rules unchanged. It stays off until the long-post test set (`ours/eval/blog`) shows it meets the caption Checker's bar.
- `ours_photo` (photo touch-ups): the owner's own photos (`originalPath`, re-encoded with no metadata) and the latest finished touch-up (`editedPath`, `editedKind`, `editProvider`). The photo editor follows principle 4 with a Gemini version instead of an Anthropic one (`PhotoEditor`: `GeminiPhotoEditor` and the labelled `DemoPhotoEditor`); its instructions forbid adding anything, and the owner's words are passed as data. A change in the owner's own words (`editKind` "ask", `OURS_PHOTO_ASK=true`) passes the photo request check first. It writes no text and no facts. The owner's own words and logo (`wordsText`, `wordsPlace`, `wordsStyle`, `wordsLogo`, `OURS_PHOTO_WORDS=true`) are drawn by us when a post's picture is made, without AI. What a photo shows (`shows`), or why a month leaves it out (`leftOut`, shown to the owner), is written by the photo reader for the version in `showsPath`. A weekly post uses a photo only when the owner picks it, a month's posts use the ones the maker picked, and a touched-up one sets upstream's `made_with_ai` post setting. Runs only with `OURS_PHOTO_EDITS=true`; each touch-up counts towards `photoEdits` and is given back if it fails. Erased with the organisation.
- Before `OURS_BLOG_POSTS` is turned on: approving a blog post (`POST /ours/blog-posts/:id/approve`) still approves the post as it is stored, not the version the owner saw, so a change saved in another tab could be approved unseen, and saving its words (`PUT /ours/blog-posts/:id/words`) can silently replace a newer change made in another tab. Give them the same version checks as weekly posts first (QA R11-003: a `version` sent with the approval, checked before anything else and in the approving write; QA R13-001: the same for an edit).
- `ours_ai_usage`: one row per AI call. `ours/scripts/ai-cost-summary.mjs` prints cost per step.

## Adding or changing a step

1. Re-read the Anthropic docs below that apply.
2. Write the plan: what the step reads, what it may write, which model, how it is tested, and what it costs.
3. Fit it to the shape in principle 4 and add it to the table above.
4. Compare on the test set before switching a model or adding a step (from E2).

## Anthropic docs to re-read before each milestone

- Choosing a surface, and when to use an agent: Claude API skill, "Which Surface Should I Use?"
- Agent design (tool surface, context, caching): https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview
- Memory tool (E4): https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool
- Managed Agents, for any future long-running research agent: https://platform.claude.com/docs/en/managed-agents/overview and https://platform.claude.com/docs/en/managed-agents/memory
- Structured outputs and prompt caching: https://platform.claude.com/docs/en/build-with-claude/structured-outputs and https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Pricing: https://platform.claude.com/docs/en/about-claude/pricing
