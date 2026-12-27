# TikTok review pack

Everything needed to set up the TikTok developer app, record the demo video and submit the app review, then apply for the Content Posting API audit.

- **Checked on:** 09/12/2026, against the TikTok for Developers pages linked at the end, and against upstream Postiz v2.26.0 (`libraries/nestjs-libraries/src/integrations/social/tiktok.provider.ts`).
- **Plan for Calvin:** https://claude.ai/artifact/AbY6aRzGc7DFiJ4J6hEyyF
- **Channel:** `tiktok` (Login Kit + Content Posting API on developers.tiktok.com). The `tiktok-business` channel (TikTok API for Business) is not used and stays hidden.

## Two approvals

1. **App review** of the app, its products and scopes. Takes "several days to two weeks". Until it is approved, only Sandbox target users can connect.
2. **Content Posting API audit**, applied for after the app is live (`https://developers.tiktok.com/application/content-posting-api`). Until it passes:
   - every post is private (`SELF_ONLY`), and the TikTok account must be **private** when posting (business accounts are always public, so the test account is a personal account set to private);
   - at most 5 accounts can post through the app in 24 hours.

   Posts made before the audit stay private afterwards. **No customer connects TikTok before the audit passes.** Our provider forces `SELF_ONLY` until `OURS_TIKTOK_AUDITED=true`.

## App settings

