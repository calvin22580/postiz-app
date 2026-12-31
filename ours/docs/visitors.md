# Visitors: the cookie question, PostHog and ChatGPT adverts

Two things we do only for someone who says yes. **Both off by default**, and each can be on without the other. On the live site both are on from 31/12/2026.

- **PostHog** shows us which pages people open and what they press, on kanosena.com, through sign-up and in the app.
- **Advert results** tell OpenAI when a click on one of our ChatGPT adverts led to an account, a free trial or a payment, so it can learn who to show them to.

UK rules (PECR, and the ICO's guidance on storage and access) ask for a yes before either, so nothing is stored, loaded or sent until someone answers. No answer counts as no.

## The question

One pop-up for the website and the app, in the same words (`apps/frontend/src/ours/analytics/choice.words.ts`). It covers the page until someone presses **Decline optional** or **Allow all**, which sit side by side and are the same size (the owner chose this on 28/12/2026, after Facebook's). Escape and clicking outside do nothing. The privacy policy it links to never asks, so it can be read first. It names PostHog and OpenAI, because a yes only counts from someone who knows who gets what. **Cookie settings** has one tick box for each. Only what is switched on is named.

- The answer is one cookie, `ours_cookie_choice`, shared by kanosena.com and app.kanosena.com for 6 months. `libraries/helpers/src/ours/cookie.choice.ts` holds the rules. Change its `VERSION` when what we ask changes, so that everyone is asked again. Safari is known to shorten cookies that a page's script sets to 7 days, so people there may be asked again sooner, and an advert click may be lost sooner. A browser that blocks cookies can't keep an answer: the pop-up closes for the page that is open, everything optional stays off whatever they pressed, and the next page asks again.
- "Cookie settings" at the bottom of the website, the sign-in screens and the app changes it, and shows everything that is on, so that a yes given in another browser can be taken back in this one. `https://kanosena.com/#cookie-settings` opens it too, which is where the privacy policy links.
- The app asks on `/auth…` and on signed-in screens. Public post previews, the pop-ups that connect a channel and the four pages Google reviewed (`REVIEWED` in `build-pages.mjs`) never ask or record. Our own staff looking at a customer's account are never counted as them.

## PostHog

The browser fetches PostHog's code from our own site, only after a yes, and talks only to its EU host. `posthog.ts` holds every setting and cleans each event before it leaves:

- Kept: the page's address without ids or anything after `?` or `#`, how long it was open and how far down it was scrolled, the kind of element pressed, the site they came from, the browser, and once signed in our user and organisation ids.
- Never: words on a page or button, page titles, what is typed, posts, names, emails, Facebook or Instagram data, advert click codes or a recording of the screen.
- Never what people press inside a tool on a page that says their choices or words stay there, such as the sample week, the homepage's calendar and the free tools. Those parts carry PostHog's class `ph-no-capture`; the visit still counts. `ours/site/pages/visitors.tools.spec.ts` lists the pages and fails when a new one makes the promise without it.
- Two steps that aren't pages of their own are recorded by name: `sign_up_code_sent` and `sign_up_completed`.

A no stops it at once, in every open tab and on both sites, and removes what it stored in that browser. After signing out, nothing more is counted as that owner. What was already sent stays until its year is up, or until someone asks us to delete it (PostHog, **People**, find the user id, delete the person and their events). Do that for a deleted account as well if they ask.

## Advert results

OpenAI adds a reference (`oppref`) to the address when someone clicks our advert. After a yes it is kept in the cookie `ours_ad_click` for 30 days, or until they sign up. Nothing of OpenAI's runs in the browser: we don't install its script.

The sign-up form sends the reference once, as `adClick`. The server (`libraries/nestjs-libraries/src/ours/ad-results`) keeps it in `ours_ad_click` and queues what happens in `ours_ad_result`, each at most once for an organisation:

| Event | When |
|---|---|
| `registration_completed` | the account is created |
| `checkout_started` | the card page opens |
| `trial_started` | Autumn says the free trial started |
| `subscription_created` | the first payment, sent 3 hours later if the plan is still paid by then and no refund was asked for, with the price |

A sweep each minute sends them to OpenAI's Conversions API and tries again for up to 7 days, the oldest it accepts. OpenAI gets its own reference, the event, the time, and the plan and price. Never a name, email, IP address or anything a customer wrote. `opt_out` is always on, so it isn't used to choose adverts for that person.

If the owner says no, in the pop-up or in Cookie settings, the server deletes the reference and everything still waiting, for every business they own (`POST /ours/ad-results/forget`). The app asks it to, and so does kanosena.com, the one call our session check lets that site make (`websiteOrigins`).

- **It can't be reached, or doesn't answer within 10 seconds:** the page asks again after 5 seconds, then less and less often. So does every later page of kanosena.com that has our script, and the app while they are signed in, until it has answered. Until then the cookie says so (`w`). A no that never leaves their browser, because they went offline and never came back to either site, can't be known here: results that are already waiting could still go, for 7 days at most.
- **They are signed out, or signed in as someone who owns no business:** the server can't tell whose no it is. The cookie remembers that (`u`), kanosena.com stops asking, and the app tells the server the next time someone signs in there in that browser.
- **Our staff** looking at a customer's account are refused, so their own no is never the customer's.

References are deleted after 30 days, and with the organisation (`erasure.repository.ts`). Nothing here can stop a sign-up, a payment or a webhook: every failure is caught and logged without details.

## Switching on

The owner approves the exact privacy lines first. If they change, ask again. Tests fail if a setting comes before its words.

1. PostHog: the project is ours alone, in the **EU**, its data processing agreement is signed, and events are kept for 1 year, as the policy says. In its settings leave session replay, surveys and heatmaps off, and its two AI settings (Organization, General: third-party AI services, and AI training on anonymised data). **Discard client IP data** can be on: PostHog still works out the country and town first.
2. Adverts: OpenAI's conversion terms are accepted and the pixel has its events. Make a Conversions API key only when it is about to be stored.
3. In one pull request:
   - `visitorAnalytics` and `advertResults` to `true` in `apps/frontend/src/ours/legal/legal.defaults.json`, with the new `lastUpdated`;
   - `OURS_POSTHOG_KEY` and `OURS_OPENAI_ADS_PIXEL_ID` in `vars` in `ours/deploy/cloudflare/wrangler.jsonc`;
   - `LIVE_POSTHOG_KEY` and `LIVE_ADVERT_RESULTS` in `ours/site/build-pages.mjs`, then `node ours/site/build-pages.mjs`.
4. The first release with this adds two tables, so it needs a finished backup.
5. For adverts, before the merge and with no post due, store the secret from `ours/deploy/cloudflare`: `pnpm exec wrangler secret put OURS_OPENAI_ADS_API_KEY`. The app restarts, which takes a few minutes. Without it the app doesn't ask about adverts, and what they lead to until then is never sent.
6. Release the app, then kanosena.com. The website keeps an advert click that only the new app can use.

For PostHog alone, leave out `advertResults`, the pixel, `LIVE_ADVERT_RESULTS` and step 5.

To switch either off, empty its settings and build the website again. Leave the privacy wording until what was collected is gone.

## Checking it

1. Open kanosena.com in a private window. Before answering there are no cookies and no requests to `eu.i.posthog.com`.
2. Press **Allow all**, open two pages and go to sign up. PostHog's **Activity** shows one visitor across both sites.
3. Before any advert runs, do one real sign-up through the advert's page with its click reference, start the trial, and see the events in OpenAI's Ads Manager. `data.type` for `registration_completed` and `checkout_started` comes from OpenAI's documentation and hasn't been tried against its service: send one of each with `validate_only: true` first.

People who say no still count towards the label each account is saved with (`signup-source.md`), which needs no cookie.
