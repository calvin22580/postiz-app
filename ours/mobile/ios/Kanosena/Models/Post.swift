import Foundation

enum PostState: String, Codable, Sendable {
    case scheduled = "QUEUE", sent = "PUBLISHED", failed = "ERROR", draft = "DRAFT", unknown

    init(from decoder: any Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
    }
}

/// A post as the calendar and the lists give it, with their short keys
/// (libraries/helpers/src/utils/posts.list.minify.ts).
struct PostSummary: Decodable, Identifiable, Hashable, Sendable {
    struct Channel: Decodable, Hashable, Sendable {
        let id: String, kind: String, name: String, picture: String?
        enum CodingKeys: String, CodingKey { case id = "i", kind = "pi", name = "n", picture = "p" }
    }

    let postId: String
    let content: String
    let date: Date
    /// The stored date and state, sent back word for word when the post moves.
    let storedDate: String
    let storedState: String
    let state: PostState
    let link: String?
    /// Why it didn't go out, when the server can say it in plain words.
    let reason: String?
    let group: String
    let writtenBy: String?
    let repeatsEveryDays: Int?
    let channel: Channel
    /// All of it as the owner last had it in front of them. None for a line from the server,
    /// which has only the first words.
    var whole: Original?

    enum CodingKeys: String, CodingKey {
        case postId = "i", content = "c", date = "d", state = "s", link = "u", reason = "error", group = "g"
        case writtenBy = "cm", repeatsEveryDays = "iv", actualDate = "ad", channel = "n"
    }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        postId = try box.decode(String.self, forKey: .postId)
        content = try box.decodeIfPresent(String.self, forKey: .content) ?? ""
        date = try box.decode(Date.self, forKey: .date)
        // a repeating post is listed once for each date, with its stored one beside it
        storedDate = try box.decodeIfPresent(String.self, forKey: .actualDate) ?? box.decode(String.self, forKey: .date)
        storedState = try box.decode(String.self, forKey: .state)
        state = try box.decode(PostState.self, forKey: .state)
        link = try box.decodeIfPresent(String.self, forKey: .link)
        reason = try box.decodeIfPresent(String.self, forKey: .reason).map(ServerWords.shown)
        group = try box.decode(String.self, forKey: .group)
        writtenBy = try box.decodeIfPresent(String.self, forKey: .writtenBy)
        repeatsEveryDays = try box.decodeIfPresent(Int.self, forKey: .repeatsEveryDays)
        channel = try box.decode(Channel.self, forKey: .channel)
    }

    /// A post the server has just moved or saved like this.
    init(_ postId: String, group: String, content: String, date: Date, state: PostState, writtenBy: String?, channel: Channel) {
        self.postId = postId
        self.group = group
        self.content = content
        self.date = date
        self.state = state
        self.writtenBy = writtenBy
        self.channel = channel
        storedDate = date.ISO8601Format()
        storedState = state.rawValue
        link = nil
        reason = nil
        repeatsEveryDays = nil
    }

    var id: String { "\(postId) \(date.timeIntervalSince1970)" }
    var text: String { PostText.reading(content) }
    /// Written by an AI assistant: it moves and goes out only once approved.
    var byAssistant: Bool { writtenBy == "MCP" }
    /// A repeating post stays "sent" from its first date on, and is listed for
    /// its later ones too: those are still to come.
    func state(at now: Date) -> PostState { state == .sent && repeatsEveryDays != nil && date > now ? .scheduled : state }
    var canMove: Bool { !byAssistant && repeatsEveryDays == nil && state != .sent && state != .unknown }
}

/// What the server has just said yes to. Lists take a while to load again on
/// a slow connection, so they follow this straight away.
struct Settled: Equatable, Sendable {
    let id: String
    /// How it stands now, or nothing when it was deleted.
    var post: PostSummary?
}

extension [PostSummary] {
    /// `belongs` says whether this list is where the post is now.
    mutating func settle(_ news: Settled, where belongs: (PostSummary) -> Bool = { _ in false }) {
        removeAll { $0.postId == news.id }
        guard let post = news.post, belongs(post) else { return }
        insert(post, at: firstIndex { $0.date > post.date } ?? endIndex)
    }
}

struct PostPage: Decodable, Sendable {
    let posts: [PostSummary]
    let total: Int
    let hasMore: Bool
    enum CodingKeys: String, CodingKey { case posts = "p", total = "t", hasMore = "hm" }
}

struct CalendarAnswer: Decodable, Sendable {
    let posts: [PostSummary]
    enum CodingKeys: String, CodingKey { case posts = "p" }
}

/// A photo or video on a post. Everything the server said about it is kept,
/// because it goes back with the next save.
struct PostMedia: Codable, Equatable, Hashable, Identifiable, Sendable {
    var fields: [String: JSONValue]

    init(id: String, path: String) { fields = ["id": .string(id), "path": .string(path)] }
    init(fields: [String: JSONValue]) { self.fields = fields }
    init(from decoder: any Decoder) throws { fields = try decoder.singleValueContainer().decode([String: JSONValue].self) }
    func encode(to encoder: any Encoder) throws {
        var box = encoder.singleValueContainer()
        try box.encode(fields)
    }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    var id: String { fields["id"]?.string ?? path }
    var path: String { fields["path"]?.string ?? "" }
    var isVideo: Bool { path.lowercased().hasSuffix(".mp4") }
    var alt: String {
        get { fields["alt"]?.string ?? "" }
        set { fields["alt"] = newValue.isEmpty ? nil : .string(newValue) }
    }
}

