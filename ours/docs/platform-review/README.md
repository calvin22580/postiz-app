# Meta and LinkedIn review packs

Everything needed to set up the developer apps and submit the reviews for Facebook, Instagram and LinkedIn, once Calvin has logged in.

- **Checked on:** 16/11/2026, against the official Meta and LinkedIn pages linked in each file, and against upstream Postiz v2.26.0 code (scopes and callback URLs are copied from `libraries/nestjs-libraries/src/integrations/social/`).
- **Live site:** https://app.kanosena.com (test login `review@steadylamp.com`, password in Calvin's password manager and Mac `.env` as `DEPLOY_TEST_LOGIN_PASSWORD`. Never put it in this repo).
- **Company:** Steady Lamp Ltd, support@kanosena.com. Anything only Calvin knows is marked **[FILL IN]**.
- `PLATFORM_APPROVALS.md` (repo root) is the background research. This folder is the hands-on pack and wins where they differ.

## Files

| File | What it is |
|---|---|
| [settings.md](settings.md) | Every URL, redirect URI, app setting and secret the apps need |
| [meta.md](meta.md) | Meta: the app, permissions with justification text, reviewer instructions, data handling answers |
| [meta-screencasts.md](meta-screencasts.md) | One screencast script per Meta permission |
| [threads.md](threads.md) | Threads on the same Meta app: permissions, justification text, dashboard steps, screencasts, reviewer instructions (09/12/2026) |
| [linkedin.md](linkedin.md) | LinkedIn: products, form answers, use cases, reviewer instructions, screencast script |
| [chrome-meta.md](chrome-meta.md) | Prompt to paste into Claude in Chrome after logging in to Meta |
| [chrome-meta-app-review.txt](chrome-meta-app-review.txt) | Prompt that fills in Meta App Review and stops before Submit |
| [chrome-linkedin.md](chrome-linkedin.md) | Prompt to paste into Claude in Chrome after logging in to LinkedIn |
| [google-business-profile.md](google-business-profile.md) | Google Business Profile: API access rules, Cloud project and consent screen settings, application answers, steps after approval (09/12/2026) |
| [tiktok.md](tiktok.md) | TikTok: app settings, scopes, review text, demo video script, audit answers (09/12/2026) |
| `assets/app-icon-1024.png`, `assets/app-icon-600.png`, `assets/app-icon-300.png`, `assets/profile-picture-1080.png` | Kanosena logo, the yellow K on violet, as square images (Meta wants 1024×1024, TikTok 600×600 with square corners, LinkedIn a square logo; the 1080 one is for profile pictures). See "The logo" below |
| [more-platforms.md](more-platforms.md) | Which other platforms to offer and in what order (YouTube, Pinterest, Bluesky, X, Nextdoor, Telegram, Discord, Mastodon, WordPress, Tumblr, DEV, Twitch, Kick, Whop, Dribbble, Listmonk, MeWe), what each approval needs, Reddit and MeWe application answers, why Slack waits, which of upstream's channels stay hidden and why, Nextdoor application answers (09/12/2026, updated 11/12/2026) |
| [youtube.md](youtube.md) | YouTube: Google OAuth verification of our three scopes, Cloud project and consent screen, justifications, YouTube's own rules, demo video script (09/12/2026) |
| [pinterest.md](pinterest.md) | Pinterest: business account, app form text, Trial then Standard access, demo video script (09/12/2026) |
| [x.md](x.md) | X: pay-per-use developer account (no review), app settings, what each post costs, go-live steps (11/12/2026) |

**Meta status (19/11/2026):** app `Kanosena` (App ID `1614622909955028`) is set up, icon and URLs done, both test channels connected. Business Verification approved and the four screencasts recorded (19/11); App Review is ready to fill in. See "Submission state and plan" in `meta.md`; the fill-in prompt is `chrome-meta-app-review.txt`.

## The logo (yellow K, since 11/12/2026)

Kanosena's logo is the butter-yellow K sticker on violet (Story Mode). It replaces the white K on teal (`#1F5F5B`). Sources: `ours/site/public/favicon.svg` (plain K, for small sizes) and `assets/profile-picture-1080.png` (K on violet, for square icons and profile pictures; the `app-icon-*` files are this one resized).

| Where | Logo now | What to do |
|---|---|---|
| kanosena.com (favicon, touch icon, share picture, `logo-512.png`) | Yellow K | Nothing |
| app.kanosena.com sidebar, sign-in panel, emails | Yellow K | Nothing |
| app.kanosena.com browser-tab icon, connect-link screen, iPhone home-screen icon | Yellow K from 11/12/2026 | Goes live with the next app deploy |
| Facebook Page, Instagram `kanosena.app` | Yellow K (10/12/2026) | Nothing |
| Google consent screen | Yellow K (`kanosena-google-logo-120.png`) | Nothing. Branding is under review: don't change it |
| Meta app icon (shows on the Facebook and Instagram connect dialog) | Teal | Swap to `app-icon-1024.png` before the Threads review is sent, never while a Meta review is open |
| Threads `@kanosena.app` picture | Teal | Swap to `profile-picture-1080.png` (or import it from Instagram) |
| LinkedIn app logo, LinkedIn Page logo | Teal | Wait for the Vetting Appeal decision, then swap both together (`app-icon-300.png`, `profile-picture-1080.png`) |
| TikTok app icon | Teal, as submitted | TikTok allows no changes while an app is in review. After approval, submit `app-icon-600.png` as its own change (TikTok reviews each change on its own; approved details stay live) |
| X `@kanosenaapp` and the X app | Handled in the X go-live work (`x.md`) | |
| Stripe Checkout branding | Not checked (test mode only) | Set the icon when Stripe goes live |
| YouTube channel, Pinterest, Discord, Telegram and other new accounts | Not created yet | Use `profile-picture-1080.png` for pictures and `app-icon-*` for developer apps |

