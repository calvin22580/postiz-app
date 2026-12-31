import Foundation

struct Business: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let name: String
}

/// Who is signed in. The rest of that answer, an API key among it, is never
/// read, kept or logged.
struct Me: Decodable, Sendable {
    let id: String
    let email: String
    let orgId: String
    /// What they chose in Settings on the website, if anything.
    let timezoneName: String?
}

struct Notice: Decodable, Sendable {
    let content: String
    let createdAt: Date
}

/// The owner looks at this person's posts first, and which ones wait for that.
struct SignOff: Decodable, Sendable {
    struct Mark: Decodable, Sendable { let postId: String, status: String, mine: Bool? }
    var on = false
    var waits: Bool?
    var marks: [Mark]?

    /// After a save the server had already: it says that it is saved, and not that it waits.
    func holds(_ post: String?) -> Bool {
        on && (marks ?? []).contains { mark in
            mark.status == "WAITING" && (post == nil ? waits == true && mark.mine == true : mark.postId == post)
        }
    }
}

extension Notice {
    private enum CodingKeys: String, CodingKey { case content, createdAt }
    init(from decoder: any Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        content = ServerWords.shown(try box.decode(String.self, forKey: .content))
        createdAt = try box.decode(Date.self, forKey: .createdAt)
    }
}

struct NoticeList: Decodable, Sendable {
    let lastReadNotifications: Date?
    let notifications: [Notice]
}

struct NoticeCount: Decodable, Sendable { let total: Int }

struct FreeSlot: Decodable, Sendable { let date: Date }

/// Posts an AI assistant wrote, waiting for the owner's yes.
struct Waiting: Decodable, Sendable {
    struct Post: Decodable, Identifiable, Sendable {
        let id: String
        let group: String
        let text: String
        let image: String?
        let publishDate: Date
        let channel: Channel
    }
    struct Channel: Decodable, Sendable { let id: String, name: String, identifier: String, picture: String?, disabled: Bool }
    var waiting: [Post]?
    var waitingTotal: Int?
    var total: Int { max(waitingTotal ?? 0, waiting?.count ?? 0) }

    /// Approved, changed or deleted: it doesn't wait any more.
    mutating func settle(_ news: Settled) {
        guard let place = waiting?.firstIndex(where: { $0.id == news.id }) else { return }
        waitingTotal = total - 1
        waiting?.remove(at: place)
    }
}

/// The week of posts Kanosena wrote.
struct CaptionAnswer: Decodable, Sendable {
    struct Week: Decodable, Sendable {
        let id: String
        let status: String
        let demo: Bool?
        let captions: [Caption]
    }
    struct Caption: Decodable, Identifiable, Sendable {
        struct Graphic: Decodable, Sendable {
            struct Photo: Decodable, Sendable { let version: Int }
            let layout: String?
            let photo: Photo?
        }
        let id: String
        let version: String
        let platform: String
        let scheduledFor: Date
        let text: String
        let status: String
        let graphic: Graphic?
    }
    let week: Week?
    var waiting: [Caption] { week?.captions.filter { $0.status == "PENDING_APPROVAL" } ?? [] }
}

struct MediaItem: Decodable, Identifiable, Sendable {
    let id: String
    let path: String
    let alt: String?
    let createdAt: Date?
}

struct MediaPage: Decodable, Sendable { let pages: Int, results: [MediaItem] }

struct PlanAnswer: Decodable, Sendable {
    struct Plan: Decodable, Sendable { let name: String }
    struct Usage: Decodable, Sendable { let key: String, title: String, used: Int, limit: Int? }
    let plan: Plan
    let usage: [Usage]
}

/// What did well, from GET /ours/performance.
struct Performance: Decodable, Sendable {
    struct Dimension: Decodable, Sendable { let key: String, title: String, groups: [Group] }
    struct Group: Decodable, Sendable { let key: String, label: String, posts: Int, ratio: Double?, verdict: String }
    let source: String?
    let measuredPosts: Int
    let minPosts: Int
    let enough: Bool
    let dimensions: [Dimension]
}

extension Performance {
    var isSimulated: Bool { source == "simulated" }

    /// Only what the server is sure of, each as a sentence.
    var findings: [String] {
        guard enough else { return [] }
        return dimensions.flatMap { dimension in
            dimension.groups.compactMap { group in
                guard let ratio = group.ratio, group.verdict == "better" || group.verdict == "worse" else { return nil }
                let what = switch (dimension.key, group.key) {
                case ("day", _): String(localized: "Posts on \(group.label)s")
                case ("layout", "none"): String(localized: "Posts without a graphic")
                case ("layout", "photo"): String(localized: "Posts with your own photo")
                case ("layout", _): String(localized: "Posts with the “\(group.label)” graphic")
                default: String(localized: "“\(group.label)” posts")
                }
                return String(localized: "\(what) got about \(ratio.formatted(.number.locale(When.locale))) times the likes, comments and shares of your other posts.")
            }
        }
    }
}
