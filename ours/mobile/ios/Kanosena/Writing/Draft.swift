import Foundation

/// What the owner is writing. Written to the phone after every change, so it
/// survives a call, a crash and a train tunnel.
struct Draft: Codable, Equatable, Identifiable, Sendable {
    enum Timing: String, Codable, Sendable { case nextFree, picked, now }

    var id = UUID()
    /// The business it was started in. It is never saved into another one.
    let business: String
    /// Who is writing it: nobody else who signs in on this phone sees it.
    var person: String?
    var text = ""
    var channels: [String] = []
    var media: [DraftMedia] = []
    /// Different words for one channel.
    var textFor: [String: String] = [:]
    /// What the owner chose for a channel, on top of its usual settings.
    var settings: [String: [String: JSONValue]] = [:]
    var timing: Timing = .nextFree
    var date: Date?
    /// The saved post this changes. Nil for a new one.
    var original: Original?
    /// Sent back exactly as it came: to approve it, or to post it now.
    var asItIs = false
    /// A save that may have worked. Until that is settled, only the very same
    /// save may be sent again, and nothing in the draft can change.
    var unsure: Attempt?

    init(business: String) { self.business = business }

    var isEmpty: Bool { text.isBlank && media.isEmpty && textFor.values.allSatisfy(\.isBlank) && original == nil }
    func words(for channel: String) -> String { textFor[channel] ?? text }
}

struct DraftMedia: Codable, Equatable, Identifiable, Sendable {
    var id = UUID()
    /// The file on this phone, in the drafts folder, until it is uploaded.
    var file: String?
    /// What the phone handed over, there too, until `file` is made of it.
    var source: String?
    var isVideo = false
    /// What the server made of it, sent back with the post.
    var uploaded: PostMedia?
    var alt = ""

    var wire: JSONValue? {
        guard var item = uploaded else { return nil }
        if item.alt != alt { item.alt = alt }
        return .object(item.fields)
    }
}

extension Draft {
    /// Trying this save again now could send the post out at once: its time
    /// has passed since it was pressed.
    func isTooLate(now: Date = .now) -> Bool {
        guard let kind = unsure?.kind, kind == .schedule || kind == .update, let date else { return false }
        return date <= now
    }

    /// The list a save would be in, if it worked after all.
    func whereToLook(now: Date = .now) -> QueueList {
        switch unsure?.kind {
        case .draft: .drafts
        case .now: .sent
        case .update where original?.state == .draft: .drafts
        default: isTooLate(now: now) ? .sent : .scheduled
        }
    }
}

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

extension Draft {
    /// A saved post, opened to change it. Nil when this app would lose
    /// something in it, so that it is opened on the website.
    init?(editing post: PostGroup, business: String) {
        guard post.posts.count == 1, post.canEditHere else { return nil }
        self.init(same: post, business: business)
        asItIs = false
    }

    /// A saved post exactly as it is.
    init(same post: PostGroup, business: String) {
        self.init(business: business)
        text = PostText.reading(post.first.content)
        channels = [post.channelId]
        media = post.first.image.map { DraftMedia(isVideo: $0.isVideo, uploaded: $0, alt: $0.alt) }
        timing = .picked
        date = post.first.publishDate
        asItIs = true
        original = Original(post)
    }

    /// What pressing the main button does. An update keeps the stored time,
    /// so another time is a new schedule.
    var mainKind: SaveKind {
        if timing == .now { return .now }
        return original?.state == .scheduled && original?.date == date ? .update : .schedule
    }

    func allSettings(for channel: String, _ kind: PhoneOverview.Kind?) -> [String: JSONValue] {
        (original?.settings ?? kind?.settings ?? [:]).merging(settings[channel] ?? [:]) { $1 }
    }

