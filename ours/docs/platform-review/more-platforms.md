# More platforms: which ones, in what order, and what each needs

Which of upstream's other channels are worth offering to UK small businesses, what each platform's approval involves, and the steps to switch each one on. Facebook, Instagram, LinkedIn, Google Business Profile, TikTok, Threads and X have packs of their own ([x.md](x.md) since 11/12/2026: X's API is now pay per post, with no review).

- **Checked on:** 09/12/2026, and again on 11/12/2026 for X, Slack, Reddit, Medium and every other channel in upstream's full list, against the official pages linked below and our fork's code (upstream v2.26.0 merged up to `820a02f0`). Where a developer page couldn't be read from here, the step says "check when creating the app".
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, 128 City Road, London, EC1V 2NX, support@kanosena.com, https://kanosena.com, app at https://app.kanosena.com.
- Every channel below that isn't marked as switched on stays in `HIDDEN_PROVIDERS` (`ours/deploy/cloudflare/wrangler.jsonc`) until Calvin says go. Sign-up is off on the live site, so a channel unhidden there for a review demo is seen only by our own test accounts.

## The ranking

UK reach figures: Ofcom Online Nation 2025 (share of UK online adults each month) and DataReportal Digital 2025 UK (ad reach). They show where customers are, not which platform suits a given business.

| # | Platform | Why it matters for a UK small business | Approval | Our effort | Pack |
|---|---|---|---|---|---|
| 1 | **YouTube** | Reaches 94% of UK online adults (Ofcom). Shorts suit trades, food, fitness, salons. Needs a video, which the owner uploads (our AI makes captions and images, not video) | Google OAuth verification of two sensitive scopes, up to 10 days. **No YouTube audit needed any more**: since 02/11/2026 uploads from unverified API projects are no longer forced to private. Default quota 100 uploads a day per project | Code done (`OursYoutubeProvider`, three scopes). Separate Google Cloud project, consent screen, demo video | [youtube.md](youtube.md) |
| 2 | **Pinterest** | 15.5m UK ad reach (DataReportal). Strong for shops, food, weddings, home and garden, beauty, crafts: people plan purchases there. Pins need an image, which every weekly post already has | Two steps: Trial access (app form, privacy policy check), then Standard access with a demo video. Trial pins are visible only to us | No code change. App, Trial request, demo, Upgrade | [pinterest.md](pinterest.md) |
| 3 | **Bluesky** | Small in the UK, but free to add and liked by some local, creative and public-sector audiences | **None.** No developer app, no review: the owner connects with their handle and an app password | Done (`OursBlueskyProvider`: app password form). Shown since 19/12/2026, offered to new customers from 21/12/2026 | Below |
| 3b | **X** | 22.2m UK adults a month in 2024 (Ofcom Online Nation 2024), falling but still large. Suits most trades, cafés and shops | **None.** Pay-per-use developer account: about 1p a post, about 15p with a link | Deploy wiring, cost switch, legal wording, X account @kanosenaapp, app and credits done (11/12/2026). Upstream's OAuth 2.0 X code (commit `fe070b0af`) taken early with Calvin's go, because X gives new apps OAuth 2.0 only | [x.md](x.md) |
| 4 | **Nextdoor** | Neighbourhood network that local trades, cafés and shops care about. Upstream has no Nextdoor channel | Publish API is a **closed beta**: apply, Nextdoor decides. The Europe server is nextdoor.co.uk | Apply now (free, slow). Build our own channel only after access is granted | Below |
| 5 | Telegram | Few UK small businesses run Telegram channels | None (a bot made with @BotFather) | Live for older workspaces since December 2026, open to new ones from 26/12/2026 (code) | Below |
| 6 | Discord | Clubs, gyms, gaming cafés, hobby shops | None for our use (no privileged intents); ID verification once the bot is in 100 servers | Deploy wiring, legal wording and `OursDiscordProvider` done. App, bot, unhide | Below |
| 7 | Mastodon | Very small business audience, and upstream connects to one server only (mastodon.social) | None (app registered on that server) | Deploy wiring and legal wording done. Account, app, unhide | Below |
| 8 | WordPress | Many UK small business websites run on WordPress. Publishes the owner's approved posts as articles on their own site | **None.** The owner pastes an application password; no developer app | Done (`OursWordpressProvider`). Offered to new customers from 21/12/2026 | Below |
| 9 | Tumblr | Small UK business audience; suits makers, artists, shops with a visual style | None (register an app, no review) | Legal wording, deploy wiring, our user agent done. App, unhide | Below |
| 10 | DEV (dev.to) | Only for software and tech businesses | None: the owner pastes a DEV API key | Legal wording done. Unhide | Below |
| 11 | Twitch, Kick | Only for businesses that live-stream (gaming cafés, game shops). Posts go into the owner's stream chat | None found (register an app) | Legal wording, deploy wiring done. App each, unhide | Below |
| 12 | Whop | Only for businesses that sell memberships or courses on Whop | None found (dashboard app) | Legal wording, deploy wiring done. App, unhide | Below |
| 13 | Dribbble | Only for designers and studios | Check when creating the app (whether shot uploads need Dribbble's approval) | Legal wording, deploy wiring done. App, unhide | Below |
| 14 | Listmonk | Only for owners who run their own Listmonk newsletter server. Sends approved email campaigns | None: the owner creates an API user on their server | Done (`OursListmonkProvider`). Offered to new customers from 21/12/2026 | Below |
| 15 | MeWe | Very small UK audience | **Application only:** MeWe's developer programme is a limited beta and reviews each application | Legal wording, deploy wiring done. Apply, then app | Below |
| 16 | Reddit, Slack | Reddit: big, but communities ban self-promotion. Slack: team chat, not marketing | **Long shots:** Reddit approves every new app and needs a contract for commercial use; Slack wants commercial apps in its Marketplace, which needs 10 active workspaces first | Legal wording, deploy wiring and application text done. Apply (Reddit) or wait for customer demand (Slack) | Below |

**Recommendation (09/12/2026):** start YouTube and Pinterest applications now, because both wait on someone else. Switch Bluesky on whenever you like. Apply to Nextdoor. Leave Telegram, Discord and Mastodon until a customer asks: each adds a line to the add-channel screen and something to support, for very few customers.

**Update (11/12/2026):** Calvin asked for every platform in upstream's list, then chose "every one that can work" (08:26). Rows 3b to 16 are now ready in code, deploy wiring and legal wording, each waiting only for its developer app, bot or application and Calvin's go. Everything in "Can't work, or not safe for customers" stays hidden.

**Update (21/12/2026):** "shown on the live site" is not the same as "offered to new customers". A workspace made by public sign-up can connect only the channels listed in `publicChannels` (`libraries/nestjs-libraries/src/ours/trial-channels/trial.channel.service.ts`): Facebook, Instagram, Tumblr, Discord, Bluesky, WordPress and Listmonk (the last three since 21/12/2026). So each channel needs two switches: out of `HIDDEN_PROVIDERS`, and into `publicChannels`. Telegram, X, Threads, TikTok and LinkedIn Page have only the first. X stays out of the second on purpose, because each post costs us money.

**Update (26/12/2026):** Telegram is now in `publicChannels` too, with our own connect code (`ours/telegram/telegram.provider.ts`): an administrator connects a group, and customers can connect at the same time. The owner sees the chat's name and picture and connects it (`apps/frontend/src/ours/channels/telegram.connect.tsx`, since 28/12/2026); a channel is offered once the bot may post there. The same provider file writes a post's words the way Telegram reads them (lists, headings, link addresses, "<" and "&"), follows a group that Telegram turns into a supergroup, and tells an owner while scheduling when Telegram would refuse a post: over 4,096 characters, or 1,024 with a picture or video, a picture over 5 MB or a video over 20 MB. Threads, TikTok and LinkedIn Page still have only the first switch.

**Update (27/12/2026):** X is now in `publicChannels` too, with a monthly number of posts and no links ([x.md](x.md), "What a workspace gets"). Threads, TikTok and LinkedIn Page still have only the first switch.

**Update (01/01/2027):** Meta approved Threads, so Threads is in `publicChannels` too and out of `OURS_RESTRICTED_PROVIDERS` ([threads.md](threads.md)). TikTok and LinkedIn Page still have only the first switch.

### Can't work, or not safe for customers

| Platform | Why not |
|---|---|
| Medium | Impossible: Medium [issues no new API tokens](https://help.medium.com/hc/en-us/articles/213480228) and allows no new integrations |
| Hashnode | Hashnode's API is now for paid Pro accounts only (US$5 a month per seat, since June 2026), and upstream calls the old `gql-beta.hashnode.com` address. It can't work as built |
| Skool | Upstream's channel works only through its browser extension, which our hosted app doesn't use |
| Nostr, Lemmy | Nostr's connect form asks for the owner's private key and Lemmy's for their main password. We shouldn't hold either |
| Farcaster | Needs a crypto wallet and a paid Neynar account |
| VK | Russian network with no UK small-business audience; posts and data go to servers in Russia |
| Moltbook | A network for AI agents, not for businesses' customers |
| Snapchat, WhatsApp Channels, Facebook Groups | No API for posting organic content (upstream has no channel either) |

## What every new channel needs before it goes live

1. **Legal pages:** a bullet in the privacy policy (what we receive from the platform and why), the platform named where we list them, and its removal steps on the data deletion page. YouTube adds YouTube's own wording (see [youtube.md](youtube.md)).
2. **Deploy secrets:** put each on the Worker (`pnpm exec wrangler secret put <NAME>` in `ours/deploy/cloudflare`), and in the GitHub repository secret of the same name listed in `ours/deploy/cloudflare/README.md`, which the deploy workflow sends once GitHub Actions works again (disabled for this fork since 18/12/2026).
3. **Unhide:** remove the identifier from `HIDDEN_PROVIDERS`. In the same change, to offer it to new customers too, add it to `publicChannels` (see the 21/12/2026 update above), with its test and `ours/docs/trial-signup.md`.
4. **Deploy** (`pnpm run deploy`, see `ours/deploy/cloudflare/README.md`), with Calvin's go. Neither switch does anything on the live site until then.
5. **Check:** connect a channel on the live site with our own account and schedule one post that Calvin has approved. Never publish anything to a real account without his approval.
6. **Tell people, last:** once new customers can connect it, change its `status` to `now` in `ours/site/pages/company.mjs` and add it to "Available now" in `apps/frontend/src/ours/legal/about.tsx` (not while Meta is reviewing the app). The website must not promise a channel before the app offers it.

Weekly AI posts (`CAPTION_PLATFORMS` in `caption.plan.ts`) cover Facebook, Instagram and LinkedIn, and approving them schedules only to the Sandbox for now. New channels work from the calendar, where the owner writes or approves each post. Adding them to the weekly posts is a separate piece of work.

## Bluesky

- **Approval:** none. Bluesky's [developer guidelines](https://docs.bsky.app/docs/support/developer-guidelines) say an AT Protocol app can be published "with no involvement from Bluesky". The rules that apply to us: no automated or bulk interactions with other users (we only post what the owner approved), a monitored contact email (support@kanosena.com), a way to delete data on request (our data deletion page), and reasonable security (the app password is stored encrypted, like every channel token).
- **How it connects:** the owner types their handle and an **app password** into our form (`libraries/nestjs-libraries/src/ours/bluesky/bluesky.provider.ts`). Upstream's form said "Identifier" and "Password", which invites the main password. An app password can be deleted in Bluesky at any time (Settings, Privacy and security, App passwords), which stops us posting without the owner changing their real password. Upstream logs in with it before each post (Bluesky's session limits allow a few posts a day easily).
- **Limits:** 300 characters, up to 4 images or 1 video per post (upstream checks both).
- **Status (19/12/2026):** switched on with Calvin's go. The legal wording was already live; `bluesky` is out of `HIDDEN_PROVIDERS`.
- **21/12/2026:** offered to new customers too, after a check in the full app against a private copy of the Bluesky network (Bluesky's own `@atproto/dev-env`): connecting with an app password, a post with a link, a reply, and a picture with its description all worked, without posting anything publicly.
- **Go-live steps:**
  1. Merge the legal wording PR and deploy it. Done.
  2. Remove `bluesky` from `HIDDEN_PROVIDERS`, deploy (Calvin's go). Done 19/12/2026.
  3. Optional check: Calvin makes a Bluesky account for Kanosena (handle `kanosena.com` is possible with one DNS TXT record), connects it with an app password and schedules one post he has approved.

## Nextdoor

- **What exists:** Nextdoor's [Publish API](https://developer.nextdoor.com/docs/sharing-overview) lets "social media management platforms" link a customer's Nextdoor account and post for it, including from a [business profile](https://developer.nextdoor.com/docs/business-share). It is a **closed beta**: you [apply for access](https://developer.nextdoor.com/v1.0/reference/applying-for-access) with the Publishing API request form, and Nextdoor sends a client ID and secret if approved. No timeline is published. The [availability page](https://developer.nextdoor.com/reference/sharing-availability) lists a Europe server at `nextdoor.co.uk`.
- **Code:** upstream has no Nextdoor channel. After access, we'd build `OursNextdoorProvider` in our own folder (OAuth with the `profile` scope, `/me/profiles` to pick the business profile, create post), registered through `oursSocialProviders()`. Don't build it before access: the reference needs approval to test, and we don't guess method names.
- **Application answers** (paste into the form; check each field's wording first):
  - Company: Steady Lamp Ltd, trading as Kanosena. Website: https://kanosena.com. Contact: support@kanosena.com.
  - API requested: Publish API.
  - Use case: "Kanosena is an AI social media service for UK small businesses (1 to 20 staff), such as local trades, cafés and shops. Owners connect their own accounts, we draft posts from facts on their own website, and nothing is published until the owner approves it. We would like owners to connect their Nextdoor business profile so their approved updates (news, seasonal opening hours, offers they have confirmed) reach their neighbourhood. Posts are published from the owner's own business profile, never from Kanosena's."
  - Countries: United Kingdom first.
  - Redirect URI: `https://app.kanosena.com/integrations/social/nextdoor`. Logo: `assets/app-icon-1024.png`.
  - Privacy policy: https://kanosena.com/privacy/. Terms: https://kanosena.com/terms/.

## Telegram

- **Approval:** none. Telegram's [bot developer terms](https://telegram.org/tos/bot-developers) ask for a privacy policy (set through @BotFather, otherwise Telegram's standard policy applies), data minimisation, encryption at rest, and deletion on request.
- **How it connects:** the owner adds our bot to their channel as an admin, then sends it the code the app shows.
- **Steps:** Calvin opens @BotFather in Telegram, sends `/newbot`, names it "Kanosena", picks a username ending in `bot`, and sets our privacy policy URL (`https://kanosena.com/privacy/`) with BotFather's privacy policy setting. Then: GitHub secret `TELEGRAM_TOKEN`; `TELEGRAM_BOT_NAME` (the username, without @) as a var in `wrangler.jsonc`; unhide `telegram`; deploy. The legal pages name Telegram since 11/12/2026.
- **Check:** add the bot to a test channel Calvin owns, connect it in the app, and post one message he has approved.
- **Done 11/12/2026:** bot @KanosenaBot (name "Kanosena") made by Calvin with @BotFather from his own Telegram account; privacy policy set to `https://kanosena.com/privacy/` in BotFather; GitHub secret `TELEGRAM_TOKEN` (46 characters) set from the Mac; `TELEGRAM_BOT_NAME` `KanosenaBot` in `wrangler.jsonc`; `telegram` taken out of `HIDDEN_PROVIDERS` (deploy needs Calvin's go).

## Discord

- **Approval:** none for our use. Since Discord's [2026 change](https://support-dev.discord.com/hc/articles/40281523410967), review is for privileged intents (members, presence, message content) at 10,000+ users; posting to a channel needs none of them.
- **How it connects:** the owner picks their server on Discord's own screen and adds our bot with four permissions only (send messages, create public and private threads, send messages in threads). They then pick a channel for each post. Our `OursDiscordProvider` (`libraries/nestjs-libraries/src/ours/discord/`, 11/12/2026) names the connected channel after the server, with its icon; upstream named every server after our app, so an owner would have seen "Kanosena" for each server. It also keeps our brand in the error messages.
- **Limits:** messages up to 1,980 characters with pictures; Discord asks for ID verification of the bot's owner once the bot is in 100 servers ([Discord](https://discord.com/blog/the-future-of-bots-on-discord)).
- **Steps:** a Discord account for Kanosena (support@kanosena.com); an application named "Kanosena" at discord.com/developers with the app icon, our terms and privacy URLs, and a bot (Public Bot on, no privileged intents); OAuth2 redirect `https://app.kanosena.com/integrations/social/discord`. GitHub secrets `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID` (the bot token); unhide `discord`; deploy. The legal pages name Discord since 11/12/2026.
- **Check:** add the bot to a test server Calvin owns, connect it, and post one message he has approved.
- **Done 11/12/2026:** Discord account support@kanosena.com, username kanosenaapp ("kanosena" taken), made by Calvin in Safari because the built-in browser couldn't pass Discord's captcha; private test server "Kanosena test"; application "Kanosena" (yellow K icon, description, terms and privacy links, redirect above, Public Client off; bot public, no OAuth2 code grant, no privileged intents); GitHub secrets `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` (32), `DISCORD_BOT_TOKEN_ID` (72) set from the Mac; `discord` taken out of `HIDDEN_PROVIDERS` (PR 70, deploy run 48813678668). Connected on the review account in the built-in browser (Discord showed an "Are you human?" check on Authorise, which Calvin did); the permission screen asks for Send Messages and three thread permissions on the server picked. Calvin's approved test message published once in #general of "Kanosena test" at 16:00, sent by the Kanosena bot. The channel picture is grey because the test server has no icon. kanosena.com lists Discord as available.

## Mastodon

- Upstream's channel works with one server (`MASTODON_URL`, default `https://mastodon.social`), so owners on other servers can't connect. Upstream's any-server version (`mastodon.custom.provider.ts`) is switched off upstream.
- **Steps:** a mastodon.social account for Kanosena; Preferences, Development, New application named "Kanosena" with website `https://kanosena.com`, scopes `write:statuses`, `write:media`, `profile`, redirect `https://app.kanosena.com/integrations/social/mastodon`. GitHub secrets `MASTODON_CLIENT_ID` (client key), `MASTODON_CLIENT_SECRET`; unhide `mastodon`; deploy. The legal pages name Mastodon (mastodon.social) since 11/12/2026.
- **11/12/2026:** mastodon.social account `kanosena` made by Calvin (support@kanosena.com), but its confirmation email never arrived (two resends; other mail reaches that iCloud address fine), so the app and keys wait. If it still doesn't arrive, change the account's email to another Kanosena address or ask mastodon.social's admins.
- **Not done on purpose:** upstream's any-server channel (`mastodon.custom.provider.ts`) is switched off upstream and registers itself on each server as "Postiz". If customers on other servers ask, build our own version of it.

## WordPress

- **Approval:** none. WordPress sites have a built-in REST API.
- **How it connects:** the owner types their site address, their WordPress username and an **application password** (WordPress 5.6 or later: Users, Profile, Application Passwords; the site must use https, and since 21/12/2026 we refuse an http address so the password is never sent unencrypted). Our `OursWordpressProvider` (21/12/2026) asks for it by that name and says where to make one; upstream's form said "Password", and WordPress refuses the one the owner signs in with. The channel is named after the site, not the WordPress user. Upstream checks the address against private networks before calling it. Posts go out as articles, with pictures uploaded to the site's media library first. Requests now say `Kanosena/1.0` instead of `Postiz/1.0` (`appUserAgent()` in `ours/brand/brand.ts`), because the user agent shows in the owner's site logs and security plug-ins.
- **Switched on 21/12/2026** in the code, for every workspace; live after the next deploy. No secrets.
- **Tested 21/12/2026** against a real WordPress 7.2 site on a private machine: connecting (right and wrong password, address with and without a final "/"), listing post types, uploading a picture and saving a draft article all worked.
- **Check:** connect a test WordPress site Calvin owns and send one approved article with the post's status setting on draft or private first (upstream's WordPress settings have a status; the default is publish).
- **Note:** this is the blog posts plan's step B2. The blog-post writer (B1, `OURS_BLOG_POSTS`) and this channel can go live separately.

## Tumblr

- **Approval:** none. Register an app at tumblr.com/oauth/apps (signed in as a Kanosena Tumblr account). Tumblr's API agreement asks the app to say it uses Tumblr and that Tumblr did not build or endorse it (done in the privacy policy and terms), and to get the user's affirmative permission before posting (every post waits for the owner's approval). Limits: 250 posts a day per user, 5,000 API calls a day per app.
- **App settings:** name "Kanosena", website `https://kanosena.com`, description from the Nextdoor answers above, contact support@kanosena.com, default callback and OAuth2 redirect `https://app.kanosena.com/integrations/social/tumblr`. Copy the OAuth consumer key and secret.
- **Steps:** GitHub secrets `TUMBLR_CLIENT_ID` (consumer key), `TUMBLR_CLIENT_SECRET`; unhide `tumblr`; deploy. Requests now say `Kanosena/1.0`, not `Postiz/1.0`.
- **Done 11/12/2026:** Tumblr account support@kanosena.com (made by Calvin), blog `kanosenaapp` ("kanosena" was taken), title Kanosena, yellow K picture; app "Kanosena" registered with the redirect above; GitHub secrets `TUMBLR_CLIENT_ID` and `TUMBLR_CLIENT_SECRET` (50 characters) set from the Mac; `tumblr` taken out of `HIDDEN_PROVIDERS` (PR 67, deployed with Calvin's go). First post failed on upstream's empty-Title check (fixed in PR 68); then one Calvin-approved post published 14:23 UK: https://www.tumblr.com/kanosenaapp/835714060580536320 (keep it). kanosena.com lists Tumblr as available. Small gap: the composer shows the channel's address as `https://www.tumblr.com/blog/view/kanosenaapp` instead of a handle (upstream's profile field); a one-line `OursTumblrProvider` could fix it if customers find it odd.
- **Check:** connect a test blog and post one approved post.

## DEV (dev.to)

- **Approval:** none. The owner creates an API key in DEV (Settings, Extensions, DEV Community API Keys) and pastes it. We store it encrypted. The connect form says where to make the key (`OursDevToProvider`, 21/12/2026).
- **Steps:** unhide `devto`; deploy. No secrets.
- **Check:** connect a test DEV account and publish one approved article. Upstream always publishes straight away (`published: true`), so the test article is public: Calvin approves its text first.

## Twitch and Kick

- **What they do:** post the owner's approved text into their own live-stream chat (Twitch also as an announcement). Useful only for businesses that stream.
- **Twitch app:** dev.twitch.tv/console, Applications, Register Your Application (the Twitch account needs two-factor sign-in turned on first). Name "Kanosena" (must be unique on Twitch, shown on the user's Connections page), OAuth redirect `https://app.kanosena.com/integrations/social/twitch`, category "Website Integration". Manage, copy the Client ID, New Secret. GitHub secrets `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` ([Twitch: register your app](https://dev.twitch.tv/docs/authentication/register-app), checked 11/12/2026).
- **Kick app:** kick.com/settings/developer: name "Kanosena", description, redirect `https://app.kanosena.com/integrations/social/kick`. Copy the client ID and secret. GitHub secrets `KICK_CLIENT_ID`, `KICK_SECRET`. Check Kick's [OAuth docs](https://docs.kick.com/getting-started/generating-tokens-oauth2-flow) when creating the app (not readable from here).
- **Steps:** unhide `twitch` and/or `kick`; deploy.
- **Reconnecting:** upstream can add `?refresh=...` to the redirect in the token request, but only when the platform sends the owner back with it, which these three never do (we never put it in the sign-in link). So the one redirect above is enough (checked in the code 21/12/2026).

## Whop

- **What it does:** posts the owner's approved posts, with replies, to a forum in a community they run on Whop.
- **App:** Whop developer dashboard (whop.com/dashboard/developer), new app "Kanosena", OAuth section: redirect `https://app.kanosena.com/integrations/social/whop` (exact match), scopes `openid`, `profile`, `email`, `forum:post:create`, `forum:read`, `company:basic:read` (check each exists in "View available scopes"). Copy the client ID (`app_...`). Upstream uses PKCE and no secret ([Whop OAuth guide](https://docs.whop.com/developer/guides/oauth), checked 11/12/2026; no app review mentioned).
- **Steps:** GitHub secret `WHOP_CLIENT_ID`; unhide `whop`; deploy.
- **Gaps:** upstream asks for `email`, which it never uses (privacy policy says we don't store it).

## Dribbble

- **App:** Dribbble's new application page (signed in as a Kanosena Dribbble account): name "Kanosena", website `https://kanosena.com`, callback `https://app.kanosena.com/integrations/social/dribbble` (three b's, as in the code; upstream's own docs spell it with two). Copy the client ID and secret. **Check when creating the app** whether Dribbble limits shot uploads through the API to approved apps or to certain account types.
- **Steps:** GitHub secrets `DRIBBBLE_CLIENT_ID`, `DRIBBBLE_CLIENT_SECRET`; unhide `dribbble`; deploy.
- **Quirk:** upstream's Dribbble token refresh calls Pinterest's sandbox by mistake, but Dribbble tokens don't expire, so it never runs in practice.

## Listmonk

- **What it does:** sends the owner's approved email campaigns from their own Listmonk server to a list they pick, and shows sent, views, clicks and bounces.
- **How it connects:** the owner types their Listmonk address, and the username and token of an API user they create (Admin, Users, new user of type API). The user's role needs only: `lists:get_all`, `templates:get`, `campaigns:get_all`, `campaigns:manage_all` and `campaigns:send`. We never see subscriber details. The address must start with https://, so the token is never sent unencrypted. Our own email campaigns feature (Amazon SES, PR 39) is separate and not live.
- **Tested 21/12/2026** against a real Listmonk server on a private machine, with that role: upstream refused the login because it checks it by reading the server's settings, and every call failed when the address ended in "/". `OursListmonkProvider` fixes both; connecting, lists, templates, sending a campaign and its numbers then worked.
- **Switched on 21/12/2026** in the code, for every workspace; live after the next deploy. No secrets.

## MeWe

- **Approval:** MeWe's [developer programme](https://dev.mewe.com) is a limited beta: request a developer account, MeWe reviews it, then create an application in developer settings.
- **Application answers:** reuse the Nextdoor use-case text above (MeWe instead of Nextdoor; posts go to the owner's timeline or a group they pick). Redirect `https://app.kanosena.com/integrations/social/mewe`.
- **Steps (after approval):** GitHub secrets `MEWE_APP_ID`, `MEWE_API_KEY`; unhide `mewe`; deploy.

## Reddit (application)

- **Why it's a long shot:** every new app needs Reddit's approval under its Responsible Builder Policy, and commercial use needs Reddit's permission and a contract ([Reddit Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/14945211791892-Reddit-Data-API-Wiki), checked 11/12/2026). Most subreddits also ban self-promotion; our terms now tell owners to follow each community's rules.
- **Application answers** (use Reddit's developer support form; check each field first; stop before Submit for Calvin):
  - Company: Steady Lamp Ltd (17533499), trading as Kanosena, https://kanosena.com, support@kanosena.com.
  - Use: "Kanosena helps UK small businesses publish posts they have written or approved. An owner connects their own Reddit account and chooses a community; nothing is posted without the owner's explicit approval of the exact text. We read only what posting needs: the communities' rules and flairs, the owner's own recent posts (to link to the published post) and the score and comment counts of posts we published for them. We do not collect, store or analyse other users' content, do not train AI on Reddit data, and do not sell or share it."
  - Volume: low, a few posts a week per business.
  - Commercial: yes, a paid subscription service; ask for the commercial terms.
  - Redirect `https://app.kanosena.com/integrations/social/reddit`; scopes `identity`, `submit`, `read`, `flair`.
- **After approval:** GitHub secrets `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`; unhide `reddit`; deploy.

## Slack (only if customers ask)

- **Why it waits:** Slack says commercially distributed apps belong in the Slack Marketplace, and listing needs 10 active workspaces and 20 monthly users first.
- **App, if we go ahead:** api.slack.com/apps, Create New App "Kanosena", bot scopes `channels:read`, `chat:write`, `users:read`, `channels:join`, `chat:write.customize`, redirect `https://app.kanosena.com/integrations/social/slack`, Manage Distribution. GitHub secrets `SLACK_ID` (client ID), `SLACK_SECRET`.
- **Gap to fix first:** like Discord before `OursDiscordProvider`, upstream names every connected Slack workspace after our bot ("Kanosena"), not the workspace. Build an `OursSlackProvider` that uses the workspace name before offering it.
