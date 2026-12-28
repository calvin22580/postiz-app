# X: developer app pack

Everything needed to switch on X posting for Kanosena. X has no app review: the cost is paying per post.

- **Checked on:** 11/12/2026, against the X pages linked below and our fork's code (`libraries/nestjs-libraries/src/integrations/social/x.provider.ts`, upstream v2.26.0 merged up to `820a02f0`).
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, support@kanosena.com, https://kanosena.com.
- Anything only Calvin knows is marked **[FILL IN]**. Never guess these.

## Status

| Step | State |
|---|---|
| Channel code | Done upstream: provider `x` (OAuth 2.0 when `X_OAUTH_VERSION=2`, from upstream commit `fe070b0af`; text up to 280 characters, or 4,000 for verified accounts; up to 4 images or 1 video; replies under a post). Ours (`ours/x/x.provider.ts`) adds the monthly number and leaves out what "What a workspace gets" lists |
| Hidden on the live site | No: `x` taken out of `HIDDEN_PROVIDERS` on 11/12/2026 with Calvin's go (PR 63) |
| Deploy wiring | Done (11/12/2026): GitHub secrets `X_CLIENT_ID` / `X_CLIENT_SECRET` are sent with each deploy, and `X_OAUTH_VERSION=2` is set in `wrangler.jsonc` |
| OAuth 2.0 code | Done 11/12/2026: X gives apps made from 01/12/2026 OAuth 2.0 only, so Calvin chose to take upstream commit `fe070b0af` (their main branch, 09/12/2026, not yet in a release; latest v2.26.4) ahead of a release. Cherry-picked unchanged, logged in `UPSTREAM_PATCHES.md`. It reads `X_OAUTH_VERSION`, `X_CLIENT_ID` and `X_CLIENT_SECRET`, keeps the callback `/integrations/social/x`, and stores a refresh token (X access tokens last 2 hours). Channels connected with OAuth 1.0a would keep working. One line of ours on top: `like.read` is asked for only when X statistics are on, because only the like-count plugs use it and `DISABLE_X_ANALYTICS` switches them off. Scopes we ask for: `tweet.read`, `tweet.write`, `users.read`, `media.write`, `offline.access` |
| Cost switch | Done (11/12/2026): `DISABLE_X_ANALYTICS=true` in `wrangler.jsonc` (see "What it costs") |
| Legal wording | Done (11/12/2026): privacy policy, terms and data deletion page name X |
| X account for Kanosena | Done 11/12/2026: @kanosenaapp (support@kanosena.com), made by Calvin |
| Developer account, app and credits | Done 11/12/2026: developer account Steady Lamp Ltd (Pay Per Use); app "Kanosena" (app ID 33731073), settings below; secrets `X_CLIENT_ID` (34 characters) and `X_CLIENT_SECRET` (50) set in GitHub from the Mac; US$20 balance (US$10 bought + US$10 free, which expires 11/03/2027). Billing cycle starts on the 11th. Auto recharge ended up on (US$25 at US$5) and the spend cap at US$100: Calvin asked to check both |

## What X requires

