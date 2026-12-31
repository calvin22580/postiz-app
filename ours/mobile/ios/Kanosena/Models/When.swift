import Foundation
import Observation
import Synchronization

/// The time zone the business works in, wherever the phone is: the same as on
/// the website. Screens that say a time follow it by themselves.
final class BusinessZone: Observable, Sendable {
    static let shared = BusinessZone()
    private let registrar = ObservationRegistrar()
    private let chosen = Mutex<TimeZone?>(nil)

    /// The phone's own until we know better.
    var zone: TimeZone { known ?? .autoupdatingCurrent }

    var known: TimeZone? {
        registrar.access(self, keyPath: \.known)
        return chosen.withLock { $0 }
    }

    func use(_ zone: TimeZone?) {
        registrar.withMutation(of: self, keyPath: \.known) { chosen.withLock { $0 = zone } }
    }

    /// Time went on: whatever was said about it ("tomorrow at 12:30") is said anew.
    func tick() { use(chosen.withLock { $0 }) }

    /// The first of these names that is a real zone.
    static func named(_ names: String?...) -> TimeZone? {
        names.lazy.compactMap(\.self).filter { !$0.isBlank }.compactMap(TimeZone.init(identifier:)).first
    }
}

/// Dates and times as a person says them: "today at 12:30", "Tue 29 Dec, 09:00".
struct When: Sendable {
    var now: Date = .now
    var zone: TimeZone = BusinessZone.shared.zone
    var phone: TimeZone = .autoupdatingCurrent

    /// "Times are UK time", only while the phone's own clock says something else.
    var abroad: String? {
        guard zone.secondsFromGMT(for: now) != phone.secondsFromGMT(for: now) else { return nil }
        if zone.identifier == "Europe/London" { return String(localized: "Times are UK time") }
        let city = zone.identifier.split(separator: "/").last.map { String($0).replacing("_", with: " ") } ?? zone.identifier
        return String(localized: "Times are for \(city)")
    }

    var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        calendar.locale = Self.locale
        calendar.firstWeekday = 2
        return calendar
    }

    static let locale = Locale(identifier: "en_GB")

    private func text(_ date: Date, _ format: String) -> String {
        let writer = DateFormatter()
        writer.locale = Self.locale
        writer.timeZone = zone
        writer.dateFormat = format
        return writer.string(from: date)
    }

    private func daysAway(_ date: Date) -> Int {
        calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 0
    }

    private func sameYear(_ date: Date) -> Bool { calendar.isDate(date, equalTo: now, toGranularity: .year) || abs(daysAway(date)) < 180 }

    func time(_ date: Date) -> String { text(date, "HH:mm") }

    /// "Tue 29 Dec, 09:00", for buttons and anywhere the day must be plain.
    func exact(_ date: Date) -> String { text(date, sameYear(date) ? "EEE d MMM, HH:mm" : "EEE d MMM yyyy, HH:mm") }

    /// "today at 12:30", "yesterday at 09:00", "Tue 29 Dec at 09:00": in a sentence.
    func near(_ date: Date) -> String {
        switch daysAway(date) {
        case 0: String(localized: "today at \(time(date))")
        case 1: String(localized: "tomorrow at \(time(date))")
        case -1: String(localized: "yesterday at \(time(date))")
        default: String(localized: "\(text(date, sameYear(date) ? "EEE d MMM" : "EEE d MMM yyyy")) at \(time(date))")
        }
    }

    /// "Tomorrow, Tuesday 29 December", above a day's posts.
    func heading(_ date: Date) -> String {
        let day = text(date, sameYear(date) ? "EEEE d MMMM" : "EEEE d MMMM yyyy")
        return switch daysAway(date) {
        case 0: String(localized: "Today, \(day)")
        case 1: String(localized: "Tomorrow, \(day)")
        case -1: String(localized: "Yesterday, \(day)")
        default: day
        }
    }

    func dayAndMonth(_ date: Date) -> String { text(date, "EEE d MMM") }
    func month(_ date: Date) -> String { text(date, "MMMM yyyy") }
    func weekday(_ date: Date) -> String { text(date, "EEE") }
    func dayNumber(_ date: Date) -> String { text(date, "d") }
    func shortDate(_ date: Date) -> String { text(date, "dd/MM/yyyy") }

    /// "2026-12-29", as the server says a day.
    func day(_ text: String) -> Date? { try? Date(text, strategy: Date.ISO8601FormatStyle(timeZone: zone).year().month().day()) }

    func startOfDay(_ date: Date) -> Date { calendar.startOfDay(for: date) }
    func adding(days: Int, to date: Date) -> Date { calendar.date(byAdding: .day, value: days, to: date) ?? date }

    /// Monday to Sunday.
    func week(of date: Date) -> [Date] {
        let start = calendar.dateInterval(of: .weekOfYear, for: date)?.start ?? startOfDay(date)
        return (0..<7).map { adding(days: $0, to: start) }
    }

    /// The whole weeks that show a month.
    func monthGrid(of date: Date) -> [Date] {
        guard let month = calendar.dateInterval(of: .month, for: date),
              let first = calendar.dateInterval(of: .weekOfYear, for: month.start)?.start else { return [] }
        let days = calendar.dateComponents([.day], from: first, to: month.end).day ?? 35
        return (0..<((days + 6) / 7 * 7)).map { adding(days: $0, to: first) }
    }
}

extension String {
    /// "Today at 12:30", where a line starts with it.
    var capitalisedFirst: String { prefix(1).uppercased() + dropFirst() }
}
