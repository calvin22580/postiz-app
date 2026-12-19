# Google Business Profile: API access pack

Everything needed to get Google Business Profile (GBP) API access for Kanosena and switch the channel on.

- **Checked on:** 09/12/2026, against the Google pages linked below and upstream Postiz v2.26.0 code (`libraries/nestjs-libraries/src/integrations/social/gmb.provider.ts`).
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, support@kanosena.com, https://kanosena.com.
- Anything only Calvin knows is marked **[FILL IN]**. Never guess these.

## Status

| Step | State |
|---|---|
| Channel code | Done upstream: provider `gmb` (posts, events, offers, one photo, call-to-action button, location stats), post settings and location picker in the frontend. The channel is labelled "Google Business Profile" (one-line patch, see `UPSTREAM_PATCHES.md`). A few upstream error messages (`gmb.provider.ts`, `gmb.continue.tsx`) still say "Google My Business"; left as they are to keep upstream edits small |
| Hidden on the live site | Yes: `gmb` is in `HIDDEN_PROVIDERS` in `ours/deploy/cloudflare/wrangler.jsonc`. Leave it there until Google approves |
| Privacy policy covers Google data | Live since 09/12/2026 (PR 47). Also published at `https://kanosena.com/privacy/` from 10/12/2026 (same words, built from the app's page) |
| Google account `support@kanosena.com` | Done 09/12/2026 |
| Agency organisation account | Done 09/12/2026: "Kanosena", ID 5572379317, registered office address and business phone; Calvin's main account invited as second owner |
| Cloud project | Done 09/12/2026: `kanosena`, number 1080574167344; Owners: support@kanosena.com and Calvin's main account (accepted); Business Profile APIs enabled (0 QPM until approval) |
| Consent screen, OAuth client | Done 09/12/2026: branding saved (not verified), External, In production, the three scopes (all listed as non-sensitive). Web client "Kanosena live" with the gmb redirect URI. GitHub secrets `GOOGLE_GMB_CLIENT_ID` / `GOOGLE_GMB_CLIENT_SECRET` set. The client's first secret was disabled (it showed in a session log) and replaced; delete the disabled one on the client page |
| Brand verification | First try 10/12/2026: not passed by the automatic check (see "Brand verification, first try" below). Fixes in the follow-up PR; re-check after they are live |
| A verified Business Profile (60+ days) we manage | Done 09/12/2026: a pilot client's verified profile, managed through the agency organisation's business group (details in the project notes, not here) |
| Basic API access application | Submitted 09/12/2026, case 7-5137000041392. Google says 7–10 working days; replies go to support@kanosena.com. Don't re-apply while it is open |

## What Google requires

From [Prerequisites](https://developers.google.com/my-business/content/prereqs) and the [FAQ](https://developers.google.com/my-business/content/faq) (checked 09/12/2026):

1. A Google Cloud project. The application quotes its **project number** (Dashboard → Project info), not its name or ID.
2. An organisation account in Business Profile ([agency sign-up](https://support.google.com/business/answer/7353903)): a Google account on a company email address that does not yet own or manage any Business Profile.
3. The applicant must manage a Business Profile that is **verified and active for 60+ days**. It can be the applicant's own office "or it could belong to one of the clients they manage". The profile must list a website, and should be complete and up to date.
4. Apply through the [GBP API contact form](https://support.google.com/business/contact/api_default), choosing **"Application for Basic API Access"**, signed in with an email address that is an owner or manager of that profile.
5. Google reviews requests "within 14 days". Approval shows as **300 QPM** on the Business Profile APIs in the Cloud console quotas page; **0 QPM** means not approved yet. If rejected, fix what's missing before re-applying.

Lessons from other applicants (forums, 2026, not official): the form can pre-select a different, unverified listing, so pick the verified profile by hand; a Gmail address is a common reason for rejection; one applicant was rejected because the website on the profile didn't match the website on the application.

## The one hard requirement

Kanosena can't have a Business Profile of its own. Google's [eligibility guidelines](https://support.google.com/business/answer/13763036) say a business "must make in-person contact with customers during its stated hours" and list "online-only businesses" as ineligible. Creating a profile for Kanosena would break Google's rules and our own rule against inventing facts, and would put the application at risk.

So we apply with **a client's profile that we really manage**: a local business that has a verified profile at least 60 days old adds `support@kanosena.com` as a **Manager** on it ([Google's steps](https://support.google.com/business/answer/3403100): business.google.com → More → Business Profile settings → People and access → Add → `support@kanosena.com` → Access: Manager → Invite; only an owner can do this). We accept the invitation from the `support@kanosena.com` inbox. The application then names that business and says we manage its profile as its social media provider. This must be true: the business should be a pilot or customer that has agreed to it.

## Accounts and settings

### Google account

- `support@kanosena.com`, created with "Use your existing email" (no Gmail). Mail for it already arrives in Calvin's iCloud.
- Calvin's main Google account (the one that owns the `kanosena.com` Domain property in Search Console since 27/11/2026) is added as a second **Owner** of the Cloud project. Brand verification needs a project Owner or Editor who is a verified owner of the domain in Search Console.

### Agency organisation account

- business.google.com/agencysignup, signed in as `support@kanosena.com`, website `https://kanosena.com`.
- Organisation ID: 5572379317 (name "Kanosena", address 128 City Road, London, EC1V 2NX, phone +44 7565 423510).

### Cloud project

| Field | Value |
|---|---|
| Project name | `Kanosena` |
| Project ID / number | `kanosena` / 1080574167344 |
| Billing | None needed |
| Owners | `support@kanosena.com`, Calvin's main Google account |

APIs to enable (the channel calls these; they stay at 0 QPM until approval):

| API | Used for |
|---|---|
| My Business Account Management API | Listing the accounts a user manages |
| My Business Business Information API | Listing locations, names, addresses and photos |
| Google My Business API (v4.9) | Creating local posts (`accounts.locations.localPosts`). May only appear after approval |
| Business Profile Performance API | Website clicks, calls, direction requests and map views |

### Google Auth Platform (OAuth consent)

| Section | Field | Value |
|---|---|---|
| Branding | App name | `Kanosena` |
| | User support email | `support@kanosena.com` |
| | App logo | `assets/kanosena-google-logo-120.png`: the butter K that kanosena.com and the app use (rendered from `ours/site/public/favicon.svg`, 120×120 PNG as Google asks), so the consent screen matches the homepage |
| | App home page | `https://kanosena.com/app/` (from 10/12/2026; was `https://kanosena.com`): a page about the app and its use of Google data, see "Brand verification, second try" |
| | Privacy policy | `https://kanosena.com/privacy/` (from 10/12/2026; was `https://app.kanosena.com/privacy.html`). The homepage footer links exactly this URL, which Google requires |
| | Terms of service | `https://kanosena.com/terms/` (from 10/12/2026; was `https://app.kanosena.com/terms.html`) |
| | Authorised domains | `kanosena.com` |
| | Developer contact | `support@kanosena.com` |
| Audience | User type | External |
| | Publishing status | In production |
| Data access | Scopes | `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/userinfo.profile`, `https://www.googleapis.com/auth/business.manage` (exactly what the code asks for; it refuses a connection with any missing) |
| Clients | Type | Web application, name `Kanosena live` |
| | Authorised redirect URI | `https://app.kanosena.com/integrations/social/gmb` |

Brand verification ([Google's steps](https://developers.google.com/identity/verification/authentication-verification)): after saving the branding, press **Verify branding**. Automated checks take minutes, a manual review 2–3 business days. Then **Publish branding** within 7 days. The privacy policy with the Google section must be live first.

### Brand verification, first try (10/12/2026)

Google's automatic check did not pass the branding, and nothing went to a person. Its four findings, and what we did:

| Google said | What we found | Fix |
|---|---|---|
| "Your privacy policy page at 'https://app.kanosena.com/privacy.html' does not have sufficient content." | The page is a full, server-rendered policy and loads without sign-in, but it is served by the app container, which had just been replaced by a deploy (09:49), and outside fetchers sometimes fail on it | Publish the same policy as static pages on kanosena.com (`/privacy/`, `/terms/`, `/data-deletion/`, built from the app's components by `ours/site/build-pages.mjs`) and point the consent screen at them |
| "Your homepage is behind a login page." | kanosena.com has no login. Most likely the check judged app.kanosena.com, whose front page goes to the sign-in screen and which hosted the privacy policy | Same fix: nothing Google checks is on app.kanosena.com any more |
| "Your homepage does not explain the purpose of your app." | When it checked, the homepage named Google Business Profile only in an "on the way" list | Homepage section "Connecting Google Business Profile" (`#google`): what we ask for, what we do and don't do with it, the Limited Use sentence and a privacy policy link ([homepage rules](https://support.google.com/cloud/answer/13807376)) |
| "Your application is not compliant with the Google APIs Terms of Service" (asks the homepage to show the app isn't used for AI-generated intimate images) | Nothing on our pages said so | Homepage line: we never use Google APIs or data to create images or video, and Kanosena must never be used for sexual or intimate images. Terms s.7 now forbids making, changing or sharing sexual or intimate images of anyone, including with AI |

Also: kanosena.com verified in Search Console for support@kanosena.com (a project Owner), beside Calvin's existing verification.

Then (done 10/12/2026 12:16), once the homepage is deployed: on the Verification Center page choose **"I have fixed the issues"**. If the same findings come back, the other choice ("I believe that the issues found are incorrect") sends it to a person; reply to any Trust and Safety email from support@kanosena.com.

`business.manage` is currently listed as non-sensitive, so no further scope verification is offered. Some developers report (July–October 2026) that external users were still shown "has not completed the Google verification process" for this scope. Check this with a real connect after approval, before switching the channel on.

### Brand verification, second try (10/12/2026)

After PR 56 went live, Google's checker (user agent `Google`, 66.249.83.x) fetched `https://kanosena.com/` and `/privacy/` at 12:16 and got both pages in full (Cloudflare logs). It still reported: privacy policy "does not have sufficient content", "homepage is behind a login page", "app name 'Kanosena' ... does not match the app name on your homepage" (new) and the Google APIs Terms of Service note. "Does not explain the purpose" was gone, so it reads live pages.

Many developers on Google's forum report the same findings on public pages since August 2026, with appeals that never bring the promised Trust and Safety email. What worked for some: the app name in the page's main heading and name tags ([thread](https://discuss.google.dev/t/brand-verification-name-mismatch-flag-persists-though-consent-screen-and-homepage-match-no-trust-safety-email-received/386125)); pointing "App home page" at a new page Google had never judged ([thread](https://discuss.google.dev/t/372022)); posting on the forum.

Changes (follow-up PR): "Kanosena" leads the homepage `<h1>` and the opening line says what it is; `application-name` tag on every page; new `https://kanosena.com/app/` page (what the app does, Google data use, who runs it); a "Google user data" block in the privacy policy (s.5, `#google-user-data`) with Google's own headings, the revoke link and the intimate-images line. Then: App home page → `https://kanosena.com/app/`, one more "I have fixed the issues", and if it fails, "I believe that the issues found are incorrect" plus a forum post.

### Secrets

Download the OAuth client's JSON on the Mac, then set the GitHub repository secrets without showing them:

```
jq -r .web.client_id     ~/Downloads/client_secret_*.json | gh secret set GOOGLE_GMB_CLIENT_ID     -R calvin22580/postiz-app
jq -r .web.client_secret ~/Downloads/client_secret_*.json | gh secret set GOOGLE_GMB_CLIENT_SECRET -R calvin22580/postiz-app
rm ~/Downloads/client_secret_*.json
```

The "Deploy to Cloudflare (ours)" workflow sends both to the Worker (`WORKER_GOOGLE_GMB_*`) once GitHub Actions works again for this fork (disabled since 18/12/2026). Until then, put them on the Worker with `pnpm exec wrangler secret put` in `ours/deploy/cloudflare`. The provider reads `GOOGLE_GMB_CLIENT_ID` and `GOOGLE_GMB_CLIENT_SECRET` (and falls back to `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET`, which we don't set).


## Application answers (draft)

The form at support.google.com/business/contact/api_default: choosing "Application for Basic API Access" opens a step-by-step application. Step 1 is "Confirm your account". Step 2 stops with "Business profile not found. There's no Business Profile linked to support@kanosena.com" (checked 09/12/2026), so the remaining questions only appear once `support@kanosena.com` manages the client's verified profile. Record them here then. Prepared answers:

| Field | Answer |
|---|---|
| Company name | Steady Lamp Ltd (trading as Kanosena) |
| Company website | https://kanosena.com |
| Contact email | support@kanosena.com |
| Google Cloud project number | 1080574167344 |
| Business Profile | **[FILL IN: the client's verified profile, chosen by hand]** |

**Use case** (edit the bracketed parts; every sentence must stay true):

> Kanosena (https://kanosena.com) is a social media service for UK small businesses, run by Steady Lamp Ltd (company number 17533499, registered in England and Wales). A business connects its own accounts through each platform's own sign-in. Kanosena drafts posts from facts on the business's own website, and nothing is published until the business owner approves each post.
>
> We are asking for Business Profile API access so that business owners can connect the Google Business Profiles they own or manage, with Google sign-in (OAuth, scope business.manage), and:
> 1. list their accounts and locations to choose which profile to connect (Account Management API and Business Information API);
> 2. publish the posts they have approved to that profile as local posts: updates, events or offers, with an optional photo and call-to-action button (Google My Business API v4.9, accounts.locations.localPosts);
> 3. see how the profile performs (website clicks, calls, direction requests and map views) in their Kanosena dashboard (Business Profile Performance API).
>
> We do not read or reply to reviews, edit business information or verify locations. We list a user's locations only so they can choose one, and we store data from, and post to, only the profiles they choose to connect. Google data is used only to provide these features to the business that connected it. It is never sold, used for advertising or used to train AI, and it is deleted on request. Privacy policy: https://kanosena.com/privacy/
>
> The profile selected in this form belongs to [CLIENT BUSINESS NAME], a local business whose profile we manage as its social media provider, through our agency organisation account (ID 5572379317). Kanosena itself is an online-only service, so under Google's eligibility guidelines it has no Business Profile of its own.

## After approval

1. Check the Cloud quotas page shows 300 QPM, and enable the Google My Business API (v4.9) if it wasn't listed before.
2. Remove `gmb` from `HIDDEN_PROVIDERS` in a PR and deploy with Calvin's go. From the review account, connect the client's profile and check the location list, the connect and the stats. Publish a real post only with the client's and Calvin's explicit approval.
3. Check a connect also works for a Google account that is not an owner of the Cloud project. If Google blocks it ("has not completed the Google verification process"), put `gmb` back in `HIDDEN_PROVIDERS` and sort out verification first.
4. Follow-ups: add Google Business Profile to the weekly AI posts (`ours/captions/caption.plan.ts`) with Google's writing norms (no hashtags, up to 1,500 characters, a call-to-action), and list it on `/about.html`.
