import XCTest

/// Walks through every screen as the example shop (ours/mobile/seed.mjs) on a
/// server on this Mac, and keeps a picture of each one. Set
/// TEST_RUNNER_PICTURES to a folder to save them there.
@MainActor
final class Walk: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws { continueAfterFailure = false }

    func testLight() throws { try walk("light", ["-appearance", "light"]) }
    func testDark() throws { try walk("dark", ["-appearance", "dark"]) }
    func testLargestText() throws { try walk("large", ["-appearance", "light", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]) }

    // MARK: Every screen

    private func walk(_ look: String, _ arguments: [String]) throws {
        open(arguments)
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
        picture("calendar", look)
        tab("Results")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Facebook'")).firstMatch.tap()
        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Viewers'")).firstMatch.waitForExistence(timeout: 8))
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
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'farm-shop' OR label CONTAINS '.jpg' OR label == 'Photo or video'")).firstMatch.tap()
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
        app.buttons.matching(identifier: "Post now").allElementsBoundByIndex.last!.tap()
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
        app.buttons.matching(identifier: "Delete").allElementsBoundByIndex.last!.tap()
        XCTAssert(sent.waitForNonExistence(timeout: 10))

        // out and in again
        tab("Home")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Account'")).firstMatch.tap()
        XCTAssert(find(app.buttons["Sign out"]))
        app.buttons["Sign out"].tap()
        app.buttons.matching(identifier: "Sign out").allElementsBoundByIndex.last!.tap()
        XCTAssert(app.buttons["Sign in"].waitForExistence(timeout: 10))
        picture("sign-in", "light")
        signIn()
    }

    // MARK: Helpers

    private func open(_ arguments: [String], clear: Bool = true) {
        app = XCUIApplication()
        app.launchArguments = arguments
        app.launchEnvironment["TZ"] = "Europe/London"
        app.launch()
        let inside = app.tabBars.firstMatch
        if !inside.waitForExistence(timeout: 8) { signIn() }
        XCTAssert(inside.waitForExistence(timeout: 10))
        tab("Home")
        _ = app.staticTexts["This week"].waitForExistence(timeout: 8)
    }

    private func signIn() {
        let email = app.textFields.firstMatch
        XCTAssert(email.waitForExistence(timeout: 10))
        email.tap()
        email.typeText("shop@example.test")
        app.secureTextFields.firstMatch.tap()
        app.secureTextFields.firstMatch.typeText("Farm-shop-2026!")
        app.buttons["Sign in"].tap()
        XCTAssert(app.tabBars.firstMatch.waitForExistence(timeout: 15))
    }

    private func tab(_ name: String) { app.tabBars.buttons[name].tap() }

    private func write(_ words: String, to channels: [String]) {
        tab("Write")
        XCTAssert(app.buttons["Close"].waitForExistence(timeout: 5))
        for button in app.scrollViews.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH ', Brook Lane Farm Shop' OR label BEGINSWITH 'Test channel, '")).allElementsBoundByIndex {
            let wanted = channels.contains { button.label.hasPrefix($0) }
            if wanted != button.isSelected {
                if button.frame.maxX > app.frame.maxX { app.buttons.matching(NSPredicate(format: "label ENDSWITH ', Brook Lane Farm Shop'")).element(boundBy: 2).swipeLeft() }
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
        return element.exists
    }

    private func scroll(_ element: XCUIElement) -> Bool {
        for _ in 0..<12 {
            app.swipeUp(velocity: .slow)
            if element.exists, element.isHittable { return true }
        }
        return element.exists
    }

    private func picture(_ name: String, _ look: String) {
        Thread.sleep(forTimeInterval: 1.2)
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
