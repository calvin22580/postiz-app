import Foundation
import Testing
@testable import Kanosena

struct WordsTests {
    @Test func textGoesThereAndBack() {
        let text = "Fish & chips <3 £5\n\nOpen \"late\" on Friday"
        #expect(PostText.html(text) == "<p>Fish &amp; chips &lt;3 £5</p><p></p><p>Open \"late\" on Friday</p>")
        #expect(PostText.editable(PostText.html(text)) == text)
        #expect(PostText.editable(PostText.html("&lt; already")) == "&lt; already")
        #expect(PostText.editable("") == "")
    }

    @Test(arguments: ["<p>One <strong>bold</strong></p>", "<ul><li>One</li></ul>", "<p>Hi <span data-mention-id=\"1\">@a</span></p>", "<p class=\"x\">One</p>", "<p>One"])
    func anythingElseIsLeftToTheWebsite(html: String) { #expect(PostText.editable(html) == nil) }

    @Test func readsAnything() {
        #expect(PostText.reading("<p>One <strong>bold</strong></p><ul><li>Two &amp; three</li></ul>") == "One bold\n• Two & three")
    }

    @Test func serverTimes() {
        let noon = Date(timeIntervalSince1970: 1_798_545_600)
        #expect(ServerDate.parse("2026-12-29T12:00:00.000Z") == noon)
        #expect(ServerDate.parse("2026-12-29T12:00:00Z") == noon)
        #expect(ServerDate.parse("2026-12-29T12:00:00") == noon)
        #expect(ServerDate.parse("2026-12-29") == noon.addingTimeInterval(-43_200))
        #expect(ServerDate.parse("soon") == nil)
        #expect(ServerDate.wire(noon) == "2026-12-29T12:00:00")
    }

    @Test func timesAsAPersonSaysThem() throws {
        let when = When(now: try #require(ServerDate.parse("2026-12-28T10:00:00Z")), zone: try #require(TimeZone(identifier: "Europe/London")))
        func at(_ text: String) -> Date { ServerDate.parse(text)! }
        #expect(when.near(at("2026-12-28T12:30:00Z")) == "today at 12:30")
        #expect(when.near(at("2026-12-29T09:00:00Z")) == "tomorrow at 09:00")
        #expect(when.near(at("2026-12-30T09:00:00Z")) == "Wed 30 Dec, 09:00")
        #expect(when.near(at("2027-01-05T10:00:00Z")) == "Tue 5 Jan, 10:00")
        #expect(when.exact(at("2028-01-05T10:00:00Z")) == "Wed 5 Jan 2028, 10:00")
        #expect(when.heading(at("2026-12-29T09:00:00Z")) == "Tomorrow, Tuesday 29 December")
        // summer time: 09:00 UTC is 10:00 in London
        #expect(when.exact(at("2027-04-01T09:00:00Z")) == "Thu 1 Apr, 10:00")
        #expect(when.week(of: when.now).map(when.dayNumber) == ["28", "29", "30", "31", "1", "2", "3"])
        #expect(when.monthGrid(of: when.now).count == 35)
        #expect(when.weekday(when.monthGrid(of: when.now)[0]) == "Mon")
    }
}

struct PluralTests {
    @Test func countsOneAsOne() {
        #expect(String(localized: "\(1) posts") == "1 post")
        #expect(String(localized: "\(3) posts") == "3 posts")
        #expect(String(localized: "\("Instagram") takes \(1) photos or videos at most.") == "Instagram takes 1 photo or video at most.")
        #expect(String(localized: "Repeats every \(1) days") == "Repeats every day")
    }
}
