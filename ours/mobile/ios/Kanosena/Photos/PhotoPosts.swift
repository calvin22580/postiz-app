import Foundation

/// A channel, as the photo screens name it.
protocol Spot {
    var id: String { get }
    var name: String { get }
    var identifier: String { get }
}

/// GET /ours/photo-posts: whether photos can be turned into posts, with what
/// has been chosen until now, and the last batches.
struct PhotoSetup: Decodable, Sendable {
    struct Channel: Decodable, Identifiable, Hashable, Sendable, Spot {
        let id: String, name: String, identifier: String, picture: String?
        let chosen: Bool
        /// Why it can't be used for this, in plain words.
        @ServerWords var why: String?
        /// Chosen, and these can't go there now.
        var missing: Bool?

        var isUsual: Bool { chosen && (why == nil || missing == true) }
    }
    struct Batch: Decodable, Identifiable, Sendable {
        let id: String
        let state: PhotoAnswer.State
        let startedAt: Date?, finishedAt: Date?
        let photos: Int?
        var posts: Int?, needsYou: Int?
        /// The batch this one answers a question of.
        var replaces: String?
    }

    struct About: Decodable, Sendable { let question: String, max: Int }

    let organizationId: String?
    let on: Bool
    /// Written without looking at the photos: a server without AI.
    let demo: Bool
    let most: Int
    let noteMax: Int
    /// What the business does, when we aren't sure of it yet: the owner is asked.
    let about: About?
    let channels: [Channel]
    let everyDays: Int
    let askPeople: Bool
    /// Every post waits for the owner's yes. Nothing on a server that doesn't
    /// know this choice: it mustn't be sent there.
    let askAll: Bool?
    /// The day the first post would go out with the usual choices, YYYY-MM-DD.
    let next: String?
    /// The newest first.
    let batches: [Batch]

    enum CodingKeys: String, CodingKey { case organizationId, on, demo, most, noteMax, about, channels, everyDays, askPeople, askAll, next, batches }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        organizationId = try box.decodeIfPresent(String.self, forKey: .organizationId)
        on = try box.decode(Bool.self, forKey: .on)
        demo = try box.decodeIfPresent(Bool.self, forKey: .demo) ?? false
        most = try box.decodeIfPresent(Int.self, forKey: .most) ?? 10
        noteMax = try box.decodeIfPresent(Int.self, forKey: .noteMax) ?? 500
        about = try box.decodeIfPresent(About.self, forKey: .about)
        channels = try box.decodeIfPresent([Channel].self, forKey: .channels) ?? []
        everyDays = try box.decodeIfPresent(Int.self, forKey: .everyDays) ?? 1
        askPeople = try box.decodeIfPresent(Bool.self, forKey: .askPeople) ?? true
        askAll = try box.decodeIfPresent(Bool.self, forKey: .askAll)
        next = try box.decodeIfPresent(String.self, forKey: .next)
        batches = try box.decodeIfPresent([Readable<Batch>].self, forKey: .batches)?.compactMap(\.value) ?? []
    }
}

/// One batch of photos and the posts that were made of it.
struct PhotoAnswer: Decodable, Identifiable, Sendable {
    enum State: String, Decodable, Sendable {
        case writing, done, failed, undone, unknown
        init(from decoder: any Decoder) throws { self = State(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown }
    }

    struct Post: Decodable, Identifiable, Sendable {
        let key: String
        let photos: [PostMedia]
        let channels: [Channel]
        let held: Held?
        var id: String { key }
    }

    struct Channel: Decodable, Identifiable, Sendable, Spot {
        /// Words of its own, not those of the calendar. One we don't know is
        /// never taken for sent.
        enum State: String, Decodable, Sendable {
            case scheduled, sent, failed, removed, draft, waiting, unknown
            init(from decoder: any Decoder) throws { self = State(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown }
        }
        let id: String, name: String, identifier: String, picture: String?
        let postId: String?, group: String?
        let date: Date?
        let state: State
        let text: String?
        /// Why the calendar refused it.
        @ServerWords var problem: String?
    }

    struct Held: Decodable, Sendable {
        @ServerWords var reason: String?
        /// It needs a few words from the owner before it can be written.
        let question: Bool?
        /// Left out for a reason that needs no answer.
        var unused: Bool?
    }

    let id: String
    /// The business it was made for.
    let organizationId: String?
    let state: State
    let reason: String?
    let demo: Bool
    let photos: Int
    let first: Date?
    var posts: [Post]
    /// The batches made of the owner's answers to this one's questions.
    var again: [String]
    /// The one this is such an answer to.
    let replaces: String?
    /// Days and times in the owner's note that no post mentions.
    let unsaid: [String]
    /// How many had gone out before it was undone, and how many wouldn't come
    /// off the calendar. Those of the answers are in it.
    let gone: Int?, still: Int?

