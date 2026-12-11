# X: developer app pack

Everything needed to switch on X posting for Kanosena. X has no app review: the cost is paying per post.

- **Checked on:** 11/12/2026, against the X pages linked below and our fork's code (`libraries/nestjs-libraries/src/integrations/social/x.provider.ts`, upstream v2.26.0 merged up to `820a02f0`).
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, support@kanosena.com, https://kanosena.com.
- Anything only Calvin knows is marked **[FILL IN]**. Never guess these.

## Status

| Step | State |
|---|---|
| Channel code | Done upstream, used unchanged: provider `x` (OAuth 1.0a; text up to 280 characters, or 4,000 for verified accounts; up to 4 images or 1 video; replies under a post; @mention search) |
| Hidden on the live site | Yes: `x` is in `HIDDEN_PROVIDERS`. Leave it there until the keys are set and Calvin says go |
| Deploy wiring | Done (11/12/2026): GitHub secrets `X_API_KEY` / `X_API_SECRET` are sent with each deploy once set |
| Cost switch | Done (11/12/2026): `DISABLE_X_ANALYTICS=true` in `wrangler.jsonc` (see "What it costs") |
| Legal wording | Done (11/12/2026): privacy policy, terms and data deletion page name X |
| X account for Kanosena | Not started. **[FILL IN: handle]** |
| Developer account, app and credits | Not started |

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
| User: Read | When an owner connects, and each @mention lookup while writing | US$0.010 (about 1p) |
| Media Metadata | Pictures and video we upload with a post | US$0.005 per request, if X counts uploads under it (the page lists no upload price) |

- A busy customer posting five times a week, every post with a link, costs about £3 a month. Without links, about 25p.
- `DISABLE_X_ANALYTICS=true` stops upstream reading statistics and likes (paid reads). Analytics is hidden for customers anyway.
- Set a **spending limit** per billing cycle in the Developer Console, for example US$20, so a mistake can't run up a bill. X also gives US$20 of credits after the first purchase (new users, per the pricing page).
- Upstream also has `STRIP_LINKS_FROM_X_POSTS`, which removes links from posts to avoid the 15p price. Leave it off: owners expect their links to go out.

## App settings

| Field | Value |
|---|---|
| App name | `Kanosena` (if taken, `Kanosena app`) |
| Description | "Kanosena is a social media service for UK small businesses. Owners connect their own X account, approve each post we draft from their website, and Kanosena publishes only the posts they approve, at the time they choose." |
| User authentication | OAuth 1.0a |
| App permissions | **Read and write** (no direct messages) |
| Type of app | Web App, Automated App or Bot |
| Callback URI | `https://app.kanosena.com/integrations/social/x` (must match exactly) |
| Website URL | `https://kanosena.com` |
| Terms of service | `https://kanosena.com/terms/` |
| Privacy policy | `https://kanosena.com/privacy/` |
| Organisation | Steady Lamp Ltd, `https://kanosena.com` |
| Keys we need | **API Key and Secret** (also called consumer key and secret). Not the bearer token, and not OAuth 2.0 client ID/secret. Put them straight into GitHub secrets `X_API_KEY` and `X_API_SECRET`, never into chat |

## Go-live steps

1. **Calvin:** make an X account for Kanosena with support@kanosena.com, sign in on x.com in Chrome, then open the Developer Console. **[FILL IN: handle]**
2. **Agent (Chrome on the Mac):** sign up for the developer account as Steady Lamp Ltd, create the app with the settings above, and set the keys as GitHub secrets from the Mac (`pbpaste | gh secret set X_API_KEY -R calvin22580/postiz-app`, the same for `X_API_SECRET`).
3. **Calvin:** add a card, buy US$10 of credits, and set a US$20 spending limit.
4. **Deploy** the PR with the legal wording (Calvin's go), so the live legal pages name X.
5. **Unhide:** remove `x` from `HIDDEN_PROVIDERS` and deploy with the "Deploy to Cloudflare (ours)" workflow (Calvin's go).
6. **Check:** connect Kanosena's own X account on the live site and schedule one post Calvin has approved. Never post anything to X without his approval.

## Known gaps

- Weekly AI posts (`CAPTION_PLATFORMS` in `caption.plan.ts`) cover Facebook, Instagram and LinkedIn. X works from the calendar; adding it to the weekly posts needs a 280-character version of each caption, which is separate work.
- Upstream's connect screen tip says the owner is "logged in into your current account". It is upstream's wording, shown only for X; fine to leave.
- X long-form articles (upstream's `article` post type) need X Premium on the owner's account. The pricing page lists no article price; watch the first bill if a customer uses them.
