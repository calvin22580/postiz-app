# YouTube: Google verification pack

Everything needed to get the YouTube channel verified by Google and switch it on.

- **Checked on:** 09/12/2026, against the Google pages linked below and our fork's code (`libraries/nestjs-libraries/src/integrations/social/youtube.provider.ts`, upstream v2.26.0 merged up to `820a02f0`). Google's verification rules and our page addresses checked again on 21/12/2026.
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, support@kanosena.com, https://kanosena.com.
- Anything only Calvin knows is marked **[FILL IN]**. Never guess these.

## Status

| Step | State |
|---|---|
| Channel code | Done upstream: provider `youtube` (resumable upload, title, description, privacy, tags, thumbnail, made-for-kids and AI-content flags, channel picker, post statistics). Ours (`libraries/nestjs-libraries/src/ours/youtube/youtube.provider.ts`) asks for three scopes instead of upstream's eight |
| Hidden on the live site | Yes: `youtube` is in `HIDDEN_PROVIDERS`. Leave it there until Google verifies the scopes |
| Deploy wiring | Done: GitHub secrets `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` are sent with each deploy once set |
| Legal wording (YouTube's required notices) | Done and live |
| Google Cloud project `kanosena-youtube` | Not started. Calvin can create it now; **send the branding and verification requests only after Google has decided the Google Business Profile branding** (see Steps) |
| Consent screen, OAuth client | Not started |
| YouTube channel for Kanosena (test channel) | Not started |
| Demo video | Not started |
| Verification request | Not started |

## What changed in November 2026

Until 02/11/2026, videos uploaded through the API by a project that hadn't passed YouTube's compliance audit were locked to private. Google lifted that: the [revision history](https://developers.google.com/youtube/v3/revision_history) entry for 02/11/2026 says videos uploaded "from unverified API projects are no longer restricted", and the [videos.insert page](https://developers.google.com/youtube/v3/docs/videos/insert) now says the same. Each project gets 100 uploads a day by default (`videos.insert` has its own quota bucket since 01/06/2026) plus 10,000 units for other calls ([quota and audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits)). So:

- **No YouTube audit is needed to start.** Only if we outgrow 100 uploads a day across all customers do we fill in the YouTube API Services Audit and Quota Extension Form.
- What remains is Google's **OAuth app verification**, because every YouTube scope is "sensitive".

## What Google requires

From [Sensitive scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) (checked 09/12/2026):

1. **Brand verification first:** app name, support email, home page and privacy policy on the consent screen match the app; the authorised domain (`kanosena.com`) is verified in Search Console by an Owner or Editor of the project. Branding must be verified and published before data access can be verified (a branding result that isn't published lapses after 7 days), and can't be changed while verification runs.
2. **Home page:** public, about the app, and links the privacy policy. We give `https://kanosena.com/app/`, the page written for Google's check ([google-business-profile.md](google-business-profile.md)). Don't change that page while either review is open.
3. **Privacy policy:** on the same domain as the home page (so `https://kanosena.com/privacy/`, not the copy on `app.kanosena.com`), linked from the consent screen, and says how we access, use, store and share Google user data.
4. **Scopes:** the narrowest that work, all declared on the Data Access page, each sensitive one with a justification of why a narrower one won't do.
5. **Demo video:** unlisted on YouTube, in English, showing the whole grant flow, the consent screen with the app name, the browser address bar with our OAuth client ID, and what each sensitive scope is used for.
6. **Time:** "up to 10 days". While unverified, the app stays in Testing: up to 100 test users we add by hand, a warning screen, and refresh tokens that expire after 7 days (so scheduled uploads stop working after a week). Fine for recording the demo, not for customers.

## Decision: a Google Cloud project of its own

YouTube gets its own project, `kanosena-youtube`, rather than adding scopes to the `kanosena` project used for Google Business Profile. Adding sensitive scopes to `kanosena` would turn its simple brand verification into a full data access verification, and a YouTube rejection would then hold up Google Business Profile too. Both consent screens say "Kanosena", so owners see no difference. Upstream reads `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` for YouTube and `GOOGLE_GMB_*` for Google Business Profile, so the two never mix (keep `GOOGLE_GMB_*` set: `gmb` falls back to the YouTube client if it's missing).

## Accounts and settings

### Cloud project

| Field | Value |
|---|---|
| Project name / ID | `Kanosena YouTube` / `kanosena-youtube` (if the ID is taken, Google suggests one: note it here) |
| Created by | `support@kanosena.com` |
| Owners | `support@kanosena.com`, Calvin's main Google account (verified owner of `kanosena.com` in Search Console; brand verification needs that) |
| APIs to enable | YouTube Data API v3 |
| Billing | None needed |

### Google Auth Platform

| Section | Field | Value |
|---|---|---|
| Branding | App name | `Kanosena` |
| | User support email | `support@kanosena.com` |
| | App logo | `assets/kanosena-google-logo-120.png` (same as Google Business Profile) |
| | App home page | `https://kanosena.com/app/` |
| | Privacy policy | `https://kanosena.com/privacy/` |
| | Terms of service | `https://kanosena.com/terms/` |
| | Authorised domain | `kanosena.com` |
| | Developer contact | `support@kanosena.com` |
| Audience | User type | External |
| | Test users (while Testing) | `support@kanosena.com`, Calvin's main Google account |
| Data Access | Scopes | the three below, nothing else |
| Clients | Type / name | Web application / `Kanosena live` |
| | Authorised redirect URI | `https://app.kanosena.com/integrations/social/youtube` |

The client ID and secret go straight into GitHub repository secrets `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` (from the Mac with `gh secret set`, never into chat or this repo).

### Scopes and justifications

Paste each justification into the Data Access page.

| Scope | Sensitive? | Justification |
|---|---|---|
| `.../auth/userinfo.profile` | No | Shows the owner which Google account they connected (name and picture) on their Kanosena channels list. |
| `.../auth/youtube.readonly` | Yes | After the owner signs in, we list the YouTube channels on their Google account (`channels.list` with `mine=true`) so they can choose which one Kanosena posts to. After an upload, we check the video's processing status (`videos.list` with `processingDetails`, which only the channel owner can read) so we can tell the owner when it's live or why it failed. We only read the owner's own channel and videos. Upload-only access can't list the owner's channels or read processing status. |
| `.../auth/youtube.upload` | Yes | Publishes the video the owner has uploaded to Kanosena and approved, at the time they chose, with the title, description, privacy setting (public, unlisted or private) and thumbnail they set. Nothing is uploaded without the owner's approval. We don't edit or delete their existing videos, which is why we ask for upload access instead of full `youtube` access. |

We deliberately don't ask for `youtube`, `youtube.force-ssl`, `youtubepartner` or `yt-analytics.readonly` (upstream does). If channel analytics is offered later, `yt-analytics.readonly` needs adding to the code and a new verification.

## YouTube's own rules, and where we meet them

From the [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) section III and [Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality):

| Rule | Where |
|---|---|
| Show a link to YouTube's Terms of Service, and say in our terms that users agree to be bound by them | Terms of service, platforms section (live) |
| Privacy policy says we use YouTube API Services, links the Google Privacy Policy, says what we access, store, use and share, and how to revoke access at Google's security settings page (`https://security.google.com/settings/security/permissions`) | Privacy policy (live) |
| Delete a user's data within 7 days of their request, or of them revoking access in our app; within 30 days of revoking at Google | Data deletion page says 7 days for YouTube (live). **Gap:** upstream's channel delete doesn't revoke the Google token; fix before any YouTube audit |
| Refresh or delete stored API data (channel name, thumbnail) every 30 days | **Gap:** upstream saves the channel name and picture at connect time and doesn't refresh them. Not checked by OAuth verification; fix before any YouTube audit |
| The user expressly agrees before we upload | Every post is approved by the owner first |
| Uploads let the user set title, description and privacy (public, private, unlisted) | Upstream's YouTube settings panel |

## Test channel and test video

- A YouTube channel for Kanosena, created as a brand channel on `support@kanosena.com` (youtube.com, signed in, Create a channel). Name `Kanosena`, picture = the K logo.
- The test video must be true and ours: a 20 to 30 second screen recording of the Kanosena app itself (for example the calendar). No invented facts, no customer data.
- Upload it from Kanosena with privacy **Private**. It stays private; nothing is published publicly without Calvin's approval.

## Demo video script (about 2 minutes, English)

Record on the live site with the review account once the client is in place and `youtube` is temporarily unhidden (sign-up is off, so only our accounts see it). Show the browser address bar throughout.

1. Open https://app.kanosena.com, signed in. Say: "Kanosena schedules social media posts for small businesses. The owner approves every post."
2. Add channel, YouTube. Google's sign-in opens: pause on the address bar so the `client_id` is readable.
3. Choose `support@kanosena.com`. The consent screen shows "Kanosena" and the permissions. Allow.
4. **youtube.readonly:** back in Kanosena, the channel picker lists the Kanosena channel. Choose it. It appears in the channels list.
5. **youtube.upload:** create a post for the YouTube channel, add the test video, set a title, description and privacy **Private**, pick a time a few minutes ahead, approve it.
6. When it's time, show the post marked published in Kanosena (processing status read with youtube.readonly), then open YouTube Studio and show the private video with the same title and description.
7. Show the channel's settings in Kanosena (disconnect) and the privacy policy's YouTube section.

Upload to YouTube Studio as **Unlisted** and paste the link into the verification form.

## Steps

**Calvin (each needs him signed in or agreeing to terms):**

1. Sign in to Google Cloud as `support@kanosena.com`, create project `kanosena-youtube`, accept the terms if asked.
2. Create the Kanosena YouTube channel on the same account.
3. Press Submit on the verification request when the form is filled in.

**When to send it:** steps 1 and 2 can be done at any time. Hold the branding and verification requests until Google has decided the branding of the Google Business Profile project (in human review since 10/12/2026). Both projects show Google the same app name and the same pages, and Google's automatic check kept refusing them until a person looked, so a second request now would very likely be refused for the same reason.

**A Remote Control session on the Mac can do the rest:** enable the YouTube Data API, fill in Branding, Audience, Data Access and the client, set the GitHub secrets, invite Calvin's main account as Owner, and fill in the verification form up to Submit. Recording the demo needs the Mac unlocked and awake.

**After Google verifies:** move the app to In production if it isn't, remove `youtube` from `HIDDEN_PROVIDERS`, deploy with Calvin's go.
