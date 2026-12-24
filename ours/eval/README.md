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

## Against real brands (brands)

<!-- OURS (2026-12-22) -->
Writes posts for real companies with the app's own pipeline and has them
marked blind beside the posts those companies published themselves. It answers
two questions the other sets can't: are our posts as good as a real team's,
and what is missing when they aren't.

Real companies' names, their posts and posts written in their names are never
committed: they live in a folder given with `--data`, outside the repository.
Nothing is published and no company is contacted. `brands/sample` holds two
made-up firms for checking the plumbing, free:

```
ours/eval/brands/run.sh sample
```

A real round, one step at a time (`companies.json` lists `slug`, `name`,
`website`, `bluesky`, `industry` and `size`, `known` or `small`):

```
ours/eval/brands/run.sh posts --data DIR
ours/eval/brands/run.sh read --data DIR
ANTHROPIC_API_KEY=… ours/eval/brands/run.sh today --data DIR --paid --cap 5 --weeks 2026-12-14
ANTHROPIC_API_KEY=… ours/eval/brands/run.sh rate --data DIR --paid --batch --cap 10 --sets today --round first
ours/eval/brands/run.sh report --data DIR --round first
```

- `posts` reads each company's posts from Bluesky's open public API (accounts that ask for signed-in readers only are left alone). Posts from the weeks compared (`--from`, `--to`) go in `heldOut` and must never reach a writer; older ones go in `past` and may teach the voice. Never add a site that has to be scraped.
- `read` uses the app's crawler, so robots.txt is respected.
- `today` is the live system: extractor, writer, UK dates and hard rules. Other versions put their posts in `sets/<version>/<slug>.json` in the same shape and are marked with `--sets`.
- `today --version week-2` keeps a changed writer's posts apart from the first ones, and `--voice` also shows the writer the company's older posts, as if its owner had connected a channel and let us read them.
- `today --facts DIR` adds facts the profile doesn't hold (`DIR/<slug>.json`: learned from the rest of the website, or a note from the owner; `source`, `quote`, `statedOn`, `trueUntil` and `otherValue` are used when present), and `--profiles DIR` reads the websites again into another folder, to try a changed reader.
- `today --lessons "Write as I, not we."` puts words in the brand memory, to see whether the writer follows the owner over its own taste.
- `today --channels linkedin,x,threads` writes for those channels instead, to see what the hard rules drop there. Only Bluesky posts are marked.
- `rate` asks one question a call, in shuffled order, with posts for the wrong company, bland filler and a planted made-up claim mixed in. If those don't come out badly, don't trust the round. The judges (`--judges`) must not be the model that wrote the posts. An answer that was declined or cut short is `unscored`, never a low mark.
- `--repeat 3` asks each question three times, in a new order each time, and `--versus older` also sets our versions side by side (`sets/older/`).
- `report` shows well-known brands and small firms apart: Claude already knows the famous ones.
- `--cap` is the most the folder may ever spend, in US dollars, counted from `spend.jsonl`. `--batch` halves the price of the marking and usually takes under an hour. A step that stops carries on where it left off.

Claude marking Claude can lean its own way, so a person should mark a blind
sample too before the figures are used for a decision.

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
