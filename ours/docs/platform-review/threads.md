# Threads review pack

Sources, checked 09/12/2026:
- Threads use case: https://developers.facebook.com/documentation/development/create-an-app/threads-use-case
- Combining use cases ("you can add the Access Threads API use case to an app with the Manage everything on your Page use case"; "once added, a use case cannot be removed"): https://developers.facebook.com/documentation/development/create-an-app
- Get started (Threads app ID and secret, Threads Tester role, "each permission must first be approved through the App Review process, and your app must be published"): https://developers.facebook.com/documentation/threads/get-started
- Tokens and scopes: https://developers.facebook.com/documentation/threads/get-started/get-access-tokens-and-permissions
- Changelog (06/06/2025: the API answers on both graph.threads.com and graph.threads.net, so upstream's threads.net URLs still work): https://developers.facebook.com/documentation/threads/changelog
- App Review FAQ ("You only need to resubmit for review if you want to request a new permission"; "Business Verification will not be required again if new permissions or APIs are required for an app"): https://developers.facebook.com/docs/resp-plat-initiatives/individual-processes/app-review/AR-FAQs
- Tech Providers (threads_* permissions are restricted to Tech Providers or role holders, and each still needs Advanced Access): https://developers.facebook.com/docs/development/release/tech-providers/

## Result (01/01/2027)

Meta approved the review sent on 20/12/2026 (dated 01/01/2027, 09:05): "Submission approved. Our review is complete and your requests and app settings were approved." All four Threads permissions show "Ready to publish", and all 12 Facebook and Instagram permissions were renewed. No reviewer notes or conditions, no required actions, Data Use Checkup completed 01/01/2027. Read on Calvin's Mac, nothing changed.

- Meta notice of 22/12/2026: from 22/03/2027 only public profiles of people aged 18 or over can use Threads through apps; other profiles' connections are cut off. Meta says no action is needed from us.
- Opening Threads to customers: `threads` left `OURS_RESTRICTED_PROVIDERS` (no more "limited until review") and joined `publicChannels` in `trial.channel.service.ts`, and kanosena.com lists it as open, with its own guide at `/channels/threads/`.
- Keep the review account (review@steadylamp.com) and the test posts on @kanosena.app: Meta rechecks every year, and deleting a public post needs Calvin's word.

## State (10/12/2026)

Done on Calvin's Mac with his written go (10/12, 09:21):
- The Meta app `Kanosena` is **published** (it had stayed "Unpublished" after the Facebook and Instagram approval on 09/12). The 12 Facebook and Instagram permissions still show Approved.
- "Access the Threads API" added, with exactly the four permissions below ("Ready for testing"). Settings saved and checked after a reload: redirect `https://app.kanosena.com/integrations/social/threads`, uninstall and delete callbacks `https://app.kanosena.com/data-deletion.html`.
- **Threads app ID `1771879680577548`** (not secret). `THREADS_APP_ID` and `THREADS_APP_SECRET` are set as repository secrets; the secret was never shown.
- Test profile https://www.threads.com/@kanosena.app (public, name Kanosena, Instagram picture, no posts, no follows), on the existing `kanosena.app` Instagram (login email support@kanosena.com). It accepted the **Threads Tester** invite.

**Re-check of Facebook and Instagram when we submit.** In the new dashboard a permission is added with "Add to App Review", so the four Threads permissions sit in an unsent draft submission. That draft also lists the 12 Facebook and Instagram permissions under "Existing access for renewal", and the page says: "We'll review new and previously approved requests to make sure usage follows our policies." So sending the Threads review re-checks Facebook and Instagram too (they stay approved meanwhile). This contradicts the FAQ line quoted above; the dashboard wins. Decide with Calvin before pressing Submit.

## Plan

Threads goes on the same Meta app as Facebook and Instagram (`Kanosena`, App ID 1614622909955028). Calvin chose this on 09/12/2026.

- The app already has "Manage everything on your Page", which Meta names as compatible with "Access the Threads API". The dashboard only lists compatible use cases. **If Threads isn't offered, stop**: that means a separate app, which is Calvin's call.
- Adding the use case **can't be undone** (a use case can't be removed). Adding it didn't change the approved Facebook and Instagram permissions, but submitting the Threads review re-checks them (see State).
- Business Verification and Tech Provider status are already done for the business and aren't repeated.
- A Meta app has a second app ID and secret for Threads (Threads use case → Settings). The code reads them as `THREADS_APP_ID` and `THREADS_APP_SECRET`. They are not the Facebook ones.