    enum CodingKeys: String, CodingKey { case id, organizationId, state, reason, demo, photos, first, posts, again, replaces, unsaid, gone, still }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = try box.decode(String.self, forKey: .id)
        organizationId = try box.decodeIfPresent(String.self, forKey: .organizationId)
        state = try box.decode(State.self, forKey: .state)
        reason = try box.decodeIfPresent(String.self, forKey: .reason).map(ServerWords.shown)
        demo = try box.decodeIfPresent(Bool.self, forKey: .demo) ?? false
        photos = try box.decodeIfPresent(Int.self, forKey: .photos) ?? 0
        first = try box.decodeIfPresent(Date.self, forKey: .first)
        posts = try box.decodeIfPresent([Post].self, forKey: .posts) ?? []
        again = try box.decodeIfPresent([String].self, forKey: .again) ?? []
        replaces = try box.decodeIfPresent(String.self, forKey: .replaces)
        unsaid = try box.decodeIfPresent([String].self, forKey: .unsaid) ?? []
        gone = try box.decodeIfPresent(Int.self, forKey: .gone)
        still = try box.decodeIfPresent(Int.self, forKey: .still)
    }
}

/// A batch with the ones made of the owner's answers to its questions: for
/// them it is one result.
struct PhotoResult: Identifiable, Sendable {
    /// One post, and the batch it is asked about under.
    struct Piece: Identifiable, Sendable {
        let batch: String, post: PhotoAnswer.Post
        var id: String { "\(batch) \(post.key)" }
        var fate: Fate {
            let states = post.channels.map(\.state)
            return states.contains(.scheduled) ? .scheduled : post.isRefused ? .refused : states.contains(.failed) ? .failed
                : states.contains(.sent) ? .sent : states.contains(.draft) ? .draft : .other
        }
    }
    /// What became of a post. One that is still to go out somewhere is
    /// scheduled, and one that failed somewhere needs a look.
    enum Fate: CaseIterable, Sendable { case scheduled, sent, failed, refused, draft, other }

    /// The first one leads.
    let answers: [PhotoAnswer]
    var first: PhotoAnswer { answers[0] }
    var id: String { first.id }
    var state: PhotoAnswer.State { first.state }

    private var pieces: [Piece] { answers.filter { $0.state == .done }.flatMap { answer in answer.posts.map { Piece(batch: answer.id, post: $0) } } }
    /// Left out, and nothing is asked about them. The post of an answer always waits for a yes.
    var unused: [Piece] { pieces.filter(isUnused) }
    private func isUnused(_ piece: Piece) -> Bool { piece.batch == id && piece.post.held?.unused == true }
    /// Waiting for the owner.
    var needsYou: [Piece] { pieces.filter { $0.post.held != nil && !isUnused($0) } }
    /// Those that didn't have to wait, also when they were taken off the calendar since.
    var agreed: [Piece] { pieces.filter { $0.post.held == nil } }
    /// On their way, or out already, in the order they go out.
    var planned: [Piece] {
        agreed.filter { $0.post.channels.contains { $0.state != .removed } }.enumerated()
            .sorted { ($0.element.post.firstDate, $0.offset) < ($1.element.post.firstDate, $1.offset) }.map(\.element)
    }
    /// What the owner's note said and no post does, their answers included.
    var unsaid: [String] {
        let words = Self.loose(pieces.flatMap(\.post.channels).compactMap(\.text).joined(separator: " "))
        return first.unsaid.filter { !words.contains(Self.loose($0)) }
    }
    private static func loose(_ text: String) -> String { text.lowercased().filter { !$0.isWhitespace && $0 != "'" && $0 != "’" } }
    /// For certain: one that went out may repeat, and an answer that is still
    /// loading may be scheduled.
    var noneYet: Bool { state == .done && agreed.isEmpty && first.again.isEmpty && !needsYou.isEmpty }
    func count(_ fate: Fate) -> Int { planned.count { $0.fate == fate } }
    /// Answers of the owner that are being written.
    var writing: Int { answers.dropFirst().count { $0.state == .writing } }
    var failures: [PhotoAnswer] { answers.dropFirst().filter { $0.state == .failed } }
    var goneOut: Int { pieces.count { $0.post.channels.contains { $0.state == .sent } } }
    var canLeaveAll: Bool { noneYet && needsYou.count > 1 }
    var canUndo: Bool { state == .done && (!first.again.isEmpty || pieces.contains { $0.post.channels.contains { $0.state == .scheduled } }) }
    /// Undone, and yet these are still to go out.
    var still: Int { state == .undone ? first.still ?? 0 : 0 }
    var firstDate: Date? { answers.compactMap(\.first).min() }
}

extension PhotoAnswer.Post {
    /// The calendar refused it for a channel. One that failed later is in the
    /// calendar, and is tried again there.
    var isRefused: Bool { held == nil && channels.contains(where: \.isRefused) }

    /// Where it can be tried again. One we have no words for can only be added by hand.
    var toRetry: [PhotoAnswer.Channel] { held == nil ? channels.filter { $0.isRefused && $0.text?.isBlank == false } : [] }