/// One post in full: its channel, its parts (the first, then its replies),
/// and the posts for other channels written with it.
struct PostGroup: Decodable, Identifiable, Sendable {
    struct Part: Decodable, Identifiable, Sendable {
        let id: String
        private(set) var state: PostState
        private(set) var storedState: String
        private(set) var publishDate: Date
        private(set) var storedDate: String
        private(set) var content: String
        let delay: Int
        private(set) var image: [PostMedia]
        let link: String?
        let updatedAt: String
        let writtenBy: String?
        let repeatsEveryDays: Int?
        let tags: [String]

        private struct Tagged: Decodable { struct Tag: Decodable { let name: String }; let tag: Tag }

        enum CodingKeys: String, CodingKey {
            case id, state, publishDate, content, delay, image, updatedAt, tags
            case link = "releaseURL", writtenBy = "creationMethod", repeatsEveryDays = "intervalInDays"
        }

        init(from decoder: any Decoder) throws {
            let box = try decoder.container(keyedBy: CodingKeys.self)
            id = try box.decode(String.self, forKey: .id)
            state = try box.decode(PostState.self, forKey: .state)
            storedState = try box.decode(String.self, forKey: .state)
            publishDate = try box.decode(Date.self, forKey: .publishDate)
            storedDate = try box.decode(String.self, forKey: .publishDate)
            content = try box.decodeIfPresent(String.self, forKey: .content) ?? ""
            delay = try box.decodeIfPresent(Int.self, forKey: .delay) ?? 0
            image = try box.decodeIfPresent([PostMedia].self, forKey: .image) ?? []
            link = try box.decodeIfPresent(String.self, forKey: .link)
            updatedAt = try box.decode(String.self, forKey: .updatedAt)
            writtenBy = try box.decodeIfPresent(String.self, forKey: .writtenBy)
            repeatsEveryDays = try box.decodeIfPresent(Int.self, forKey: .repeatsEveryDays)
            tags = try box.decodeIfPresent([Tagged].self, forKey: .tags)?.map(\.tag.name) ?? []
        }

        mutating func settle(_ news: Settled) {
            guard let post = news.post, post.postId == id else { return }
            (state, storedState, publishDate, storedDate, content) = (post.state, post.storedState, post.date, post.storedDate, post.content)
            image = post.whole?.parts.first?.image ?? image
        }
    }

    let group: String
    var posts: [Part]
    let channelId: String
    private(set) var settings: [String: JSONValue]
    let check: String?
    let siblings: [PostGroup]

    enum CodingKeys: String, CodingKey {
        case group, posts, settings, siblings, channelId = "integration", check = "calendarCheck"
    }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        group = try box.decode(String.self, forKey: .group)
        posts = try box.decode([Part].self, forKey: .posts)
        channelId = try box.decode(String.self, forKey: .channelId)
        settings = try box.decodeIfPresent([String: JSONValue].self, forKey: .settings) ?? [:]
        check = try box.decodeIfPresent(String.self, forKey: .check)
        siblings = try box.decodeIfPresent([PostGroup].self, forKey: .siblings) ?? []
        guard !posts.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .posts, in: box, debugDescription: "A post without parts")
        }
    }

    mutating func settle(_ news: Settled) {
        posts[0].settle(news)
        settings = news.post?.whole?.settings ?? settings
    }

    var id: String { group }
    var first: Part { posts[0] }
    var byAssistant: Bool { first.writtenBy == "MCP" }
    /// When a repeating post that has gone out goes out again. The server
    /// counts in whole days of 24 hours from the first time.
    func nextDate(after now: Date = .now) -> Date? {
        guard first.state == .sent, let days = first.repeatsEveryDays, days > 0 else { return nil }
        let step = Double(days) * 86_400
        return first.publishDate.addingTimeInterval((floor(max(0, now.timeIntervalSince(first.publishDate)) / step) + 1) * step)
    }
    /// The newest version of its parts: a save says which one it was made from.
    var version: String { posts.map(\.updatedAt).max() ?? first.updatedAt }
    /// Whether this phone can edit it without losing anything.
    var canEditHere: Bool {
        posts.allSatisfy { PostText.editable($0.content) != nil }
    }
}

/// What a move needs to know about a post, from a list or from the post itself.
struct Moveable: Equatable {
    let id: String, group: String, storedDate: String, storedState: String
    let date: Date, state: PostState, kind: String
    let content: String, channelId: String
    /// What the owner has in front of them, to compare when the post has another group now.
    let whole: Original?
}

extension PostSummary {
    var moveable: Moveable { Moveable(id: postId, group: group, storedDate: storedDate, storedState: storedState, date: date, state: state, kind: channel.kind, content: content, channelId: channel.id, whole: whole) }
}
extension PostGroup {
    var moveable: Moveable { Moveable(id: first.id, group: group, storedDate: first.storedDate, storedState: first.storedState, date: first.publishDate, state: first.state, kind: settings["__type"]?.string ?? "", content: first.content, channelId: channelId, whole: Original(self)) }
}
