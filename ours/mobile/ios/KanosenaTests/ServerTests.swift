import Foundation
import Synchronization
import Testing
@testable import Kanosena

/// Answers instead of the server, and remembers what was asked.
final class PretendServer: Carrier {
    let asked = Mutex<[URLRequest]>([])
    let answer: @Sendable (URLRequest) async throws -> Answer
    init(_ answer: @escaping @Sendable (URLRequest) async throws -> Answer) { self.answer = answer }
    convenience init(_ status: Int, _ body: String = "", _ headers: [String: String] = [:]) {
        self.init { _ in Answer(status: status, data: Data(body.utf8), headers: headers) }
    }
    func carry(_ request: URLRequest) async throws -> Answer {
        asked.withLock { $0.append(request) }
        return try await answer(request)
    }
    func upload(_ body: URL, with request: URLRequest, progress: @escaping @Sendable (Double) -> Void) async throws -> Answer {
        var request = request
        request.httpBody = try Data(contentsOf: body)
        return try await carry(request)
    }
}

func api(_ server: PretendServer, token: String? = "t", business: String? = "b") -> API {
    API(server: URL(string: "https://example.test/api")!, token: token, business: business, carrier: server)
}

struct ServerTests {
    @Test func aPostThatWasSavedAlreadyCanWaitForTheOwner() async throws {
        func signOff(_ on: Bool = true, waits: Bool = true, mine: Bool = true) async throws -> SignOff {
            let server = PretendServer(200, #"{"organizationId":"b","on":\#(on),"owner":false,"waits":\#(waits),"included":false,"people":[],"marks":[{"postId":"1","status":"WAITING","batch":"b","mine":\#(mine)},{"postId":"2","status":"CHANGES","batch":"c","mine":true}]}"#)
            let answer = try await api(server).signOff()
            #expect(server.asked.withLock { $0.first?.url?.path() } == "/api/ours/sign-off")
            return answer
        }
        let waiting = try await signOff()
        #expect(waiting.holds(nil) && waiting.holds("1") && !waiting.holds("2") && !waiting.holds("3"))
        // someone else's, one nobody waits for, or switched off
        let others = try await signOff(mine: false), nobodys = try await signOff(waits: false), off = try await signOff(false)
        #expect(!others.holds(nil) && !nobodys.holds(nil) && !off.holds("1"))
        #expect(try await !api(PretendServer(404)).signOff().on)
    }

    @Test func theServerSaysWhoseBusinessItIsBeforeAnythingIsSentForIt() async throws {
        let server = PretendServer { Answer(status: 200, data: Data(($0.url?.path().hasSuffix("organizations") == true ? #"[{"id":"b","name":"B"}]"# : "[]").utf8), headers: [:]) }
        func asked() -> [String] { server.asked.withLock { all in defer { all = [] }; return all.map { "\($0.httpMethod!) \($0.url!.lastPathComponent)" } } }
        var api = api(server)
        api.trust = Trust()
        let told = Mutex<[Problem]>([])
        api.onProblem = { problem, _ in told.withLock { $0.append(problem) } }
        // looking is free
        _ = try await api.data("posts")
        #expect(asked() == ["GET posts"])
        _ = try await api.save(Data())
        _ = try await api.save(Data())
        #expect(asked() == ["GET organizations", "POST posts", "POST posts"])
        api.business = "gone"
        await #expect(throws: Problem.businessGone) { try await api.send("DELETE", "posts/1") }
        await #expect(throws: Unsent.self) { try await api.save(Data()) }
        #expect(!asked().contains { !$0.hasPrefix("GET") } && told.withLock { $0 } == [.businessGone, .businessGone])
    }

    @Test func sendsHeadersAndNoCookies() async throws {
        let server = PretendServer(200, "[]")
        let _: [Business] = try await api(server).get("posts/list", ["page": "0", "state": "all"])
        let request = try #require(server.asked.withLock { $0.first })
        #expect(request.url?.absoluteString == "https://example.test/api/posts/list?page=0&state=all")
        #expect(request.value(forHTTPHeaderField: "auth") == "t")
        #expect(request.value(forHTTPHeaderField: "showorg") == "b")
        #expect(!request.httpShouldHandleCookies)
        #expect(WebCarrier.shared.session.configuration.httpCookieStorage == nil)
    }

    @Test(arguments: [
        ("auth=abc.def.ghi; Max-Age=1; Domain=.example.test; Path=/; Expires=Mon, 27 Dec 2027 10:00:00 GMT; HttpOnly; Secure", "abc.def.ghi"),
        ("showorg=1; Path=/; Expires=Mon, 27 Dec 2027 10:00:00 GMT, auth=xyz; Path=/", "xyz"),
        ("auth=; Max-Age=-1", nil), ("noauth=1", nil),
    ] as [(String, String?)])
    func findsTheSession(cookies: String, token: String?) { #expect(API.sessionToken(cookies) == token) }

    @Test func wrongPasswordIsSaidPlainly() async {
        await #expect(throws: Problem.refused("That email and password don’t match. Check them and try again.", status: 400)) {
            try await api(PretendServer(400, "Invalid user name or password")).signIn(email: "a", password: "b")
        }
        await #expect(throws: Problem.refused("User is not activated", status: 400)) {
            try await api(PretendServer(400, "User is not activated")).signIn(email: "a", password: "b")
        }
        await #expect(throws: Problem.tooMany) { try await api(PretendServer(429)).signIn(email: "a", password: "b") }
    }

    // MARK: Two steps

    @Test func rightPasswordCanAskForACode() async throws {
        let answer = try await api(PretendServer(403, #"{"twoStep":true,"ticket":"t1","offAt":"2026-12-30T09:00:00.000Z","message":"Enter your code"}"#)).signIn(email: "a", password: "b")
        guard case .code(let ticket) = answer else { Issue.record("not asked"); return }
        #expect(ticket.value == "t1" && ticket.offAt == ServerDate.parse("2026-12-30T09:00:00.000Z") && ticket.offAt != nil)
        // it can't end up in a log by accident
        var dumped = ""
        dump(ticket, to: &dumped)
        #expect("\(ticket)" == "Ticket" && !dumped.contains("t1"))
    }

    @Test(arguments: [#"{"twoStep":true,"ticket":""}"#, #"{"twoStep":true}"#, #"{"twoStep":false,"ticket":"t"}"#, #"{"ticket":"t"}"#, #"{"twoStep":"true","ticket":7}"#, ""])
    func anythingLessIsAnAnswerLikeAnyOther(body: String) async {
        await #expect(throws: Problem.unavailable) { try await api(PretendServer(403, body)).signIn(email: "a", password: "b") }
    }

    @Test func aCodeGivesTheSession() async throws {
        let ticket = Ticket(value: "t1", offAt: nil)
        let server = PretendServer(200, #"{"login":true}"#, ["set-cookie": "auth=abc.def; Path=/"])
        #expect(try await api(server, token: nil, business: nil).signIn(ticket, code: " 123 456 ") == "abc.def")
        let request = try #require(server.asked.withLock { $0.first })
        #expect(request.url?.path() == "/api/ours/two-step/sign-in")
        #expect(try JSONDecoder().decode([String: String].self, from: request.httpBody ?? Data()) == ["ticket": "t1", "code": "123 456"])
    }

    @Test(arguments: [
        (400, #"{"message":"That code isn’t right."}"#, .refused("That code isn’t right.", status: 400)),
        (410, #"{"message":"Please sign in again."}"#, .over("Please sign in again.")), (410, "", .over("That took too long. Please sign in again.")),
        (429, #"{"message":"Too many codes."}"#, .refused("Too many codes.", status: 429)), (429, "ThrottlerException", .tooMany),
        (503, #"{"message":"We can’t check codes."}"#, .refused("We can’t check codes.", status: 503)), (503, "<html>", .unavailable),
        (500, #"{"message":"Internal server error"}"#, .unavailable), (401, "", .unavailable), (200, #"{"login":true}"#, .unavailable),
    ] as [(Int, String, Problem)])
    func aCodeCanFail(status: Int, body: String, problem: Problem) async {
        await #expect(throws: problem) { try await api(PretendServer(status, body)).signIn(Ticket(value: "t", offAt: nil), code: "1") }
    }

    @Test func onlySixDigitsSendThemselves() {
        for typed in ["123456", "123 456", " 123-456 "] { #expect(Ticket.isAppCode(typed), "\(typed)") }
        for typed in ["", "12345", "1234567", "12345a", "ABCDE-FGHIJ", "12345-67890", "١٢٣٤٥٦"] { #expect(!Ticket.isAppCode(typed), "\(typed)") }
    }

    @Test @MainActor func aTicketThatIsOverGoesBackToThePassword() async throws {
        let answers = Mutex<[Answer]>([
            Answer(status: 403, data: Data(#"{"twoStep":true,"ticket":"t1","offAt":null}"#.utf8), headers: [:]),
            Answer(status: 400, data: Data(#"{"message":"Wrong"}"#.utf8), headers: [:]),
            Answer(status: 410, data: Data(#"{"message":"Again"}"#.utf8), headers: [:]),
        ])
        let model = AppModel(carrier: PretendServer { _ in answers.withLock { $0.removeFirst() } })
        try await model.signIn(email: "a", password: "b")
        #expect(model.ticket != nil && model.api.token == nil)
        await #expect(throws: Problem.refused("Wrong", status: 400)) { try await model.signIn(code: "1") }
        #expect(model.ticket != nil)
        await #expect(throws: Problem.over("Again")) { try await model.signIn(code: "1") }
        #expect(model.ticket == nil)
    }

    @Test(arguments: [
        (401, "", [:], .signedOut), (200, "{}", ["logout": "true"], .signedOut), (403, "", ["reload": "true"], .businessGone),
        (403, #"{"message":"No"}"#, [:], .refused("No", status: 403)), (400, #"{"message":["First","Second"]}"#, [:], .refused("First", status: 400)),
        (400, #"{"message":{"message":"Inner"}}"#, [:], .refused("Inner", status: 400)), (400, "", [:], .unavailable),
        (404, "<html>", [:], .unavailable), (502, "Bad gateway", [:], .unavailable), (429, "", [:], .tooMany), (201, "[]", [:], nil), (302, "", [:], .unavailable),
    ] as [(Int, String, [String: String], Problem?)])
    func tellsProblemsApart(status: Int, body: String, headers: [String: String], problem: Problem?) {
        #expect(API.problem(Answer(status: status, data: Data(body.utf8), headers: headers)) == problem)
    }

    @Test func saysWhenSignedOut() async {
        let told = Mutex<[Problem]>([])
        let heard = PretendServer(401)
        var api = api(heard)
        api.onProblem = { problem, _ in told.withLock { $0.append(problem) } }
        await #expect(throws: Problem.signedOut) { try await api.data("posts") }
        #expect(told.withLock { $0 } == [.signedOut])
    }

    @Test func lostConnectionIsOffline() { #expect(Problem(URLError(.notConnectedToInternet)) == .offline) }

    @Test func aDeleteThatFoundNothingIsNotADelete() async throws {
        let post = PostSummary("p", group: "g", content: "", date: .now, state: .scheduled, writtenBy: nil, channel: .init(id: "c", kind: "x", name: "", picture: nil)).moveable
        await #expect(throws: Problem.changed) { try await api(PretendServer(200, #"{"error":true}"#)).delete(post) }
        try await api(PretendServer(200, #"{"id":"1"}"#)).delete(post)
    }
}
