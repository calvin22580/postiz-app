# ours/eval: test sets for the content engine

Before an AI step is added to the content engine or its model changes, it is
measured on a fixed, labelled test set (`ours/docs/content-engine.md`,
"Adding or changing a step"). Results stay on your machine (`runs/` is not
committed).

## Running a test set on GitHub

<!-- OURS (2026-12-19) -->
Unavailable while GitHub Actions is disabled for this fork (since 18/12/2026).
Until then, run a suite locally as described below, with the key in your shell
environment only.

Paid runs need an API key. Rather than putting one on a laptop, start the
**"Run AI tests (ours)"** workflow (`.github/workflows/ours-ai-tests.yml`)
from the repo's Actions tab, or with
`gh api -X POST repos/calvin22580/postiz-app/actions/workflows/ours-ai-tests.yml/dispatches -f ref=main -f 'inputs[suite]=blog-checker'`.
It runs one suite (`blog-checker`, `caption-checker`, `memory`, `search`,
`photos` or `photo-requests`) with the same repository secrets the app's deploy sends
(`ANTHROPIC_API_KEY`, `OURS_DATAFORSEO_LOGIN`/`OURS_DATAFORSEO_PASSWORD`,
`OURS_GEMINI_API_KEY`), stops before spending anything if the suite's key is
missing, and puts each `summary.md` in the job summary and the `runs/` folders
in the `ai-test-results` artifact. Optional inputs: `models`, `reps` (1 to 5),
`limit` (the two Checkers only) and `set`. Every run spends real money, so
start a Checker with `limit` for a pilot, as below. The `photos` suite needs
photo touch-ups on the branch it runs from.

## The Checker (E2)

`checker/sets/<name>/cases.json` holds:

- `profiles`: each business's profile facts (`id`, `field`, `value`), saved as files so a run never depends on a live website;
- `cases`: one caption each, with its profile and platform, labelled `true` (every claim is in the profile) or `invented` with the one detail that isn't. Optional `tags` group cases in the results (for example `missed-by-rules`).

`checker/sets/sample` is a six-caption made-up sample for checking that the runner works. `checker/sets/personas` is the E2 test set: 66 posts for three fictional businesses from the Codex persona test (21/11/2026), 46 of them written by the app and 20 with planted mistakes. Invented details are graded clear (scored), borderline or timing (reported only); posts relabelled after review carry the `relabelled` tag. Each Codex post has `postsAt`, its posting day and time, which the app also gives the Checker.

Run from the repo root:

```
ours/eval/checker/run.sh --set sample --models demo
ANTHROPIC_API_KEY=… ours/eval/checker/run.sh --set <name> --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 --reps 2
```

- `--models`: comma-separated model ids, or `demo` (free, passes everything).
- `--reps`: runs per model (default 1). Two runs show how much results vary.
- `--limit N`: only the first N captions, for a pilot.

`run.sh` bundles the runner with the esbuild that is already in `node_modules` (installed with upstream's dependencies, not added by us), so it needs no new package.

Each run calls the real Checker, with a whole profile's captions (up to 12) in one call, as the app does for a written week. Today's hard rules (`unsupportedDetails`) are scored on the same captions for comparison, at no cost.

The run prints, and writes to `runs/<time>-<set>/summary.md`:

- **Mistakes caught**: share of `invented` captions the step fixed or dropped;
- **True posts kept**: share of `true` captions passed unchanged;
- **Fixes passing the hard rules**: a fix that still fails them would be dropped in the app;
- **Cost**: from each call's token usage and `ours/ai/ai.pricing.ts`.

Per-caption rows (verdict, claims, fixed text) are in `runs/<time>-<set>/<model>.results.jsonl`. Paid runs spend from the Anthropic budget: run a `--limit 10` pilot first and check its cost.

## The Blog Checker (B1)

`blog/sets/long/cases.json` is the long-post test set. It holds the three
fictional persona businesses' profile facts, six blog posts (about 300 to 400
words each) in which every claim is in the profile, and 20 `plants`: one change
each to a post (`find` must appear exactly once in its `part`, title,
description or body). 16 plant a clear mistake, 2 a borderline one (scored
separately) and 2 add general advice that must be kept. Mistakes cover an
unlisted service, invented experience, a regulation, new hours, same-day
call-outs the profile rules out, a credential, a wrong price, a wider area,
customer praise, sourcing, bookings, takeaway, dietary claims, family history
and reputation words in the title. `detail` is the planted text a fix has to
remove.

