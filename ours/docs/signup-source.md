# Sign-up source

Which of our pages or adverts each new account came from, so we can tell what brings customers without cookies, browser storage or a tracking company. **Off by default.**

## How it works

1. A trial button carries one label in its link, for example `https://app.kanosena.com/auth/trial?from=trade-roofers`. The label is fixed when the page is built.
2. The server reads it when `/auth/trial` opens. A label that isn't on the list in `libraries/helpers/src/ours/signup.source.ts` becomes `unknown`. The form then clears the address bar, as it already did.
3. The form sends the label once, as `from` in `POST /auth/trial/complete`. It is never put in a cookie or browser storage. Reloading the page or coming back later loses it, and the account is saved as `unknown`. We don't guess.
4. The server checks it against the same list and saves it in the transaction that creates the account: one `ours_usage_counter` row with period `signupSource` and the label as its metric. No allowance, trial or billing check reads that period.
5. Erasing a deleted business deletes the row (`erasure.repository.ts`).

We don't send it to Stripe, Autumn, PostHog or anyone else. Our host's request logs can hold the link, label included, for as long as they keep any address. Keep `STRIPE_PUBLISHABLE_KEY` unset, as `SOURCES.md` already says: it turns on upstream's Plausible, which could read the address before it is cleared. Facebook's and Google's click codes are ignored. The `/auth` address shows the same form but always saves `unknown`, so link to `/auth/trial`.

Upstream used to keep the first page visited, the website that sent the visitor and any campaign tag in the browser. That has stopped, whether or not the label is on, and what an earlier visit left is removed (`marketing.storage.ts`).

## Switching it on

The owner approved the exact privacy wording (sections 2, 8 and 11) on 23/12/2026, to go live on opening day. If those lines change, ask again.

1. Set `signupSource` to `true` and the new `lastUpdated` date in `apps/frontend/src/ours/legal/legal.defaults.json`. This changes section 2 ("Sign-up source"), section 8 (how long we keep it) and section 11 ("Browser local storage") of the privacy policy. Rebuild the site copies: `node ours/site/build-pages.mjs`.
2. In the same pull request, add `"OURS_SIGNUP_SOURCE": "true"` to `vars` in `ours/deploy/cloudflare/wrangler.jsonc`. A test fails if this comes before step 1.
3. The legitimate interests assessment at the end of this page is done, and the owner accepted it on 23/12/2026. The policy already lists "Understand which marketing brought you to us" under that basis.
4. Release the app and kanosena.com together, before or with the first public sign-ups. A label can't be added to an account afterwards.
5. Create one test account through a labelled link and check it in the report before any advert runs.

To switch off, remove the setting. Rows already saved stay until their business is erased.

## Labels

Each page and each advert has its own. The site's build makes a page's label from its address (`signUpLabel` in `ours/site/build-pages.mjs`), so `/social-media-for/pubs/` becomes `trade-pubs` and `/start/google/` becomes `ad-google-a`. The app's own free page, `/three-posts`, is `three-posts` ([three-posts.md](three-posts.md)). An advert that leads there keeps its own label. The site's buttons only exist in the part of the site that goes live when sign-up opens. A test fails if a page has no label on the list, or the list has a label for a page that isn't there (`ad-` labels can wait for their page). To add a page or advert, add its label to `SIGNUP_SOURCES` and release the app before the page or advert that uses it.

The label names the page with the button they pressed. **Free trial** at the top of each page goes to the price on the homepage, so someone who read a guide, went there and started from the homepage counts as `home`. The pages adverts open (`/start/…`, words in `ours/site/pages/adverts.mjs`) have the price on the page and send **Free trial** there, so the advert keeps the count. Someone who leaves an advert's page for another of ours still counts as that other page.

An advert's label names the place we advertise and a version, `a` or `b`. It never says who the advert was aimed at.

## The report

```
DATABASE_URL="postgresql://…" node ours/scripts/signup-source-summary.mjs
node ours/scripts/signup-source-summary.mjs --days 30
```

It prints totals only:

- **accounts**: accounts created with that label, leaving out erased businesses.
- **went to card page**: how many of them pressed the button that starts the free trial. We record that just before the card page opens, so it includes people who left without giving a card. Autumn has the number of trials that really started.
- **paying now**: Autumn says the plan is active, or it is set to end but the paid period isn't over. A failed payment doesn't count.

## If someone objects

Delete their row: period `signupSource` for their organisation. Nothing else depends on it.

## Legitimate interests assessment

Written 23/12/2026 by Claude for Steady Lamp Ltd, using the ICO's three tests ([How do we apply legitimate interests in practice?](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/legitimate-interests/how-do-we-apply-legitimate-interests-in-practice/)). The ICO says that page is under review after the Data (Use and Access) Act 2025. This isn't legal advice. Accepted by the owner on 23/12/2026.

**What we do.** Save one label with a new account, naming the page or advert whose button was pressed. It is personal data because it sits with the account.

### 1. Purpose

- We want to know which pages and adverts bring customers, so we spend money and time on the ones that work and stop the others.
- The benefit is ours. New customers gain only indirectly, from guides worth writing and fewer wasted adverts. Nobody else benefits, because we don't share it.
- Without it we would pay for adverts without knowing if any of them brought a customer.
- Other law: the cookie rules (PECR) cover storing or reading things on someone's device. We do neither. The label arrives in the address the person asked for, and our server reads it.

### 2. Necessity

- It does the job: the report shows accounts and paying customers for each label.
- We looked at less intrusive ways. Asking people at sign-up adds a question and relies on memory. Counting button presses alone needs no account data, but can't show which adverts lead to paying customers. Facebook's or Google's tracking would collect far more and share it.
- We keep the least that works: one label from a fixed list, once. No first page, referring website, click code, location or browsing history.

### 3. Balance

- **The data:** not special category, financial or about children. It says something about a person's choice of page, such as `trade-funeral-directors`, which can hint at their trade. They tell us their business name at the same time.
- **What people expect:** they pressed our button on our page or advert, and the privacy policy says we save this. Most people don't read the policy, so some may not know. That counts against us, but the use is common and unsurprising.
- **Effect on people:** very small. The label changes nothing about their price, trial, limits or service, and we don't use it to contact or profile them. The worst likely outcome of a leak is that someone learns which of our pages a customer came from.
- **Safeguards:** a fixed list, so no personal details can get in through the link. The report prints totals only. The label is deleted with the business and isn't sent to any other company, though our host's request logs can hold the link for a while.
- **Rights:** anyone can object or ask for a copy at support@kanosena.com. We delete the label on any objection without asking why, and include it in a copy of their data.

### Outcome

The interest is real, the label is the least we can keep to meet it, and the effect on people is very small. We can rely on legitimate interests.

Look at this again before we: use the label for anything other than totals, share it, add labels that say more about a person (such as an advert aimed at a group), or keep anything in the browser. Otherwise, check it once a year, next in December 2027, and when the ICO updates its page.
