import Foundation
import Observation

/// How each post did. A number that is nil is one nobody gave us: "We don't
/// know", never 0.
enum Count: String, CaseIterable, Sendable {
    case views, likes, comments, shares, clicks

    var name: String {
        switch self {
        case .views: String(localized: "Views")
        case .likes: String(localized: "Likes")
        case .comments: String(localized: "Comments")
        case .shares: String(localized: "Shares")
        case .clicks: String(localized: "Clicks")
        }
    }

    /// "126 likes": a number on its own says nothing to someone who hears it.
    func said(_ value: Int?) -> String {
        guard let value else {
            return switch self {
            case .views: String(localized: "We don’t know the views")
            case .likes: String(localized: "We don’t know the likes")
            case .comments: String(localized: "We don’t know the comments")
            case .shares: String(localized: "We don’t know the shares")
            case .clicks: String(localized: "We don’t know the clicks")
            }
        }
        let number = ResultWords.number(value), one = value == 1
        return switch self {
        case .views: one ? String(localized: "1 view") : String(localized: "\(number) views")
        case .likes: one ? String(localized: "1 like") : String(localized: "\(number) likes")
        case .comments: one ? String(localized: "1 comment") : String(localized: "\(number) comments")
        case .shares: one ? String(localized: "1 share") : String(localized: "\(number) shares")
        case .clicks: one ? String(localized: "1 click") : String(localized: "\(number) clicks")
        }
    }
}

enum ResultsSort: String, CaseIterable, Sendable {
    case best, views, likes, comments, shares, clicks, newest

    var name: String {
        switch self {
        case .best: String(localized: "Best first")
        case .views: String(localized: "Most views")
        case .likes: String(localized: "Most likes")
        case .comments: String(localized: "Most comments")
        case .shares: String(localized: "Most shares")
        case .clicks: String(localized: "Most clicks")
        case .newest: String(localized: "Newest first")
        }
    }
}

struct ResultsChoice: Hashable, Sendable {
    var days = 30
    var sort = ResultsSort.best
    /// nil for all channels.
    var channel: String?

    func query(offset: Int, limit: Int) -> [String: String] {
        var query = ["days": "\(days)", "sort": sort.rawValue, "limit": "\(limit)", "offset": "\(offset)"]
        query["channel"] = channel
        return query
    }
}

struct ResultsStatus: Decodable, Sendable { let on: Bool }

struct PostResults: Decodable, Sendable {
    let days: Int
    let channel: String?
    let simulated: Bool
    let channels: [Channel]
    let posts: Posts
    let totals: Totals?
    var list: [Post]
    var more: Int
    let checking: Checking

    /// `counted` are those on channels that can give numbers; `repeated`
    /// means that nothing can be compared.
    struct Posts: Decodable, Sendable {
        let value: Int
        let before: Int?
        let repeated: Bool?
        let counted: Int
        var earlier: Int? { repeated != true && (before ?? 0) > 0 ? before : nil }
    }

    /// `left` posts were never asked about; look `again` after that many seconds.
    struct Checking: Decodable, Sendable { let left: Int, again: Int? }

    struct Total: Decodable, Sendable {
        let value: Int?
        let from: Int
        /// Nothing in both when the two periods can't be compared.
        let before: Int?, beforeFrom: Int?
        var earlier: Int? { (beforeFrom ?? 0) > 0 && value != nil ? before : nil }
    }

    struct Totals: Decodable, Sendable {
        let views: Total?, likes: Total?, comments: Total?, shares: Total?, clicks: Total?
        subscript(_ count: Count) -> Total? {
            switch count { case .views: views; case .likes: likes; case .comments: comments; case .shares: shares; case .clicks: clicks }
        }
    }

    struct Channel: Decodable, Identifiable, Sendable {
        let id: String, name: String, identifier: String
        let picture: String?
        /// Why there are none, as a sentence for the owner.
        let noNumbers: String?
        let reconnect: Bool
    }

    struct Post: Decodable, Identifiable, Sendable {
        let id: String, group: String, channelId: String, text: String
        let at: Date
        let picture: String?
        /// One row, with the numbers of the last time it went out.
        let repeats: Bool
        let views: Int?, likes: Int?, comments: Int?, shares: Int?, clicks: Int?
        subscript(_ count: Count) -> Int? {
            switch count { case .views: views; case .likes: likes; case .comments: comments; case .shares: shares; case .clicks: clicks }
        }
        var hasNumbers: Bool { Count.allCases.contains { self[$0] != nil } }
    }
}

