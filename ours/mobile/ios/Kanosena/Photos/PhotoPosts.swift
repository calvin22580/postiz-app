import Foundation

/// GET /ours/photo-posts: whether photos can be turned into posts, with what
/// has been chosen until now, and the last batches.
struct PhotoSetup: Decodable, Sendable {
    struct Channel: Decodable, Identifiable, Hashable, Sendable {
        let id: String, name: String, identifier: String, picture: String?
        let chosen: Bool
        /// Why it can't be used for this, in plain words.
        @ServerWords var why: String?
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
    /// The newest first.
    let batches: [Batch]

    enum CodingKeys: String, CodingKey { case organizationId, on, demo, most, noteMax, about, channels, everyDays, askPeople, batches }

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

    struct Channel: Decodable, Identifiable, Sendable {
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
    /// How many had gone out before it was undone, and how many wouldn't come
    /// off the calendar. Those of the answers are in it.
    let gone: Int?, still: Int?

    enum CodingKeys: String, CodingKey { case id, organizationId, state, reason, demo, photos, first, posts, again, replaces, gone, still }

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
    /// Waiting for the owner.
    var needsYou: [Piece] { pieces.filter { $0.post.held != nil } }
    /// On their way, or out already.
    var planned: [Piece] { pieces.filter { $0.post.held == nil && $0.post.channels.contains { $0.state != .removed } } }
    func count(_ fate: Fate) -> Int { planned.count { $0.fate == fate } }
    /// Answers of the owner that are being written.
    var writing: Int { answers.dropFirst().count { $0.state == .writing } }
    var failures: [PhotoAnswer] { answers.dropFirst().filter { $0.state == .failed } }
    var goneOut: Int { pieces.count { $0.post.channels.contains { $0.state == .sent } } }
    var canUndo: Bool { state == .done && (writing > 0 || pieces.contains { $0.post.channels.contains { $0.state == .scheduled } }) }
    /// Undone, and yet these are still to go out.
    var still: Int { state == .undone ? first.still ?? 0 : 0 }
    var firstDate: Date? { answers.compactMap(\.first).min() }
}

extension PhotoAnswer.Post {
    /// The calendar refused it for a channel. One that failed later is in the
    /// calendar, and is tried again there.
    var isRefused: Bool { held == nil && channels.contains(where: \.isRefused) }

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

extension API {
    private struct Send: Encodable {
        struct Media: Encodable { let id: String, path: String }
        let id: String, media: [Media], note: String?, about: String?, timezone: String
        /// Those of the first batch when it is an answer and they are left out.
        let channels: [String]?, everyDays: Int?, askPeople: Bool?
        let replaces: PhotoBatch.Place?
    }

    /// Exactly what was fixed when the owner pressed the button: the same id
    /// must always say the same.
    func send(_ batch: PhotoBatch) async throws -> Answer {
        guard let press = batch.press else { throw Problem.unavailable }
        let writer = JSONEncoder()
        writer.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        let body = try writer.encode(Send(
            id: press.id, media: batch.photos.compactMap(\.uploaded).map { .init(id: $0.id, path: $0.path) },
            note: batch.note.isBlank ? nil : batch.note, about: press.about, timezone: press.zone,
            channels: press.channels, everyDays: press.everyDays, askPeople: press.askPeople, replaces: batch.replaces))
        return try await answer("POST", "ours/photo-posts", body: body)
    }

    func photoPosts(_ id: String) async throws -> PhotoAnswer { try await get("ours/photo-posts/\(id)") }
}
