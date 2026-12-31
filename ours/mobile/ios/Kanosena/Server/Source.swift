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
    /// bad moment hasn't said no: then what it said before stays, and what was
    /// kept on the phone only when there is nothing on the screen, for a day.
    func optional<Value: Decodable & Sendable>(_ path: String, before: Value? = nil, keep name: String? = nil) async throws -> Value? {
        do { return try await get(path, keep: name) } catch let problem as Problem {
            switch problem {
            case .refused: return nil
            case .unavailable:
                if let before { return before }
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
    func move(_ post: Moveable, to date: Date) async throws {
        func move(_ group: String) async throws {
            try await send("PUT", "posts/\(post.id)/date", Move(date: ServerDate.wire(date), calendarCard: .init(group: group, publishDate: post.storedDate, state: post.storedState)))
        }
        do { try await move(post.group) } catch Problem.refused(let words, 409) {
            guard let now = await unchanged(post) else { throw Problem.refused(words, status: 409) }
            try await move(now)
        }
    }

    /// The owner's own last save gave the post a new group, and what they look at may still have the
    /// one before. None when anything in it is different now, or when that can't be told: they look at it first.
    private func unchanged(_ post: Moveable) async -> String? {
        guard let whole = post.whole, let group = try? await newGroup(of: post), let now: PostGroup = try? await get("posts/group/\(group)"),
              Original(now).reads(as: whole) else { return nil }
        return group
    }

    /// Where it is now, whoever saved it last.
    func newGroup(of post: Moveable) async throws -> String? {
        let near: CalendarAnswer = try await get("posts", ["startDate": post.date.addingTimeInterval(-3600).ISO8601Format(), "endDate": post.date.addingTimeInterval(3600).ISO8601Format()])
        return near.posts.first { $0.postId == post.id && $0.group != post.group }?.group
    }

    private struct Deleted: Decodable { let error: Bool? }

    /// The server says "yes" with an error inside when there is no such group
    /// any more: the post was saved again since, and is still there.
    func delete(_ post: Moveable) async throws {
        func isDeleted(_ group: String) async throws -> Bool {
            let answer = try await send("DELETE", "posts/\(group)")
            return (try? JSONDecoder().decode(Deleted.self, from: answer.data))?.error != true
        }
        if try await isDeleted(post.group) { return }
        guard let now = await unchanged(post), try await isDeleted(now) else { throw Problem.changed }
    }
}