From the [X API pricing page](https://docs.x.com/x-api/getting-started/pricing) and the [X Developer Policy](https://docs.x.com/developer-terms/policy) (checked 11/12/2026):

1. **No review.** Any X account can open a developer account in the Developer Console and create an app. Access is pay-per-use: buy credits, and each API call uses some. "No contracts, subscriptions, or minimum spend."
2. **Consent before posting.** The Developer Policy asks for "express and informed consent from people before ... Posting content to X", says signing in is not consent on its own, and asks apps to "show exactly what will be published". Our approval flow does this: nothing is scheduled until the owner approves the post as it will go out.
3. **Privacy policy** shown before sign-up, saying what we collect from X and how we use and share it. Ours names X (privacy policy section 2) and sign-up links to it.
4. **Automation:** no automated replies or direct messages without consent. Upstream's X "plugs" (auto repost and auto reply when a post reaches a number of likes) are switched off by `DISABLE_X_ANALYTICS`, so none run.
5. **Deleted content:** stored X content must be deleted within 24 hours of being deleted on X. We keep only the IDs and links of posts we published; the text is the owner's own draft in our app.

## What it costs

Prices from X's pricing page, 11/12/2026, in US dollars. Pence are approximate.

| Call | When we make it | Price |
|---|---|---|
| Post: Create | Each post or reply we publish | US$0.015 (about 1p) |
| Post: Create (with URL) | Each post or reply with a link in it | US$0.20 (about 15p) |
| User: Read | When an owner connects, and each @mention lookup while writing (off since 26/12/2026, see below) | US$0.010 (about 1p) |
| Media Metadata | Pictures and video we upload with a post | US$0.005 per request, if X counts uploads under it (the page lists no upload price) |

- A busy customer posting five times a week, every post with a link, costs about £3 a month. Without links, about 25p.
- `DISABLE_X_ANALYTICS=true` stops upstream reading statistics and likes (paid reads). Analytics is hidden for customers anyway.
- Set a **spending limit** per billing cycle in the Developer Console, for example US$20, so a mistake can't run up a bill. X gave US$10 of free credits after our first purchase (the pricing page said US$20). Keep auto recharge off until customers post to X; then turn it on so their posts don't fail when credits run out.
- Upstream also has `STRIP_LINKS_FROM_X_POSTS`, which removes links from posts to avoid the 15p price. Leave it off: it changes the owner's words without telling them. A link is refused instead (see below).

## What a workspace gets

Agreed by Calvin on 26/12/2026: 100 posts and replies a month on every plan and in the trial (`X_POSTS_A_MONTH` in `ours/x/x.posts.ts`), and none with a link until links can be paid for with credits. That is US$1.50 a workspace a month at most, before what X may charge for pictures.

- **As a post goes out** (`publishing/send.rules.ts`, `post.send.ts`): a request to X with a link in its text is refused, and each one that publishes takes a place in `OursUsageCounter` (metric `xPosts`, period `YYYY-MM`, UTC) in one write just before X is asked. That holds for repeats, retries, replies and two posts at once. The place goes back only when X surely didn't publish. Both rules are also looked at before any picture or video is uploaded, for a thread and its replies together.
- **As a post is scheduled, moved or approved** (`plans/charged.posts.service.ts`): the same two rules, with what is already waiting for that month, so the owner hears about it straight away. The check before any save (`checkValidity` in `x/x.provider.ts`) refuses a link too. A post that repeats is also held to the next twelve months, and to any later one with posts waiting, because five refused dates in a row end a repeat.
- What is a link is read with X's own `twitter-text`, so `kanosena.com` counts and an email address doesn't. Its list of endings misses `.spa`, `.kids`, `.music` and `.amazon`, so ours adds them, and anything that starts with `https://` or `www.` counts too. An ending opened later isn't noticed without either, and a missing space after a full stop can look like a link (`bread.It`): watch the first bills for posts charged as links.
- Off, because X charges for them outside that number, or gives no price: looking accounts up while an @name is typed (the name can be typed in full), reposts from the owner's other X accounts, reposts and replies once a post has enough likes, and long articles.

Another platform that charges us declares `monthly`, and `refuses` with `wording` if some words cost more, in its provider's `sending` rules.

Before X opens on the live site: enough credits in X's console, a spending limit there that fits the number of workspaces, and a decision on auto recharge. When credits run out, posts fail.

## App settings

| Field | Value |
|---|---|
| App name | `Kanosena` (if taken, `Kanosena app`) |
| Description | Shortened to 196 characters on 11/12/2026 (X allows 200), same meaning: "Kanosena is a social media service for UK small businesses. Owners connect their own X account, approve each post we draft from their website, and Kanosena publishes only the posts they approve, at the time they choose." |
| User authentication | OAuth 2.0, confidential client (Web App). X no longer offers OAuth 1.0a to apps made from 01/12/2026, and the Developer Console says it retires for all apps on 31/03/2027 (a third-party guide says 01/01/2027) |
| App permissions | **Read and write** (no direct messages) |
| Type of app | Web App, Automated App or Bot |
| Callback URI | `https://app.kanosena.com/integrations/social/x` (must match exactly) |
| Website URL | `https://kanosena.com` |
| Terms of service | `https://kanosena.com/terms/` |
| Privacy policy | `https://kanosena.com/privacy/` |
| Organisation | Steady Lamp Ltd, `https://kanosena.com` |
| Keys we need | **OAuth 2.0 Client ID and Client Secret** (shown once when the app is made). Put them straight into GitHub secrets `X_CLIENT_ID` and `X_CLIENT_SECRET`, never into chat. Done 11/12/2026 |

## Go-live steps

1. Done 11/12/2026: X account @kanosenaapp, developer account, app, GitHub secrets, credits.
2. Done 11/12/2026: upstream's OAuth 2.0 X commit `fe070b0af` is in PR 63 (Calvin's go to take it early). When upstream's release with it lands, the merge should be clean; keep our `like.read` line.
3. Done 11/12/2026 (Calvin chose "Deploy and switch on X"): PR 63 merged and deployed, so the live legal pages name X.
4. Done 11/12/2026: `x` removed from `HIDDEN_PROVIDERS` in the same deploy.
5. Done 11/12/2026: @kanosenaapp connected on the review account (X's screen: "Kanosena" by Steady Lamp Ltd; scopes tweet.read, tweet.write, users.read, media.write, offline.access; no likes). One Calvin-approved post published 11:49 UK: https://x.com/kanosenaapp/status/2131355709988028588 (keep it up). Never post anything to X without his approval.
6. kanosena.com lists X as available (Connected accounts, homepage, updates entry 11/12/2026).

## Known gaps

- Tidy-up found on the first connect (11/12/2026): X's permission screen shows a blank app icon (Developer Console > app > edit details > upload the teal K); X drops the commas from the app description there, so reword it without commas; @kanosenaapp has no picture or bio yet.
- Upstream composer shows the X preview author as "Global Edit", and saved post links point to twitter.com (redirects to x.com). Upstream's, harmless.

- Weekly AI posts (`CAPTION_PLATFORMS` in `caption.plan.ts`) cover Facebook, Instagram and LinkedIn. X works from the calendar; adding it to the weekly posts needs a 280-character version of each caption, which is separate work.
- Upstream's connect screen tip says the owner is "logged in into your current account". It is upstream's wording, shown only for X; fine to leave.
- X long-form articles (upstream's `article` post type) need X Premium on the owner's account. The pricing page lists no article price, so they are off in Kanosena.
