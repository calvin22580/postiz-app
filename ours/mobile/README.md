# Kanosena on the phone

- `ios/`: the iPhone app. Swift 6 and SwiftUI, iOS 18 and later. The project file is made with XcodeGen from `project.yml` and isn't committed.
- `android/`: the Android app. Kotlin and Jetpack Compose, Android 9 (API 28) and later.
- `seed.mjs`: fills a private local copy of the server with a made-up farm shop, so every screen has something to show.
- `fixtures/`: real answers of that local server, for both apps' unit tests.

How they talk to the server: [`ours/docs/phone-apps.md`](../docs/phone-apps.md). Read that first.

Licence: like the rest of this repository, AGPL-3.0. Everything here is written by us from scratch, with none of Postiz's own code in it, so that Steady Lamp Ltd, who holds the copyright, can also hand it out through the App Store and Google Play under their terms. Keep it that way: no code from elsewhere in this repository or from other projects goes in here without a licence that allows it, and contributions from others need their agreement to both.

## What an owner comes here to do

A shop owner has two minutes between customers. They want to: see that this week is covered, post the photo they just took, say yes to posts that are waiting, and know at once if something didn't go out. Every screen serves one of those. Nothing here is a settings panel.

## Screens

Four tabs and one button: **Home**, **Calendar**, **Write** (the large button in the middle), **Queue**, **Results**. The business's picture at the top of Home opens Account. A page above the tabs (a post, Write, Approve, Account) hides them, so they never lie over its own buttons.

