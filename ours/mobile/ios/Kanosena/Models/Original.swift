import Foundation

/// A saved post as it was when it was opened.
struct Original: Codable, Hashable, Sendable {
    struct Part: Codable, Hashable, Sendable { let id: String, content: String, delay: Int; var image: [PostMedia] }

    var group: String
    var kind: String?
    var state: PostState
    var version: String
    /// Comes with a post an assistant wrote, and goes back with it.
    var check: String?
    var settings: [String: JSONValue]
    var parts: [Part]
    var date: Date
    let repeatsEveryDays: Int?
    var tags: [String]
    /// None in a draft from before this was written down.
    var channel: String?
}

enum SaveKind: String, Codable, Sendable { case schedule, draft, now, update }

/// Exactly what was sent, so that trying again sends exactly that.
struct Attempt: Codable, Equatable, Sendable {
    let kind: SaveKind
    let channels: [String]
    let body: JSONValue
    /// Channels of the same post that an earlier press had saved already.
    var saved: [String]?
}

extension Original {
    init(_ post: PostGroup) {
        self.init(
            group: post.group, kind: post.settings["__type"]?.string, state: post.first.state, version: post.version, check: post.check,
            settings: post.settings, parts: post.posts.map { Part(id: $0.id, content: $0.content, delay: $0.delay, image: $0.image) },
            date: post.first.publishDate, repeatsEveryDays: post.first.repeatsEveryDays, tags: post.first.tags, channel: post.channelId
        )
    }

    /// The same post once the server has said yes to a save of it.
    func saved(_ sent: Attempt) -> Original {
        guard let body = sent.body.object, let post = body["posts"]?.array?.first?.object else { return self }
        var now = self
        now.channel = sent.channels.first
        now.settings = post["settings"]?.object ?? settings
        now.kind = now.settings["__type"]?.string
        // the server takes this one beside the settings and gives it inside them
        if let automation = post["automationId"]?.string, !automation.isEmpty { now.settings["automationId"] = .string(automation) }
        now.parts = (post["value"]?.array ?? []).compactMap(\.object).map { part in
            Part(id: part["id"]?.string ?? "", content: part["content"]?.string ?? "", delay: part["delay"]?.int ?? 0, image: (part["image"]?.array ?? []).compactMap(\.object).map(PostMedia.init(fields:)))
        }
        now.date = body["date"]?.string.flatMap(ServerDate.parse) ?? date
        now.state = switch sent.kind {
        case .draft: .draft
        case .update: state
        case .schedule, .now: .scheduled
        }
        return now
    }

    /// Nobody changed anything the owner can see or set. A save gives the post another group, version and check.
    func reads(as other: Original) -> Bool { plain == other.plain }

    private var plain: Original {
        var plain = self
        (plain.group, plain.version, plain.check) = ("", "", nil)
        plain.tags.sort()
        // the server adds these two to a picture when it is read
        for part in plain.parts.indices { for item in plain.parts[part].image.indices {
            plain.parts[part].image[item].fields["url"] = nil
            plain.parts[part].image[item].fields["type"] = nil
        } }
        return plain
    }
}
