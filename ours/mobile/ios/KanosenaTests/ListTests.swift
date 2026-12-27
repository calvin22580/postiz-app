import Foundation
import Testing
@testable import Kanosena

struct ListTests {
    private func post(_ id: Int, _ date: String, _ state: String) -> String {
        #"{"i":"\#(id)","c":"<p>Hello</p>","d":"\#(date)","u":null,"ri":null,"s":"\#(state)","error":null,"iv":null,"g":"g\#(id)","cm":"WEB","tg":[],"n":{"i":"c","pi":"x","n":"Shop","p":null}}"#
    }
    private func page(_ posts: [String], page: Int, more: Bool) throws -> String {
        // the first fixture has every other field the server sends
        var list = try #require(JSONSerialization.jsonObject(with: fixture("list-all")) as? [String: Any])
        list["p"] = try JSONSerialization.jsonObject(with: Data("[\(posts.joined(separator: ","))]".utf8))
        for key in list.keys where list[key] is Bool { list[key] = more }
        return String(decoding: try JSONSerialization.data(withJSONObject: list), as: UTF8.self)
    }

    @Test func findsWhatDidNotGoOutAndStopsAtTheFuture() async throws {
        let pages = try [
            page([post(1, "2026-12-01T09:00:00.000Z", "ERROR"), post(2, "2026-12-02T09:00:00.000Z", "DRAFT")], page: 0, more: true),
            page([post(3, "2026-12-20T09:00:00.000Z", "ERROR"), post(4, "2027-02-01T09:00:00.000Z", "QUEUE")], page: 1, more: true),
            "{}",
        ]
        let server = PretendServer { request in
            let items = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems ?? []
            let number = Int(items.first { $0.name == "page" }?.value ?? "") ?? 2
            return Answer(status: 200, data: Data(pages[number].utf8), headers: [:])
        }
        let found = try await Source(api: api(server), cache: nil).failed(now: try #require(ServerDate.parse("2026-12-27T09:00:00.000Z")))
        #expect(found.map(\.postId) == ["3", "1"])
        #expect(server.asked.withLock { $0.count } == 2)
    }

    @Test func groupsByDayAndLeavesOutRepeats() throws {
        let first: PostPage = try API.read(Data(page([post(1, "2026-12-28T09:00:00.000Z", "QUEUE"), post(2, "2026-12-28T12:00:00.000Z", "QUEUE")], page: 0, more: true).utf8))
        let second: PostPage = try API.read(Data(page([post(2, "2026-12-28T12:00:00.000Z", "QUEUE"), post(3, "2026-12-29T09:00:00.000Z", "QUEUE")], page: 1, more: false).utf8))
        var list = QueuePosts(posts: first.posts, next: 1)
        list.add(QueuePosts(posts: second.posts))
        #expect(list.days(When(zone: TimeZone(identifier: "Europe/London")!)).map(\.posts.count) == [2, 1])
        #expect(list.next == nil)
    }

    @Test func movesTheCopyTheOwnerSaw() async throws {
        let server = PretendServer(200, "{}")
        try await api(server).move(post: "p", group: "g", storedDate: "2026-12-28T09:00:00.000Z", storedState: "QUEUE", to: try #require(ServerDate.parse("2026-12-30T10:00:00.000Z")))
        let request = try #require(server.asked.withLock { $0.first })
        let sent = try #require(request.httpBody)
        let body = try #require(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        let card = try #require(body["calendarCard"] as? [String: String])
        #expect(request.httpMethod == "PUT" && request.url?.path() == "/api/posts/p/date")
        #expect(body["action"] as? String == "schedule")
        #expect(card == ["group": "g", "publishDate": "2026-12-28T09:00:00.000Z", "state": "QUEUE"])
    }

    @Test func readsWhatWasKeptWhenOffline() async throws {
        let cache = DiskCache(business: "test-\(UUID())")
        defer { DiskCache.clear() }
        let online = Source(api: api(PretendServer(200, "[]")), cache: cache)
        let _: [Business] = try await online.get("user/organizations")
        let kept: [Business] = try await online.offline.get("user/organizations")
        #expect(kept.isEmpty)
        await #expect(throws: Problem.offline) { let _: [Business] = try await online.offline.get("something/else") }
    }
}