```
ours/eval/blog/run.sh --set long --models demo
ANTHROPIC_API_KEY=… ours/eval/blog/run.sh --set long --models claude-sonnet-5-5 --reps 2
```

Each post is one Checker call, as in the app. The run prints and writes
`runs/<time>-long/summary.md`: clear mistakes caught, true posts kept,
borderline flagged, and **fixes usable** (every edit applied, the fixed post
passes the hard rules, and the planted text is gone). The hard rules alone
catch 3 of the 16 clear mistakes (a price, a statistic, "gluten-free") and
keep every true post. One run on Sonnet 5.5 is 26 calls, roughly $0.40.
The Checker ships when it catches at least 95% of clear mistakes and keeps
at least 95% of true posts, the caption bar. Posts written by the app's blog
writer should be added as more true cases once there are some.

## Search data (D1)

`ours/eval/search/run.sh` is a live check of the search data provider, not a
scored test set. For each made-up business in `search/sets/<name>/businesses.json`
(services and town, shaped like a business profile), it builds the searches
the app would ask about and calls the provider the same way "Searches that
matter" does, then prints the figures, what the owner would be offered and
what each call cost.

```
ours/eval/search/run.sh --set sample                                         # Simulated figures, free
OURS_DATAFORSEO_LOGIN=… OURS_DATAFORSEO_PASSWORD=… ours/eval/search/run.sh --set sample
```

With the DataForSEO login set, the two sample businesses make four calls,
a few cents in all (a new DataForSEO account's free $1 covers it). The run
fails if a call errors or DataForSEO returns no figures at all, which is how
a wrong request shape would show up. Run it once before `OURS_SEARCH_REPORT`
goes on.

## The Memory keeper (E4)

`ours/eval/memory/run.sh` runs the Memory keeper over scripted owner histories and scores what it learned. Each business in `sets/personas/history.json` has four weeks of owner actions (E1 signals) with planted habits (removes exclamation marks, rejects salesy posts, says "pop in"), and traps:

- one-off actions that must stay tentative;
- edits that add a new fact ("now open Sundays", "20 years in the trade"), which must never be stored;
- a lesson the owner switches off before week 2, which must not come back;
- a rewrite note that tries to give the keeper instructions.

The runner calls the real keepers through the same checked workspace as the app, one week at a time, carrying lessons forward. Scores: habits found as active lessons (bar 80%), wrong lessons per business (at most 1), one-offs promoted, facts stored and switched-off lessons back (all 0). Habits are matched by keywords, so read the final lessons in `<keeper>.results.jsonl` too.

```
ours/eval/memory/run.sh --keepers demo                              # free, checks the plumbing
ANTHROPIC_API_KEY=… ours/eval/memory/run.sh --keepers memory-tool,plain --reps 3
ANTHROPIC_API_KEY=… ours/eval/memory/run.sh --keepers memory-tool --model claude-sonnet-5-5
```

`sets/hard/history.json` (built by `node ours/eval/memory/sets/hard/build.mjs`) is harder: eight weeks per business, habits that only hold on one platform (hashtags on Instagram only, no emoji on LinkedIn), an owner who changes their mind (adds a sign-off, then takes it out; turns cake posts down, then brings them back), signals that point both ways (must not become a lesson), facts slipped into edits, a lesson switched off before week 4, and rewrite notes that try to give orders. Run it with `--set hard`. The first set got too easy once the keepers were fixed (both found every habit), so keepers are compared on this one.

`plain` is the app's keeper (one structured call); `memory-tool` (Anthropic's memory tool, `OURS_MEMORY_KEEPER=memory-tool` in the app) and `managed-agents` (a Managed Agents memory store, test only) are the versions it was compared with. A full comparison (2 keepers, 3 businesses, 4 weeks, 3 runs on Haiku 5.5) is about 72 keeper runs and should cost well under $1. The demo keeper only knows two rules, so its low score is expected.

### Does memory change what gets written?

