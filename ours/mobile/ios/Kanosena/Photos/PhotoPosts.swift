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
        let photos: Int?, posts: Int?, needsYou: Int?
    }

    struct About: Decodable, Sendable { let question: String, max: Int }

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

    enum CodingKeys: String, CodingKey { case on, demo, most, noteMax, about, channels, everyDays, askPeople, batches }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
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
    let state: State
    let reason: String?
    let demo: Bool
    let photos: Int
    let first: Date?
    let posts: [Post]
    /// How many had gone out before it was undone.
    let gone: Int?

    enum CodingKeys: String, CodingKey { case id, state, reason, demo, photos, first, posts, gone }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = try box.decode(String.self, forKey: .id)
        state = try box.decode(State.self, forKey: .state)
        reason = try box.decodeIfPresent(String.self, forKey: .reason).map(ServerWords.shown)
        demo = try box.decodeIfPresent(Bool.self, forKey: .demo) ?? false
        photos = try box.decodeIfPresent(Int.self, forKey: .photos) ?? 0
        first = try box.decodeIfPresent(Date.self, forKey: .first)
        posts = try box.decodeIfPresent([Post].self, forKey: .posts) ?? []
        gone = try box.decodeIfPresent(Int.self, forKey: .gone)
    }
}

extension PhotoAnswer {
    /// Waiting for the owner.
    var needsYou: [Post] { posts.filter { $0.held != nil } }
    /// On their way, or out already.
    var planned: [Post] { posts.filter { $0.held == nil && $0.channels.contains { $0.state != .removed } } }
    var goneOut: Int { posts.count { $0.channels.contains { $0.state == .sent } } }
    var canUndo: Bool { state == .done && posts.contains { $0.channels.contains { $0.state == .scheduled } } }
}

extension PhotoAnswer.Post {
    /// The calendar refused it for a channel. One that failed later is in the
    /// calendar, and is tried again there.
    var isRefused: Bool { held == nil && channels.contains(where: \.isRefused) }
}

extension PhotoAnswer.Channel {
    var isRefused: Bool { state == .failed && postId == nil }
}

extension API {
    private struct Send: Encodable {
        struct Media: Encodable { let id: String, path: String }
        let id: String, media: [Media], note: String?, about: String?, timezone: String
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
