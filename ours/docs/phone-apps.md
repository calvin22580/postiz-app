# The iPhone and Android apps

Two native apps for an owner's phone: SwiftUI (`ours/mobile/ios`) and Kotlin with Jetpack Compose (`ours/mobile/android`). They plan posts, write and schedule new ones with photos and videos from the phone, approve posts that are waiting, and say when a post has gone out or didn't. Started 27/12/2026. Off until `OURS_PHONE_APPS=true`, and not in any store.

This page is the contract both apps are built against. Change it first, then both apps.

## The server side

The apps use the calendar's own routes, so every rule the website has (plans, limits, approval, sending once) holds for them too. We add three routes, all signed in:

| Route | Answer |
|---|---|
| `GET /ours/phone` | `{"on":false}` while off. Otherwise `oldest` (the oldest app version still allowed), `timezone`, `notifications` (`{iphone, android}`: whether they can be sent at all) `channels` and `names` (both below) |
| `POST /ours/phone/notifications` | Body `{token, platform: "IPHONE" \| "ANDROID", development?, onSuccess, onFail, onInfo}`. Saves this phone, or changes its choices. Send it after signing in, whenever the token or a choice changes, and once each time the app opens |
| `POST /ours/phone/notifications/stop` | Body `{token}`. Before signing out. Works while the apps are switched off |

`channels` (`ours/phone/phone.channels.ts`) says, for each kind of channel (`providers`), what the "new post" screen asks for: `maxMedia`, `needsMedia`, `video` (`mixed`, `alone`, `none`, `only`), the `settings` a new post starts with, and the `fields` to show (`choice`, `switch`, `text`, `list`). A channel whose kind isn't listed is written for on the website: the app shows it, with a link. `test: true` marks the Sandbox, whose posts are always labelled "Test channel, not a real post". `names` is what to call each kind of channel in a sentence ("View on Facebook"); for one that isn't in it, say "this channel". A kind's picture is `<website>/icons/platforms/<identifier>.png`. Nothing in either app may be written for one platform by name.

Settings:

| Variable | Meaning |
|---|---|
| `OURS_PHONE_APPS` | `true` switches everything above on |
| `OURS_PHONE_APPS_OLDEST` | default `1.0.0`. Older apps ask for an update |
| `OURS_APPLE_PUSH_KEY`, `OURS_APPLE_PUSH_KEY_ID`, `OURS_APPLE_TEAM_ID`, `OURS_IPHONE_APP_ID` | Apple's notifications. All four, or none are sent. The key is a secret |
| `OURS_GOOGLE_PUSH_ACCOUNT` | Google's notifications: the JSON of a service account that may only send messages. A secret |

