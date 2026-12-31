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
        #expect(when.near(at("2026-12-30T09:00:00Z")) == "Wed 30 Dec at 09:00")
        #expect(when.near(at("2027-01-05T10:00:00Z")) == "Tue 5 Jan at 10:00")
        #expect(when.near(at("2028-01-05T10:00:00Z")) == "Wed 5 Jan 2028 at 10:00")
        #expect(when.exact(at("2028-01-05T10:00:00Z")) == "Wed 5 Jan 2028, 10:00")
        #expect(when.heading(at("2026-12-29T09:00:00Z")) == "Tomorrow, Tuesday 29 December")
        // summer time: 09:00 UTC is 10:00 in London
        #expect(when.exact(at("2027-04-01T09:00:00Z")) == "Thu 1 Apr, 10:00")
        #expect(when.week(of: when.now).map(when.dayNumber) == ["28", "29", "30", "31", "1", "2", "3"])
        #expect(when.monthGrid(of: when.now).count == 35)
        #expect(when.weekday(when.monthGrid(of: when.now)[0]) == "Mon")
    }
}

/// The phone is in New York, the business in London.
struct AbroadTests {
    private let london = TimeZone(identifier: "Europe/London")!, newYork = TimeZone(identifier: "America/New_York")!
    private func at(_ text: String) -> Date { ServerDate.parse(text)! }
    private func when(_ now: String) -> When { When(now: at(now), zone: london, phone: newYork) }

    @Test func aPostKeepsTheDayAndTimeOfTheBusiness() {
        // still the 30th in New York
        let when = when("2026-12-31T02:00:00Z")
        let eve = at("2026-12-31T08:00:00Z"), newYear = at("2027-01-01T00:15:00Z")
        #expect(when.near(eve) == "today at 08:00" && when.near(newYear) == "tomorrow at 00:15")
        #expect(when.heading(eve) == "Today, Thursday 31 December" && when.heading(newYear) == "Tomorrow, Friday 1 January")
        #expect(when.month(eve) == "December 2026" && when.month(newYear) == "January 2027" && when.dayNumber(newYear) == "1")
        #expect(when.startOfDay(eve) == at("2026-12-31T00:00:00Z") && when.startOfDay(newYear) == at("2027-01-01T00:00:00Z"))
    }

    /// On 28 March 2027 the clocks go from 01:00 to 02:00.
    @Test func aTimeInTheMissingHourIsTheHourAfter() throws {
        let when = when("2027-03-27T12:00:00Z")
        let picked = try #require(when.calendar.date(from: DateComponents(year: 2027, month: 3, day: 28, hour: 1, minute: 30)))
        #expect(picked == at("2027-03-28T01:30:00Z") && when.near(picked) == "tomorrow at 02:30")
        #expect(when.adding(days: 1, to: when.startOfDay(picked)) == at("2027-03-28T23:00:00Z"))
    }

    @Test func saysWhoseTimesTheyAreOnlyWhenTheClocksDiffer() {
        let noon = at("2026-12-31T12:00:00Z")
        func words(_ zone: String, _ phone: String, _ now: Date) -> String? { When(now: now, zone: TimeZone(identifier: zone)!, phone: TimeZone(identifier: phone)!).abroad }
        #expect(words("Europe/London", "America/New_York", noon) == "Times are UK time")
        #expect(words("America/New_York", "Europe/London", noon) == "Times are for New York")
        #expect(words("Europe/London", "Europe/London", noon) == nil)
        // Lisbon reads the same all year, Reykjavik only in winter
        #expect(words("Europe/London", "Europe/Lisbon", noon) == nil && words("Europe/London", "Atlantic/Reykjavik", noon) == nil)
        #expect(words("Europe/London", "Atlantic/Reykjavik", at("2027-07-01T12:00:00Z")) == "Times are UK time")
    }

    @Test func theirChoiceComesFirstAndNamesThatAreNoZoneDont() {
        #expect(BusinessZone.named("America/New_York", "Europe/London") == newYork)
        for none in [nil, "", " ", "Mars/Olympus"] { #expect(BusinessZone.named(none, "Europe/London") == london) }
        #expect(BusinessZone.named(nil, "nowhere") == nil && BusinessZone.named("", nil) == nil)
    }
}

struct PluralTests {
    /// A post that failed may be there already.
    @Test func looksFirstBeforeItIsSentAgain() {
        let check = "Check it isn’t on Facebook already. If it is, this posts it twice."
        #expect(Again.words(nil, "Facebook") == check && Again.words(" ", "Facebook") == check)
        #expect(Again.words("It may already be live.", "Facebook") == "It may already be live.\n\n" + check)
    }

    @Test func countsOneAsOne() {
        #expect(String(localized: "\(1) posts") == "1 post")
        #expect(String(localized: "\(3) posts") == "3 posts")
        #expect(String(localized: "\("Instagram") takes \(1) photos or videos at most.") == "Instagram takes 1 photo or video at most.")
        #expect(String(localized: "Repeats every \(1) days") == "Repeats every day")
    }
}
