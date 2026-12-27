import Foundation

/// One of the business's connected channels.
struct Channel: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    let kind: String
    let picture: String?
    let handle: String?
    let disabled: Bool
    let needsConnecting: Bool
    let analyticsDays: [Int]

    enum CodingKeys: String, CodingKey {
        case id, name, kind = "identifier", picture, handle = "display", disabled, refreshNeeded, inBetweenSteps, analyticsDays
    }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        id = try box.decode(String.self, forKey: .id)
        name = try box.decode(String.self, forKey: .name)
        kind = try box.decode(String.self, forKey: .kind)
        picture = try box.decodeIfPresent(String.self, forKey: .picture)
        handle = try box.decodeIfPresent(String.self, forKey: .handle)
        disabled = try box.decodeIfPresent(Bool.self, forKey: .disabled) ?? false
        let refresh = try box.decodeIfPresent(Bool.self, forKey: .refreshNeeded) ?? false
        let unfinished = try box.decodeIfPresent(Bool.self, forKey: .inBetweenSteps) ?? false
        needsConnecting = refresh || unfinished
        analyticsDays = try box.decodeIfPresent([Int].self, forKey: .analyticsDays) ?? []
    }
}

struct ChannelList: Decodable, Sendable {
    let integrations: [Channel]
}

/// The full names of the kinds of channel (GET /integrations).
struct ChannelNames: Decodable, Sendable {
    struct Kind: Decodable, Sendable { let identifier: String, name: String }
    let social: [Kind]

    /// "Instagram\n(Facebook Business)" is Instagram to an owner.
    var short: [String: String] {
        Dictionary(social.map { kind in
            let line = kind.name.split(separator: "\n").first.map(String.init) ?? kind.name
            let name = line.replacing(/\s*\(.*$/, with: "").trimmingCharacters(in: .whitespaces)
            return (kind.identifier, name)
        }, uniquingKeysWith: { first, _ in first })
    }
}

/// GET /ours/phone: whether the apps are on, and what each kind of channel
/// asks for. Nothing in this app is written for one platform by name.
struct PhoneOverview: Decodable, Sendable {
    struct Notifications: Decodable, Sendable { let iphone: Bool }

    struct Kind: Decodable, Sendable {
        enum Video: String, Decodable, Sendable { case mixed, alone, none, only }
        let providers: [String]
        let maxMedia: Int
        let needsMedia: Bool?
        let video: Video
        let settings: [String: JSONValue]
        let fields: [Field]
    }

    struct Field: Decodable, Identifiable, Sendable {
        enum Kind: String, Decodable, Sendable { case choice, `switch`, text, list }
        struct Option: Decodable, Hashable, Sendable { let value: String, label: String }
        let setting: String
        let label: String
        let type: Kind
        let options: [Option]?
        let list: String?
        let required: Bool?
        let maxLength: Int?
        var id: String { setting }
    }

    let on: Bool
    let oldest: String?
    let notifications: Notifications?
    let channels: [Kind]

    enum CodingKeys: String, CodingKey { case on, oldest, notifications, channels }

    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        on = try box.decode(Bool.self, forKey: .on)
        oldest = try box.decodeIfPresent(String.self, forKey: .oldest)
        notifications = try box.decodeIfPresent(Notifications.self, forKey: .notifications)
        // a kind of channel this version can't read is written for on the
        // website, like one that isn't listed
        channels = try box.decodeIfPresent([Readable<Kind>].self, forKey: .channels)?.compactMap(\.value) ?? []
    }

    func kind(_ identifier: String) -> Kind? { channels.first { $0.providers.contains(identifier) } }

    func allows(version: String) -> Bool {
        guard let oldest else { return true }
        return version.compare(oldest, options: .numeric) != .orderedAscending
    }
}

/// One entry of a list, or nothing when this version can't read it.
struct Readable<Value: Decodable & Sendable>: Decodable, Sendable {
    let value: Value?
    init(from decoder: any Decoder) throws { value = try? Value(from: decoder) }
}
