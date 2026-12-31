# The free posts page

A visitor adds one to three photos of their work, or gives their website's address, and reads the Facebook posts Kanosena would write from them, before they have an account. If they start a free trial from the page, the posts are waiting in their first week. Built 27/12/2026, **off by default**.

The photo way uses "Photos to posts" itself ([photo-posts.md](photo-posts.md)): the same prompts, checks and rules (`postsFromPhotos`), and its usual models. They are fixed in `three.posts.client.ts`, because the cost limit depends on them: change them there too if `OURS_PHOTO_POSTS_MODEL` or `OURS_PHOTO_POSTS_CHECK_MODEL` is ever set. So it only shows while `OURS_PHOTO_POSTS` is `true`, and never offers something the app doesn't do. Without it the page offers the website way alone.

## What the visitor sees

1. **`/three-posts`**: one to three photos, a few words on what the business does and where, a tick to say the photos are theirs or they may use them, and one button. "Use your website instead" asks for its address, with the same tick.
2. **Looking, writing, then checking.** It takes a minute or two. The address now ends in their own link, so they can close the page and come back.
3. **The posts.**
   - From photos: each post with its photos, for the next days the app would give it. A post the app would hold back (a face, a child, a number plate, something unsafe) says why above it, before its words. Photos that weren't used are listed with the reason.
   - From a website: each with the sentences it rests on and the page they came from. Posts our checks turn down are left out, and the page says so when there are fewer than three.
   - If nothing is left, it says so and why, and the form is still there.
4. **An invitation to start the free trial**, with the price, the card and the refund next to the button. The refund sentence is the homepage's, word for word (a test compares them).
5. After signing up, **Your first week** shows the posts in step 3, each with "Open in the editor", which opens on the day the post was written for if that is still to come. One they have saved to their calendar says so. In the same browser the photos go into the media library and into the editor with the words. In another browser the words are there and the photos have to be added again. Nothing is scheduled until they do it.

A visitor who can't get posts now sees the same invitation, with the same price, card and refund words, and keeps their advert's label: when the free posts have run out, after too many tries, when something is down, and when the robot check doesn't work in their browser. Where trying again soon could help, it comes after the form's button.

Under the invitation, the page says the app writes the next posts from photos too, or, with `OURS_PHOTO_POSTS` off, that these are a free sample and they write their own after that.

## What happens to the photos

- The browser makes each one smaller, which takes out where it was taken, before it sends them. The server does the same again.
- The server holds them in memory while AI looks at them and never stores them. It takes JPEGs only, 3 at most, 3 MB and 1,920 x 1,920 pixels each, and opens them one at a time: a small file can hold a picture large enough to fill the server's memory.
- They go to Anthropic, which deletes what we send within 30 days, with the exceptions in [its own policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) (read 27/12/2026).
- The visitor's own browser keeps a copy (IndexedDB, `ours-three-posts`), so the posts can be shown with them. It goes after 7 days, the next time the page is open there, or when they press "Try other photos".

## How it works

- The page's own code is in `apps/frontend/src/ours/three-posts` and `libraries/nestjs-libraries/src/ours/three-posts`. Reading, writing and checking are the app's own: `WebsiteCrawler`, the profile reader, the caption writer, the Checker and both grounding steps.
- `POST /ours/three-posts/photos` takes the photos, `POST /ours/three-posts` a website. Everything after that is shared.
- For a website it reads the homepage and up to three more pages, follows robots.txt, and takes 25 seconds at most.
- Unlike in the app, a failed check means no posts at all, and a post the checker didn't answer for is left out.
- One row in `ours_three_posts` holds the address, or what they said the business does, with the state and the posts. It never holds a photo. It belongs to nobody and is deleted after 7 days, hourly, whether or not the page is on. Signing up with it moves it to the new business. Then it stays, and is erased with the business.
- The visitor's link holds 32 random bytes after the `#`. Browsers never send that part, we only keep its digest, and it is never put in a cookie or browser storage.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `OURS_THREE_POSTS` | off | `ai` or `demo`. Backend and frontend. The page also needs public sign-up, `OURS_BILLING_MODE=autumn` and the guided first week (`OURS_FIRST_WEEK_FROM`), where the posts wait; without them it isn't found. |
| `OURS_PHOTO_POSTS` | off | `true` offers the photo way here too. Backend and frontend. |
| `OURS_THREE_POSTS_ANTHROPIC_KEY` | none | A key only this page uses. `ANTHROPIC_API_KEY` is never used instead, so the rest of the app's AI can stay off. |
| `OURS_TURNSTILE_SITE_KEY`, `OURS_TURNSTILE_SECRET_KEY` | none | Cloudflare Turnstile, the check that a person is there. `ai` stays off without both. |
| `OURS_THREE_POSTS_DAILY` | 30 | Previews a day, 0 to 100. Anything else keeps the default. |
| `OURS_THREE_POSTS_MONTHLY` | 300 | Previews a calendar month, 0 to 1,000. |

`demo` uses the stand-ins: no AI, no cost, and the page says so. It is for tests, never for customers.

## What it can cost

