import Foundation

/// One number a channel gives about itself, over a number of days
/// (GET /analytics/:channel).
struct Metric: Decodable, Identifiable, Sendable {
    struct Previous: Decodable, Sendable { let total: JSONValue? }
    struct Point: Decodable, Sendable { let total: JSONValue?, date: String? }

    let label: String
    let data: [Point]?
    let average, ratio, notDaily: Bool?
    let total: JSONValue?
    let previous: Previous?

    var id: String { label }
    var value: Double? { Self.number(total) }
    var days: [Double] { (data ?? []).compactMap { Self.number($0.total) } }
    /// Whether the days make a line worth drawing.
    var hasLine: Bool { notDaily != true && days.count >= 3 && days.contains { $0 != days[0] } }

    static func number(_ value: JSONValue?) -> Double? {
        switch value {
        case .int(let number): Double(number)
        case .double(let number): number.isFinite ? number : nil
        case .string(let text): Double(text).flatMap { $0.isFinite ? $0 : nil }
        default: nil
        }
    }

    var words: String {
        guard let value else { return "–" }
        if ratio == true { return (value).formatted(.percent.precision(.fractionLength(0...1)).locale(When.locale)) }
        if average == true { return (value / 100).formatted(.percent.precision(.fractionLength(0...1)).locale(When.locale)) }
        return value.formatted(.number.precision(.fractionLength(0...1)).locale(When.locale))
    }

    enum Change: Equatable { case up(Int), down(Int), same }

    /// Against the same number of days before, when the channel gives those.
    var change: Change? {
        guard let value, let before = Self.number(previous?.total), before > 0 else { return nil }
        let percent = Int(((value - before) / before * 100).rounded())
        return percent == 0 ? .same : percent > 0 ? .up(percent) : .down(-percent)
    }
}

/// A sent post with its numbers (GET /analytics/:channel/posts).
struct MeasuredPost: Decodable, Identifiable, Sendable {
    let id: String
    let content: String
    let image: String?
    let publishDate: Date
    let analytics: [Metric]

    /// The post with the most of the first thing that can be compared.
    static func best(_ posts: [MeasuredPost]) -> (post: MeasuredPost, metric: Metric)? {
        for label in posts.flatMap({ $0.analytics.map(\.label) }) {
            let found = posts.compactMap { post in post.analytics.first { $0.label == label && ($0.value ?? 0) > 0 }.map { (post: post, metric: $0) } }
            if found.count > 1, let top = found.max(by: { $0.metric.value! < $1.metric.value! }) { return top }
        }
        return nil
    }
}