    /// The first day it is for. One without a date comes last.
    var firstDate: Date { channels.compactMap(\.date).min() ?? .distantFuture }

    /// All its words, with the channels that say the same together.
    var wordings: [(channels: [PhotoAnswer.Channel], words: String)] {
        var all: [(channels: [PhotoAnswer.Channel], words: String)] = []
        for channel in channels {
            guard let words = channel.text, !words.isBlank else { continue }
            if let place = all.firstIndex(where: { $0.words == words }) { all[place].channels.append(channel) } else { all.append(([channel], words)) }
        }
        return all
    }
}

extension PhotoAnswer.Channel {
    var isRefused: Bool { state == .failed && postId == nil }
}

/// What each of a business's channels is called: "Facebook", or the Page's
/// own name when there is another one.
struct Names {
    let kinds: [String: String]
    /// Also some that may be gone from the business.
    let all: [any Spot]

    private func kind(_ spot: any Spot) -> String { kinds[spot.identifier] ?? spot.identifier }
    func hasTwin(_ spot: any Spot) -> Bool { all.contains { $0.id != spot.id && kind($0) == kind(spot) } }
    func of(_ spot: any Spot) -> String { hasTwin(spot) ? spot.name : kinds[spot.identifier] ?? spot.name }
    func of(_ spots: [any Spot]) -> [String] {
        spots.map(of).reduce(into: []) { if !$0.contains($1) { $0.append($1) } }
    }

    /// Its kind too where the name alone doesn't say which one it is.
    func label(_ spot: any Spot) -> String {
        guard let kind = kinds[spot.identifier], kind != spot.name else { return spot.name }
        return String(localized: "\(spot.name) on \(kind)")
    }

    /// Too many to name are counted.
    func listed(_ spots: [any Spot]) -> String {
        Set(spots.filter(hasTwin).map(\.id)).count > 3 ? PhotoWords.channels(Set(spots.map(\.id)).count) : PhotoWords.listed(of(spots))
    }

    /// The places a post never got to, by why: "on Facebook. It is switched off."
    func missed(_ post: PhotoAnswer.Post) -> [String] {
        guard post.held == nil else { return [] }
        var groups: [(why: String, spots: [any Spot])] = []
        for channel in post.channels where channel.isRefused {
            let why = channel.problem ?? ""
            if let place = groups.firstIndex(where: { $0.why == why }) { groups[place].spots.append(channel) } else { groups.append((why, [channel])) }
        }
        return groups.map { PhotoWords.place(of($0.spots), why: $0.why) }
    }

    /// Those that are so for several posts are said once, above all of them, with how many.
    func told(_ result: PhotoResult) -> [(why: String, count: Int)] {
        var all: [(why: String, count: Int)] = []
        for why in result.planned.flatMap({ missed($0.post) }) {
            if let place = all.firstIndex(where: { $0.why == why }) { all[place].count += 1 } else { all.append((why, 1)) }
        }
        return all.filter { $0.count > 1 }
    }

    /// Says so when a platform has words of its own, which only the full post shows.
    func more(_ post: PhotoAnswer.Post) -> String {
        let places = of(post.channels.filter { $0.text?.isBlank == false })
        return post.wordings.count < 2 || places.count < 2 ? String(localized: "Read it in full") : PhotoWords.read(for: places)
    }
}

extension PhotoBatch {
    private struct Send: Encodable {
        struct Media: Encodable { let id: String, path: String }
        let id: String, media: [Media], note: String?, about: String?, timezone: String
        /// Those of the first batch when it is an answer and they are left out.
        let channels: [String]?, everyDays: Int?, askPeople: Bool?, askAll: Bool?
        let instead: String?, replaces: Place?
    }

    /// Exactly what was fixed when the owner pressed the button: the same id
    /// must always say the same.
    func body() throws -> Data {
        guard let press else { throw Problem.unavailable }
        let writer = JSONEncoder()
        writer.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return try writer.encode(Send(
            id: press.id, media: photos.compactMap(\.uploaded).map { .init(id: $0.id, path: $0.path) },
            note: note.isBlank ? nil : note, about: press.about, timezone: press.zone,
            channels: press.channels, everyDays: press.everyDays, askPeople: press.askPeople, askAll: press.askAll, instead: press.instead, replaces: replaces))
    }
}

extension API {
    func send(_ batch: PhotoBatch) async throws -> Answer { try await answer("POST", "ours/photo-posts", body: batch.body()) }
    func photoPosts(_ id: String) async throws -> PhotoAnswer { try await get("ours/photo-posts/\(id)") }

    /// Why the server said no to something about photos. When they are
    /// switched off it has no words for the owner.
    static func told(_ answer: Answer) -> String? {
        guard [400, 402, 403, 404, 409, 429, 503].contains(answer.status), answer.headers["reload"] != "true", answer.headers["logout"] == nil,
              let words = reason(answer), answer.status != 404 || words != "Not found" else { return nil }
        return words
    }
}
