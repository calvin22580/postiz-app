import Foundation

/// Answers from the server, kept on the phone as they arrive, or (with
/// `kept`) only what was kept, for reading offline.
struct Source: Sendable {
    let api: API
    let cache: DiskCache?
    var kept = false

    func get<Value: Decodable & Sendable>(_ path: String, _ query: [String: String] = [:], keep name: String? = nil) async throws -> Value {
        let name = name ?? path
        if kept {
            guard let saved = cache?.load(name) else { throw Problem.offline }
            return try API.read(saved.data)
        }
        let data = try await api.data(path, query)
        let value: Value = try API.read(data)
        cache?.save(data, as: name)
        return value
    }

    /// For something a screen can do without: nothing, when the server says
    /// no to it. Being offline or signed out still counts.
    func optional<Value: Decodable & Sendable>(_ path: String, keep name: String? = nil) async throws -> Value? {
        do { return try await get(path, keep: name) } catch let problem as Problem {
            switch problem {
            case .refused, .unavailable: return nil
            default: if kept { return nil } else { throw problem }
            }
        }
    }

    var offline: Source { Source(api: api, cache: cache, kept: true) }
}

// MARK: Posts

extension Source {
    func calendar(from start: Date, to end: Date, keep name: String) async throws -> [PostSummary] {
        let answer: CalendarAnswer = try await get("posts", ["startDate": start.ISO8601Format(), "endDate": end.ISO8601Format()], keep: name)
        return answer.posts.sorted { $0.date < $1.date }
    }

    func list(_ state: String, page: Int = 0, limit: Int = 20) async throws -> PostPage {
        try await get("posts/list", ["state": state, "page": "\(page)", "limit": "\(limit)"], keep: "list/\(state)/\(page)")
    }

    /// Every post that didn't go out, newest first. The server lists them
    /// among all posts, oldest first, ahead of what is still to come.
    func failed(now: Date = .now) async throws -> [PostSummary] {
        var found: [PostSummary] = []
        for page in 0..<10 {
            let answer = try await list("all", page: page, limit: 100)
            found += answer.posts.filter { $0.state == .failed }
            if !answer.hasMore || answer.posts.last.map({ $0.date > now }) ?? true { break }
        }
        return found.sorted { $0.date > $1.date }
    }
}

extension API {
    private struct Move: Encodable {
        struct Card: Encodable { let group: String, publishDate: String, state: String }
        let date: String
        let action = "schedule"
        let calendarCard: Card
    }

    /// Moves a post, from the copy the owner is looking at.
    func move(post id: String, group: String, storedDate: String, storedState: String, to date: Date) async throws {
        try await send("PUT", "posts/\(id)/date", Move(date: ServerDate.wire(date), calendarCard: .init(group: group, publishDate: storedDate, state: storedState)))
    }

    func delete(group: String) async throws { try await send("DELETE", "posts/\(group)") }
}