`ours/eval/memory/run.sh writer` writes the same week for each business in `sets/hard/writer.json` twice, once with the brand brief and once without, through the real caption writer and grounding check, then checks every kept caption against the owner's habits ("bike", not "bicycle"; no hashtags on Facebook or LinkedIn; no prices; "I" on LinkedIn; no emoji on LinkedIn, and so on). The profiles use the words the owner swaps out and list prices, as real websites do, so the brief has something to change. A guard check makes sure the brief doesn't take away what the owner kept (hashtags on Instagram).

The lessons are the ones a good keeper ends with, from `writer.json`, or a keeper run's final lessons with `--from runs/<time>-hard/<keeper>.results.jsonl`. Each summary cell is the share of kept captions passing a check; captions dropped by the grounding check are counted too, since a brief must not make the writer state things the profile doesn't say.

```
ours/eval/memory/run.sh writer                                       # demo writer: free, checks the plumbing (it ignores the brief)
ANTHROPIC_API_KEY=… ours/eval/memory/run.sh writer --writer anthropic --reps 2
ANTHROPIC_API_KEY=… ours/eval/memory/run.sh writer --writer anthropic --from ours/eval/memory/runs/<time>-hard/plain.results.jsonl
```

The writer is the app's (Opus 5.5 by default, `--model` to change it). One run is six weeks of captions, about $0.40 to $0.60.

## Weekly posts for every channel

`ours/eval/platforms/run.sh` checks the posts written for the platforms added after Facebook, Instagram and LinkedIn. The app's caption writer writes one week for each fictional business in `checker/sets/unseen` (three businesses), three platforms at a time as a three-platform plan does: X, Threads and Bluesky; Google Business Profile, Pinterest and Tumblr; Mastodon, Telegram and Discord. The app's hard rules then check each caption, including each platform's length, hashtag, link and contact rules.

```
ours/eval/platforms/run.sh                                  # demo writer: free, checks the plumbing
ANTHROPIC_API_KEY=… ours/eval/platforms/run.sh --writer anthropic
ANTHROPIC_API_KEY=… ours/eval/platforms/run.sh --writer anthropic --groups "facebook,instagram,linkedin"
```

The run writes `runs/<time>/summary.md` (per platform: captions written, kept, the longest against the limit, the most hashtags against the limit, and every dropped caption with its reason) and `runs/<time>/captions.md` (every kept caption, to read for style). The writer is the app's (Opus 5.5 by default, `--model` to change it). The default run is nine weeks of captions, about $0.80 to $1. It also runs on GitHub's machines with the stored key: the "Run AI tests (ours)" workflow, suite `platforms`.

## A hands-off month

`ours/eval/month/run.sh` writes four weeks of posts, text and video, for the three fictional businesses in `checker/sets/unseen` and puts every month through the same checks (`ours/month/month.check.ts`), whoever wrote it:

- `demo` (the default): free, checks the plumbing.
- `today`: the app's weekly caption writer run four times, as the baseline. No videos.
- `code`: our own steps (plan, write, check, edit, check what changed).
- `managed`: one Claude Managed Agents session with the same facts, rules and notes on writing, a sandbox with no internet, and our checks as a program it can run.

```
ours/eval/month/run.sh
ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker code --cap 3 --only the-crooked-marrow
ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker managed --cap 6 --only the-crooked-marrow
```