| Field | Value |
|---|---|
| Developer account | support@kanosena.com |
| App owner | Organisation **Steady Lamp Ltd** |
| App name | `Kanosena` (must not mention TikTok or any other platform) |
| App icon | Submitted 11/12/2026 with `assets/app-icon-1024.png` (white K on teal). After the app review, swap to `assets/app-icon-600.png` (600×600 PNG, yellow K on violet, square corners as TikTok asks); TikTok allows no edits while an app is in review |
| Category | Business (or the closest: Productivity) |
| Description (shown on TikTok's consent screen) | `Kanosena helps UK small businesses plan and schedule social media posts. Nothing is posted until you approve it.` |
| Terms of Service URL | `https://app.kanosena.com/terms.html` |
| Privacy Policy URL | `https://app.kanosena.com/privacy.html` |
| Platform | Web only |
| Website URL | `https://kanosena.com` (privacy and terms links in the footer, no menu needed) |
| Products | Login Kit, Content Posting API |
| Login Kit redirect URI | `https://app.kanosena.com/integrations/social/tiktok` |
| Content Posting API | **Direct Post: on** |
| Scopes | `user.info.basic`, `user.info.profile`, `video.publish`. TikTok adds `video.upload` with the Content Posting API and it can't be removed (checked 09/12/2026); we never request it |
| URL properties | Domain `kanosena.com`, verified 09/12/2026 for production and for the Sandbox, each with its own `tiktok-developers-site-verification` TXT record at the root of kanosena.com in Cloudflare (keep both). Covers the website, `app.kanosena.com` (terms, privacy) and `media.kanosena.com` (photos TikTok pulls by URL) |

## Secrets

| GitHub repository secret | Worker secret | Comes from |
|---|---|---|
| `TIKTOK_CLIENT_ID` | `TIKTOK_CLIENT_ID` | App page → Credentials → Client key (Sandbox has its own while recording) |
| `TIKTOK_CLIENT_SECRET` | `TIKTOK_CLIENT_SECRET` | App page → Credentials → Client secret |

Set them from the Mac with `gh secret set` (never in chat, never in the repo). The deploy workflow sends them to the Worker. TikTok's guidelines also say: never embed the client secret in open-source code.

## Scopes and why

The code asks for exactly these three and checks that every one was granted. The app also lists `video.upload`, which TikTok bundles with the Content Posting API; the authorise URL never asks for it, so users are not shown it.

| Scope | Use in Kanosena | Shown in the demo at |
|---|---|---|
| `user.info.basic` | Show the connected account's name and picture in the channel list and on the posting panel | Connecting the channel |
| `user.info.profile` | Read the @username to link to the profile and to the published post | The "open on TikTok" link after posting |
| `video.publish` | Publish the post the owner approved, at the time they chose (Direct Post), and poll its status | Posting |

Not requested: `video.upload` (inbox drafts; Kanosena publishes what the owner approved, so it never sends drafts to the TikTok inbox; TikTok adds this scope to the app automatically) and `user.info.stats` (only upstream's hidden Analytics screen used it).

**Later:** `video.list`, for post views, likes, comments and shares on "What worked". TikTok's List Videos only reads public videos, and before the audit every post is private, so the first demo cannot show it. Add it in an app revision once the audit passes, with its own demo of "What worked". Until then our provider returns no TikTok post statistics.

## App review text (one block per product)

**Login Kit.** Kanosena is a social media service for UK small businesses. The owner connects their TikTok account with the Add channel button. TikTok's consent screen opens; after they agree, Kanosena shows the account's name and picture (`user.info.basic`) and @username (`user.info.profile`) in their channel list, so they can see which account their posts will go to. They can disconnect it at any time from the same screen.

**Content Posting API (Direct Post).** The owner creates or approves a post with a photo or video, picks TikTok, and fills in TikTok's settings on our posting panel: the account name from a fresh creator info call, who can see the post (only the options TikTok returns, no default), comments, Duet and Stitch (off by default, greyed out if the creator disabled them), and the commercial content disclosure. TikTok's Music Usage Confirmation (and Branded Content Policy when relevant) is shown before the post button. When the owner posts or schedules it, Kanosena publishes it with `video.publish`, polls the publish status and shows the result, with a link to the account on TikTok (`user.info.profile` gives the @username). Kanosena never posts anything the owner has not approved, adds no watermark or branding, and lets the owner edit all text before posting. We do not use draft upload: `video.upload` is listed because it comes with the Content Posting API, but Kanosena never requests it.

## Demo video script (Sandbox, one video, under 50 MB)

Record on the real site, so the domain matches the website URL. Screen only, captions on screen where a step is not obvious.

1. Open `https://kanosena.com`, scroll to the footer (privacy, terms), click through to `app.kanosena.com` and sign in with the review account.
2. Add channel → **TikTok**. TikTok's consent screen shows the Kanosena name, icon and the three scopes. Log in with the Kanosena test account and agree.
   Our connect link always sends `disable_auto_auth=1`, so TikTok shows this screen even when the account approved Kanosena before (without it TikTok skips the screen and the demo can't show it).
3. Back in Kanosena: the TikTok channel shows the account's name and picture. Hover or open the preview to show the @username.
4. Create a post: add a photo (or short video), type the caption.
5. Open the TikTok settings: point at the account name, open the privacy list (only TikTok's options, nothing pre-selected), choose "Only me" (the only option before the audit, with our note), leave comments off, show the commercial content toggle and its two options, and the Music Usage Confirmation line.
6. Click **Post now** (one private test post to the Kanosena test account, approved by Calvin before recording). Show the "may take a few minutes" notice and the status changing to published.
7. Open the post's "open on TikTok" link (built from the @username) and show the new post on the profile, marked private.

## Audit application (after the app is live)

**Not applied yet (23/12/2026).** Apply only once sign-up is open and the greyed-out Post button is live: TikTok's Intended Use rule turns down test-only apps and tools for the maker's own accounts. The first audit video (23/12/2026) was rejected by our own check. The next recording must show, on production and in one honest take:

1. The real **Add channel** button, then TikTok's permission screen (not a reconnect, and nothing started by a script).
2. The caption being typed or edited on camera, and the large post preview (on narrow windows it is behind the eye button).
3. The privacy list starting on "Choose…" and opened to show its options; Comment, Duet and Stitch off.
4. The disclosure switched on with nothing ticked: the red sentence and the greyed-out Post button. Then "Your brand" and its label.
5. The Music Usage Confirmation line and the Post button in the same shot, the processing notice, the status changing to published, and the private post on TikTok.
6. An ordinary clip, never our logo: the Watermark Guidelines forbid apps adding their own branding, and a logo clip looks like that.
7. No "Sandbox" notices, cookie or terms banners, or logs of older test posts. Text readable at normal size.

Then watch the whole file, not a few stills, before calling it finished.

Answers to have ready: what Kanosena does (as above), who uses it (UK small businesses, 1-20 staff, owners and their staff posting to their own accounts), expected active creators per day (start low: 50), posts per creator per day (1-3), upload method (photos by URL from our verified `media.kanosena.com`; videos by direct upload, which upstream uses because of a TikTok bug with URL pulls for video), and screenshots of the posting panel.

## Sources

- https://developers.tiktok.com/docs/en/content-sharing-guidelines
- https://developers.tiktok.com/docs/en/app-review-guidelines
- https://developers.tiktok.com/docs/en/getting-started-create-an-app
- https://developers.tiktok.com/docs/en/getting-started-faq
- https://developers.tiktok.com/docs/en/content-posting-api-get-started
- https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide
- https://developers.tiktok.com/docs/en/add-a-sandbox
- https://developers.tiktok.com/docs/en/tiktok-api-scopes

### As submitted (one box, 1,000 characters at most)

The production form has a single box, "Explain how each product and scope works", capped at 1,000 characters, so the blocks above were cut to this (963 characters, submitted 11/12/2026):

> Kanosena is a social media service for UK small businesses. Login Kit: the owner clicks Add channel, picks TikTok and agrees on TikTok's consent screen. Kanosena then shows the account's name and picture (user.info.basic) and its @username (user.info.profile), so the owner can see which account posts go to. Content Posting API, Direct Post (video.publish): the owner creates or approves a post, picks TikTok and fills in TikTok's settings on our panel: the account from a fresh creator info call, who can see the post (only TikTok's options, no default), comments, Duet and Stitch (off by default, greyed out if the creator disabled them) and the commercial content disclosure, with TikTok's Music Usage Confirmation. When the owner posts, Kanosena publishes with video.publish, polls the status and shows the result. Nothing is posted without the owner's approval, and no watermark is added. video.upload comes with the product, but Kanosena never requests it.

## Where the app stands (11/12/2026)

- Organisation "Steady Lamp Ltd" and app "Kanosena" (app ID 7717408964631300114), developer account support@kanosena.com.
- Sandbox "Kanosena demo" holds the full setup above (it has its own client key and secret). TikTok won't save a production draft until the App review text and demo video are filled in.
- To submit: production page → Import → "Kanosena demo" copies the Sandbox setup, then add the review text and video, save, and submit. Keep that order: importing again replaces the whole form, video included.
- **Submitted for app review 11/12/2026 about 00:40 UK** by Calvin (status "In review"; TikTok says several days to two weeks, replies to support@kanosena.com). Reason given: "First submission: Login Kit and Direct Post, so UK small businesses can publish posts they have approved." Next: swap the GitHub secrets to the production keys and deploy, then apply for the Content Posting API audit.
- **Approved: production "Live" since 11/12/2026 12:15** (TikTok Admin, no review comments). The live version has Login Kit, Content Posting API with Direct Post and the four scopes.
- Test account: @kanosena.app (personal, private, display name Kanosena, email support@kanosena.com), the Sandbox's only target user (10/12/2026). @kanosena belongs to someone else.
- Worker secrets and GitHub secrets `TIKTOK_CLIENT_ID` / `TIKTOK_CLIENT_SECRET` hold the **production** keys since 19/12/2026 (they held the Sandbox keys from 10/12/2026). The review account reconnected @kanosena.app as a new channel, because TikTok gives a different account ID in production.
- Demo video as submitted (on Calvin's Mac in `review-videos/`, git-ignored): `kanosena-tiktok-demo-full-captioned.mp4` (4 min 52 s, 12 MB): kanosena.com, sign in, Add Channel, TikTok's permission screen (filmed separately after `disable_auto_auth=1` went live 10/12/2026, captions say so), Continue, the post with our panel, Published, the private post on the profile. TikTok's one-time sign-in code is blurred. Share only the captioned files: the raw `.mov` takes show used sign-in codes.
- Two private test posts on @kanosena.app (10/12/2026, 22:47 and 23:27 UK, both approved by Calvin, "Only me", Promotional content label). Keep them up until the review and audit are done.
- `tiktok` is out of `HIDDEN_PROVIDERS` (ours/deploy/cloudflare/wrangler.jsonc) since the review demo. With the production keys any TikTok account can complete the connect, so the rule above (no customer before the audit) rests on sign-up being closed and on new trial workspaces not being offered TikTok.
