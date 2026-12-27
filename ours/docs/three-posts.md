# The free "three posts" page

A visitor gives their website's address and gets three Facebook posts written from what it says, before they have an account. If they start a free trial from the page, the posts are waiting in their first week. Built 27/12/2026, **off by default**.

## What the visitor sees

1. **`/three-posts`**: a box for the address, a tick to say the website is theirs or they may use it, and one button.
2. **Reading, then writing.** It takes a minute or two. The address now ends in their own link, so they can close the page and come back.
3. **One to three posts**, each with the sentences it rests on and the page they came from. Posts our checks turn down are left out, and the page says so when there are fewer than three. If nothing is left, it says we couldn't find enough to write from.
4. **An invitation to start the free trial**, with the price, the card and the refund next to the button. The refund sentence is the homepage's, word for word (a test compares them).
5. After signing up, **Your first week** shows the posts in step 3, each with "Open in the editor". Nothing is scheduled until they do it.

The page says the posts are a free sample and that they write their own after that. Change those words when weekly AI posts are part of the plans.

## How it works

- The page's own code is in `apps/frontend/src/ours/three-posts` and `libraries/nestjs-libraries/src/ours/three-posts`. Reading, writing and checking are the app's own: `WebsiteCrawler`, the profile reader, the caption writer, the Checker and both grounding steps.
- It reads the homepage and up to three more pages, follows robots.txt, and takes 25 seconds at most.
- Unlike in the app, a failed check means no posts at all, and a post the checker didn't answer for is left out.
- One row in `ours_three_posts` holds the address, the state and the posts. It belongs to nobody and is deleted after 7 days, hourly, whether or not the page is on. Signing up with it moves it to the new business. Then it stays, and is erased with the business.
- The visitor's link holds 32 random bytes after the `#`. Browsers never send that part, we only keep its digest, and it is never put in a cookie or browser storage.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OURS_THREE_POSTS` | off | `ai` or `demo`. Backend and frontend. The page also needs public sign-up, `OURS_BILLING_MODE=autumn` and the guided first week (`OURS_FIRST_WEEK_FROM`), where the posts wait; without them it isn't found. |
| `OURS_THREE_POSTS_ANTHROPIC_KEY` | none | A key only this page uses. `ANTHROPIC_API_KEY` is never used instead, so the rest of the app's AI can stay off. |
| `OURS_TURNSTILE_SITE_KEY`, `OURS_TURNSTILE_SECRET_KEY` | none | Cloudflare Turnstile, the check that a person is there. `ai` stays off without both. |
| `OURS_THREE_POSTS_DAILY` | 30 | Previews a day, 0 to 100. Anything else keeps the default. |
| `OURS_THREE_POSTS_MONTHLY` | 300 | Previews a calendar month, 0 to 1,000. |

`demo` uses the stand-ins: no AI, no cost, and the page says so. It is for tests, never for customers.

## What it can cost

Worked out from Sonnet 5.6's price on 27/12/2026 ($2 in, $10 out per million tokens) at $1.27 to the pound, before any VAT. **Nothing has been measured with real AI yet.**

| | |
|---|---|
| Expected, for a visitor who asks for posts | about 8p to 10p (an estimate) |
| Most it can be for one visitor | 30p ($0.38) |
| Most in a day, at 30 previews | £9 |
| Most in a month, at 300 previews | £90 |

A visitor who only looks costs nothing. The most for one visitor is fixed in `three.posts.client.ts`: three calls, one model, no retries, no fallback model, and a limit on the size of each request and answer. A token is at least one byte, so the size in bytes is the most tokens it can be. A test does the sum.

The day's and month's counts are in our database (`ours_usage_counter`, organisation `ours:service:three-posts`), taken just before the first AI call and never given back. A restart or a cleared Redis doesn't reset them. A website that can't be read uses none. Every call's cost is logged against the same organisation, at the most it can be when a call is cut off before it says what it used: `node ours/scripts/ai-cost-summary.mjs --org ours:service:three-posts`.

## Against misuse

In this order, before anything is read: a valid address, three previews at once at most, 5 a day from one network, Turnstile, 3 a day for one website and 30 an hour altogether, and room under the caps. The limits visitors share come after Turnstile, so a script can't use them up for everyone. They are kept in Redis. No Redis or no answer from Turnstile means no preview. The crawler refuses private addresses, and text hidden in a page that tries to give instructions is removed before AI sees it.

## Switching it on

Each step needs the owner's yes. The table is new, so the first release with it takes a finished database backup first.

1. **Trial places.** Raise them first: 300 visitors could use up 25.
2. **Privacy words.** They are written, behind `threePosts` in `legal.defaults.json`: sections 2, 3, 6 and 8. Set it to `true` with the new `lastUpdated`, and rebuild the site's copies: `node ours/site/build-pages.mjs`. A test fails if the page is switched on first.
3. **A Turnstile widget** for `app.kanosena.com` in our Cloudflare account ("Managed", pre-clearance off, so it sets no cookie for our site). It is free.
4. **An Anthropic key in a workspace of its own**, with a monthly spend limit a little over the month's cap. That is a second lock outside our code.
5. **Try it on real websites first**, on a local copy: about 20 small UK firms, reading every post for mistakes, and check the cost per preview and how long each step takes against the table and `CALL_MS`. Look for facts that say more than the sentence they were taken from: nobody approves them here, as an owner does in the app. That is about £2, and at most £6.
6. **The release check** refuses `OURS_THREE_POSTS` and its key today (`check-controlled-trial.py`). Allow them there, add the settings to `wrangler.jsonc` and the two secrets with `wrangler secret put`, then release.
7. Look at the page on the live site, then link to it. It asks search engines to stay away until we know it helps.

To switch it off, remove `OURS_THREE_POSTS`. The page is gone, unclaimed posts still run out, and owners keep theirs.

## Its adverts

`/three-posts?from=ad-facebook-c` for the first advert. The label is passed on to the sign-up page, and `three-posts` is used without one ([signup-source.md](signup-source.md)). The page has no Meta or Google code. Compare it with the page that sells scheduling using the same advert and budget, not with a fixed number.

## Testing

- `pnpm exec vitest run --config ours/vitest.config.mts three.posts`
- In a browser: start the stack with `OURS_THREE_POSTS=demo OURS_PUBLIC_TRIALS=true DISABLE_REGISTRATION=true OURS_BILLING_MODE=autumn OURS_SIGNUP_SOURCE=true OURS_FIRST_WEEK_FROM=2026-12-01 OURS_CRAWLER_ALLOW_PRIVATE=true`, then `cd ours/e2e && E2E_THREE_POSTS=on pnpm exec playwright test three-posts`. One network gets 5 previews a day, so clear the Redis keys that start `ours:three-posts` between repeated runs.
- Turnstile's test keys, which always pass: site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`. Use them to look at the page. Our server also checks the host name and the action in the answer, which a test answer may not match, so a preview may be refused with them. Not tried: this was built where Cloudflare couldn't be reached.
