import CryptoKit
import XCTest

/// Walks through every screen as the example shop (ours/mobile/seed.mjs) on a
/// server on this Mac, and keeps a picture of each one. Set
/// TEST_RUNNER_PICTURES to a folder to save them there.
@MainActor
final class Walk: XCTestCase {
    private var app: XCUIApplication!
    private var email = "shop@example.test"
    /// Set while each screen also goes through Apple's accessibility audit.
    private var audits = false
    private var faults: [String] = []

    override func setUp() async throws { continueAfterFailure = false }

    func testLight() throws { try walk("light", ["-appearance", "light"]) }
    func testDark() throws { try walk("dark", ["-appearance", "dark"]) }
    func testLargestText() throws { try walk("large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    /// What Xcode's Accessibility Inspector looks for, on every screen.
    func testAudit() throws { try audit(["-appearance", "light"]) { try walk("audit", $0) } }
    func testAuditDark() throws { try audit(["-appearance", "dark"]) { try walk("audit-dark", $0) } }
    func testAuditLargestText() throws { try audit(Self.largest) { try walk("audit-large", $0) } }
    func testPhotosAudit() throws { try audit(["-appearance", "light"]) { try photos("audit", $0) } }
    func testPhotosAuditDark() throws {
        zone = "America/New_York"
        try audit(["-appearance", "dark"]) { try photos("audit-dark", $0) }
    }
    func testPhotosAuditLargestText() throws { try audit(Self.largest) { try photos("audit-large", $0) } }

    private static let largest = ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]

    /// The phone's. The business's stays what the server says.
    private var zone = "Europe/London"

    private func audit(_ arguments: [String], _ walk: ([String]) throws -> Void) throws {
        audits = true
        try walk(arguments)
        XCTAssert(faults.isEmpty, faults.joined(separator: "\n"))
    }

    // MARK: Every screen

    private func walk(_ look: String, _ arguments: [String]) throws {
        open(arguments)
        be("Brook Lane Farm Shop (example)", "shop@example.test")
        picture("home", look)
        app.buttons["Notifications"].tap()
        XCTAssert(app.staticTexts["Notifications"].waitForExistence(timeout: 5))
        picture("notifications", look)
        app.buttons["Done"].tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap()
        XCTAssert(app.staticTexts["Business"].waitForExistence(timeout: 5))
        picture("account", look)
        app.buttons["Done"].tap()

        tab("Calendar")
        app.buttons["Month"].tap()
        picture("calendar-month", look)
        app.buttons["Week"].tap()
        picture("calendar", look)
        tab("Results")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Facebook'")).firstMatch.tap()
        // testResults goes further down, on a server with each post's numbers
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Viewers' OR label MATCHES '[0-9,]+ views.*'")).firstMatch.waitForExistence(timeout: 8))
        picture("results", look)
        tab("Queue")
        app.buttons["Scheduled"].tap()
        picture("queue", look)
        let mud = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Mud on the boots'")).firstMatch
        XCTAssert(find(mud))
        mud.tap()
        XCTAssert(find(app.buttons["Edit"]))
        picture("post", look)
        app.navigationBars.buttons.firstMatch.tap()

        tab("Home")
        let approve = app.buttons["Read and approve"]
        if find(approve) {
            approve.tap()
            XCTAssert(app.buttons["Approve"].waitForExistence(timeout: 8))
            picture("approve", look)
            app.navigationBars.buttons.firstMatch.tap()
        }

        write("Leek and potato soup today, with bread from the oven.", to: ["Facebook", "Instagram"])
        app.buttons["Add photos or videos"].tap()
        app.buttons["Already on Kanosena"].tap()
        let first = app.sheets.firstMatch.exists ? app.sheets.buttons.firstMatch : app.scrollViews.buttons.element(boundBy: app.scrollViews.buttons.count - 1)
        XCTAssert(first.waitForExistence(timeout: 8))
        picture("library", look)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Added '")).firstMatch.tap()
        app.buttons["Add 1"].tap()
        picture("write", look)
        app.buttons["More"].tap()
        app.buttons["Throw away"].tap()
        app.buttons["Throw away"].firstMatch.tap()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 5))
    }

    /// Write on its own, at the largest text size.
    func testLargestTextWrite() throws {
        open(["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        write("Leek and potato soup today, with bread from the oven.", to: ["Facebook", "Instagram"])
        picture("write", "large")
        app.swipeUp()
        picture("write-below", "large")
    }

    // MARK: Photos into posts

    func testPhotos() throws { try photos("light", ["-appearance", "light"]) }
    func testPhotosDark() throws { try photos("dark", ["-appearance", "dark"]) }
    func testPhotosLargestText() throws { try photos("large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    /// Needs a server where ours/photo-posts is on.
    private func photos(_ look: String, _ arguments: [String]) throws {
        try choosePhotos(look, arguments)
        let button = app.buttons["Create and schedule"]
        XCTAssert(find(app.buttons["Change"]))
        app.buttons["Change"].tap()
        XCTAssert(app.navigationBars["Change"].waitForExistence(timeout: 5))
        picture("photos-change", look)
        app.navigationBars["Change"].buttons["Done"].tap()
        button.tap()
        // only on a slow connection is there time to see it
        if app.staticTexts["Sending your photos"].waitForExistence(timeout: 1) { picture("photos-sending", look) }
        XCTAssert(app.staticTexts["Writing your posts"].waitForExistence(timeout: 60))
        picture("photos-writing", look)
        app.buttons["Done"].tap()
        let card = app.buttons.matching(NSPredicate(format: "label CONTAINS '4 posts are scheduled'")).firstMatch
        XCTAssert(card.waitForExistence(timeout: 60))
        picture("photos-ready", look)
        XCTAssert(find(card))
        card.tap()
        XCTAssert(app.staticTexts["4 posts are scheduled"].waitForExistence(timeout: 10))
        picture("photos-result", look)
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label == 'Written by AI'")).firstMatch.exists)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Read '")).firstMatch.tap()
        picture("photos-full", look)
        XCTAssert(find(app.buttons["Add a few words"].firstMatch))
        picture("photos-needs", look)
        // the whole photo, and larger with a tap
        let whole = app.buttons["Photo 1 of 1"].firstMatch
        XCTAssert(find(whole))
        whole.tap()
        XCTAssert(app.images["Photo"].firstMatch.waitForExistence(timeout: 5) || app.otherElements["Photo"].firstMatch.exists)
        picture("photos-whole", look)
        app.buttons["Close"].firstMatch.tap()
        XCTAssert(find(app.buttons["Add a few words"].firstMatch))

        // the held one again, with a few words
        app.buttons["Add a few words"].firstMatch.tap()
        let write = app.buttons["Write my post"]
        XCTAssert(write.waitForExistence(timeout: 15))
        // nothing said yet: the button goes to the question
        write.tap()
        XCTAssert(app.buttons["Hide the keyboard"].waitForExistence(timeout: 5))
        app.typeText("New stopcock under the sink")
        picture("photos-words", look)
        if !write.exists { app.buttons["Hide the keyboard"].tap() }
        write.tap()
        // back in the first result: being written, and then it waits to be read
        let schedule = app.buttons["Schedule"].firstMatch
        XCTAssert(app.staticTexts["4 posts are scheduled"].waitForExistence(timeout: 30))
        for _ in 0..<30 where !find(schedule) { sleep(1) }
        picture("photos-answer", look)
        for _ in 0..<5 where !schedule.isEnabled { app.swipeDown(velocity: .slow) }
        XCTAssert(find(schedule) && schedule.isEnabled)
        schedule.tap()
        for _ in 0..<8 { app.swipeDown() }
        XCTAssert(app.staticTexts["5 posts are scheduled"].waitForExistence(timeout: 60))
        picture("photos-five", look)
        app.buttons["Done"].tap()

        // and all of it undone, from the list of the last ones
        for _ in 0..<4 { app.swipeDown() }
        XCTAssert(find(app.buttons["Your last photos"]))
        app.buttons["Your last photos"].tap()
        XCTAssert(app.navigationBars["Your last photos"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label MATCHES '[0-9]+ photos?,.*'")).count, 1, "one line for all of it")
        picture("photos-past", look)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH '5 photos'")).firstMatch.tap()
        XCTAssert(find(app.buttons["Undo all"]))
        app.buttons["Undo all"].tap()
        picture("photos-undo", look)
        app.buttons["Yes, undo all"].tap()
        XCTAssert(app.staticTexts["Undone"].waitForExistence(timeout: 15))
        picture("photos-undone", look)
        app.navigationBars.buttons.firstMatch.tap()
        app.buttons["Done"].tap()
    }

    /// Five photos on the sheet, as the plumber.
    private func choosePhotos(_ look: String, _ arguments: [String]) throws {
        open(arguments)
        be("Harbour Plumbing (example)", "plumber@example.test")
        XCTAssert(find(app.buttons["Choose photos"]))
        picture("photos-home", look)
        app.buttons["Choose photos"].tap()
        let library = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '"))
        // at the largest text the picker's own introduction comes first
        if !library.firstMatch.waitForExistence(timeout: 10) { app.swipeUp() }
        XCTAssert(library.firstMatch.waitForExistence(timeout: 10))
        // the example photos were added last to first
        for place in (0..<5).reversed() {
            let photo = library.element(boundBy: place)
            // clear of the picker's own bar
            if photo.frame.maxY > app.frame.maxY - 160 { app.swipeUp(velocity: .slow); sleep(1) }
            photo.tap()
            if !photo.isSelected { sleep(1); if !photo.isSelected { photo.tap() } }
        }
        picture("photos-pick", look)
        app.buttons["Add"].firstMatch.tap()
        let button = app.buttons["Create and schedule"]
        XCTAssert(button.waitForExistence(timeout: 30))
        XCTAssert(app.navigationBars["5 photos"].exists)
        picture("photos-sheet", look)
    }

    /// Every post read before it is scheduled, and one of them scheduled.
    func testPhotosAskAll() throws {
        try choosePhotos("askall", ["-appearance", "light"])
        XCTAssert(find(app.buttons["Change"]))
        app.buttons["Change"].tap()
        let yes = app.switches.matching(NSPredicate(format: "label BEGINSWITH 'Ask me before every post'")).firstMatch
        XCTAssert(find(yes))
        yes.switches.firstMatch.exists ? yes.switches.firstMatch.tap() : yes.tap()
        picture("photos-change", "askall")
        app.navigationBars["Change"].buttons["Done"].tap()
        XCTAssert(find(app.buttons["Create my posts"]))
        picture("photos-sheet-yes", "askall")
        app.buttons["Create my posts"].tap()
        XCTAssert(app.staticTexts["Nothing is scheduled yet"].waitForExistence(timeout: 90))
        picture("photos-result", "askall")
        let schedule = app.buttons["Schedule"].firstMatch
        XCTAssert(find(schedule))
        for _ in 0..<4 where !schedule.isEnabled { app.swipeUp(velocity: .slow) }
        XCTAssert(schedule.isEnabled)
        schedule.tap()
        for _ in 0..<8 { app.swipeDown() }
        XCTAssert(app.staticTexts["1 post is scheduled"].waitForExistence(timeout: 30))
        picture("photos-one", "askall")
    }

    func testPhotosCase() throws { try prepared("case", ["-appearance", "light"]) }
    func testPhotosCaseDark() throws { try prepared("case-dark", ["-appearance", "dark"]) }
    func testPhotosCaseLargestText() throws { try prepared("case-large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    /// The newest of the last photos from top to bottom, whatever the server
    /// has there (made-up long reasons, two Pages of one kind and so on).
    private func prepared(_ look: String, _ arguments: [String]) throws {
        open(arguments)
        be("Harbour Plumbing (example)", "plumber@example.test")
        XCTAssert(find(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Your last photos'")).firstMatch))
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Your last photos'")).firstMatch.tap()
        let line = app.buttons.matching(NSPredicate(format: "label MATCHES '[0-9]+ photos?,.*'")).firstMatch
        XCTAssert(line.waitForExistence(timeout: 10))
        line.tap()
        sleep(3)
        for page in 1...(look == "case-large" ? 16 : 6) { picture("photos-\(page)", look); app.swipeUp(velocity: .slow); sleep(1) }
    }

    /// The calendar won't let go of one of them (the server has to be told to
    /// refuse that before this is walked).
    func testPhotosKept() throws {
        try choosePhotos("light", ["-appearance", "light"])
        app.buttons["Create and schedule"].tap()
        XCTAssert(app.staticTexts["4 posts are scheduled"].waitForExistence(timeout: 90))
        XCTAssert(find(app.buttons["Undo all"]))
        app.buttons["Undo all"].tap()
        app.buttons["Yes, undo all"].tap()
        XCTAssert(app.staticTexts["Not all undone yet"].waitForExistence(timeout: 15))
        XCTAssert(app.buttons["Undo all"].isEnabled)
        picture("photos-kept", "light")
    }

    /// "Share" in the Photos app, with the same sheet.
    func testShare() throws { try share(stopping: false) }
    /// Sent, and then thought better of it.
    func testShareStop() throws { try share(stopping: true) }

    private func share(stopping: Bool) throws {
        open(["-appearance", "light"])
        be("Harbour Plumbing (example)", "plumber@example.test")
        XCTAssert(app.buttons["Choose photos"].waitForExistence(timeout: 15))
        let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
        photos.launch()
        let start = photos.buttons["Continue"]
        if start.waitForExistence(timeout: 5) { start.tap() }
        picture("share-photos", "light")
        photos.buttons["Select"].firstMatch.tap()
        let library = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '"))
        XCTAssert(library.firstMatch.waitForExistence(timeout: 10))
        for place in 0..<3 { library.element(boundBy: place).tap() }
        photos.buttons["Share"].firstMatch.tap()
        let kanosena = photos.cells["Kanosena"].firstMatch
        XCTAssert(kanosena.waitForExistence(timeout: 15))
        picture("share-menu", "light")
        kanosena.tap()
        let button = photos.buttons["Create and schedule"]
        XCTAssert(button.waitForExistence(timeout: 30))
        picture("share-sheet", "light")
        button.tap()
        XCTAssert(photos.staticTexts["Writing your posts"].waitForExistence(timeout: 30))
        picture("share-writing", "light")
        if stopping {
            let stop = photos.buttons["Stop, and schedule nothing"].firstMatch
            XCTAssert(stop.waitForExistence(timeout: 20))
            picture("share-stop", "light")
            stop.tap()
            // the sheet closes by itself, and nothing is scheduled
            XCTAssert(photos.staticTexts["Writing your posts"].waitForNonExistence(timeout: 20))
            picture("share-stopped", "light")
            app.activate()
            XCTAssert(find(app.staticTexts["Nothing is scheduled yet."]))
            picture("share-stopped-home", "light")
            return
        }
        photos.buttons["Done"].firstMatch.tap()
        app.activate()
        XCTAssert(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Writing your posts' OR label CONTAINS 'scheduled'")).firstMatch.waitForExistence(timeout: 20))
        picture("share-home", "light")
    }

    // MARK: The jobs an owner does

    func testJobs() throws {
        open([])
        // a draft, kept through closing the app
        write("Closed for a day of lambing", to: ["Test channel"])
        app.buttons["Close"].tap()
        app.terminate()
        open([], clear: false)
        XCTAssert(find(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Closed for a day of lambing'")).firstMatch))
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Closed for a day of lambing'")).firstMatch.tap()
        XCTAssert(app.buttons["More"].waitForExistence(timeout: 5))
        app.buttons["More"].tap()
        app.buttons["Save as draft"].tap()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 10))

        // changed, and posted now to the practice channel
        tab("Queue")
        app.buttons["Drafts"].tap()
        let draft = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Closed for a day of lambing'")).firstMatch
        XCTAssert(find(draft))
        draft.tap()
        XCTAssert(find(app.buttons["Edit"]))
        app.buttons["Edit"].tap()
        let text = app.textFields["Your post"].exists ? app.textFields["Your post"] : app.textViews["Your post"]
        XCTAssert(text.waitForExistence(timeout: 5))
        text.tap()
        text.typeText(" season")
        app.buttons["Hide the keyboard"].tap()
        XCTAssert(find(app.buttons["Now"]))
        app.buttons["Now"].tap()
        app.buttons["Post now"].tap()
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'straight away on'")).firstMatch.waitForExistence(timeout: 5))
        app.alerts.buttons["Post now"].tap()
        // back on the post itself, above the tabs
        XCTAssert(app.navigationBars["Post"].waitForExistence(timeout: 15))
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'today at'")).firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'refresh' OR label CONTAINS 'A draft for'")).firstMatch.exists)
        app.navigationBars["Post"].buttons.firstMatch.tap()
        app.buttons["Sent"].tap()
        let sent = app.buttons.matching(NSPredicate(format: "label CONTAINS 'lambing' AND label CONTAINS 'season'")).firstMatch
        for _ in 0..<10 where !sent.waitForExistence(timeout: 3) { app.swipeDown(velocity: .fast) }
        XCTAssert(sent.exists)
        picture("sent", "light")

        // gone from the list once deleted
        sent.tap()
        XCTAssert(find(app.buttons["Delete"]))
        app.buttons["Delete"].tap()
        app.alerts.buttons["Delete"].tap()
        XCTAssert(sent.waitForNonExistence(timeout: 10))

        // out and in again
        tab("Home")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap()
        XCTAssert(find(app.buttons["Sign out"]))
        app.buttons["Sign out"].tap()
        app.alerts.buttons["Sign out"].tap()
        XCTAssert(app.buttons["Sign in"].waitForExistence(timeout: 10))
        picture("sign-in", "light")
        signIn()
    }

    // MARK: How each post did

    func testResults() throws { try results("light", ["-appearance", "light"]) }
    func testResultsDark() throws { try results("dark", ["-appearance", "dark"]) }
    func testResultsLargestText() throws { try results("large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    /// On a server with OURS_POST_RESULTS=true.
    private func results(_ look: String, _ arguments: [String]) throws {
        open(arguments)
        tab("Results")
        XCTAssert(app.buttons["All channels"].waitForExistence(timeout: 8))
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Views. Each platform'")).firstMatch.waitForExistence(timeout: 8))
        picture("results-all", look)
        let sort = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sorted by'")).firstMatch
        XCTAssert(find(sort))
        picture("results-posts", look)
        sort.tap()
        XCTAssert(app.buttons["Most likes"].waitForExistence(timeout: 5))
        picture("results-sort", look)
        // the menu scrolls when its words are large
        for _ in 0..<4 where !(app.buttons["Newest first"].exists && app.buttons["Newest first"].isHittable) { app.buttons["Most likes"].firstMatch.swipeUp() }
        app.buttons["Newest first"].tap()
        XCTAssert(app.buttons["Sorted by: Newest first"].waitForExistence(timeout: 8))
        let post = app.buttons.matching(NSPredicate(format: "label CONTAINS 'likes'")).firstMatch
        XCTAssert(find(post))
        picture("results-newest", look)
        post.tap()
        XCTAssert(app.navigationBars.buttons.firstMatch.waitForExistence(timeout: 8))
        picture("results-post", look)
        app.navigationBars.buttons.firstMatch.tap()
        for _ in 0..<12 where !app.buttons["All channels"].isHittable { app.swipeDown() }
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Facebook'")).firstMatch.tap()
        XCTAssert(app.descendants(matching: .any).matching(NSPredicate(format: "label MATCHES '[0-9,]+ views.*'")).firstMatch.waitForExistence(timeout: 8))
        picture("results-channel", look)
        // below every post, so further than anything else
        for _ in 0..<40 where !app.staticTexts["The channel over time"].exists { app.swipeUp(velocity: .fast) }
        XCTAssert(find(app.staticTexts["The channel over time"]))
        app.swipeUp(velocity: .slow)
        picture("results-over-time", look)
    }

    // MARK: Two-step sign-in

    func testCode() throws { try code("light", ["-appearance", "light"]) }
    func testCodeDark() throws { try code("dark", ["-appearance", "dark"]) }
    func testCodeLargestText() throws { try code("large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    /// The example plumber with two-step login on: TEST_RUNNER_SECRET is the
    /// app's secret, TEST_RUNNER_RECOVERY a code that wasn't used yet.
    private func code(_ look: String, _ arguments: [String]) throws {
        let secret = try XCTUnwrap(ProcessInfo.processInfo.environment["SECRET"]), recovery = try XCTUnwrap(ProcessInfo.processInfo.environment["RECOVERY"])
        email = "plumber@example.test"
        app = XCUIApplication()
        app.launchArguments = arguments
        app.launchEnvironment["TZ"] = "Europe/London"
        app.launch()
        if app.tabBars.firstMatch.waitForExistence(timeout: 5) { signOut() }
        enter()
        let field = app.textFields["Code"]
        XCTAssert(field.waitForExistence(timeout: 10))
        picture("code", look)
        // six digits go by themselves, and a wrong code leaves an empty field
        field.typeText("000000")
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'code' AND label CONTAINS[c] 'right' OR label CONTAINS[c] 'wrong' OR label CONTAINS[c] 'didn’t work'")).firstMatch.waitForExistence(timeout: 10))
        picture("code-wrong", look)
        XCTAssertNotEqual(field.value as? String, "000000")
        app.swipeUp()
        app.buttons["Use a recovery code"].tap()
        let other = app.textFields["Recovery code"]
        XCTAssert(other.waitForExistence(timeout: 5))
        picture("code-recovery", look)
        other.typeText(recovery.lowercased().replacing("-", with: " "))
        XCTAssertFalse(app.tabBars.firstMatch.waitForExistence(timeout: 2))
        other.typeText("\n")
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 15))
        signOut()
        enter()
        XCTAssert(field.waitForExistence(timeout: 10))
        // closed in between: from the password again
        app.terminate()
        app.launch()
        XCTAssert(app.secureTextFields.firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(field.exists)
        enter()
        XCTAssert(field.waitForExistence(timeout: 10))
        // not one that is about to end
        let left = 30 - Date.now.timeIntervalSince1970.truncatingRemainder(dividingBy: 30)
        if left < 5 { Thread.sleep(forTimeInterval: left + 1) }
        field.typeText(Self.code(secret))
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 15))
        picture("code-in", look)
        // the others are for the shop
        signOut()
    }

    /// What an authenticator app shows now (RFC 6238).
    private static func code(_ secret: String) -> String {
        var bits = "", bytes = Data()
        for letter in secret { if let place = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".firstIndex(of: letter) { let value = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".distance(from: "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".startIndex, to: place); let text = String(value, radix: 2); bits += String(repeating: "0", count: 5 - text.count) + text } }
        while bits.count >= 8 { bytes.append(UInt8(bits.prefix(8), radix: 2)!); bits.removeFirst(8) }
        let time = withUnsafeBytes(of: UInt64(Date.now.timeIntervalSince1970 / 30).bigEndian) { Data($0) }
        let mark = Array(HMAC<Insecure.SHA1>.authenticationCode(for: time, using: SymmetricKey(data: bytes)))
        let start = Int(mark[19] & 15)
        let number = mark[start..<start + 4].reduce(UInt32(0)) { $0 << 8 | UInt32($1) } & 0x7fff_ffff
        return String(format: "%06d", number % 1_000_000)
    }

    // MARK: A notification

    /// Tapped while signed out and with the app closed: sign in, then straight to
    /// those photos, and only once. Somebody has to send it (`xcrun simctl push`)
    /// once the picture "tap-signed-out" is there.
    func testNotification() throws {
        open(["-appearance", "light"])
        be("Harbour Plumbing (example)", "plumber@example.test")
        signOut()
        picture("tap-signed-out", "light")
        app.terminate()
        let banner = XCUIApplication(bundleIdentifier: "com.apple.springboard").descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'from your photos'")).firstMatch
        XCTAssert(banner.waitForExistence(timeout: 40))
        banner.tap()
        XCTAssert(app.wait(for: .runningForeground, timeout: 10))
        enter()
        notNow()
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'scheduled'")).firstMatch.waitForExistence(timeout: 20))
        picture("tap-photos", "light")
        app.buttons["Done"].firstMatch.tap()
        app.terminate()
        open(["-appearance", "light"])
        picture("tap-after", "light")
    }

    // MARK: The line is cut

    /// While this file exists the go-between loses every answer to a save.
    private func cutLine(_ cut: Bool) throws {
        let file = try URL(filePath: XCTUnwrap(ProcessInfo.processInfo.environment["PICTURES"])).deletingLastPathComponent().appending(path: "drop")
        if cut { try Data().write(to: file) } else { try? FileManager.default.removeItem(at: file) }
    }

    func testCutPost() throws {
        try cutLine(false)
        open(["-appearance", "light"])
        write("Lights went out mid-save", to: ["Test channel"])
        try cutLine(true)
        defer { try? cutLine(false) }
        let schedule = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Schedule for'")).firstMatch
        XCTAssert(find(schedule))
        schedule.tap()
        let unsure = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'couldn’t confirm'")).firstMatch
        XCTAssert(unsure.waitForExistence(timeout: 60))
        picture("cut-post", "light")
        app.terminate()
        open(["-appearance", "light"], clear: false)
        let kept = app.buttons.matching(NSPredicate(format: "label CONTAINS 'couldn’t confirm this saved'")).firstMatch
        XCTAssert(find(kept))
        picture("cut-home", "light")
        kept.tap()
        try cutLine(false)
        XCTAssert(find(app.buttons["Try again"].firstMatch))
        app.buttons["Try again"].firstMatch.tap()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 20))
        XCTAssert(kept.waitForNonExistence(timeout: 10))
    }

    func testCutPhotos() throws {
        try cutLine(false)
        open(["-appearance", "light"])
        XCTAssert(find(app.buttons["Choose photos"]))
        app.buttons["Choose photos"].tap()
        let library = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '"))
        XCTAssert(library.firstMatch.waitForExistence(timeout: 15))
        for place in 0..<2 { library.element(boundBy: place).tap() }
        app.buttons["Add"].firstMatch.tap()
        let button = app.buttons["Create and schedule"]
        XCTAssert(button.waitForExistence(timeout: 30))
        // asked only while the business has no profile
        let about = app.textFields["What does your business do?"].firstMatch
        if about.exists { about.tap(); about.typeText("We run a farm shop") }
        try cutLine(true)
        defer { try? cutLine(false) }
        button.tap()
        XCTAssert(app.staticTexts["Sending your photos"].waitForExistence(timeout: 10))
        picture("cut-photos", "light")
        app.terminate()
        open(["-appearance", "light"], clear: false)
        XCTAssert(app.buttons["Choose photos"].waitForExistence(timeout: 15))
        picture("cut-photos-home", "light")
        try cutLine(false)
        // by itself, without a tap
        XCTAssert(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Writing your posts' OR label CONTAINS 'scheduled'")).firstMatch.waitForExistence(timeout: 90))
    }

    // MARK: Many posts

    /// New Year’s Eve with ten posts, one of them at 23:30, and the change of year, on a phone in another country.
    /// The posts themselves come from a database of your own.
    func testBusyWeek() throws {
        zone = "America/New_York"
        open(["-appearance", "light"])
        XCTAssert(app.staticTexts["Times are UK time"].waitForExistence(timeout: 15))
        picture("abroad-home", "light")
        tab("Queue")
        picture("abroad-queue", "light")
        tab("Calendar")
        let eve = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Thursday 31 December'")).firstMatch
        XCTAssert(eve.waitForExistence(timeout: 8))
        eve.tap()
        picture("busy-eve", "light")
        XCTAssert(find(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS '23:30'")).firstMatch))
        picture("busy-eve-below", "light")
        for _ in 0..<6 { app.swipeDown() }
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Friday 1 January'")).firstMatch.tap()
        picture("busy-new-year", "light")
        app.buttons["Month"].tap()
        picture("busy-month", "light")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Next'")).firstMatch.tap()
        picture("busy-next-month", "light")
        let post = app.buttons.matching(NSPredicate(format: "label CONTAINS 'post number'")).firstMatch
        XCTAssert(find(post))
        post.press(forDuration: 1)
        app.buttons["Move"].tap()
        XCTAssert(app.datePickers.firstMatch.waitForExistence(timeout: 5))
        picture("abroad-move", "light")
    }

    /// The time of a new post is the business's too, wherever the phone is.
    func testWriteAbroad() throws {
        zone = "America/New_York"
        open(["-appearance", "light"])
        write("The kettle is on.", to: [])
        let pick = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Pick a time'")).firstMatch
        XCTAssert(find(pick))
        pick.tap()
        XCTAssert(find(app.staticTexts["Times are UK time"].firstMatch))
        picture("abroad-write", "light")
        // the next one starts empty, and this one waits on Home
        app.buttons["Close"].tap()
        tab("Write")
        XCTAssert(app.buttons["Close"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "value CONTAINS 'The kettle is on.'")).firstMatch.exists)
        picture("write-anew", "light")
        app.buttons["Close"].tap()
        tab("Home")
        let kept = app.buttons.matching(NSPredicate(format: "label CONTAINS 'The kettle is on.'")).firstMatch
        XCTAssert(find(kept))
        picture("write-kept", "light")
        kept.tap()
        // nothing of this stays behind
        app.buttons["More"].tap()
        app.buttons["Throw away"].tap()
        app.buttons["Throw away"].firstMatch.tap()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 5))
    }

    private func flag(_ name: String, _ on: Bool) {
        let path = ProcessInfo.processInfo.environment["PICTURES"]! + "/../" + name
        if on { FileManager.default.createFile(atPath: path, contents: nil) } else { try? FileManager.default.removeItem(atPath: path) }
    }

    private func like(_ words: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }

    func testTmpHour() throws {
        continueAfterFailure = true
        flag("hold", false)
        open(["-appearance", "light"])
        be("Harbour Plumbing (example)", "plumber@example.test")
        flag("hold", true)
        defer { flag("hold", false) }
        var story: [String] = []
        let start = Date.now
        func say(_ what: String, _ ok: Bool = true) {
            story.append(String(format: "%5.0f %@ ", Date.now.timeIntervalSince(start), ok ? "ok  " : "FAIL") + what)
            try? story.joined(separator: "\n").write(toFile: ProcessInfo.processInfo.environment["PICTURES"]! + "/hour.txt", atomically: true, encoding: .utf8)
            if !ok { picture("hour-fail-\(story.count)", "light") }
        }
        func photos(_ from: Int, _ count: Int) {
            tab("Home")
            say("find Choose photos", find(app.buttons["Choose photos"]))
            app.buttons["Choose photos"].tap()
            let library = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, '"))
            guard library.firstMatch.waitForExistence(timeout: 15) else { return say("photo picker", false) }
            for place in from..<(from + count) {
                let photo = library.element(boundBy: place)
                if photo.frame.maxY > app.frame.maxY - 160 { app.swipeUp(velocity: .slow); sleep(1) }
                photo.tap()
            }
            app.buttons["Add"].firstMatch.tap()
            let button = app.buttons["Create and schedule"]
            say("sheet with \(count) photos", button.waitForExistence(timeout: 60))
            button.tap()
            say("writing", app.staticTexts["Writing your posts"].waitForExistence(timeout: 120))
            picture("hour-photos-\(from)", "light")
            app.buttons["Done"].firstMatch.tap()
        }
        func post(_ words: String) {
            write(words, to: ["Test channel"])
            let main = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Schedule for'")).firstMatch
            say("a time for \(words)", main.waitForExistence(timeout: 30))
            main.tap()
            let gone = app.buttons["Close"].waitForNonExistence(timeout: 40)
            say("saved \(words)", gone)
            if !gone, app.buttons["Close"].isEnabled { app.buttons["Close"].tap() }
        }
        func scheduled(_ words: String) -> XCUIElement {
            tab("Queue")
            if app.buttons["Scheduled"].waitForExistence(timeout: 5) { app.buttons["Scheduled"].tap() }
            let row = like(words)
            say("in Queue: \(words)", row.waitForExistence(timeout: 2) || find(row))
            return row
        }
        func switchTo(_ name: String) {
            tab("Home")
            app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap()
            say("find \(name)", find(app.buttons[name]))
            app.buttons[name].tap()
            say("now \(name)", app.staticTexts[name].waitForExistence(timeout: 30))
        }

        photos(0, 3)
        post("Hour one, a new tap in Mill Road")
        post("Hour two, the boiler is warm again")
        photos(3, 1)
        // edited
        scheduled("Hour one").tap()
        say("edit there", app.buttons["Edit"].waitForExistence(timeout: 30))
        app.buttons["Edit"].tap()
        let field = app.textFields["Your post"].exists ? app.textFields["Your post"] : app.textViews["Your post"]
        say("words to edit", field.waitForExistence(timeout: 30))
        sleep(1)
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.95)).tap()
        field.typeText(" today")
        app.buttons["Hide the keyboard"].tap()
        let save = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Schedule' OR label BEGINSWITH 'Save'")).firstMatch
        save.tap()
        say("edit saved", app.buttons["Close"].waitForNonExistence(timeout: 40))
        say("post there", app.buttons["Move"].waitForExistence(timeout: 30))
        picture("hour-edited", "light")
        // moved, from the post itself
        app.buttons["Move"].firstMatch.tap()
        if app.buttons["Next Month"].firstMatch.waitForExistence(timeout: 5) { app.buttons["Next Month"].firstMatch.tap(); sleep(2) }
        app.datePickers.firstMatch.buttons["Friday 8 January"].firstMatch.tap()
        like("Move to Fri 8 Jan").tap()
        say("moved", app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Moved to'")).firstMatch.waitForExistence(timeout: 30))
        picture("hour-moved", "light")
        app.navigationBars.buttons.firstMatch.tap()
        // somebody rings: another app in between while a post is saved
        write("Hour three, saved while the phone rang", to: ["Test channel"])
        like("Schedule for").tap()
        XCUIDevice.shared.press(.home)
        sleep(12)
        app.activate()
        say("back, and saved", app.buttons["Close"].waitForNonExistence(timeout: 60))
        picture("hour-back", "light")
        // deleted
        scheduled("Hour two").tap()
        say("delete there", app.buttons["Delete"].waitForExistence(timeout: 30))
        app.buttons["Delete"].firstMatch.tap()
        app.alerts.buttons["Delete"].tap()
        say("back in the queue", app.navigationBars["Queue"].waitForExistence(timeout: 30))
        say("gone at once", like("Hour two").waitForNonExistence(timeout: 1))
        // the other business: approve one, a failed one again
        switchTo("Brook Lane Farm Shop (example)")
        picture("hour-farm", "light")
        say("find approve", find(app.buttons["Read and approve"]))
        app.buttons["Read and approve"].tap()
        say("approve there", app.buttons["Approve"].waitForExistence(timeout: 30))
        for _ in 0..<40 where !app.buttons["Approve"].isEnabled { usleep(500_000) }
        say("approve ready", app.buttons["Approve"].isEnabled)
        app.buttons["Approve"].tap()
        say("approved", app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Scheduled for'")).firstMatch.waitForExistence(timeout: 40))
        app.navigationBars.buttons.firstMatch.tap()
        tab("Queue")
        let failed = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Needs attention'")).firstMatch
        say("needs attention", failed.waitForExistence(timeout: 20))
        failed.tap()
        let bad = like("Made-up post number 3 ")
        say("the failed one", find(bad))
        bad.tap()
        picture("hour-failed", "light")
        let again = app.buttons["Choose a new time"]
        say("choose a new time", again.waitForExistence(timeout: 30) && find(again))
        app.swipeUp(velocity: .slow)
        picture("hour-failed-post", "light")
        if again.exists {
            again.tap()
            let day = app.datePickers.firstMatch.buttons["Wednesday 30 December"].firstMatch
            say("time for the failed one", day.waitForExistence(timeout: 30))
            day.tap()
            picture("hour-failed-time", "light")
            like("Move to Wed 30 Dec").tap()
            say("failed one saved", app.buttons["Cancel"].waitForNonExistence(timeout: 40))
            picture("hour-failed-moved", "light")
            app.navigationBars.buttons.firstMatch.tap()
        }
        for name in ["Results", "Calendar", "Queue", "Results"] { tab(name); usleep(700_000) }
        sleep(9)
        picture("hour-results", "light")
        switchTo("Harbour Plumbing (example)")
        // a notification halfway a new post
        write("Hour four, half written", to: ["Test channel"])
        flag("ring", true)
        let banner = XCUIApplication(bundleIdentifier: "com.apple.springboard").descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'from your photos'")).firstMatch
        say("banner", banner.waitForExistence(timeout: 30))
        banner.tap()
        sleep(12)
        picture("hour-tapped", "light")
        if app.buttons["Done"].exists { app.buttons["Done"].firstMatch.tap() }
        sleep(1)
        picture("hour-tapped-after", "light")
        let text = app.descendants(matching: .any).matching(NSPredicate(format: "value CONTAINS 'half written' OR label CONTAINS 'half written'")).firstMatch
        if !text.exists { tab("Home") }
        say("half written still there", find(text))
        picture("hour-half", "light")
        if app.buttons["Close"].exists { like("Schedule for").tap() } else { text.tap(); say("time again", like("Schedule for").waitForExistence(timeout: 30)); like("Schedule for").tap() }
        say("half written saved", app.buttons["Close"].waitForNonExistence(timeout: 40))
        photos(1, 2)
        for n in 5...8 { post("Hour \(n), another job done") }
        tab("Home"); sleep(14)
        picture("hour-home", "light")
        app.swipeUp(); picture("hour-home2", "light")
        _ = scheduled("Hour 8")
        picture("hour-queue", "light")
        say("end")
    }

    func testTmpNew() throws {
        continueAfterFailure = true
        let look = ProcessInfo.processInfo.environment["LOOK"] ?? "light"
        open(["-appearance", look])
        be("Willow Dog Grooming (example)", "new@example.test")
        sleep(3)
        picture("new-home", look)
        app.swipeUp(); picture("new-home2", look); app.swipeDown()
        if app.buttons["Choose photos"].exists {
            app.buttons["Choose photos"].tap(); sleep(3)
            picture("new-photos", look)
            if app.buttons["Cancel"].exists { app.buttons["Cancel"].firstMatch.tap() } else if app.buttons["Close"].exists { app.buttons["Close"].firstMatch.tap() }
        }
        for name in ["Calendar", "Queue", "Results"] { tab(name); sleep(2); picture("new-\(name)", look) }
        tab("Queue")
        for name in ["Scheduled", "Drafts", "Published", "Needs attention"] where app.buttons[name].exists { app.buttons[name].tap(); sleep(1); picture("new-queue-\(name)", look) }
        tab("Write"); sleep(2)
        picture("new-write", look)
        if app.buttons["Close"].exists { app.buttons["Close"].firstMatch.tap() }
        tab("Home")
        app.buttons["Notifications"].firstMatch.tap(); sleep(2)
        picture("new-notices", look)
        app.navigationBars.buttons.firstMatch.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap(); sleep(2)
        picture("new-account", look)
        app.swipeUp(); picture("new-account2", look)
    }

    /// A long queue, down to its last post.
    func testLongQueue() throws {
        open(["-appearance", "light"])
        tab("Queue")
        app.buttons["Scheduled"].tap()
        let last = app.buttons.matching(NSPredicate(format: "label CONTAINS 'post number 200 '")).firstMatch
        measure(metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric, XCTMemoryMetric(application: app)], options: { let once = XCTMeasureOptions(); once.iterationCount = 1; return once }()) {
            for _ in 0..<120 where !last.exists { app.swipeUp(velocity: .fast) }
        }
        XCTAssert(last.exists)
        picture("long-queue", "light")
    }

    // MARK: No signal

    /// Each tab once with the server there. Then again without it, after the app was closed: stop the server once the picture "offline-now" is there.
    func testNoSignal() throws {
        open(["-appearance", "light"])
        for name in ["Calendar", "Queue", "Results", "Home"] { tab(name); sleep(3) }
        picture("offline-now", "light")
        app.terminate()
        sleep(10)
        app.launch()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 10))
        for name in ["Home", "Calendar", "Queue", "Results"] {
            tab(name)
            XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'offline'")).firstMatch.waitForExistence(timeout: 15), name)
            picture("offline-\(name.lowercased())", "light")
        }
    }

    // MARK: Helpers

    private func open(_ arguments: [String], clear: Bool = true) {
        app = XCUIApplication()
        app.launchArguments = arguments
        app.launchEnvironment["TZ"] = zone
        app.launch()
        let inside = app.tabBars.firstMatch
        if !inside.waitForExistence(timeout: 8) { signIn() }
        XCTAssert(inside.waitForExistence(timeout: 10))
        tab("Home")
        _ = app.staticTexts["This week"].waitForExistence(timeout: 8)
    }

    /// Signed in as this example business, whoever was before.
    private func be(_ name: String, _ address: String) {
        email = address
        if app.staticTexts[name].waitForExistence(timeout: 5) { return }
        signOut()
        signIn()
        XCTAssert(app.staticTexts[name].waitForExistence(timeout: 15))
        // it may take its time to ask
        notNow()
    }

    private func signOut() {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap()
        XCTAssert(find(app.buttons["Sign out"]))
        app.buttons["Sign out"].tap()
        app.alerts.buttons["Sign out"].tap()
        XCTAssert(app.secureTextFields.firstMatch.waitForExistence(timeout: 10))
    }

    private func signIn() {
        enter()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 15))
        notNow()
    }

    private func enter() {
        let email = app.textFields.firstMatch
        XCTAssert(email.waitForExistence(timeout: 10))
        email.tap()
        email.typeText(self.email)
        app.secureTextFields.firstMatch.tap()
        app.secureTextFields.firstMatch.typeText("Farm-shop-2026!")
        app.buttons["Sign in"].tap()
    }

    private func notNow() {
        // the phone's own question about keeping the password
        for asked in [app.buttons["Not Now"], XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]] where asked.waitForExistence(timeout: 3) {
            asked.tap()
            break
        }
    }

    private func tab(_ name: String) { app.tabBars.buttons[name].tap() }

    private func write(_ words: String, to channels: [String]) {
        tab("Write")
        XCTAssert(app.buttons["Close"].waitForExistence(timeout: 5))
        for button in app.scrollViews.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH ', Brook Lane Farm Shop' OR label BEGINSWITH 'Test channel, '")).allElementsBoundByIndex {
            let wanted = channels.contains { button.label.hasPrefix($0) }
            if wanted != button.isSelected {
                if button.frame.maxX > app.frame.maxX { app.buttons.matching(NSPredicate(format: "label ENDSWITH ', Brook Lane Farm Shop'")).firstMatch.swipeLeft() }
                button.tap()
            }
        }
        let text = app.textFields["Your post"].exists ? app.textFields["Your post"] : app.textViews["Your post"]
        text.tap()
        text.typeText(words)
        app.buttons["Hide the keyboard"].tap()
    }

    /// Scrolls down until it can be pressed.
    private func find(_ element: XCUIElement) -> Bool {
        guard element.waitForExistence(timeout: 8) || scroll(element) else { return false }
        if !element.isHittable { _ = scroll(element) }
        // clear of the bar at the bottom
        for _ in 0..<4 where element.frame.midY > app.frame.height * 0.84 { app.swipeUp(velocity: .slow) }
        return element.exists
    }

    private func scroll(_ element: XCUIElement) -> Bool {
        for _ in 0..<12 {
            app.swipeUp(velocity: .slow)
            if element.exists, element.isHittable { return true }
        }
        return element.exists
    }

    /// All of Apple's checks but the one for text that grows: the pictures at the largest text show that it does.
    private func audit(_ types: XCUIAccessibilityAuditType, _ name: String, _ look: String) throws {
        // our own buttons lie above the keyboard, and at the bottom of a post
        let edit = app.buttons["Edit"].firstMatch
        let bar = app.keyboards.firstMatch.exists ? app.keyboards.firstMatch.frame.minY - 120 : edit.exists ? edit.frame.minY - 20 : app.tabBars.firstMatch.exists ? app.tabBars.firstMatch.frame.minY : app.frame.maxY
        try app.performAccessibilityAudit(for: types) { issue in
            guard !self.isKnown(issue, bar: bar, look) else { return true }
            let what = issue.element.map { "\($0.elementType.rawValue) “\($0.label.prefix(60))” \($0.frame.integral)" } ?? issue.detailedDescription
            self.faults.append("\(name): \(issue.compactDescription) \(what)")
            return true
        }
    }

    /// Looked at by hand, and right as they are.
    private func isKnown(_ issue: XCUIAccessibilityAuditIssue, bar: CGFloat, _ look: String) -> Bool {
        let label = issue.element?.label ?? ""
        return switch issue.auditType {
        // the weekdays above the calendar and the letters in a picture's place: the day and the button say it in full
        case .elementDetection: issue.element == nil
        // a post's own words are cut after three lines, and read in full a tap away. The rest is asked at the largest text
        case .textClipped: label.count > 45 || !look.hasSuffix("large")
        // Apple's own glass buttons, and what lies under a bar or is scrolled out above one
        case .contrast: issue.element.map { $0.frame.maxY > bar || $0.frame.minY < app.navigationBars.firstMatch.frame.minY } ?? true
            || app.navigationBars.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch.exists
            // today's number is white on violet (5.7 to 1): in the dark it takes the circle for the text
            || look.hasSuffix("dark") && label == "\(Calendar.current.component(.day, from: .now))"
        default: false
        }
    }

    private func picture(_ name: String, _ look: String) {
        Thread.sleep(forTimeInterval: 1.2)
        if audits {
            // the contrast first: the other checks change the size of the text
            for types in [XCUIAccessibilityAuditType.contrast, [.hitRegion, .sufficientElementDescription, .elementDetection, .textClipped, .trait]] {
                do { try audit(types, name, look) } catch {
                    // now and then it runs out of time
                    do { try audit(types, name, look) } catch { faults.append("\(name): not audited, \(error.localizedDescription)") }
                }
            }
            // kept as it goes, for a walk that stops half way
            if let folder = ProcessInfo.processInfo.environment["PICTURES"] {
                try? faults.joined(separator: "\n").write(to: URL(filePath: folder).appending(path: "faults-\(look).txt"), atomically: true, encoding: .utf8)
            }
        }
        let shot = app.screenshot()
        let kept = XCTAttachment(screenshot: shot)
        kept.name = "\(name)-\(look)"
        kept.lifetime = .keepAlways
        add(kept)
        if let folder = ProcessInfo.processInfo.environment["PICTURES"] {
            try? shot.image.jpegData(compressionQuality: 0.75)?.write(to: URL(filePath: folder).appending(path: "\(name)-\(look).jpg"))
        }
    }
}