## The order

1. **Calvin logs in** to Meta (developers.facebook.com, business.facebook.com) and LinkedIn in Chrome, and pastes the matching Chrome prompt. The prompt creates the apps, fills in settings and redirect URIs, starts Business Verification and the LinkedIn Development tier request, and puts the app IDs and secrets straight into the Cloudflare Worker (never into chat).
2. **We redeploy** (GitHub workflow "Deploy to Cloudflare (ours)"), so the live site can connect real channels. In Development mode only people with a role on the app can connect, which is what we need to record the screencasts.
3. **Record the screencasts** on the live site with Calvin's own Facebook Page, Instagram professional account and LinkedIn Page, following the scripts. This also makes the "at least one successful API call" Meta needs before each permission can be submitted.
4. **Submit:** Meta App Review (after Business Verification and Tech Provider access verification), then the LinkedIn Standard tier (after the Development tier is granted).

## What the live app was missing, and what this PR fixed

| Gap | Status |
|---|---|
| No public page describing the product. `/` shows "Registration is disabled" with no privacy or terms links. Meta and LinkedIn both ask for a website, and reviewers look for the privacy policy | **Fixed:** new public page `/about.html` (what the service does, what each platform is used for, links to log-in and legal pages). Use it as the app's website URL |
| Log-in page had no privacy, terms or data deletion links | **Fixed:** links added under the panel on the log-in and sign-up pages |
| No app icon at the sizes the dashboards ask for | **Fixed:** Kanosena icons in `assets/` |
| Data deletion: Meta wants an instructions URL or a callback | Already there: `/data-deletion.html` (instructions URL). Real erasure exists since PR #12. A signed callback is not needed |

## Still open (not fixed here)

1. ~~**Legal pages say "Draft … not yet in force".**~~ Fixed 19/11/2026: the pages are in force from 19/11/2026, with no draft notice, and the privacy policy names what we receive from LinkedIn and lists Stripe. The ICO registration number is still to come; the policy only mentions it once it is set. A solicitor's review is still worth doing before paid launch.
2. **steadylamp.com does not mention the product.** It only shows Life in the UK Questions. LinkedIn verifies the organisation's website and Meta checks the business. Add a short "Kanosena" entry (one line and a link to `https://app.kanosena.com/about.html`) to the steadylamp.com site. This is Calvin's own site, outside this repo.
3. **One Meta app, no Instagram (Standalone).** Meta no longer offers Instagram Login to new apps (found 17/11/2026), so only the Instagram channel that goes through a linked Facebook Page works. Customers need their Instagram professional account linked to a Facebook Page. The standalone channel is hidden on the live site. A second app, "Tidepost Business", was created before this was found and is left unused on Calvin's instruction (see `meta.md`).
4. **LinkedIn product clash (confirmed 19/11/2026, handled: our own LinkedIn Page provider uses `r_basicprofile`, personal LinkedIn channel hidden; see `linkedin.md`).** A developer reports that **Community Management API** and **Sign In with LinkedIn using OpenID Connect** cannot both be on one app. Our code asks for `openid` and `profile` (from OpenID Connect) and the organisation scopes (from Community Management) on one app, and refuses to connect if any is missing. The Chrome prompt checks this and reports back. If it is true, a small change in our own files is needed (a LinkedIn provider that gets the name and picture from `r_basicprofile` instead of `openid`/`profile`). See `linkedin.md`.
5. **Facebook Login for Business prefers a configuration ID.** Our code sends the classic `scope` list. Meta says for user tokens "scope can still be included, we recommend that you do not use it". So it should work. If the login dialog refuses it during setup, the fix is a configuration ID, which needs a code change.
6. **Test accounts Calvin needs:** a Facebook Page he admins, an Instagram professional account (Business or Creator) linked to that Page, and the LinkedIn Company Page for Steady Lamp Ltd (also needed to verify the LinkedIn app). **[FILL IN: which Page and accounts to use]**
7. **LinkedIn data storage limits** (pre-launch item 11) still need checking before the LinkedIn Standard tier submission.
8. **LinkedIn comments are not shown in the app.** LinkedIn's Page Management test cases 3–4 (show a member's comment and commenter fields) don't apply. LinkedIn says to "just note that in your recording". The script does this.
9. **Personal LinkedIn channel.** Upstream also lists a personal-profile LinkedIn channel. We are not asking for the Executive Management use case, so the script does not show it. Consider hiding it from customers in a later PR.