Before switching on: privacy words about notifications (Apple and Google carry each notice's text, which can hold the first words of a post), and a database push for the new table `ours_phone`.

### Notifications

Every notice in the app's bell also goes to the phones of the people in that business, as far as each phone's choices allow (`NotificationService.inAppNotification` → `PhoneService.notify`). It is sent straight to Apple and Google. A push service that is slow or down never holds up a post. A phone hears nothing once it has told us it is signing out (the app tries `/stop` first, and keeps trying when it is offline), after the person leaves the business, after a new password until they sign in again, once its account is deleted, and a year after the app was last opened.

What arrives: a title, a short text without web addresses, and `type` (`success`, `fail`, `info`) and `organizationId`. When the notice has a link to our own app there is also `page`, its path (`/photo-posts?batch=…`, `/launches`). Apple gets these beside `aps`, Google in `data`. The same notice sent twice replaces itself on the phone. Billing news is `info`, without the sentence that names Plan and usage (below). Tapping it switches to that business and opens: `success` → Queue, "Sent"; `fail` → Queue, "Needs attention"; `info` → Notifications. A `page` that the app has a screen for comes first: `/photo-posts?batch=…` opens those photos. The app never opens the website for any other. On Android the channel ids are the three types.

## Signing in

1. `POST /auth/login` with `{provider: "LOCAL", email, password}`. The session token is the `auth` cookie of the answer (`Set-Cookie: auth=…`). Keep it in the Keychain or the Keystore, and nowhere else. Turn the HTTP client's own cookies off.
2. Every call sends it as the header `auth`, and the chosen business as `showorg`.
3. `401`, or an answer with a `logout` header, means signed out: forget the token, keep unsent drafts, show the sign-in screen. `403` with the header `reload: true` (the body is empty) means the business is no longer theirs: forget `showorg` and load again.
4. A wrong email or password is `400` with a plain-text reason, which is shown as it is. Too many attempts is `429`.
5. An owner who has switched on two-step login gets `403` with `{twoStep: true, ticket}` and no cookie: ask for the code (`ours/docs/two-step-login.md`, built separately).

Never log the token, nor the answer of `/user/self`, which holds an API key.

## Never pointing to a plan

Apple and Google don't let an app send people somewhere else to buy. Many of our messages end with a sentence such as "Choose a plan on Plan and usage to keep going." Before showing a server's `message`, a plan's `summary` or a notice from the bell, the apps leave out every sentence that names "Plan and usage" (and its link), as `phoneNotice` does for notifications. If nothing is left, they say "This isn't included in your plan just now."

## The calendar's routes the apps use

Times are UTC. A date without a zone is UTC. Show, pick and send them in the time zone the website uses for this person, so that both name the same day and hour, also when the owner is away: `timezoneName` of `GET /user/self` (what they chose in Settings), else `timezone` of `GET /ours/phone`, else the phone's own. When the phone is in another zone, say once on the screens with times whose times these are ("Times are UK time"). 24-hour clock, DD/MM/YYYY.

| For | Route |
|---|---|
| Who am I | `GET /user/self`, `GET /user/organizations` |
| Channels | `GET /integrations/list` |
| Calendar | `GET /posts?startDate&endDate` (short keys, `libraries/helpers/src/utils/posts.list.minify.ts`) |
| Queue, drafts, sent | `GET /posts/list?page&limit&state=scheduled\|draft\|published\|all` |
| One post | `GET /posts/group/:group` |
| Free time | `GET /posts/find-slot`, `/posts/find-slot/:channel` |
| Check before saving | `POST /posts/valid` with `{posts}` as in a save. One answer for each: `valid` and `settingsError`, `errors` (`true` is good, otherwise the reason), `emptyContent`, `tooLong`, `maximumCharacters` |
| Save | `POST /posts` |
| Move | `PUT /posts/:id/date` with `{date, action: "schedule", calendarCard: {group, publishDate, state}}`, the last three as the list gave them. `409` with `calendarStale` means it changed since |
| Delete | `DELETE /posts/:group` |
| Photos and videos | `POST /media/upload-simple` (form field `file`), `GET /media?page` |
| A channel's own list | `POST /integrations/function` |
| Bell | `GET /notifications`, `GET /notifications/list` (this marks them as read) |
| Results | `GET /ours/performance`, `GET /analytics/:channel?date=` |
| Waiting for approval | `GET /ours/connector` (`waiting`: drafts from an AI assistant), `GET /ours/captions` (the week of written posts) |
| Plan | `GET /ours/plan` |

A channel's `picture` can be missing or a path such as `/no-picture.jpg`: show its kind's picture instead (a business's channels often share one name, so letters would look the same).

The week of written posts is only counted in these first versions (`week.captions` with `status` `PENDING_APPROVAL`), with a button that opens it on the website. Approving one there also chooses its channel and picture, and none of the plans on sale has it yet.

A failed post's reason: show `error` as the calendar and the list give it, which is written for owners, and "It didn't say why" when it is `null`. Never show the `error` of `GET /posts/group/:group`: that is the platform's raw answer.

A post that repeats is in the calendar once for each date, with the same `i` each time, so an id alone doesn't make a row unique. Its first date is `ad`.

Failed posts have no list of their own: they are the `ERROR` ones in the calendar's last 30 days.

Uploads: PNG, JPEG, GIF, WebP and MP4 only. The phone turns HEIC into JPEG and MOV into H.264 MP4 before it uploads, and removes where a photo was taken.

### Saving a post, once

As on the website (`apps/frontend/src/ours/calendar/calendar.save.ts`):

```json
{
  "type": "schedule", "shortLink": false, "tags": [], "date": "2026-12-30T09:00:00",
  "posts": [{
    "integration": {"id": "…"}, "group": "…",
    "settings": {"__type": "<identifier>", "…": "from channels.settings and the fields"},
    "value": [{"content": "<p>…</p>", "delay": 0, "image": [{"id": "…", "path": "…"}]}],
    "calendarSaveId": "<a new lowercase UUID v4 for each channel, made when the editor opens>",
    "calendarVersion": "<only when changing a post: the newest updatedAt it was loaded with>"
  }]
}
```

- `type`: `schedule` (a new post, a draft that is now approved, or a waiting post whose time changes), `draft`, `now`, or `update`. **`update` keeps both the post's state and its time**: it is for new words, pictures or settings only, and a changed `date` in it is ignored.
- Each channel's post is a `group` of its own. Posts written together are each other's `siblings` in `GET /posts/group/:group`. Every save gives a post a new `group` and `updatedAt`, so load it again before the next change.
- When the loaded answer has a `calendarCheck` (posts an assistant wrote), send it back as `calendarCheck` on that channel's post. Its `settings`, part `id`s, `delay`s and `image`s go back too.
- Channels in one request share its `type` and are saved one after the other. `201` answers `[{postId, integration}]`, one for each channel. Anything else, or fewer, isn't a success.
- The owner's text is escaped (`&`, `<`, `>`) and each line becomes a `<p>`. A post that comes back with anything else in it (bold, lists, mentions) is opened on the website instead, so nothing is lost.
- When an existing post is changed, its loaded `settings`, `group` and part ids go back as they were, except for the fields the owner changed. So do its tags, as `tags: [{"value": name, "label": name}]` from `posts[0].tags[].tag.name`, and `intervalInDays` as `inter` (both beside `date`): a save without them removes them. `settings.automationId` moves out of `settings` to `automationId` on the channel's post, empty when there is none.
- **An answer that never came is not a failure.** Keep the same `calendarSaveId`s and try again: the server saves each only once. `409` with `calendarAlreadySaved` and the ids in `savedIntegrationIds` means it had worked. `409` with `calendarStale` means someone changed the post since: load it again and say so. `400` or `403` with `calendarRefused` means nothing was saved: show the reason. The other answers that mean nothing was saved: `401`, `402` and `406`, and with a single channel also `400`, `403`, `404` and `422`. Only after one of those, or after a success, make new ids. After an unknown answer the first save may still have worked, and some refusals come before the server looks for it. So on a second try only `calendarAlreadySaved`, `calendarStale` and `calendarRefused` settle it, and `savedIntegrationIds` can name some of the channels: send the others again with the ids they had. Everything else is unknown: say "We couldn't confirm it saved" and offer Try again, with the same ids and the same content. If that keeps failing, the owner can look in the queue and choose "It isn't there, save it again", which makes new ids.
- "Post now" always asks first, and names the channels. The app itself refuses a time that has passed: for a post that is already scheduled the server would send it out at once (for a new one it says no).
- A post an AI assistant wrote can't be moved with `PUT /posts/:id/date` (`409`): it needs approving in the editor, with the whole text on screen.

## The rules for both apps

- No sign-up, prices or links to buy anything in the app. It says "Use the account you made on kanosena.com". Deleting the account opens the website's own page.
- Nothing goes out without the owner pressing Schedule, Approve or Post now on that post.
- Sandbox posts are always labelled "Test channel, not a real post".
- What the owner has written is kept on the phone until it is saved, whatever happens to the connection or the app.
- British English in one strings file per app, so other languages can follow.