The channel is upstream's `threads` provider (`libraries/nestjs-libraries/src/integrations/social/threads.provider.ts`), unchanged. It is taken out of `HIDDEN_PROVIDERS` for the review demo (below).

## Permissions

Upstream's `checkScopes` is all-or-nothing, so ask for exactly the four the provider requests. Nothing else.

| Permission | What the app does with it |
|---|---|
| `threads_basic` (required) | Reads the profile's ID, username and picture when connecting, and on every token refresh |
| `threads_content_publish` | Publishes the approved post (text, photo, video or carousel) |
| `threads_manage_replies` | Publishes the follow-up parts the owner wrote ("Add comment") as replies under the post, so a longer post reads as a thread |
| `threads_manage_insights` | Post Statistics (views, likes, replies, reposts, quotes) and the channel's analytics |

Upstream also has an auto-repost "Plug" that reads likes. Plugs are hidden in our app and don't need anything extra.

### Justification text

**`threads_basic`**
> Kanosena is a social media scheduling service for small businesses. After the business owner signs in with Threads from our "Add Channel" screen, we use threads_basic to read their Threads profile's ID, username and profile picture, so they can confirm the right profile is connected. We store only those details and the access token. The owner can disconnect the profile at any time, which deletes them.

**`threads_content_publish`**
> This is the core of our product. The business owner approves each post in Kanosena (text, with an optional photo, video or carousel), and at the scheduled time we publish it to the Threads profile they connected. Nothing is ever published without the owner's explicit approval in our app. We also store the post's ID and link so the owner can open it.

**`threads_manage_replies`**
> When writing a post, the owner can add follow-up parts using "Add comment" in the post editor. Right after the approved post is published, we publish those parts as replies under it, from the same profile, so a longer post reads as a thread. We only publish replies the owner wrote and approved; we do not read, hide or reply to other people's replies.

**`threads_manage_insights`**
> We read insights (views, likes, replies, reposts and quotes) for posts published through Kanosena, and show them to the business owner in each post's Statistics window and the channel's analytics, so they can see which kinds of posts work for their business. Shown only to that business's Kanosena account; deleted when the profile is disconnected or the account is closed.

## Dashboard setup (stops before anything is submitted)

