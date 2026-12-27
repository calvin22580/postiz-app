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
}

struct Notice: Decodable, Sendable {
    let content: String
    let createdAt: Date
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
    let waiting: [Post]?
    let waitingTotal: Int?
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
    let originalName: String?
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
    struct Dimension: Decodable, Sendable { let key: String, title: String }
    let source: String?
    let measuredPosts: Int
    let minPosts: Int
    let enough: Bool
    let dimensions: [Dimension]
}