Worked out from the prices on 27/12/2026 (Sonnet 5.6 $2 in and $10 out per million tokens, Opus 5.6 $4 and $20) at $1.27 to the pound, before any VAT. **This page hasn't been measured with real AI yet.** The photo estimate comes from "Photos to posts", measured at $0.015 to $0.02 a photo in larger piles.

| | Photos | Website |
|---|---|---|
| Expected, for a visitor who asks for posts | about 8p | about 8p to 10p |
| Most it can be for one visitor | 29p ($0.37) | 30p ($0.38) |

Both ways share the same caps: £9 at most in a day, at 30 previews, and £90 at most in a month, at 300.

A visitor who only looks costs nothing. The most for one visitor is fixed in `three.posts.client.ts`: three calls for a website and two for photos, no retries, no fallback model, and a limit on the size of each request and answer. A token is at least one byte, so the size in bytes is the most tokens the words can be, and a photo is counted at the most its size allows. A test does the sum.

The day's and month's counts are in our database (`ours_usage_counter`, organisation `ours:service:three-posts`), taken just before the first AI call and never given back. A restart or a cleared Redis doesn't reset them. A website that can't be read uses none. Every call's cost is logged against the same organisation, at the most it can be when a call is cut off before it says what it used: `node ours/scripts/ai-cost-summary.mjs --org ours:service:three-posts`.

## Against misuse

In this order, before a website is read or AI is called: a valid address, three previews at once at most, 10 a day from one network, Turnstile, 3 a day for one website and 30 an hour altogether, and room under the caps. The limits visitors share come after Turnstile, so a script can't use them up for everyone. They are kept in Redis. No Redis or no answer from Turnstile means no preview. For photos, the page's own address, the upload's size, "three at once" and the network's 10 a day are checked before any of the upload is read. The crawler refuses private addresses, and text hidden in a page that tries to give instructions is removed before AI sees it.

## Switching it on

Each step needs the owner's yes. The table is new, so the first release with it takes a finished database backup first.

1. **Trial places.** Raise them first: 300 visitors could use up 25.
2. **Privacy words.** They are written, behind `threePosts` in `legal.defaults.json`: sections 2, 3, 4, 6, 8 and 11. Set it to `true` with the new `lastUpdated`, and rebuild the site's copies: `node ours/site/build-pages.mjs`. A test fails if the page is switched on first.
3. **A Turnstile widget** for `app.kanosena.com` in our Cloudflare account ("Managed", pre-clearance off, so it sets no cookie for our site). It is free.
4. **An Anthropic key in a workspace of its own**, with a monthly spend limit a little over the month's cap. That is a second lock outside our code.
5. **Try it on real websites first**, on a local copy: about 20 small UK firms, reading every post for mistakes, and about 10 sets of photos, checking the cost per preview and how long each step takes against the table and `CALL_MS`. Look for facts that say more than the sentence they were taken from: nobody approves them here, as an owner does in the app. That is about £3, and at most £9.
6. **Release**: add `OURS_THREE_POSTS` (`ai`) and `OURS_TURNSTILE_SITE_KEY` to `wrangler.jsonc`, store `OURS_THREE_POSTS_ANTHROPIC_KEY` and `OURS_TURNSTILE_SECRET_KEY` with `wrangler secret put`, and deploy with `THREE_POSTS_CONFIRMED=true` beside the usual confirmations. The release check (`check-controlled-trial.py`) refuses the setting without that word, without either secret, with any value but `ai`, or while the privacy words are off.
7. Look at the page on the live site, then link to it. It asks search engines to stay away until we know it helps.

To switch it off, remove `OURS_THREE_POSTS`. The page is gone, unclaimed posts still run out, and owners keep theirs.

## Its adverts

`/three-posts?from=ad-facebook-c` for the first advert. The label is passed on to the sign-up page, and `three-posts` is used without one ([signup-source.md](signup-source.md)). The page has no Meta or Google code. Compare it with the page that sells scheduling using the same advert and budget, not with a fixed number.

## Testing

- `pnpm exec vitest run --config ours/vitest.config.mts three.posts`
- In a browser: start the stack with `OURS_THREE_POSTS=demo OURS_PUBLIC_TRIALS=true DISABLE_REGISTRATION=true OURS_BILLING_MODE=autumn OURS_SIGNUP_SOURCE=true OURS_FIRST_WEEK_FROM=2026-12-01 OURS_CRAWLER_ALLOW_PRIVATE=true OURS_PHOTO_POSTS=true`, then `cd ours/e2e && E2E_THREE_POSTS=on pnpm exec playwright test three-posts`. One network gets 10 tries a day, so clear the Redis keys that start `ours:three-posts` between repeated runs. The day's 30 count too: after about six runs in a day, start the stack with `OURS_THREE_POSTS_DAILY=100`.
- Turnstile's test keys, which always pass: site key `1x00000000000000000000AA`, secret `1x0000000000000000000000000000000AA`. Use them to look at the page. Our server also checks the host name and the action in the answer, which a test answer may not match, so a preview may be refused with them. Not tried: this was built where Cloudflare couldn't be reached.