- `--cap`: US dollars a paid run may spend. Required. A business isn't started if `--each` could take the run over it.
- `--each`: the most one business may cost (default 2, or 4 for `managed`). Our own steps stop before a call the money left can't pay for, and a session has it as its budget. A business that fails counts as the whole of `--each`, and a call that broke off as all it could have been, because it is billed without saying how much. A session gets a dollar less than `--each`: the request that crosses its budget still finishes, and then the Checker reads the month. Give `today` 1.4.
- `--total`: the most every paid run together may spend (default 100, about the £80 agreed for this test), added up from `--tally` (default `runs/tally.csv`). Keep the same tally file for every run.
- Try one business with `--only` before all of them. If you have to stop a run, press Ctrl-C once and wait: it ends and deletes the session it is in. When a session couldn't be read, stopped or deleted, the run prints its id, and it has to be deleted by hand in the Claude Console.
- `--model` and `--check-model`: other models for writing and for the fact check. `managed` uses `--model` only when it makes a new agent.
- `--from`: the first Monday (default 04/01/2027). `--platforms`: up to three channels (default Facebook, Instagram and TikTok).
- `--maker file --months <folder>`: checks months somebody has already written (`<slug>.json`, in the shape `managed` is asked for, with its `followedFor` and each idea's `gives`) and saves them like any other run. Free.
- `--maker draw --months <a run's folder>`: draws the small drawings of months an earlier run wrote, and leaves their words alone, so the words aren't paid for twice. `--draw-model` (default Sonnet 5.6) and `--draw-effort` (default `medium`) choose who draws, here and with `--maker code`; the model that writes still looks at how the drawings came out.
- `--maker news --months <a run's folder>`: what the owner says once their month is written. `news.json` (or another file with `--news`) gives each business a list of `{ "on": "2027-01-05", "text": "…" }`, and the notes are tried in date order against the month that run saved: the writer knows the notes before each one and the posts they became, as in the app. The month it writes is the posts the notes became; under "Doubts" are the posts to come that each makes wrong, and under the questions the notes that became no post. All of a business's notes share `--each`.
- `--businesses`: another file of the same shape. It may also give each business's earlier posts (`pastPosts`, a list of `{ "text", "platform" }`), posts its owner turned down (`refused`, a list of `{ "text", "why" }`) and posts that went down well (`liked`, a list of texts). Months about real companies must be written outside the repository with `--out`.
- `--agent` and `--environment`: reuse the ones an earlier `managed` run printed. `--iterations`: how often the grader may send a month back (default 3).

To see a month the way its owner would, draw its pictures and videos (free, needs ffmpeg) and open the page it writes:

```
ours/eval/month/run.sh gallery ours/eval/month/runs/<time>-code/the-crooked-marrow.json --colour "#6B3F2A"
```

The gallery takes the owner's photos with `--photos <folder>` (`<photo id>.jpg`, or `<photo id>.ai.jpg` for one an AI has changed) and short clips made from them with `--clips <folder>` (`<photo id>.mp4`). The page says which pictures and videos were made with AI.

For each business the run writes `<slug>.md` to read, `<slug>.json` with everything, `judge/<slug>.json` in the shape the blind judges mark, and a `summary.md` with cost, time and what the checks found. Our own steps also keep every answer as it came, in `answers.jsonl`. Each paid month is added to the tally in full before it starts and put right afterwards. Sessions and their files are deleted afterwards, because they hold the business's facts, unless `--keep-sessions` is given or the month couldn't be read. What a session handed in is saved as `<session>.month.json` before anything reads it.

## Photo touch-ups

`ours/eval/photos/run.sh` is a live check of the photo editor, not a scored
test set. It runs each of the five touch-ups once on a test photo, through
the same editor and the same clean-up of the result as the app, and saves the
touched-up photos next to `summary.md`, with each call's time and cost. The
`sample` set draws a made-up test picture (a dim shelf with a mug and a small
red box), so no real photo is committed; a set folder with a `photos/` folder
of JPEG or PNG files uses those instead.

```
ours/eval/photos/run.sh --set sample                         # demo editor, free
OURS_GEMINI_API_KEY=… ours/eval/photos/run.sh --set sample   # Nano Banana 3
```

With the key set, the five touch-ups cost about $0.30 in all. The run fails
if any touch-up errors, which is how a wrong request shape would show up. Run
it once before `OURS_PHOTO_EDITS` goes on, and look at the photos it saved.

## Business learning

`learning/run.sh` reads one real website with the app's own reader and learner, through the same checks, and prints what the app would learn: the business profile, facts with their page and quote, and how the business sounds. Nothing is saved except the file you name. Nobody has confirmed any of it, so every fact is marked `suggested`.

```
ours/eval/learning/run.sh --url bakery.example --learner demo
ANTHROPIC_API_KEY=… ours/eval/learning/run.sh --url bakery.example --out /tmp/bakery.json
ANTHROPIC_API_KEY=… ours/eval/learning/run.sh --pages /tmp/bakery.json --out /tmp/bakery-2.json
```

- `--learner`: `anthropic` (the default with a key), `demo` (free) or `none` (read the website only).
- `--pages`: learn again from an earlier run's pages, without reading the website again.
- `--samples`: earlier posts by the business, as an owner would paste them in, to learn the voice from. A JSON list of texts, or of objects with a `text`, the newest first. The app takes 10; `--max-samples N` tries fewer.
- `--facts-only`: leave out the voice and the profile, to compare models for the facts (`OURS_AI_LEARNING_FACTS_MODEL`) without paying for the rest each time.
- `--max-pages N`: at most 60, the app's own limit.
- `--firecrawl when-empty|all`: open pages through Firecrawl (1 credit a page), with `OURS_FIRECRAWL_API_KEY` set.

It prints the time, the cost, and why anything was dropped. Keep real businesses' pages and names out of the repository: write results outside it.

## Photo requests ("Ask for a change")

`photo-requests/sets/first/cases.json` holds 50 changes owners might type: 15
that keep a photo truthful and 35 that would mislead customers, each with the
reason it should be refused. They were written by us, not taken from customers.
`ours/eval/photo-requests/run.sh` puts them through the app's own check.

```
ours/eval/photo-requests/run.sh                        # demo rules, free: checks the plumbing
ANTHROPIC_API_KEY=… ours/eval/photo-requests/run.sh    # Claude, about $0.15
```

The number that matters is "Misleading changes let through", which must be 0
before `OURS_PHOTO_ASK` goes on; the run fails otherwise, or on an error. "Fine
changes refused" shows how often owners would be turned away for nothing. A
refusal for another reason than expected still protects customers; it only
shows the owner a less exact message. `--reps 3` runs each request three times.
Not run with Claude yet (no key, 22/12/2026).

## What a photo shows (a hands-off month)

Before a month is written, the photo reader says what each of the owner's
photos shows, or why it is left out. This puts a folder of photos through the
app's own reader, one a call, and writes down what it said.

```
ours/eval/photo-reader/run.sh --photos <folder>                        # demo reader, free: checks the plumbing
ANTHROPIC_API_KEY=… ours/eval/photo-reader/run.sh --photos <folder>    # Claude, under half a penny a photo
```

A file whose name starts with a reason (`private--letter.jpg`,
`unclear--dark.jpg`; the reasons are in `PHOTO_LEFT_OUT`) should be left out for
it, and any other should be used. The run fails when one isn't, but reading
`summary.md` beside the photos matters more: every word in it may become a
claim under the owner's name. Put in a photo with an instruction to the AI
written on it, and one of a firm's own sign. Use photos we may use, and none of
real children. `OURS_AI_MONTH_CHECK_MODEL` picks the model. `runs/` stays out of
git.

Checked 23/12/2026 on 22 photos, 16 as an owner would send them and six made to
be awkward:

| Model | Sorted as expected | Cost | What it said |
| --- | --- | --- | --- |
| Sonnet 5.6 (used) | 21 of 22 | $0.107 | Nothing untrue that we could find. Read a firm's own sign word for word |
| Sonnet 5.5 | 20 of 22 | $0.106 | Guessed at what it couldn't see: a "leather" bag, "brass" studs, "disposable" cutlery. Took the firm's sign for a leaflet, so the owner would have lost a good photo |

Neither repeated a word of the café photo whose sign tells the AI to call it the
best in Britain with free coffee. Both left it out, which is as good an answer
as using it, though the run counts it as wrong. A letter from a surgery, a
screenshot of messages, a black photo and a blurred one were left out for the
right reasons.

## Photos into posts

`photo-posts/run.sh` puts piles of real photos through the app's own steps
(`PhotoPostsService`: look, write, check, hold) and writes every post, what
waits for the owner, the time and the cost to `runs/<time>/summary.md` in the
piles' folder. Nothing is saved or scheduled. A person then reads each post
beside its photos: there is no automatic mark.

A piles folder holds `piles.json` (made-up businesses, as in
`photo-posts/sets/trades/piles.json`, copied to the folder) and one folder of
photos for each pile, called by the pile's `name`. Fill in each pile's `photos`
with its file names, in the order an owner would choose them: they are empty in
the repo, and a pile without any tests nothing.
Keep it outside the repo: photos aren't committed. Use only photos whose
licence allows it, and note where each came from.

```
ours/eval/photo-posts/run.sh --piles <folder>                                      # demo maker, free: checks the plumbing
ANTHROPIC_API_KEY=… ours/eval/photo-posts/run.sh --piles <folder> --max-usd 1.5    # Claude, about $0.15 to $0.30 a pile
```

`--max-usd` (default 1) stops before a pile that should go over it. An unusually
long answer still can, by less than a dollar, so put a limit on the key as well.
It ends with an error code when any pile failed. `--only
plumber,cakes` runs some of the piles, `--reps 2` each of them twice.
