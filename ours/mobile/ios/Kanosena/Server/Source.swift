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
    /// no to it. Being offline or signed out still counts. A server that has a
    /// bad moment hasn't said no: then what it said before stays, for a day.
    func optional<Value: Decodable & Sendable>(_ path: String, keep name: String? = nil) async throws -> Value? {
        do { return try await get(path, keep: name) } catch let problem as Problem {
            switch problem {
            case .refused: return nil
            case .unavailable:
                guard let saved = cache?.load(name ?? path), saved.date > .now.addingTimeInterval(-86_400) else { return nil }
                return try? API.read(saved.data)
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

    /// The posts of the last 30 days that didn't go out, newest first.
    func failed(now: Date = .now) async throws -> [PostSummary] {
        let when = When(now: now)
        let start = when.adding(days: -30, to: when.startOfDay(now)), end = when.adding(days: 1, to: when.startOfDay(now))
        return try await calendar(from: start, to: end, keep: "failed").filter { $0.state == .failed && $0.date <= now }.reversed()
    }
}

extension Source {
    /// Where a post is now. Every save gives it a new group.
    func group(ofPost id: String, now: Date = .now) async throws -> String? {
        // one that is just going out is in none of the lists for a moment
        let day: CalendarAnswer = try await api.get("posts", ["startDate": now.addingTimeInterval(-86_400).ISO8601Format(), "endDate": now.addingTimeInterval(86_400).ISO8601Format()])
        if let post = day.posts.first(where: { $0.postId == id }) { return post.group }
        for page in 0..<10 {
            let answer: PostPage = try await api.get("posts/list", ["state": "all", "page": "\(page)", "limit": "100"])
            if let post = answer.posts.first(where: { $0.postId == id }) { return post.group }
            if !answer.hasMore { break }
        }
        let sent: PostPage = try await api.get("posts/list", ["state": "published", "page": "0", "limit": "100"])
        return sent.posts.first { $0.postId == id }?.group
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

    private struct Deleted: Decodable { let error: Bool? }

    /// The server says "yes" with an error inside when there is no such group
    /// any more: the post was saved again since, and is still there.
    func delete(group: String) async throws {
        let answer = try await send("DELETE", "posts/\(group)")
        if (try? JSONDecoder().decode(Deleted.self, from: answer.data))?.error == true { throw Problem.changed }
    }
}
