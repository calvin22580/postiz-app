# More platforms: which ones, in what order, and what each needs

Which of upstream's other channels are worth offering to UK small businesses, what each platform's approval involves, and the steps to switch each one on. Facebook, Instagram, LinkedIn, Google Business Profile, TikTok, Threads and X have packs of their own ([x.md](x.md) since 11/12/2026: X's API is now pay per post, with no review).

- **Checked on:** 09/12/2026, and again on 11/12/2026 for X, Slack, Reddit, Medium and the channels Calvin asked about from upstream's full list, against the official pages linked below and our fork's code (upstream v2.26.0 merged up to `820a02f0`).
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, 128 City Road, London, EC1V 2NX, support@kanosena.com, https://kanosena.com, app at https://app.kanosena.com.
- Every channel below stays in `HIDDEN_PROVIDERS` (`ours/deploy/cloudflare/wrangler.jsonc`) until Calvin says go. Sign-up is off on the live site, so a channel unhidden there for a review demo is seen only by our own test accounts.

## The ranking

UK reach figures: Ofcom Online Nation 2025 (share of UK online adults each month) and DataReportal Digital 2025 UK (ad reach). They show where customers are, not which platform suits a given business.

| # | Platform | Why it matters for a UK small business | Approval | Our effort | Pack |
|---|---|---|---|---|---|
| 1 | **YouTube** | Reaches 94% of UK online adults (Ofcom). Shorts suit trades, food, fitness, salons. Needs a video, which the owner uploads (our AI makes captions and images, not video) | Google OAuth verification of two sensitive scopes, up to 10 days. **No YouTube audit needed any more**: since 02/11/2026 uploads from unverified API projects are no longer forced to private. Default quota 100 uploads a day per project | Code done (`OursYoutubeProvider`, three scopes). Separate Google Cloud project, consent screen, demo video | [youtube.md](youtube.md) |
| 2 | **Pinterest** | 15.5m UK ad reach (DataReportal). Strong for shops, food, weddings, home and garden, beauty, crafts: people plan purchases there. Pins need an image, which every weekly post already has | Two steps: Trial access (app form, privacy policy check), then Standard access with a demo video. Trial pins are visible only to us | No code change. App, Trial request, demo, Upgrade | [pinterest.md](pinterest.md) |
| 3 | **Bluesky** | Small in the UK, but free to add and liked by some local, creative and public-sector audiences | **None.** No developer app, no review: the owner connects with their handle and an app password | Code done (`OursBlueskyProvider`: app password form). Legal wording, then unhide | Below |
| 3b | **X** | 22.2m UK adults a month in 2024 (Ofcom Online Nation 2024), falling but still large. Suits most trades, cafés and shops | **None.** Pay-per-use developer account: about 1p a post, about 15p with a link | Code upstream, deploy wiring, cost switch and legal wording done (11/12/2026). X account, developer app, credits | [x.md](x.md) |
| 4 | **Nextdoor** | Neighbourhood network that local trades, cafés and shops care about. Upstream has no Nextdoor channel | Publish API is a **closed beta**: apply, Nextdoor decides. The Europe server is nextdoor.co.uk | Apply now (free, slow). Build our own channel only after access is granted | Below |
| 5 | Telegram | Few UK small businesses run Telegram channels | None (a bot made with @BotFather) | Deploy wiring and legal wording done. Bot, unhide | Below |
| 6 | Discord | Clubs, gyms, gaming cafés, hobby shops | None for our use (no privileged intents); ID verification once the bot is in 100 servers | Deploy wiring, legal wording and `OursDiscordProvider` done. App, bot, unhide | Below |
| 7 | Mastodon | Very small business audience, and upstream connects to one server only (mastodon.social) | None (app registered on that server) | Deploy wiring and legal wording done. Account, app, unhide | Below |

**Recommendation (09/12/2026):** start YouTube and Pinterest applications now, because both wait on someone else. Switch Bluesky on whenever you like. Apply to Nextdoor. Leave Telegram, Discord and Mastodon until a customer asks: each adds a line to the add-channel screen and something to support, for very few customers.

**Update (11/12/2026):** Calvin asked for every platform in upstream's list. X, Telegram, Discord and Mastodon are now ready in code, deploy wiring and legal wording, each waiting only for its developer app or bot and Calvin's go. Everything in "Not worth offering" stays hidden.

### Not worth offering

| Platform | Why not |
|---|---|
| Reddit | Every new app needs Reddit's approval under its Responsible Builder Policy, commercial use needs Reddit's permission and a contract ([Reddit Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/14945211791892-Reddit-Data-API-Wiki), checked 11/12/2026), and communities ban self-promotion, so business posts get removed or the account banned |
| Slack | Internal team chat, not marketing. Slack says the Marketplace is the only route for commercially distributed apps, and an app needs 10 active workspaces and 20 monthly users before it can be listed ([rate limit change](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps), [Marketplace guidelines](https://docs.slack.dev/slack-marketplace/slack-marketplace-app-guidelines-and-requirements/), checked 11/12/2026) |
| Medium | Impossible: Medium [issues no new API tokens](https://help.medium.com/hc/en-us/articles/213480228) and allows no new integrations |
| Skool | Upstream's channel works only through its browser extension, which our hosted app doesn't use |
| Nostr, Lemmy | Nostr's connect form asks for the owner's private key and Lemmy's for their main password. We shouldn't hold either |
| VK | Russian network with no UK small-business audience; posts and data go to servers in Russia |
| Snapchat, WhatsApp Channels, Facebook Groups | No API for posting organic content |
| Tumblr, Dev.to, Hashnode, Farcaster, MeWe, Whop, Moltbook, Kick, Twitch, Dribbble | Not where UK small businesses' customers are (Farcaster also needs a crypto wallet and a paid Neynar account; Moltbook is a network for AI agents; Kick and Twitch post into live-stream chat). They stay hidden |
| WordPress | Covered by the blog posts plan (B2), not as a social channel |
| Listmonk | Newsletters are covered by the email campaigns feature |

## What every new channel needs before it goes live

1. **Legal pages:** a bullet in the privacy policy (what we receive from the platform and why), the platform named where we list them, and its removal steps on the data deletion page. YouTube adds YouTube's own wording (see [youtube.md](youtube.md)).
2. **Deploy secrets:** GitHub repository secrets with the names in `ours/deploy/cloudflare/README.md`. The deploy workflow sends each one that is set.
3. **Unhide:** remove the identifier from `HIDDEN_PROVIDERS` and deploy with the "Deploy to Cloudflare (ours)" workflow, with Calvin's go.
4. **Check:** connect a channel on the live site with our own account and schedule one post that Calvin has approved. Never publish anything to a real account without his approval.

Weekly AI posts (`CAPTION_PLATFORMS` in `caption.plan.ts`) cover Facebook, Instagram and LinkedIn, and approving them schedules only to the Sandbox for now. New channels work from the calendar, where the owner writes or approves each post. Adding them to the weekly posts is a separate piece of work.

## Bluesky

- **Approval:** none. Bluesky's [developer guidelines](https://docs.bsky.app/docs/support/developer-guidelines) say an AT Protocol app can be published "with no involvement from Bluesky". The rules that apply to us: no automated or bulk interactions with other users (we only post what the owner approved), a monitored contact email (support@kanosena.com), a way to delete data on request (our data deletion page), and reasonable security (the app password is stored encrypted, like every channel token).
- **How it connects:** the owner types their handle and an **app password** into our form (`libraries/nestjs-libraries/src/ours/bluesky/bluesky.provider.ts`). Upstream's form said "Identifier" and "Password", which invites the main password. An app password can be deleted in Bluesky at any time (Settings, Privacy and security, App passwords), which stops us posting without the owner changing their real password. Upstream logs in with it before each post (Bluesky's session limits allow a few posts a day easily).
- **Limits:** 300 characters, up to 4 images or 1 video per post (upstream checks both).
- **Go-live steps:**
  1. Merge the legal wording PR and deploy it.
  2. Remove `bluesky` from `HIDDEN_PROVIDERS`, deploy (Calvin's go).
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
  - Privacy policy: https://app.kanosena.com/privacy.html. Terms: https://app.kanosena.com/terms.html.

## Telegram

- **Approval:** none. Telegram's [bot developer terms](https://telegram.org/tos/bot-developers) ask for a privacy policy (set through @BotFather, otherwise Telegram's standard policy applies), data minimisation, encryption at rest, and deletion on request.
- **How it connects:** the owner adds our bot to their channel as an admin, then sends it the code the app shows.
- **Steps:** Calvin opens @BotFather in Telegram, sends `/newbot`, names it "Kanosena", picks a username ending in `bot`, and sets our privacy policy URL (`https://kanosena.com/privacy/`) with BotFather's privacy policy setting. Then: GitHub secret `TELEGRAM_TOKEN`; `TELEGRAM_BOT_NAME` (the username, without @) as a var in `wrangler.jsonc`; unhide `telegram`; deploy. The legal pages name Telegram since 11/12/2026.
- **Check:** add the bot to a test channel Calvin owns, connect it in the app, and post one message he has approved.

## Discord

- **Approval:** none for our use. Since Discord's [2026 change](https://support-dev.discord.com/hc/articles/40281523410967), review is for privileged intents (members, presence, message content) at 10,000+ users; posting to a channel needs none of them.
- **How it connects:** the owner picks their server on Discord's own screen and adds our bot with four permissions only (send messages, create public and private threads, send messages in threads). They then pick a channel for each post. Our `OursDiscordProvider` (`libraries/nestjs-libraries/src/ours/discord/`, 11/12/2026) names the connected channel after the server, with its icon; upstream named every server after our app, so an owner would have seen "Kanosena" for each server. It also keeps our brand in the error messages.
- **Limits:** messages up to 1,980 characters with pictures; Discord asks for ID verification of the bot's owner once the bot is in 100 servers ([Discord](https://discord.com/blog/the-future-of-bots-on-discord)).
- **Steps:** a Discord account for Kanosena (support@kanosena.com); an application named "Kanosena" at discord.com/developers with the app icon, our terms and privacy URLs, and a bot (Public Bot on, no privileged intents); OAuth2 redirect `https://app.kanosena.com/integrations/social/discord`. GitHub secrets `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN_ID` (the bot token); unhide `discord`; deploy. The legal pages name Discord since 11/12/2026.
- **Check:** add the bot to a test server Calvin owns, connect it, and post one message he has approved.

## Mastodon

- Upstream's channel works with one server (`MASTODON_URL`, default `https://mastodon.social`), so owners on other servers can't connect. Upstream's any-server version (`mastodon.custom.provider.ts`) is switched off upstream.
- **Steps:** a mastodon.social account for Kanosena; Preferences, Development, New application named "Kanosena" with website `https://kanosena.com`, scopes `write:statuses`, `write:media`, `profile`, redirect `https://app.kanosena.com/integrations/social/mastodon`. GitHub secrets `MASTODON_CLIENT_ID` (client key), `MASTODON_CLIENT_SECRET`; unhide `mastodon`; deploy. The legal pages name Mastodon (mastodon.social) since 11/12/2026.
- **Not done on purpose:** upstream's any-server channel (`mastodon.custom.provider.ts`) is switched off upstream and registers itself on each server as "Postiz". If customers on other servers ask, build our own version of it.