    /// The body of a save, or of the check before it.
    func body(_ kind: SaveKind, saveIds: [String: String] = [:], known: [Channel], overview: PhoneOverview?, now: Date = .now) -> JSONValue {
        let posts = channels.map { id -> JSONValue in
            let name = known.first { $0.id == id }?.kind ?? original?.kind ?? ""
            var settings = allSettings(for: id, overview?.kind(name))
            // the server gives this one inside the settings and takes it beside them
            let automation = settings.removeValue(forKey: "automationId")?.string ?? ""
            settings["__type"] = .string(name)
            var post: [String: JSONValue] = [
                "integration": .object(["id": .string(id)]), "group": .string(original?.group ?? ""),
                "automationId": .string(automation), "settings": .object(settings), "value": .array(parts(for: id)),
            ]
            if let saveId = saveIds[id] { post["calendarSaveId"] = .string(saveId) }
            if let original {
                post["calendarVersion"] = .string(original.version)
                if let check = original.check { post["calendarCheck"] = .string(check) }
            }
            return .object(post)
        }
        var body: [String: JSONValue] = [
            "type": .string(kind.rawValue), "shortLink": .bool(false),
            "tags": .array((original?.tags ?? []).map { .object(["value": .string($0), "label": .string($0)]) }),
            "date": .string(ServerDate.wire(kind == .now ? now : date ?? now)), "posts": .array(posts),
        ]
        if let days = original?.repeatsEveryDays { body["inter"] = .int(days) }
        return .object(body)
    }

    private func parts(for channel: String) -> [JSONValue] {
        func part(_ id: String?, _ content: String, _ delay: Int, _ image: [JSONValue]) -> JSONValue {
            var part: [String: JSONValue] = ["content": .string(content), "delay": .int(delay), "image": .array(image)]
            if let id { part["id"] = .string(id) }
            return .object(part)
        }
        if asItIs, let original { return original.parts.map { part($0.id, $0.content, $0.delay, $0.image.map { .object($0.fields) }) } }
        let old = original?.parts.first, words = words(for: channel)
        // unchanged words go back exactly as they came
        let content = old.map(\.content).flatMap { PostText.editable($0) == words ? $0 : nil } ?? PostText.html(words)
        return [part(old?.id, content, old?.delay ?? 0, media.compactMap(\.wire))]
    }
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

/// Something to put right before it can be saved.
enum Missing: Hashable, Sendable {
    case channel, words, uploading, time, past
    case media(String), tooMany(String, most: Int), videoAlone(String), noVideo(String), oneVideo(String)
    case field(String, label: String), website(String), reconnect(String)
}

extension Draft {
    /// What the phone can check by itself. The server checks the rest.
    func missing(_ kind: SaveKind, known: [Channel], overview: PhoneOverview?, now: Date = .now) -> [Missing] {
        var found: [Missing] = []
        if channels.isEmpty { found.append(.channel) }
        if media.contains(where: { $0.uploaded == nil }) { found.append(.uploading) }
        if media.isEmpty, channels.isEmpty ? text.isBlank : channels.contains(where: { words(for: $0).isBlank }) { found.append(.words) }
        if kind == .schedule {
            if let date { if date <= now { found.append(.past) } } else { found.append(.time) }
        }
        let videos = media.count(where: \.isVideo)
        for id in channels {
            guard let kindOf = known.first(where: { $0.id == id }).flatMap({ overview?.kind($0.kind) }) else {
                // one written on the website can still have its words changed here
                if original == nil { found.append(.website(id)) }
                continue
            }
            // a draft may be unfinished
            if kind == .draft { continue }
            if original == nil, known.contains(where: { $0.id == id && ($0.needsConnecting || $0.disabled) }) { found.append(.reconnect(id)) }
            if kindOf.needsMedia == true, media.isEmpty { found.append(.media(id)) }
            if media.count > kindOf.maxMedia { found.append(.tooMany(id, most: kindOf.maxMedia)) }
            switch kindOf.video {
            case .mixed: break
            case .alone: if videos > 0, media.count > 1 { found.append(.videoAlone(id)) }
            case .none: if videos > 0 { found.append(.noVideo(id)) }
            case .only: if videos != 1 || media.count != 1 { found.append(.oneVideo(id)) }
            }
            let chosen = allSettings(for: id, kindOf)
            for field in kindOf.fields where field.required == true && (chosen[field.setting]?.string ?? "").isBlank {
                found.append(.field(id, label: field.label))
            }
        }
        return found
    }
}
