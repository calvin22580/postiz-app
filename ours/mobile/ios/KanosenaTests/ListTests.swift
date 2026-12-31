import Foundation
import Testing
@testable import Kanosena

struct ListTests {
    private func post(_ id: Int, _ date: String, _ state: String, every days: Int? = nil) -> String {
        #"{"i":"\#(id)","c":"<p>Hello</p>","d":"\#(date)","u":null,"ri":null,"s":"\#(state)","error":null,"iv":\#(days.map(String.init) ?? "null"),"g":"g\#(id)","cm":"WEB","tg":[],"n":{"i":"c","pi":"x","n":"Shop","p":null}}"#
    }
    private func page(_ posts: [String], page: Int, more: Bool) throws -> String {
        // the first fixture has every other field the server sends
        var list = try #require(JSONSerialization.jsonObject(with: fixture("list-all")) as? [String: Any])
        list["p"] = try JSONSerialization.jsonObject(with: Data("[\(posts.joined(separator: ","))]".utf8))
        for key in list.keys where list[key] is Bool { list[key] = more }
        return String(decoding: try JSONSerialization.data(withJSONObject: list), as: UTF8.self)
    }

    @Test func findsWhatDidNotGoOutInTheLast30Days() async throws {
        let server = try PretendServer(200, String(decoding: fixture("calendar"), as: UTF8.self))
        let now = try #require(ServerDate.parse("2026-12-27T09:00:00.000Z"))
        let found = try await Source(api: api(server), cache: nil).failed(now: now)
        #expect(found.map(\.state) == [.failed])
        #expect(found.first?.reason?.contains("reconnected") == true)
        let asked = try #require(server.asked.withLock { $0.first?.url?.query() })
        #expect(asked.contains("startDate=2026-11-2") && asked.contains("endDate=2026-12-2"))
    }

    @Test func groupsByDayAndLeavesOutRepeats() throws {
        let first: PostPage = try API.read(Data(page([post(1, "2026-12-28T09:00:00.000Z", "QUEUE"), post(2, "2026-12-28T12:00:00.000Z", "QUEUE")], page: 0, more: true).utf8))
        let second: PostPage = try API.read(Data(page([post(2, "2026-12-28T12:00:00.000Z", "QUEUE"), post(3, "2026-12-29T09:00:00.000Z", "QUEUE")], page: 1, more: false).utf8))
        var list = QueuePosts(posts: first.posts, next: 1)
        list.add(QueuePosts(posts: second.posts))
        #expect(list.days(When(zone: TimeZone(identifier: "Europe/London")!)).map(\.posts.count) == [2, 1])
        #expect(list.next == nil)
    }

    @Test func aRepeatingPostIsStillToComeOnItsLaterDates() throws {
        let now = try #require(ServerDate.parse("2026-12-27T09:00:00.000Z"))
        let week: PostPage = try API.read(Data(page([
            post(1, "2026-12-26T10:00:00.000Z", "PUBLISHED", every: 2), post(1, "2026-12-28T10:00:00.000Z", "PUBLISHED", every: 2),
            post(2, "2026-12-29T10:00:00.000Z", "QUEUE"), post(3, "2026-12-26T12:00:00.000Z", "PUBLISHED"),
        ], page: 0, more: false).utf8))
        #expect(week.posts.map { $0.state(at: now) } == [.sent, .scheduled, .scheduled, .sent])
        #expect(week.posts[1].stateLine(When(now: now)).hasPrefix("Goes out"))
        let next = HomeData.next([week.posts[2]], week.posts, now: now)
        #expect(next.map(\.postId) == ["1", "2"])
    }

    @Test func aMoveTheOwnerHasToSeeFirstSaysWhy() async throws {
        let server = PretendServer(403, #"{"calendarRefused":true,"message":"Open the post and send it again, so the owner can say yes."}"#)
        await #expect(throws: Problem.refused("Open the post and send it again, so the owner can say yes.", status: 403)) {
            try await api(server).move(seen, to: .now)
        }
    }

