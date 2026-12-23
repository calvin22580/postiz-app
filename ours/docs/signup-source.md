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

It needs the owner's yes to the privacy wording first.

1. Set `signupSource` to `true` and the new `lastUpdated` date in `apps/frontend/src/ours/legal/legal.defaults.json`. This changes section 2 ("Sign-up source"), section 8 (how long we keep it) and section 11 ("Browser local storage") of the privacy policy. Rebuild the site copies: `node ours/site/build-pages.mjs`.
2. In the same pull request, add `"OURS_SIGNUP_SOURCE": "true"` to `vars` in `ours/deploy/cloudflare/wrangler.jsonc`. A test fails if this comes before step 1.
3. Write down a short legitimate interests assessment (the policy already lists "Understand which marketing brought you to us" under that basis).
4. Release the app and kanosena.com together, before or with the first public sign-ups. A label can't be added to an account afterwards.
5. Create one test account through a labelled link and check it in the report before any advert runs.

To switch off, remove the setting. Rows already saved stay until their business is erased.

## Labels

Each page and each advert has its own. The site's build makes a page's label from its address (`signUpLabel` in `ours/site/build-pages.mjs`), so `/social-media-for/pubs/` becomes `trade-pubs`. The buttons only exist in the part of the site that goes live when sign-up opens. A test fails if a page has no label on the list, or the list has a label for a page that isn't there. To add a page or advert, add its label to `SIGNUP_SOURCES` and release the app before the page or advert that uses it.

The label names the page with the button they pressed. **Free trial** at the top of each page goes to the price on the homepage, so someone who read a guide, went there and started from the homepage counts as `home`.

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
