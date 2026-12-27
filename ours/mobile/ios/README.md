# The iPhone app

Swift 6 and SwiftUI, iOS 18 and later, no packages from elsewhere. What it does and how it looks: [`../README.md`](../README.md). How it talks to the server: [`ours/docs/phone-apps.md`](../../docs/phone-apps.md).

## Run it

1. `brew install xcodegen`, once.
2. `cd ours/mobile/ios && xcodegen`, then open `Kanosena.xcodeproj`. That file is made from `project.yml` and isn't committed.
3. A debug build talks to `http://localhost:3000`, a release build to the live server. To use another local server, write `Config/Local.xcconfig` (not committed); `Config/Debug.xcconfig` shows the names.

## Check it

- Unit tests: `xcodebuild test -scheme Kanosena -destination 'platform=iOS Simulator,name=<an iPhone>'`
- Every screen, and an owner's everyday jobs: fill a local server with `node ours/mobile/seed.mjs`, then the same command with `-scheme Walk`. `TEST_RUNNER_PICTURES=<folder>` in front of it saves a picture of each screen, in light, dark and at the largest text size. It writes, posts and deletes, but only on the test channel, so use it on a local server only. `testResults…` needs `OURS_POST_RESULTS=true` there. `testCode…` signs in the example plumber (`node ours/mobile/seed.mjs --plumber`) with two-step login on: `TEST_RUNNER_SECRET` is the secret for its authenticator app and `TEST_RUNNER_RECOVERY` a recovery code that wasn't used yet.
- A notification, without an Apple account: `xcrun simctl push booted com.kanosena.app <file>`, with `{"aps":{"alert":{"title":"…","body":"…"}},"type":"fail","organizationId":"…"}` in the file. `type` is `success`, `fail` or `info`.

## Words

Every word on screen is in `Kanosena/Resources/Localizable.xcstrings`. After changing words in the code, build, then run `./strings.sh <the build's DerivedData folder>`.