    private var seen: Moveable {
        PostSummary("p", group: "g", content: "<p>Eggs are in</p>", date: Date(timeIntervalSince1970: 1_798_448_400), state: .scheduled, writtenBy: nil, channel: .init(id: "c", kind: "x", name: "", picture: nil)).moveable
    }

    /// The whole post, as the server gives it.
    private let group = #"{"group":"g","integration":"c","settings":{"__type":"x","post_type":"post"},"posts":["#
        + #"{"id":"p","state":"QUEUE","publishDate":"2026-12-28T09:00:00.000Z","content":"<p>Eggs are in</p>","delay":0,"updatedAt":"2026-12-27T10:00:00.000Z","intervalInDays":null,"#
        + #""image":[{"id":"m1","path":"/eggs.jpg","url":"https://x/eggs.jpg","type":"image"}],"tags":[{"tag":{"name":"Eggs"}}]},"#
        + #"{"id":"p2","state":"QUEUE","publishDate":"2026-12-28T09:00:00.000Z","content":"<p>Come and see</p>","delay":5,"image":[],"updatedAt":"2026-12-27T10:00:00.000Z"}]}"#
    private var opened: Moveable { get throws { try (API.read(Data(group.utf8)) as PostGroup).moveable } }

    /// A server where the post has another group since it was opened, and reads like this.
    private func server(_ now: String, status: Int = 200) -> PretendServer {
        PretendServer { request in
            let path = request.url?.path() ?? "", isOld = path.hasSuffix("/g") || String(data: request.httpBody ?? Data(), encoding: .utf8)?.contains(#""group":"g""#) == true
            if path.hasSuffix("/group/new") { return Answer(status: status, data: Data(now.replacing(#""group":"g""#, with: #""group":"new""#).utf8), headers: [:]) }
            if request.httpMethod == "GET" { return Answer(status: 200, data: Data(#"{"p":[{"i":"p","g":"new","d":"2026-12-28T09:00:00.000Z","s":"QUEUE","c":"<p>Eggs are in</p>","n":{"i":"c","pi":"x","n":""}}]}"#.utf8), headers: [:]) }
            if request.httpMethod == "DELETE" { return Answer(status: 200, data: Data((isOld ? #"{"error":true}"# : "{}").utf8), headers: [:]) }
            return Answer(status: isOld ? 409 : 200, data: Data(#"{"message":"Someone changed this post"}"#.utf8), headers: [:])
        }
    }
    private func changes(_ server: PretendServer) -> Int { server.asked.withLock { $0.count { $0.httpMethod != "GET" } } }

    /// Every save gives a post a new group, and what they look at has the old one for a moment.
    @Test func movesAndDeletesAPostRightAfterTheirOwnSave() async throws {
        let moves = server(group.replacing("2026-12-27T10", with: "2026-12-27T11")), deletes = server(group)
        try await api(moves).move(opened, to: .now)
        try await api(deletes).delete(opened)
        #expect(changes(moves) == 2 && changes(deletes) == 2)
    }

    /// Somebody else's change is theirs to read first.
    @Test func aPostThatSomeoneElseChangedIsLookedAtFirst() async throws {
        func refused(_ what: String, _ post: Moveable, _ now: String, status: Int = 200) async {
            let moves = server(now, status: status), deletes = server(now, status: status)
            await #expect(throws: Problem.refused("Someone changed this post", status: 409), "\(what)") { try await api(moves).move(post, to: .now) }
            await #expect(throws: Problem.changed, "\(what)") { try await api(deletes).delete(post) }
            #expect(changes(moves) == 1 && changes(deletes) == 1, "\(what)")
        }
        for (what, old, new) in [
            ("photo", "eggs.jpg", "hens.jpg"), ("second photo", #""type":"image"}"#, #""type":"image"},{"id":"m2","path":"/hens.jpg"}"#),
            ("words", "Eggs are in", "No eggs"), ("reply", "Come and see", "Closed"), ("delay", #""delay":5"#, #""delay":9"#),
            ("repeat", #""intervalInDays":null"#, #""intervalInDays":7"#), ("channel", #""integration":"c""#, #""integration":"d""#),
            ("setting", #""post_type":"post""#, #""post_type":"story""#), ("tag", #""name":"Eggs""#, #""name":"Hens""#),
            ("date", "T09:00", "T09:15"), ("state", "QUEUE", "DRAFT"),
        ] {
            #expect(group.contains(old), "\(what)")
            try await refused(what, opened, group.replacing(old, with: new))
        }
        try await refused("no answer about it", opened, "", status: 500)
        // a line of a list has only the first words
        await refused("never opened", seen, group)
    }

    /// What is on screen after their own save holds all that was saved, so that it can be compared.
    @Test func aPostKeepsAllOfTheirOwnSave() throws {
        var post: PostGroup = try API.read(Data(group.utf8))
        post.posts.removeLast()
        var draft = try #require(Draft(editing: post, business: "b"))
        draft.text = "No eggs today"
        draft.media[0].alt = "A box of eggs"
        draft.settings["c"] = ["post_type": .string("story")]
        draft.date = ServerDate.parse("2026-12-30T10:00:00.000Z")
        let body = draft.body(.schedule, known: [], overview: nil), before = Original(post)
        var line = PostSummary("p", group: "g", content: "", date: try #require(draft.date), state: .scheduled, writtenBy: nil, channel: .init(id: "c", kind: "x", name: "", picture: nil))
        line.whole = before.saved(Attempt(kind: .schedule, channels: ["c"], body: body))
        let saved = try #require(line.whole)
        #expect(saved.parts.first?.image.first?.alt == "A box of eggs" && saved.settings["post_type"] == .string("story") && saved.date == draft.date)
        #expect(saved.reads(as: saved) && !saved.reads(as: before))
        line = PostSummary("p", group: "g", content: saved.parts[0].content, date: saved.date, state: saved.state, writtenBy: nil, channel: line.channel)
        line.whole = saved
        post.settle(Settled(id: "p", post: line))
        #expect(Original(post).reads(as: saved))
    }

    @Test func movesTheCopyTheOwnerSaw() async throws {
        let server = PretendServer(200, "{}")
        try await api(server).move(seen, to: try #require(ServerDate.parse("2026-12-30T10:00:00.000Z")))
        let request = try #require(server.asked.withLock { $0.first })
        let sent = try #require(request.httpBody)
        let body = try #require(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        let card = try #require(body["calendarCard"] as? [String: String])
        #expect(request.httpMethod == "PUT" && request.url?.path() == "/api/posts/p/date")
        #expect(body["action"] as? String == "schedule")
        #expect(card == ["group": "g", "publishDate": "2026-12-28T09:00:00Z", "state": "QUEUE"])
    }

    @Test func readsWhatWasKeptWhenOffline() async throws {
        let cache = DiskCache(business: "test-\(UUID())")
        defer { DiskCache.clear() }
        let online = Source(api: api(PretendServer(200, "[]")), cache: cache)
        // for a choice that was changed meanwhile, nothing kept is shown and nothing is asked
        cache.save(Data("[1]".utf8), as: "numbers")
        let server = PretendServer(200, "[2]")
        let numbers = await Loader<[Int]>()
        let late = Task { @MainActor in
            withUnsafeCurrentTask { $0?.cancel() }
            await numbers.read(Source(api: api(server), cache: cache), "numbers")
        }
        await late.value
        #expect(await numbers.value == nil && server.asked.withLock(\.isEmpty))
        await numbers.read(Source(api: api(server), cache: cache), "numbers")
        #expect(await numbers.value == [2])
        // a server with a bad moment hasn't said that there are none
        let broken = Source(api: api(PretendServer(500, "")), cache: cache), no = Source(api: api(PretendServer(403, #"{"message":"Not for you"}"#)), cache: cache)
        #expect(try await broken.optional("numbers") == [2])
        #expect(try await broken.optional("never asked") == [Int]?.none)
        #expect(try await no.optional("numbers") == [Int]?.none)
        let _: [Business] = try await online.get("user/organizations")
        let kept: [Business] = try await online.offline.get("user/organizations")
        #expect(kept.isEmpty)
        await #expect(throws: Problem.offline) { let _: [Business] = try await online.offline.get("something/else") }
    }

    @Test func aListFollowsAMoveBeforeItIsLoadedAgain() throws {
        let posts: PostPage = try API.read(Data(page([
            post(1, "2026-12-28T09:00:00.000Z", "QUEUE"), post(2, "2026-12-29T09:00:00.000Z", "QUEUE"), post(3, "2026-12-30T09:00:00.000Z", "QUEUE"),
        ], page: 0, more: true).utf8))
        func moved(_ to: String, _ state: PostState = .scheduled) throws -> Settled {
            let date = try #require(ServerDate.parse(to)), channel = posts.posts[0].channel
            return Settled(id: "1", post: PostSummary("1", group: "g1", content: "<p>Hello</p>", date: date, state: state, writtenBy: nil, channel: channel))
        }
        func ids(_ news: Settled, in list: QueueList = .scheduled, next: Int? = 1) -> [String] {
            var queue = QueuePosts(posts: posts.posts, next: next)
            queue.settle(news, in: list)
            return queue.posts.map(\.postId)
        }
        #expect(try ids(moved("2026-12-29T10:30:00.000Z")) == ["2", "1", "3"])
        #expect(try ids(moved("2026-12-29T10:30:00.000Z", .draft)) == ["2", "3"])
        #expect(try ids(moved("2026-12-29T10:30:00.000Z"), in: .sent) == ["2", "3"])
        #expect(ids(Settled(id: "1")) == ["2", "3"])
        // the end of a long list isn't known, so nothing is said to be there
        let late = try moved("2027-02-01T09:00:00.000Z")
        #expect(ids(late) == ["2", "3"] && ids(late, next: nil) == ["2", "3", "1"])
        // it can be moved again at once: the server knows the time it is sent back with
        #expect(try ServerDate.parse(#require(late.post).storedDate) == late.post?.date)
    }

    /// The server can't say what waits, just after the owner has answered one.
    @Test func anApprovedPostDoesNotComeBack() async throws {
        let cache = DiskCache(business: "test-\(UUID())")
        defer { DiskCache.clear() }
        func waits(_ id: String) -> String { #"{"id":"\#(id)","group":"g","text":"","publishDate":"2026-12-28T09:00:00.000Z","channel":{"id":"c","name":"","identifier":"x","disabled":false}}"# }
        let old = #"{"waiting":[\#(waits("1")),\#(waits("2"))],"waitingTotal":2}"#, none = try page([], page: 0, more: false)
        let server = PretendServer { request in
            switch request.url?.lastPathComponent {
            case "connector", "captions": Answer(status: 502, data: Data(), headers: [:])
            case "list": Answer(status: 200, data: Data(none.utf8), headers: [:])
            default: Answer(status: 200, data: Data(#"{"p":[]}"#.utf8), headers: [:])
            }
        }
        let source = Source(api: api(server), cache: cache)
        cache.save(Data(old.utf8), as: "ours/connector")
        // nothing on the screen yet: what was kept will do
        var home = try await HomeData.load(source)
        #expect(home.waiting.map(\.id) == ["1", "2"])
        home.settle(Settled(id: "1"))
        #expect(try await HomeData.load(source, before: home).waiting.map(\.id) == ["2"])
        // answered while the list was on its way
        home = try await HomeData.load(source, before: home, settled: [Settled(id: "1"), Settled(id: "2")])
        #expect(home.waiting.isEmpty && home.waitingCount == 0)
        cache.forget("ours/connector")
        #expect(try await HomeData.load(source).assistant == nil)
    }

    @Test func anApprovedPostNoLongerWaits() throws {
        func waits(_ id: String) -> Waiting.Post {
            Waiting.Post(id: id, group: "g" + id, text: "", image: nil, publishDate: .now, channel: .init(id: "c", name: "", identifier: "x", picture: nil, disabled: false))
        }
        var waiting = Waiting(waiting: [waits("1"), waits("2")], waitingTotal: 7)
        waiting.settle(Settled(id: "1"))
        waiting.settle(Settled(id: "gone"))
        #expect(waiting.waiting?.map(\.id) == ["2"] && waiting.total == 6)
    }
}
