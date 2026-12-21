# Pinterest: developer app pack

Everything needed to get Pinterest posting approved for Kanosena and switch the channel on.

- **Checked on:** 09/12/2026, against the Pinterest pages linked below and our fork's code (`libraries/nestjs-libraries/src/integrations/social/pinterest.provider.ts`, upstream v2.26.0 merged up to `820a02f0`). Access tiers and our page addresses checked again on 21/12/2026.
- **Company:** Steady Lamp Ltd (company number 17533499), trading as Kanosena, support@kanosena.com, https://kanosena.com.
- Anything only Calvin knows is marked **[FILL IN]**. Never guess these.

## Status

| Step | State |
|---|---|
| Channel code | Done upstream, used unchanged: provider `pinterest` (image, carousel of up to 5 same-size images, or video with cover; board picker, title, link, alt text; pin statistics), API v5 |
| Hidden on the live site | Yes: `pinterest` is in `HIDDEN_PROVIDERS`. Leave it there until Standard access |
| Deploy wiring | Done: GitHub secrets `PINTEREST_CLIENT_ID` / `PINTEREST_CLIENT_SECRET` are sent with each deploy once set |
| Legal wording | Done and live (Pinterest checks the privacy policy) |
| Pinterest business account for Kanosena | Not started |
| App and Trial access | Not started |
| Demo video and Standard access | Not started |

## What Pinterest requires

From [Getting started](https://developers.pinterest.com/docs/getting-started/) and [Access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/) (checked 09/12/2026):

1. A Pinterest **business account**, email verified, to administer the app. Accept the Developer Terms of Service in My apps.
2. **Connect app** form, then **Trial access** request. The app name needs at least 3 Latin letters or numbers and can't contain "Pinterest". Pinterest emails the decision; no timeline is published (community reports: about one to two weeks). Trial is denied for "an inaccessible or inaccurate privacy policy, or a vague app description". The privacy policy must be a public page on our own domain that matches the app.
3. **Trial access:** app ID and secret appear in My apps. Pins and boards we create are visible only to us ("Sandbox entities"), with low daily rate limits. Good enough to build and record the demo.
4. **Standard access:** select Upgrade on the app card, check the app details, upload a **demo video** and submit. The video must show the OAuth flow (start in our app, Pinterest sign-in and consent, return to our redirect URI) and a live API call (a pin created). Denied if the demo lacks the auth flow, collects passwords or cookies, or shows no live Pinterest integration. Appeals go through a Help Center ticket.
5. Apps registered on or after 14/09/2026 may get `PINNER_DATA_ACCESS_DENIED` when reading a board or pin they aren't authorised for. We only read the connected owner's own boards with their token, so this shouldn't affect us. Owners should still use a Pinterest business account (free), which also gives them pin statistics.

## App settings

| Field | Value |
|---|---|
| App name | `Kanosena` |
| Company | Steady Lamp Ltd |
| Website | `https://kanosena.com` |
| Privacy policy | `https://kanosena.com/privacy/` |
| Redirect URI (Configure tab) | `https://app.kanosena.com/integrations/social/pinterest` (must match exactly) |
| Scopes upstream asks for | `boards:read`, `boards:write`, `pins:read`, `pins:write`, `user_accounts:read`. Used unchanged: Pinterest's review judges the description and the demo, not each scope, and upstream's scope check is all-or-nothing. `user_accounts:read` reads the owner's name, picture and statistics |
| Icon | `assets/app-icon-1024.png` |

**App description** (for the Connect app form; be specific, a vague description is the main reason Trial is denied):

> Kanosena is an AI social media service for UK small businesses with 1 to 20 staff, such as shops, cafés, florists and tradespeople. The owner connects their own Pinterest business account. Kanosena prepares posts from facts on the owner's own website, and the owner reviews, edits and approves each one. When the owner approves a pin, Kanosena publishes it to the board they choose, at the time they choose, with the image, title, description and link they approved. We read the owner's boards so they can pick one, and the statistics of the pins we published for them (impressions, saves, clicks) so they can see what works. We never publish without the owner's approval, never collect Pinterest passwords, and never use Pinterest data for advertising or to train AI.

**Use case:** organic publishing of a business's own pins, plus reporting on those pins, for the business that owns the account.

## Demo video script (about 2 minutes)

Record on the live site with the review account once Trial access is granted, the secrets are set and `pinterest` is temporarily unhidden (sign-up is off, so only our accounts see it). The Kanosena Pinterest business account needs one board, for example "Kanosena".

1. Open https://app.kanosena.com, signed in. Say: "Kanosena schedules social media posts for small businesses. The owner approves every post."
2. Add channel, Pinterest. Pinterest's sign-in and consent screen opens, showing "Kanosena". Allow.
3. Back in Kanosena (show the address bar: our redirect URI), the Pinterest account appears in the channels list.
4. Create a post for Pinterest: the K logo image, a title, a description, the link `https://kanosena.com`, choose the board (the board list comes from the API). Approve it for a few minutes ahead.
5. When it's time, show it marked published in Kanosena, click through to the pin on Pinterest (visible to us under Trial).
6. Show the privacy policy's Pinterest section.

## Steps

**Calvin (each needs him signed in or agreeing to terms):**

1. Create a Pinterest business account for Kanosena with `support@kanosena.com` (business.pinterest.com), verify the email.
2. In developers.pinterest.com, My apps: accept the Developer Terms of Service.
3. Press Submit on the Connect app / Trial request (a Remote Control session can fill it in first).
4. Later, press Submit on the Upgrade request with the demo video.

**A Remote Control session on the Mac can do the rest:** fill in the app form with the text above, add the redirect URI once Trial is granted, put the app ID and secret into GitHub secrets `PINTEREST_CLIENT_ID` / `PINTEREST_CLIENT_SECRET` (`gh secret set`, never into chat), create the "Kanosena" board, and record the demo (needs the Mac unlocked and awake).

**After Standard access:** remove `pinterest` from `HIDDEN_PROVIDERS`, deploy with Calvin's go. The test pin made under Trial stays visible only to us; delete it if Calvin prefers.

If, under Trial, creating a pin on `api.pinterest.com` is refused, the fallback for the demo is Pinterest's sandbox host (`api-sandbox.pinterest.com`, same API, sandbox tokens): that would need a small `OursPinterestProvider` with the sandbox host behind a setting. Not built, because community reports say Trial pins on the normal host work and are visible only to the app owner.
