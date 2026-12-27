# Legal pages: sources and open points

The privacy policy, terms of service and data deletion page in this folder were
written on 15/11/2026 and published as in force from 19/11/2026. On 09/12/2026
they gained Google Business Profile wording (for Google's API access and brand
verification), and the privacy policy now lists Cloudflare Email Sending, which
has sent the app's service emails since 21/11/2026. The same day they gained
TikTok wording for TikTok's app review. On 10/12/2026 the terms'
acceptable use gained an explicit ban on sexual or intimate images (Google's
brand check asks apps to show they are not used for AI-generated intimate
images), and the three pages are also published on kanosena.com
(`/privacy/`, `/terms/`, `/data-deletion/`), built from these same components
by `ours/site/build-pages.mjs`. A solicitor's
review is still worth doing before paid launch. They are not legal advice.
On 11/12/2026 all three gained X, Telegram, Discord and Mastodon wording, before
any of them is offered. The same day the privacy policy and terms gained
wording for the AI features built but not yet switched on (brand memory, blog
posts, photo touch-ups, "Searches that matter"), the two new providers they
need (Google's Gemini API and DataForSEO), and the details UK GDPR Article
28(3) asks a processor contract to set out (terms s.10).
On 20/12/2026 the privacy policy gained Recase, Inc. (Autumn), which will keep
track of plans, free trials and usage and open Stripe's checkout and billing
portal. Its DPA (https://useautumn.com/dpa) applies by reference under its
terms, covers UK transfers through the UK Addendum, and gives 10 business days'
notice of new subprocessors (list: https://trust.useautumn.com/subprocessors,
not yet read: the page refused automated requests on 20/12/2026).

On 20/12/2026, for launch, the privacy policy gained the AI assistant
connector (on since 10/12/2026, until then not mentioned), a fuller list of
what Stripe tells us, and the 15-minute sign-in attempt counts (PR 143); the
data deletion page now says which one-way codes (md5 hashes) stay after an
account closes; the terms stopped naming a fixed list of available platforms
and gained a paid-plan section (renewal, cancelling at period end, refunds,
price-change notice) that shows only when `paidPlans` is true, so it can be
merged before live sales open. Email campaign wording (EM5) is drafted in
`ours/docs/legal-email-campaigns-draft.md`, not on the pages, because the
feature is not in `main`.

## Who gets personal data, and where it is covered (checked 20/12/2026)

| Service | In use on the live app? | Covered |
|---|---|---|
| Cloudflare (Containers, R2, Email Sending) | Yes | Privacy s.6 |
| PlanetScale (database, London) | Yes | Privacy s.6 |
| Temporal Cloud (London) | Yes | Privacy s.6 |
| AI assistant apps the owner connects (Claude, ChatGPT, Le Chat and others) | Yes, since 10/12/2026 | Privacy s.2, s.3, s.5, s.6, s.8: separate controllers acting on the owner's direction, not our providers. Check Meta, LinkedIn and Google rules on passing platform data on (open point) |
| Anthropic | Yes once `ANTHROPIC_API_KEY` is back on the Worker (removed 19/12/2026; AI uses its demo fallback meanwhile) | Privacy s.4, s.6 |
| Stripe | Yes (sandbox; live after Calvin's go) | Privacy s.2 "Payments", s.6 |
| Google Gemini API (photo touch-ups) | No: PR 54 unmerged, no key | Privacy s.2, s.4, s.6 (live since 11/12/2026, ahead of the feature) |
| DataForSEO ("Searches that matter") | No: `OURS_SEARCH_REPORT` off, no account | Privacy s.2, s.6 |
| PostHog (EU) | No: PR 141 unmerged, no key | PR 141 carries its own wording (s.2, s.3, s.6, s.8, s.11). When it merges, update this row and the analytics row below (141 rewrites s.11) |
| Autumn (plans, trials, usage, checkout) | Not yet: comes with the move of billing to Autumn (plan of 20/12/2026); today's code accepts only a test key on a local backend | Privacy s.2 "Payments", s.6, s.8 (added 20/12/2026) |
| Amazon SES (guided first week reminders) | No: `OURS_FIRST_WEEK_REMINDERS` unset, no key on the Worker | Written in privacy s.2, s.3, s.6, s.8 and the deletion page, shown only when `firstWeek` is true (`ours/docs/guided-first-week.md`) |
| Amazon SES (email campaigns) | No: PR 39 closed | Draft in `ours/docs/legal-email-campaigns-draft.md` |
| OpenAI | No: only upstream's AI helper and features use it, and only when `OPENAI_API_KEY` is set (it is not). ChatGPT reaches us only as an assistant app the owner connects | Connected assistants: privacy s.2, s.6. Add OpenAI as a provider before setting `OPENAI_API_KEY` |
| CopilotKit / Segment / Mastra telemetry | No: off by `COPILOTKIT_TELEMETRY_DISABLED` and `MASTRA_TELEMETRY_DISABLED` (PR 142), and the helper only runs with `OPENAI_API_KEY` | Nothing to add while both stay set |
| Short-link services (Dub, Short.io, Kutt, LinkDrip) | No: off unless `DUB_TOKEN`, `SHORT_IO_SECRET_KEY`, `KUTT_API_KEY` or `LINK_DRIP_API_KEY` is set. The connector could send post links to one if set | Add a provider row before setting any of them |
| Redis | Runs inside our own container (`redis://localhost`), not a provider | Not a provider |
| Plausible, Dub, Facebook pixel, Google Tag Manager, Datafast, Sentry | No: off unless their variables are set (`STRIPE_PUBLISHABLE_KEY` turns on Plausible and Dub, so keep it unset) | Privacy s.11 says no third-party analytics |

Pages: `/privacy.html`, `/terms.html`, `/data-deletion.html` (routes in
`apps/frontend/src/app/(legal)/`). Company facts come from `legal.ts`
(`legal.defaults.json`, overridable by `NEXT_PUBLIC_LEGAL_*`). Anything not yet
known is printed as a visible `[FILL IN: ...]` marker, and a "Draft" notice
shows while a required fact is empty or `NEXT_PUBLIC_LEGAL_IN_FORCE` is not
`true`. The ICO registration number is optional and is only mentioned once set.

## What each requirement asks for, and where it is met

| Requirement | Source (checked 15/11/2026) | Where |
|---|---|---|
| Privacy policy at a public, crawlable, non-geoblocked URL, clearly a privacy policy, entered in the App Dashboard | [Meta Platform Terms](https://developers.facebook.com/terms) s.4.a (last updated 03/02/2026); [Meta privacy policy expectations](https://developers.facebook.com/docs/development/terms-and-policies/privacy-policy/) | `/privacy.html`, a top-level `.html` path the frontend proxy never redirects, so signed-out visitors and crawlers get a 200 |
| Policy explains what data is processed, how, and how users request deletion; the right is open to all users | Meta Platform Terms s.4.b–c | Privacy policy s.2, 3, 5 and the deletion link; `/data-deletion.html` |
| An easily accessible, clearly marked way to request deletion; delete promptly on request, account closure, or when no longer needed | Meta Platform Terms s.3.d.i | `/data-deletion.html`; privacy policy s.5 and s.8 |
| Data deletion callback **or** an instructions URL in App Settings | [Meta data deletion callback](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback); [Meta, user data deletion requests (15/11/2024)](https://developers.facebook.com/blog/post/2024/11/15/user-data-deletion-requests/) | Instructions URL `/data-deletion.html`. No callback is built (upstream has none) |
| No selling, profiling without consent, eligibility decisions, or use beyond permitted purposes | Meta Platform Terms s.3.a | Privacy policy s.5 |
| App has its own user agreement and privacy policy, prominently placed; describes collection, use, sharing, storage and deletion, including user-directed deletion; at least as protective as LinkedIn's | [LinkedIn API Terms of Use](https://developer.linkedin.com/legal/api-terms-of-use) s.5.1 (revised 13/12/2022) | Both pages, linked from sign-up and from each other |
| Tell users that you, not LinkedIn, support them | LinkedIn API Terms s.8.1 | Terms s.5 |
| Pre-filled content: notice that it is covered by the privacy policy, and users can edit it | LinkedIn API Terms s.3.1(4) | Privacy policy s.4; terms s.4 |
| Delete API content immediately when a user asks or closes their account | LinkedIn API Terms s.4.4 | Data deletion page ("as soon as we have confirmed the request") |
| Encryption of personal information in transit and at rest | LinkedIn API Terms s.7.1(a) | Privacy policy s.12 (at rest: PlanetScale and Cloudflare R2 both encrypt with AES, checked 17/11/2026) |
| AI: say users are dealing with AI, output may be inaccurate, whether data trains AI or goes to third parties, how to report harmful output; users can edit before publishing | [LinkedIn developer AI policy](https://learn.microsoft.com/en-us/linkedin/marketing/developer-ai-policy) s.III | Privacy policy s.4; terms s.4 |
| LinkedIn data only to manage the connected Pages or profiles; not combined, exported or shown to others | [LinkedIn restricted uses](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases) | Privacy policy s.5 |
| Google: a privacy policy that fully documents how the app accesses, uses, stores and shares Google user data, on the same domain as the homepage and linked from it and from the OAuth consent screen | [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy); [Google Cloud verification requirements](https://support.google.com/cloud/answer/13464321); [brand verification](https://developers.google.com/identity/verification/authentication-verification) (checked 09/12/2026) | Privacy policy s.2 ("Google Business Profile") and s.5; published at `https://kanosena.com/privacy/` (same site as the homepage, which links it; the consent screen names it), and still at `/privacy.html` in the app |
| Google: the homepage must say what the app is for and how it uses Google data, and the app must not use Google APIs for AI-generated non-consensual intimate imagery (Google's brand check, 10/12/2026) | [Google APIs Terms of Service](https://developers.google.com/terms); [App homepage requirements](https://support.google.com/cloud/answer/13807376) (checked 10/12/2026) | Terms s.7 (no sexual or intimate images of anyone, including AI-made or altered); kanosena.com homepage section "Connecting Google Business Profile" |
| Google: Limited Use (formally for sensitive and restricted scopes; `business.manage` is listed as non-sensitive, but we state it anyway) | Google API Services User Data Policy, "Additional Requirements for Specific API Scopes" | Privacy policy s.5 |
| Google: how to remove the app's access and ask for deletion | Google API Services User Data Policy | Data deletion page ("Remove our access on the platform") |
| YouTube: say the app uses YouTube API Services, link the Google Privacy Policy, say what is accessed, stored, used and shared, and how to revoke access at Google's security settings page; link YouTube's Terms of Service and say users agree to be bound by them; delete data within 7 days of a request or an in-app disconnect, 30 days after a revoke at Google (added 09/12/2026) | [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies) s.III.A, III.D, III.E; [Complying with YouTube's Developer Policies](https://developers.google.com/youtube/terms/developer-policies-guide) (uploaders confirm videos follow the Community Guidelines) | Privacy policy s.2 ("YouTube") and s.5; terms s.5; data deletion page (7 days, "Remove our access") |
| Pinterest: a public privacy policy on our own domain that accurately describes the app (Trial access is denied otherwise) (added 09/12/2026) | [Pinterest access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/); [Pinterest getting started](https://developers.pinterest.com/docs/getting-started/) | Privacy policy s.2 ("Pinterest") and s.5; data deletion page |
| Bluesky: public contact email, a way to delete data on request, reasonable security for user data (added 09/12/2026) | [Bluesky developer guidelines](https://docs.bsky.app/docs/support/developer-guidelines) | Privacy policy s.1, s.2 ("Bluesky", app password stored encrypted) and s.12; data deletion page |
| UK GDPR Articles 13 and 14: identity, contact, purposes and lawful basis, legitimate interests, recipients, transfers, retention, rights, complaint to the ICO, automated decisions | [ICO: what privacy information should we provide?](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide) | Privacy policy s.1–13 |
| Complaints to the controller: accept them, acknowledge within 30 days, say so in privacy notices (in force 19/06/2026) | Data (Use and Access) Act 2025, summarised by [CMS](https://cms.law/en/gbr/legal-updates/data-use-and-access-act-2025-new-statutory-rules-on-handling-data-protection-complaints-from-19th-june-2026) | Privacy policy s.10 |
| Processor terms where customers put others' personal data in, including the subject matter, duration, nature and purpose of the processing, the types of personal data and the categories of data subjects (added 11/12/2026) | UK GDPR Article 28(3) | Terms s.10 |
| Photo touch-ups: apps used in the UK may use only Gemini's paid services; for paid services, prompts and images fall under Google's Data Processing Addendum and are not used to improve Google's products; Google adds a SynthID watermark to images it makes or edits (added 11/12/2026) | [Gemini API Additional Terms of Service](https://ai.google.dev/terms) (checked 11/12/2026) | Privacy policy s.2, s.4 ("Photo touch-ups"), s.6; terms s.4 |
| "Searches that matter": DataForSEO OÜ (Tallinn, Estonia) is the processor for data we send it, under the data processing agreement built into its terms (2021 standard contractual clauses for transfers) (added 11/12/2026) | [DataForSEO legal FAQ](https://dataforseo.com/help-center/quick-answers-to-frequently-asked-legal-questions) (checked 11/12/2026) | Privacy policy s.2, s.6; terms s.4 |
| Brand memory: say what we keep from the owner's changes, what for, and that the owner can see, change, switch off and delete it (added 11/12/2026) | UK GDPR Articles 13 and 5(1)(a) (transparency) | Privacy policy s.3, s.4 ("Learning how you like posts written"), s.8; terms s.4 |
| TikTok: valid privacy policy and terms on the official website, linked without opening a menu; say what TikTok data is used and how to remove access (added 09/12/2026) | [TikTok app review guidelines](https://developers.tiktok.com/docs/en/app-review-guidelines); [TikTok Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) | Privacy policy s.3 (TikTok bullet) and s.5; terms s.1 and s.5; data deletion "Remove our access" |
| X: show the privacy policy before people sign up, saying what we collect, how we use and share it, and how to contact us; get express consent before posting and show exactly what will be published; delete stored X content within 24 hours of it being deleted on X (added 11/12/2026) | [X Developer Policy](https://docs.x.com/developer-terms/policy) (checked 11/12/2026) | Privacy policy s.2 ("X") and s.5, linked from sign-up; every post waits for the owner's approval in the app, which shows the post as it will go out. We keep only the IDs and links of posts we published; the text is the owner's own draft |
| Telegram: a privacy policy for the bot (set in @BotFather), minimal data, encryption at rest, deletion on request (added 11/12/2026) | [Telegram Bot Platform Developer Terms](https://telegram.org/tos/bot-developers) | Privacy policy s.2 ("Telegram"), s.5 and s.12; data deletion page. Set the bot's privacy policy URL in @BotFather when the bot is made |
| Discord: use API data only for the stated function; no profiling, sale, ad networks or AI training on message content (added 11/12/2026) | [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327) (checked 11/12/2026) | Privacy policy s.2 ("Discord") and s.5 |
| Mastodon: no network-wide developer terms; the server's own rules and privacy policy apply (we use mastodon.social only) (added 11/12/2026) | [mastodon.social privacy policy](https://mastodon.social/privacy-policy) | Privacy policy s.2 ("Mastodon") and s.5; data deletion page |
| Tumblr: say somewhere in the app that it uses resources from Tumblr, make sure users know Tumblr did not build or endorse it, give users a privacy policy that discloses what is collected, and get the user's affirmative permission before posting (added 11/12/2026) | Tumblr Application Developer and API License Agreement ([tumblr/policy](https://github.com/tumblr/policy), checked 11/12/2026) | Privacy policy s.2 ("Tumblr") and s.5 ("uses the Tumblr API, but was not built or endorsed by Tumblr"); terms s.5; every post waits for the owner's approval |
| Reddit, Slack, Twitch, Kick, Dribbble, MeWe, Whop: each developer programme expects a public privacy policy that says what the app collects and does; Reddit also needs approval for every new app and a contract for commercial use, Slack needs Marketplace listing for commercial distribution, MeWe's developer programme is an application-only beta (added 11/12/2026) | Platform developer pages, summarised in ours/docs/platform-review/more-platforms.md (re-check each when its app is created) | Privacy policy s.2 (one bullet each) and s.5; terms s.5 (communities' own rules, e.g. subreddit self-promotion rules); data deletion page |
| DEV, WordPress, Listmonk: connected with a key or password the owner creates; store it encrypted, never ask for a main password, say how to revoke it (added 11/12/2026) | UK GDPR Article 32 (security); WordPress [Application Passwords](https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/) | Privacy policy s.2 ("DEV, WordPress and Listmonk") and s.12; data deletion "Remove our access". Listmonk: the owner is controller of their subscriber list (s.9); terms s.5 make them responsible for subscribers' consent |
| Public link pages: content reporting and complaints open to anyone, terms that say how people are protected from illegal content (terrorism, child sexual abuse and other priority offences each named) and how complaints are handled (added 27/12/2026, shown only when `linkPage` is true) | [Online Safety Act 2023](https://www.legislation.gov.uk/ukpga/2023/50) s.3, 10, 20, 21 and 227; [Ofcom, overview of regulated services](https://www.ofcom.org.uk/siteassets/resources/documents/online-safety/information-for-industry/illegal-harms/overview-of-regulated-services.pdf) | Terms s.6 and s.7 ("Link pages, and how to report one"); "Report this page" on every page. Our reading, not legal advice: the Act probably applies, because a page a customer writes can be opened by anyone, signed in or not. It also asks for a written illegal content risk assessment, and one on whether children are likely to use the service ([Ofcom's quick guide](https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/quick-guide-to-online-safety-risk-assessments/)). Neither is written yet. Anyone can open a link page, children included, so it has to cover them |
| Public link pages: what is recorded about a visitor (added 27/12/2026) | [Cloudflare Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) (request address and headers, IP address included, 7 days at most) | Privacy s.2 ("If you open a customer's link page") and s.8. The container's own nginx log, which goes when the container is replaced, has the page and browser type but not the visitor's IP address |
| LinkedIn: nothing from its Community Management APIs in a social feed, for example on the company's website (added 27/12/2026) | [LinkedIn restricted uses](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases), "No Social Feeds" | A link page can't show LinkedIn posts (`PUBLIC_CHANNELS`) |

## Facts checked in the code

- Stored at sign-up and sign-in: IP address, browser type, last online (`User.ip`, `User.agent`, `User.lastOnline` in upstream's schema).
- Sign-up source: since 22/12/2026 nothing is kept in the browser (`helpers/ours/marketing.storage.ts` clears what upstream's `UtmSaver` used to save). With `OURS_SIGNUP_SOURCE=true`, one label from the trial link is saved with the account (`ours/docs/signup-source.md`). `signupSource` in `legal.defaults.json` switches on the policy wording for it, and comes first. Until then the page keeps the older, wider wording. Upstream's `attribution.component.tsx` only acts when an attribution tool is configured on the backend, and none is.
- Cookies: `auth` (1 year), `showorg` (1 year), `org` (2 days), `impersonate` (staff only), `i18next` (language).
- Channel tokens are encrypted at rest when `ENCRYPTION_KEY` is set (DEPLOYMENT.md says to set it).
- Upstream's `deleteChannel` and organisation/user deletes are **soft deletes**: rows and tokens stay in the database. Our erasure (`libraries/nestjs-libraries/src/ours/erasure`, see `ours/README.md` "Deleting data") then erases the data straight after the delete, and a sweep at start-up and once a day catches anything missed.
- Optional trackers in upstream's root layout (Plausible, Dub, Facebook pixel, Google Tag Manager, Datafast) are all off unless their environment variables are set. Note that Plausible and Dub switch on whenever `STRIPE_PUBLISHABLE_KEY` is set.

## Before launch (not done in this change)

1. Add the ICO registration number (`NEXT_PUBLIC_LEGAL_ICO_NUMBER`) once the fee is paid, and set `NEXT_PUBLIC_LEGAL_REVIEWED=true` after a solicitor's review.
2. Deletion must really happen. Today an emailed request has to be carried out by hand in the database, because upstream soft-deletes. A proper hard-delete job (account, profile, media, tokens) would make the promises in these pages easy to keep.
3. Done (16/11/2026, widened 11/12/2026): disconnecting a channel erases its tokens, handle, name, platform account id, stored picture and its posts' platform links and results straight after the disconnect. Only an md5 hash of the login id stays, for upstream's free-trial check. One leftover: picture files of channels erased before 11/12/2026, or of deleted accounts, stay in storage unlinked (see `ours/README.md` "Deleting data").
4. LinkedIn's Data Storage Requirements limit how long member profile data (24 hours) and social activity (48 hours) may be cached. Check what upstream stores for LinkedIn channels before the LinkedIn review.
5. Done (Stripe is in the policy; analytics consent is PR 141). Keep `STRIPE_PUBLISHABLE_KEY` unset, because it turns on Plausible and Dub.
6. Sign LinkedIn's Data Processing Agreement (API Terms s.4.6) and check the AI provider's terms meet LinkedIn's AI policy s.V.
7. Consider an online complaint form as well as email (DUAA 2025 asks controllers to make complaining easy).
8. The privacy policy names the Gemini API provider as "Google" because the Gemini API terms leave the contracting entity to Google Cloud's terms. Once the paid Gemini key's Cloud billing account exists, name the entity on its invoices (for a UK billing account, normally Google Cloud EMEA Limited).
9. When live sales open, set `paidPlans` to true in `legal.defaults.json` in the same pull request (`ours/docs/stripe-rollout.md`, "Live on" step 4), and rebuild the site copies.
10. Name the Stripe entity on the live account's agreement in s.6 if it is not Stripe Payments UK, Ltd. (the live Kanosena Stripe account does not exist yet).
11. The paid-plan terms (s.8) follow Postiz's own terms (postiz.com/terms s.4, last updated 19/10/2026, read 20/12/2026): renewal until cancelled, no refund of the current period on cancelling, refunds of at most one month per account within 120 days of the last charge, 30 days' notice of price changes. Calvin chose this approach on 20/12/2026. They also say Steady Lamp Ltd is not VAT registered (Calvin, 20/12/2026): if it registers, change s.8 and set `OURS_VAT_REGISTERED`.
12. Changed on 23/12/2026 (Calvin): anyone can be a customer, in any country we can sell to, and cancelling within 14 days of the first payment gives a full refund. The terms follow Postiz's again (postiz.com/terms-of-service, updated 20/12/2026, read 23/12/2026) in our own words: no country limit, and nothing limits the refund, withdrawal or court rights that the consumer law of the customer's country gives them (its s.4 and s.20). Our 14-day refund wins over their refund rule in those days; the 120-day rule in item 11 applies after them. The liability limits and the indemnity are for business customers only (Consumer Rights Act 2015 ss.57 and 62). Calvin chose not to use a solicitor, so `reviewed` stays false. Before the EU and EEA are opened (`OURS_SELL_IN_EEA`), name our EU representative in the privacy policy, s.1. Paid plans stay closed in the EU, Iceland, Liechtenstein and Norway for now (Calvin, 23/12/2026). When `OURS_SELL_IN_EEA` is switched on, change that line in section 2, name the EU representative in the privacy policy and mention the "withdraw from contract here" button beside the refund.
13. Checked again on 23/12/2026, for Calvin's yes: AI features are promised only "on plans that include them" (Standard is scheduling only, Consumer Rights Act 2015 ss.36 and 50); a change that significantly affects a customer is emailed, has a reason and gives back unused days (Schedule 2 paras 7, 11, 13 and 22 of the same Act); the entire-agreement clause doesn't cover private customers (s.50); the 120-day refund never takes away the 14-day one. For other people's data that a private customer adds, we are the controller (privacy s.9). A closed account's country is erased unless it paid (`erasure.repository.ts`). `lastUpdated` must be the day the pages go live: change it, `lastModified()` in `ours/site/build-pages.mjs` and the pinned date in `legal.spec.ts` together.
14. Added on 24/12/2026, off until `biggerPlans` is true (Calvin's yes to the words still needed): paying by the year, moving between plans, two reminders before each yearly payment and a full refund for 14 days after every yearly payment (Calvin's choice, 24/12/2026). They follow the subscription contract rules that start on 01/01/2027 (Digital Markets, Competition and Consumers Act 2024, Part 4 Chapter 2), which give a new 14 days when a plan renews for 12 months or more. The 120-day refund in item 11 is for plans paid by the month only.