1. developers.facebook.com → My Apps → `Kanosena` → Use cases → Add use case → **Access the Threads API**. If it isn't listed, stop and report.
2. Threads use case → Customize → Permissions: `threads_basic` is already there. Add `threads_content_publish`, `threads_manage_replies`, `threads_manage_insights`. Add nothing else.
3. Threads use case → Settings:
   - Redirect Callback URLs: `https://app.kanosena.com/integrations/social/threads` (click the URL so it turns into a chip, or it won't save).
   - Uninstall callback URL and Delete callback URL: `https://app.kanosena.com/data-deletion.html` (the form won't save with them empty; Meta accepts a data deletion instructions URL, and the app has no Threads callbacks).
   - Save, then reload and check every value stuck.
4. Copy the **Threads app ID** and **Threads app secret** from that Settings page straight into the repository secrets without showing them, from the Mac: `pbpaste | gh secret set THREADS_APP_SECRET -R calvin22580/postiz-app` (same for `THREADS_APP_ID`). The secret is 32 characters: check the length, not the value.
5. Test profile: the Kanosena Threads profile on the existing `kanosena.app` Instagram (no new Instagram account). App roles → Roles → Add People → **Threads Tester** → the profile's username. Accept on threads.com → Settings → Account → Website permissions → Invites.
6. Don't touch the Facebook Login for Business settings, the Pages or Instagram use cases, or App Review for anything already approved.

## Live site

- The Cloudflare deploy sends `THREADS_APP_ID` and `THREADS_APP_SECRET` to the Worker once both repository secrets exist (`.github/workflows/ours-deploy-cloudflare.yml`). Unset secrets are left out, so deploys before then are unaffected.
- **Review deploy** (Calvin's go): this PR takes `threads` out of `HIDDEN_PROVIDERS` in `ours/deploy/cloudflare/wrangler.jsonc` and adds Threads to the privacy policy, terms, data deletion and about pages. Then run "Deploy to Cloudflare (ours)" (never while another deploy runs). Sign-up is closed on the live site, so only our test accounts see the new channel. Until approval, only the Threads Tester can connect; anyone else gets an error from Threads.
- After the deploy: Calvin signs in to the review account and connects @kanosena.app ("Add Channel" → "Threads"). That connect also counts as the first `threads_basic` call.
- After approval Threads stays visible. Customers can connect any Threads profile until 22/03/2027; from then Meta allows only public profiles of people aged 18 or over (see Result above). A public profile's grant renews with each token refresh. Until 22/03/2027 a private profile has to reconnect every 90 days (Meta's rule); from then a private profile can't connect at all.

## Screencasts

**Recorded 10/12/2026** on Calvin's Mac (kept in `review-videos/` in the Mac's repo folder, git-ignored, not in the repo). Recorded in the Claude app's browser panel, so they are portrait (1204×1450); the `-captioned.mp4` copies have the captions in a strip under the picture.
- `kanosena-threads-video-1` (connect, about 1:15). No login step: the review account was already signed in. Shows Threads' cookie screen ("Allow") before the permissions screen; the app then says "Channel Updated" and lists the channel as "kanosena.app".
- `kanosena-threads-video-2` (post with reply, 2:38). The real post went out at 13:59 on 10/12/2026 with Calvin's approval: https://www.threads.com/@kanosena.app/post/DgxUWlukRHp, reply https://www.threads.com/@kanosena.app/post/DgxUXyCEQiM. Keep both up until Meta decides.
- `kanosena-threads-video-3` (Post Statistics, 0:46): views 10, likes 0, replies 1, reposts 0, quotes 0 at 16:0x.

Test posts are genuine Kanosena posts (true facts only), never "please ignore" text: placeholder posts look poor to platform reviewers.

Same setup as `meta-screencasts.md` (clean window, 1080p, no audio, captions, under 5 minutes, no passwords visible). The post goes live on the Kanosena Threads profile, so Calvin approves the wording first. Name the files `kanosena-threads-video-1` to `-3`.

**Video 1: Connecting a Threads profile.** Attach to `threads_basic`.
1. Log in to https://app.kanosena.com as the review account. Caption: "Kanosena: a small business owner logs in".
2. "Add Channel" → "Threads". Caption: "The owner connects their Threads profile".
3. Threads' own sign-in and permissions screen, allow. Caption: "Threads login: the owner grants access".
4. The profile appears in the sidebar with its name and picture. Caption: "threads_basic: only the profile's ID, username and picture are stored".

**Video 2: Publishing a post with a reply.** Attach to `threads_content_publish`, `threads_manage_replies`.
1. "Create Post", select the Threads avatar, type the test text, add a photo.
2. "Add comment", type a follow-up. Caption: "threads_manage_replies: a follow-up the owner wrote".
3. "Post now". Caption: "threads_content_publish: Kanosena publishes the approved post".
4. Open the profile on threads.com in the same window: the post and the reply under it. Caption: "The post and reply are live on Threads".

**Video 3: Showing results.** Attach to `threads_manage_insights`. Record at least an hour after video 2.
1. Open the post in the calendar → "Statistics". Caption: "threads_manage_insights: views, likes, replies, reposts and quotes for this post".

## Reviewer instructions

> **Website:** https://app.kanosena.com
> **Test login:** review@steadylamp.com / `<password>`
>
> Kanosena lets a small business owner approve social media posts, which we then publish at the planned time. Nothing is published without the owner's approval.
>
> **Connect a Threads profile (threads_basic)**
> 1. Log in at https://app.kanosena.com/auth/login with the test login.
> 2. Click "Add Channel", then "Threads". Sign in with your Threads test profile. If Threads asks whether it may use cookies, choose "Allow" (Threads needs it to sign in). Allow access on the permissions screen. The profile appears in the channel list under its username.
>
> **Publish a post (threads_content_publish) with a reply (threads_manage_replies)**
> 3. Click "Create Post" and select the Threads avatar. Type some text and, optionally, add a photo with "Insert Media".
> 4. Click "Add comment / post" and type a follow-up.
> 5. Click the arrow next to "Add to Calendar", then "Post now". The post is published, then the follow-up is added as a reply under it. Open the profile on threads.com to see both.
>
> **See results (threads_manage_insights)**
> 6. In the calendar, hover over the post and click "Post Statistics". Insights can take an hour to appear.
>
> A Kanosena Threads profile (kanosena.app) is already connected to the test account, so you can test publishing without connecting your own. The "Sandbox" channel is simulated and never publishes anywhere.

Check every label against the live app before pasting. Replace `<password>` only in the form, never here.

## Data handling

Platform Data from Threads (IDs, username, picture, token, post IDs, insights) goes to the same processors as Facebook and Instagram data (see "Data handling questions" in `meta.md`). Use the same answers if Meta asks again.