1. **Sign in.** Logo, "Welcome back", email, password (with the system's password filling and a show button), Sign in. Underneath: "Use the account you made on kanosena.com." and "Forgotten your password?", which opens the website. The server's own words show for a wrong password.
   - *With two-step login on* (`two-step-login.md`, on its own branch until that is merged), a code comes next. Six digits on the number pad go by themselves. "Use a recovery code" changes the keyboard and waits for the button. "I've lost my phone and my codes" opens the website. The server's ticket stays in memory: an app that was closed starts from the password again.
2. **Home.** In this order, each part only when it has something:
   - *Turn your photos into posts*, right under the greeting, only when the server has it switched on. Under it, how the last photos are getting on.
   - *Needs attention*: posts that didn't go out (reason in plain words, Fix), channels that need connecting again (opens the website).
   - *Waiting for your yes*: drafts from an AI assistant, with the first ones shown, and how many written posts wait on the website. Approve is never offered without the whole text and picture on screen.
   - *Next to go out*: the next three, "Goes out today at 12:30".
   - *This week*: seven days, each with its number of posts. An empty day has a quiet "Add". Tapping a day opens it in Calendar.
   - A new account with no channel sees one card: "Connect your first channel", which opens the website, and "I've connected one".
3. **Calendar.** Week strip above the day's list by default, with Month as the other choice. Month shows up to three channel marks a day. A post can be moved: long press, Move, pick a day and time. Today is always one tap away. Filter by channel.
4. **Queue.** Scheduled, Needs attention, Drafts, Sent, as a segmented control. Grouped by day ("Tomorrow, Tuesday 29 December"). Pull to refresh, loads more at the end.
5. **Post.** Exactly how it reads, with pictures and video. Channel, state in words, when. Edit, Move, Delete (asks first), Post now (asks first and names the channel). Sent: "View on Facebook". Failed: the reason, Try again, Edit. Posts to several channels show each one's state.
6. **Write.** Channels as pictures along the top (remembers the last ones used; with only one channel it is already picked). The text. Photos and videos from the library, the camera or the media library on Kanosena: reorder, remove, describe (alt text). A quiet count for the strictest channel, red only when over. What each channel needs (from the server's list), only if it needs something. When: "Next free time" (from the server), Pick a time, or Now. Then one button that says what will happen: "Schedule for Tue 29 Dec, 09:00". Also Save as draft. Different words for one channel: "Change it just for Instagram".
   - Where the business's owner says yes to someone's posts first (`owner-sign-off.md`, on its own branch until that is merged), the app says "Saved. It goes out once your business's owner says yes." and the post is with the drafts. The owner says yes on the website for now.
   - What was written survives a call, a crash and a train tunnel. Uploads show progress and can be tried again one at a time.
7. **Approve.** One waiting post at a time, whole text and picture, channel and time. Approve and Edit side by side, Not this one underneath. Approve says what happens next: "It goes out Tue 29 Dec at 09:00".
8. **Results.** All channels first, then each one, for 7, 30 or 90 days: the numbers together, what did well in words, then every post with its own numbers, the best first. Under one channel, its followers and other numbers over time. A number nobody gave us is "We don't know", never 0, and nothing is compared that can't be. On a server without each post's numbers (`OURS_POST_RESULTS` off) it shows what did well and each channel's numbers over time. Sandbox results are labelled as made up. "Nothing to show yet" says when there will be.
9. **Account.** Business switcher, channels and their state, notifications (went out, didn't go out, other news; asked for after the first scheduled post, never at launch), appearance (as the phone, light, dark), help, privacy, terms, "Source code", "Delete my account" (opens the website), Sign out.
10. **Photos into posts.** Choose photos (or share them from the gallery), add a word or none, press "Create and schedule", under the names of the channels it goes to. The server looks at the photos, writes the posts and schedules them from the next free day. The result shows each one with its day, says "Written by AI", and asks about the ones it isn't sure of, with their photos whole. "Undo all" takes everything back. When nothing could be scheduled without them, the heading says what is needed ("2 posts need a quick answer", or "a quick look" when one only needs a yes), and with two or more "Leave them all out" ends the whole pile, after asking. With "Ask me before every post" on, nothing is scheduled until each one has had its yes, and an answer to a question always comes back to be read first. Photos that were left out for a reason that needs no answer are under "Not used", and can be used anyway. A channel that was chosen and stopped working stays chosen: the app says that the posts won't go there, and each one can be tried there again. When the phone has no signal the owner can take the batch back and change it; the app then asks what became of the first try before it sends anything, so there are never two. A post it isn't sure of can only be scheduled once all its photos have been on the screen. From the share sheet the photos go at once; if the phone stops that half way, the phone decides when the app may finish it, and opening Kanosena does it straight away. On Android that also holds after the phone was turned off and on. If they can't go after all (nothing left on the plan, a day has passed), the phone says so when it may. How the server does it: `ours/docs/photo-posts.md` (on its own branch until that is merged).

Each screen has four states: loading (grey shapes in the layout, not a spinner on white), empty (one sentence and one thing to do), problem (what happened, Try again, and the last loaded content kept on screen), and content.

Times are always the business's own, wherever the phone is: the time zone the person chose on the website, else the server's, and only then the phone's. While the phone's clock says something else, a line says "Times are UK time". Only the greeting goes by the phone.

Offline: the last loaded calendar and queue can still be read, with "Offline. Last updated 14:05". Writing works. Saving waits for the owner to press again: nothing is ever sent later by surprise. The one exception is "Create and schedule", because a job site often has no signal: what was on the screen is written down with its own id when the owner presses it, and goes by itself within a day. The server makes one set of posts for one id, however often it hears it. After a day the app asks again instead.

## Look

Story Mode, the calm version: `ours/design-language/tokens.css`. Cloud `#F4F2FF` behind white cards, ink `#121212`, violet `#6B3BFF` for the one main action on a screen, butter `#FFE15A` behind the thing that matters most (the K, the waiting count), success `#17763F`, problem `#B3123A`. Dela Gothic One for the few large headings, Instrument Sans for everything else, both bundled. No Caveat, no gradients, no emoji as decoration, no confetti. Cards have 22 pt corners and a hairline, not heavy shadows. Dark: ink `#121212` behind `#1E1B2B` cards, text `#F4F2FF`, violet lightened to `#A78BFF` where it is text.

The platform's own habits win over ours: system navigation, sheets, date pickers, back gesture, haptics only when something is saved. Text follows the phone's size setting up to the largest. Everything has a name for VoiceOver and TalkBack, targets are at least 44 pt (48 dp), nothing is told by colour alone, and motion follows "Reduce motion".

Words: British English, short, like a person. "Your post didn't go out" rather than "Publishing failed". Times as "today at 12:30", "Tue 29 Dec, 09:00". Never "integration", "provider", "workspace" or "error 500".