enum ResultWords {
    static var unknown: String { String(localized: "We don’t know") }
    static func number(_ value: Int) -> String { value.formatted(.number.locale(When.locale)) }
    static func number(_ value: Int?) -> String { value.map { number($0) } ?? unknown }
    static func posts(_ count: Int) -> String { count == 1 ? String(localized: "1 post") : String(localized: "\(number(count)) posts") }

    static func compared(_ value: Int, _ before: Int) -> String {
        if value == before { return String(localized: "Same as before") }
        return value > before ? String(localized: "Up from \(number(before))") : String(localized: "Down from \(number(before))")
    }

    /// Only when some posts gave no number.
    static func outOf(_ total: PostResults.Total, _ counted: Int) -> String? {
        total.value == nil || total.from >= counted ? nil : String(localized: "From \(number(total.from)) of \(posts(counted))")
    }

    static func comparison(_ posts: PostResults.Posts, _ days: Int) -> String? {
        if posts.repeated == true { return String(localized: "A repeating post counts once, with its latest numbers, so we can’t compare with the \(days) days before.") }
        guard let before = posts.before else { return nil }
        return before > 0
            ? String(localized: "Compared with the \(days) days before. Newer posts have had less time to be seen, so their numbers can still go up.")
            : String(localized: "No posts went out in the \(days) days before, so there’s nothing to compare with yet.")
    }
}

/// What the Results screen shows for one choice, and the posts further down
/// the list.
@MainActor @Observable
final class ResultsFeed {
    typealias Ask = @Sendable (_ choice: ResultsChoice, _ offset: Int, _ limit: Int) async throws -> PostResults

    var choice = ResultsChoice() {
        didSet { if choice != oldValue { problem = nil; problemBelow = nil } }
    }
    /// `data` is the answer to this one: another is on its way when they differ.
    private(set) var shown: ResultsChoice?
    private(set) var data: PostResults?
    private(set) var updated: Date?
    private(set) var problem: Problem?
    private(set) var isLoadingMore = false
    @ObservationIgnored private var asking = 0
    var isAsking: Bool { asking > 0 }
    private(set) var problemBelow: Problem?
    @ObservationIgnored private var next = 0
    var isCurrent: Bool { shown == choice }

    private static let page = 20
    /// The server's own limit for one answer.
    private static let most = 100

    /// Asks for what is chosen now, and again for as long as the server is
    /// still counting. Runs while the screen is open.
    func watch(_ ask: Ask) async {
        while !Task.isCancelled {
            guard let again = await look(ask) else { return }
            try? await Task.sleep(for: .seconds(max(again, 2)))
        }
    }

    /// Once. Gives the seconds until it is worth looking again.
    @discardableResult
    func look(_ ask: Ask) async -> Int? {
        let asked = choice, limit = min(max(isCurrent ? data?.list.count ?? 0 : 0, Self.page), Self.most)
        asking += 1
        defer { asking -= 1 }
        do {
            let answer = try await ask(asked, 0, limit)
            guard choice == asked, !Task.isCancelled else { return nil }
            take(answer, limit)
            return answer.checking.again
        } catch {
            // leaving the screen isn't a problem to tell anyone about
            let left = Task.isCancelled || error is CancellationError || (error as? URLError)?.code == .cancelled
            if choice == asked, !left { problem = Problem(error) }
            return nil
        }
    }

    func more(_ ask: Ask) async {
        guard isCurrent, !isLoadingMore, let data, data.more > 0 else { return }
        let asked = choice, offset = next
        isLoadingMore = true
        problemBelow = nil
        do {
            let answer = try await ask(asked, offset, Self.page)
            if shown == asked, isCurrent, let now = self.data {
                self.data?.list = Self.joined(now.list, answer.list)
                self.data?.more = answer.list.isEmpty ? 0 : answer.more
                next = offset + answer.list.count
            }
        } catch {
            if choice == asked { problemBelow = Problem(error) }
        }
        isLoadingMore = false
    }

    private func take(_ answer: PostResults, _ limit: Int) {
        var answer = answer
        // the posts further down than it was asked about stay
        if isCurrent, let old = data?.list, old.count > limit {
            answer.list = Self.joined(answer.list, old)
            answer.more = max(0, answer.posts.value - answer.list.count)
        }
        // a channel that is gone: the server answers for all of them
        choice.channel = answer.channel
        shown = choice
        data = answer
        updated = .now
        problem = nil
        next = answer.list.count
    }

    private static func joined(_ first: [PostResults.Post], _ second: [PostResults.Post]) -> [PostResults.Post] {
        let known = Set(first.map(\.id))
        return first + second.filter { !known.contains($0.id) }
    }
}
