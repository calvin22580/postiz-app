import Foundation

/// Dates and times as a person says them: "today at 12:30", "Tue 29 Dec, 09:00".
struct When: Sendable {
    var now: Date = .now
    var zone: TimeZone = .autoupdatingCurrent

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

    /// "today at 12:30", "yesterday at 09:00", otherwise the exact day.
    func near(_ date: Date) -> String {
        switch daysAway(date) {
        case 0: String(localized: "today at \(time(date))")
        case 1: String(localized: "tomorrow at \(time(date))")
        case -1: String(localized: "yesterday at \(time(date))")
        default: exact(date)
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
