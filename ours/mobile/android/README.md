# The Android app

Kotlin and Jetpack Compose, Android 9 (API 28) and later. What it does and how it looks: [`../README.md`](../README.md). How it talks to the server: [`ours/docs/phone-apps.md`](../../docs/phone-apps.md).

- `core/`: everything that needs no phone (the server's answers, saving a post once, photos, results, every word on screen). Plain Kotlin, tested on the computer.
- `app/`: the screens, what is kept on the phone, notifications.

## Run it

1. Android Studio, or a Java 17 or later and an Android SDK with platform 37. Put the SDK's place in `local.properties` (not committed).
2. `cd ours/mobile/android && ./gradlew :app:installDebug`

A debug build talks to `http://localhost:3000`, a release build to the live server. `-Pkanosena.api=…` and `-Pkanosena.site=…` name another local server. The phone reaches this computer's `localhost` after `adb reverse tcp:3000 tcp:3000` (and the same for the website's port).

Notifications come from a Firebase project: `-Pkanosena.push.project`, `.app`, `.key` and `.sender` name it (none of them is a secret). Without them the app works and offers no notifications.

## Check it

- Unit tests: `./gradlew :core:test`
- The whole way of a post against a local server filled with `node ours/mobile/seed.mjs`: `KANOSENA_TRY=http://localhost:3000 ./gradlew :core:test`. It writes and deletes, but only on the test channel.
- What Android itself has to say: `./gradlew :app:lintDebug`

## Words

Every word on screen is in `core/src/main/kotlin/com/kanosena/app/core/Words.kt`.
