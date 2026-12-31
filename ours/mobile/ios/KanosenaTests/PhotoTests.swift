import Foundation
import Synchronization
import Testing
@testable import Kanosena

/// The server's side of ours/photo-posts, with the rules it promised.
private final class PhotoServer: Sendable {
    struct Known { var body: String, business: String?, state: String, replaces: String? = nil }
    struct State {
        var known: [String: Known] = [:]
        var sent: [(id: String, body: String, business: String?)] = []
        var uploads = 0, looked = 0
        /// What the next POSTs do instead of answering properly.
        var next: [Trick] = []
        var refusal: (Int, String)?
        var on = true
        var batches = "[]"
        var about = "null"
        /// Whether the first channel is one of the usual ones.
        var usual = true
        /// Businesses they can't get into any more.
        var gone: Set<String> = []
        var lostUndo = false
        /// A server from before there were photo posts.
        var unknown = false
        /// Answers wait until this is off again.
        var slow = false
        /// Happens while a look is being answered.
        var whileLooking: (@MainActor @Sendable () -> Void)?
        /// What an undo says instead of doing all of it.
        var stuck = false
        /// More of the overview, each with a comma behind it.
        var extra = ""
        /// The second channel is chosen and can't be used now.
        var stopped = false
        /// What it says to every decision about a post or a batch.
        var no: (Int, String)?
        /// No answer to a look either, as without a signal.
        var deaf = false
        /// Whole batches as the server has them, instead of the ones made here.
        var ready: [String: String] = [:]
    }
    /// Arrives and its answer is lost, or breaks off half way; or never arrives.
    enum Trick { case lostAnswer, halfAnswer, neverArrives }
    let state = Mutex(State())
    subscript<Value: Sendable>(_ what: KeyPath<State, Value> & Sendable) -> Value { state.withLock { $0[keyPath: what] } }
    func set(_ change: @Sendable (inout sending State) -> Void) { state.withLock { change(&$0) } }

    var carrier: PretendServer {
        PretendServer { [self] request in
            let path = request.url?.path() ?? "", business = request.value(forHTTPHeaderField: "showorg")
            func say(_ status: Int, _ text: String) -> Answer { Answer(status: status, data: Data(text.utf8), headers: [:]) }
            while state.withLock({ $0.slow }) { try await Task.sleep(for: .milliseconds(5)) }
            if state.withLock({ $0.gone.contains(business ?? "") }) { return Answer(status: 403, data: Data(), headers: ["reload": "true"]) }
            if request.httpMethod == "GET", path.contains("/photo-posts/"), let happens = state.withLock({ $0.whileLooking }) { await happens() }
            return try state.withLock { state in
                func batch(_ id: String) -> String { #"{"id":"\#(id)","state":"\#(state.known[id]!.state)","reason":null,"photos":2,"first":null,"posts":[],"again":[],"replaces":\#(state.known[id]!.replaces.map { "\"\($0)\"" } ?? "null")}"# }
                if path.hasSuffix("upload-simple") {
                    state.uploads += 1
                    return say(201, #"{"id":"m\#(state.uploads)","path":"https://example.test/\#(state.uploads).jpg"}"#)
                }
                if path.hasSuffix("/photo-posts"), request.httpMethod == "GET" {
                    if state.unknown { return say(404, #"{"message":"Cannot GET /ours/photo-posts"}"#) }
                    return say(200, state.on ? #"{"on":true,"most":10,"noteMax":500,"about":\#(state.about),\#(state.extra)"everyDays":2,"askPeople":true,"batches":\#(state.batches),"channels":[{"id":"a","name":"Mine","identifier":"facebook","picture":null,"chosen":\#(state.usual),"why":null},{"id":"b","name":"Mine","identifier":"instagram","picture":null,"chosen":true,"why":"Connect it again.","missing":\#(state.stopped)}]}"# : #"{"on":false}"#)
                }
                if request.httpMethod == "POST", path.contains("/photo-posts/"), let (status, words) = state.no { return say(status, words) }
                if path.hasSuffix("/undo") {
                    let id = request.url!.pathComponents.dropLast().last!
                    if state.stuck {
                        state.ready[id] = #"{"id":"\#(id)","state":"undone","photos":2,"posts":[],"again":[],"gone":0,"still":1}"#
                        return say(503, #"{"statusCode":503,"message":"We couldn’t take everything off your calendar. Please try again."}"#)
                    }
                    state.ready[id] = nil
                    if state.lostUndo {
                        state.ready[id] = #"{"id":"\#(id)","state":"undone","photos":1,"posts":[]}"#
                        throw URLError(.timedOut)
                    }
                    return say(201, #"{"id":"\#(id)","state":"undone","reason":null,"photos":2,"first":null,"posts":[],"gone":2}"#)
                }
                if request.httpMethod == "GET", path.contains("/photo-posts/") {
                    if state.deaf { throw URLError(.notConnectedToInternet) }
                    state.looked += 1
                    let id = request.url!.lastPathComponent
                    if let ready = state.ready[id] { return say(200, ready) }
                    guard state.known[id]?.business == business, state.known[id] != nil else { return say(404, #"{"message":"Not found"}"#) }
                    return say(200, batch(id))
                }
                guard path.hasSuffix("/photo-posts") else { return say(200, "[]") }
                let body = String(decoding: request.httpBody ?? Data(), as: UTF8.self)
                let fields = try JSONDecoder().decode(JSONValue.self, from: request.httpBody ?? Data()).object
                let id = fields?["id"]?.string ?? ""
                state.sent.append((id, body, business))
                let trick = state.next.isEmpty ? nil : state.next.removeFirst()
                if trick == .neverArrives { throw URLError(.notConnectedToInternet) }
                if let (status, words) = state.refusal { return say(status, words) }
                if let old = state.known[id] {
                    if old.body != body || old.business != business { return say(409, #"{"message":"Conflict"}"#) }
                } else { state.known[id] = Known(body: body, business: business, state: "writing", replaces: fields?["replaces"]?.object?["batch"]?.string) }
                // the question has been answered: it isn't in the first batch any more
                if let place = fields?["replaces"]?.object, let first = place["batch"]?.string, let post = place["post"]?.string, let ready = state.ready[first] {
                    state.ready[first] = ready.replacingOccurrences(of: #""again":[]"#, with: #""again":["\#(id)"]"#)
                        .replacingOccurrences(of: #",\{"key":"\#(post)".*?\}\}"#, with: "", options: .regularExpression)
                }
                if trick == .lostAnswer { throw URLError(.networkConnectionLost) }
                if trick == .halfAnswer { return say(200, String(batch(id).prefix(40))) }
                return say(201, batch(id))
            }
        }
    }
}


/// Photos become exactly one batch, whatever happens on the way.
@MainActor @Suite(.serialized)
struct PhotoTests {
    private let server = PhotoServer()
    private let store = PhotoStore(root: URL.temporaryDirectory.appending(path: UUID().uuidString))
    private let owner = Owner(person: "me", business: Business(id: "b", name: "Mine"))

    private func desk(_ owner: Owner? = nil, at date: Date = .now) async -> PhotoDesk {
        let desk = PhotoDesk(store: store), owner = owner ?? self.owner
        desk.pause = { _ in try await Task.sleep(for: .milliseconds(5)) }
        desk.now = { date }
        desk.open(owner, api: api(server.carrier, business: owner.business.id))
        await desk.loadSetup()
        return desk
    }
    private func until(_ what: () -> Bool) async throws {
        for _ in 0..<300 where !what() { try await Task.sleep(for: .milliseconds(10)) }
        #expect(what())
    }
    private func ready(_ desk: PhotoDesk, _ count: Int = 2) async throws -> UUID {
        let photos = try (0..<count).map { _ in try MediaTests.photo() }
        let begun = desk.begin(photos.map { photo in { photo } })
        let id = try #require(begun)
        try await until { desk[id]?.sent == count }
        return id
    }
    private func number(_ sent: [(id: String, body: String, business: String?)]) -> Int { Set(sent.map(\.id)).count }

    @Test func readsTheAnswers() throws {
        let setup = try read("photo-setup", as: PhotoSetup.self)
        #expect(setup.on && setup.about == nil && !setup.demo && setup.most == 20 && setup.channels.filter(\.chosen).map(\.identifier).sorted() == ["facebook", "instagram"])
        #expect(setup.batches.map(\.posts) == [1, 3] && setup.batches[0].replaces == setup.batches[1].id)
        let done = try read("photo-done", as: PhotoAnswer.self)
        let result = PhotoResult(answers: [done])
        #expect(result.planned.map(\.post.key) == ["p2", "p3", "p4"] && result.needsYou.map(\.post.key) == ["p1", "p5"] && result.canUndo && result.goneOut == 0)
        #expect(result.needsYou.map { $0.post.held?.question } == [false, true])
        let both = PhotoResult(answers: try ["photo-again", "photo-answer"].map { try read($0, as: PhotoAnswer.self) })
        #expect(both.first.again == [both.answers[1].id] && both.answers[1].replaces == both.id && both.planned.count == 4 && both.needsYou.count == 1)
        let undone = try read("photo-undone", as: PhotoAnswer.self)
        #expect(undone.state == .undone && undone.gone == 0 && undone.still == 0 && !PhotoResult(answers: [undone]).canUndo)
        let still = PhotoResult(answers: [try read("photo-still", as: PhotoAnswer.self)])
        #expect(still.still == 1 && still.state == .undone && !still.canUndo)
        #expect(try read("photo-writing", as: PhotoAnswer.self).state == .writing)
        let off: PhotoSetup = try API.read(Data(#"{"on":false}"#.utf8))
        #expect(!off.on)
    }

    @Test func aWordWeDontKnowIsNeverSent() throws {
        let answer: PhotoAnswer = try API.read(Data(#"{"id":"1","state":"done","photos":1,"posts":[{"key":"k","photos":[],"held":null,"channels":[{"id":"a","name":"A","identifier":"x","state":"levitating"}]}]}"#.utf8))
        #expect(answer.posts[0].channels[0].state == .unknown && PhotoResult(answers: [answer]).goneOut == 0)
    }

    @Test func nothingIsAskedForBeforeTheButton() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        try await Task.sleep(for: .milliseconds(50))
        #expect(server[\.uploads] == 2 && server[\.sent.count] == 0 && desk[id]?.press == nil)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server[\.sent.count] == 1)
        let body = try #require(server.state.withLock { $0.sent.first?.body })
        // only channels that can be used, the usual pace, and the photos in the order they were chosen
        #expect(body.contains(#""channels":["a"]"#) && body.contains(#""everyDays":2"#))
        #expect(try #require(body.range(of: #""id":"m1""#)).lowerBound < #require(body.range(of: #""id":"m2""#)).lowerBound)
        // nothing to clear up but the note of it
        #expect(try FileManager.default.contentsOfDirectory(atPath: store.file("", of: id).path(percentEncoded: false)) == ["batch.json"])
    }

    @Test func aLostAnswerNeverMakesTwo() async throws {
        server.set { $0.next = [.lostAnswer] }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server[\.known.count] == 1 && server[\.sent.count] == 1)
    }

    @Test func anAnswerThatBreaksOffIsAskedForAgain() async throws {
        server.set { $0.next = [.halfAnswer] }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(desk[id]?.refusal == nil && server[\.known.count] == 1 && server[\.sent.count] == 1 && server[\.looked] >= 1)
    }

    @Test func whatNeverArrivedIsSentAgainWordForWord() async throws {
        server.set { $0.next = [.neverArrives, .neverArrives] }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        desk.change(id) { $0.note = "Too late" }
        try await until { desk[id]?.landed == true }
        let bodies = server.state.withLock { $0.sent.map(\.body) }
        #expect(bodies.count == 3 && Set(bodies).count == 1 && !bodies[0].contains("Too late"))
        #expect(server[\.known.count] == 1)
    }

    @Test func goesOnAfterTheAppWasClosed() async throws {
        server.set { $0.next = Array(repeating: .neverArrives, count: 500) }
        let first = await desk()
        first.zone = { TimeZone(identifier: "Europe/London")! }
        let id = try await ready(first)
        first.press(id)
        try await until { first.troubles[id] == .offline }
        let name = try #require(first[id]?.press?.id)
        first.close()
        server.set { $0.next = [] }

        let second = await desk()
        second.zone = { TimeZone(identifier: "America/New_York")! }
        await second.refresh()
        #expect(second.resumed.contains(id) || second[id]?.landed == true)
        try await until { second[id]?.landed == true }
        // the time zone it was pressed in stays with it
        #expect(second[id]?.press?.zone == "Europe/London" && server.state.withLock { $0.sent.allSatisfy { $0.body.contains(#""timezone":"Europe\/London""#) || $0.body.contains(#""timezone":"Europe/London""#) } })
        // the photos that were there already weren't sent again
        #expect(server[\.uploads] == 2 && server.state.withLock { Array($0.known.keys) } == [name])
    }

    @Test func afterADayItAsksAgain() async throws {
        server.set { $0.next = Array(repeating: .neverArrives, count: 500) }
        let first = await desk()
        let id = try await ready(first)
        first.press(id)
        try await until { first.troubles[id] == .offline }
        let old = try #require(first[id]?.press?.id)
        first.close()
        server.set { $0.next = []; $0.sent = [] }

        let second = await desk(at: .now.addingTimeInterval(25 * 3600))
        await second.refresh()
        try await until { second[id]?.refusal != nil }
        #expect(server[\.sent.count] == 0 && second[id]?.press == nil)
        second.press(id)
        try await until { second[id]?.landed == true }
        #expect(server.state.withLock { $0.known.keys.first } != old && server[\.known.count] == 1)
    }

    @Test func afterADayWhatDidArriveIsShown() async throws {
        server.set { $0.next = [.lostAnswer] }
        let first = await desk()
        let id = try await ready(first)
        first.pause = { _ in try await Task.sleep(for: .seconds(60)) }
        first.press(id)
        try await until { first.troubles[id] == .offline }
        first.close()
        let second = await desk(at: .now.addingTimeInterval(25 * 3600))
        await second.refresh()
        try await until { second[id]?.landed == true }
        #expect(server[\.sent.count] == 1)
    }

    @Test func aMissingPhotoGoesUpAgainWithANewName() async throws {
        server.set { $0.refusal = (400, #"{"message":"A photo is missing."}"#) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.refusal == "A photo is missing." && desk[id]?.press == nil && desk[id]?.isReady == true && server[\.sent.count] == 1)
        server.set { $0.refusal = nil }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server[\.uploads] == 4 && number(server.state.withLock { $0.sent }) == 2 && server[\.known.count] == 1)
    }

    @Test(arguments: [(403, "Your plan has no posts left this month."), (429, "Three are being written already.")])
    func aNoIsShownAndKeepsThePhotos(_ status: Int, _ words: String) async throws {
        server.set { $0.refusal = (status, #"{"message":"\#(words)"}"#) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        try await Task.sleep(for: .milliseconds(50))
        #expect(desk[id]?.refusal == words && desk[id]?.sent == 2 && server[\.sent.count] == 1)
    }

    @Test func switchedOffMeanwhileKeepsThePhotos() async throws {
        server.set { $0.refusal = (404, #"{"message":"Not found"}"#) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.refusal?.contains("Not found") == false && desk[id]?.photos.count == 2)
    }

    @Test func aTakenNameIsLookedAtAndNeverSentAgainByItself() async throws {
        server.set { $0.refusal = (409, #"{"message":"Conflict"}"#) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        try await Task.sleep(for: .milliseconds(50))
        #expect(server[\.sent.count] == 1 && server[\.looked] == 1 && desk[id]?.press == nil)
    }

    @Test func neverUnderAnotherPersonAndAlwaysForItsOwnBusiness() async throws {
        server.set { $0.next = Array(repeating: .neverArrives, count: 500) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk.troubles[id] == .offline }
        desk.close()
        server.set { $0.next = []; $0.sent = [] }

        // someone else on the same phone
        let other = await self.desk(Owner(person: "someone else", business: owner.business))
        await other.refresh()
        try await Task.sleep(for: .milliseconds(80))
        #expect(other.batches.isEmpty && server[\.sent.count] == 0)

        // the same person, looking at their other business
        let back = await self.desk(Owner(person: "me", business: Business(id: "second", name: "Second")))
        await back.refresh()
        try await until { back[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.map(\.business) } == ["b"] && back.unsent.isEmpty && back.writing.isEmpty)
    }

    @Test func aPhotoThatWontOpenIsLeftOut() async throws {
        let desk = await desk()
        let good = try MediaTests.photo(), bad = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).jpg")
        try Data("not a photo".utf8).write(to: bad)
        let begun = desk.begin([{ good }, { bad }])
        let id = try #require(begun)
        try await until { desk[id]?.sent == 1 }
        #expect(desk[id]?.photos.count == 1 && desk.leftOut[id] == 1)
    }

    @Test func whatTheBusinessDoesIsAskedWhenItIsntKnown() async throws {
        server.set { $0.about = #"{"question":"What does your business do?","max":300}"# }
        let desk = await desk()
        let id = try await ready(desk)
        #expect(desk[id].map(desk.missing) == .about)
        desk.press(id)
        #expect(desk[id]?.press == nil)
        desk.change(id) { $0.about = "We fit bathrooms" }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent[0].body.contains(#""about":"We fit bathrooms""#) })
    }

    @Test func aHeldOneIsSentAgainWithWordsInItsPlace() async throws {
        let desk = await desk()
        server.set { $0.ready["old"] = #"{"id":"old","state":"done","photos":2,"again":[],"posts":[{"key":"p1","photos":[],"channels":[{"id":"a","name":"A","identifier":"x","postId":"1","date":"2027-01-02T09:00:00Z","state":"scheduled"}]},{"key":"p2","photos":[],"channels":[],"held":{"reason":"What is it?","question":true}}]}"# }
        await desk.reload("old")
        let id = try #require(desk.begin(again: [PostMedia(id: "m9", path: "https://example.test/9.jpg")], replaces: .init(batch: "old", post: "p2"), question: "What is it?"))
        #expect(desk[id].map(desk.missing) == .words)
        desk.change(id) { $0.note = "A new boiler" }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let body = try #require(server.state.withLock { $0.sent.first?.body })
        #expect(server[\.uploads] == 0 && body.contains(#""replaces":{"batch":"old","post":"p2"}"#) && body.contains(#""note":"A new boiler""#))
        // where and how often are the first batch's
        #expect(!body.contains("channels") && !body.contains("everyDays") && !body.contains("askPeople"))
        // it is shown in the first one, in place of the question
        let new = try #require(desk[id]?.press?.id), result = try #require(desk.result("old"))
        #expect(desk.led[id] == "old" && result.writing == 1 && result.needsYou.isEmpty && result.answers.map(\.id) == ["old", new])
    }

    // As the website does since 28/12/2026

    private func result(_ answers: String...) throws -> PhotoResult {
        PhotoResult(answers: try answers.map { try API.read(Data($0.utf8)) })
    }
    private func post(_ key: String, _ channels: String...) -> String { #"{"key":"\#(key)","photos":[],"channels":[\#(channels.joined(separator: ","))]}"# }
    private func place(_ id: String, _ kind: String, _ state: String, date: String? = nil, text: String = "W", problem: String? = nil) -> String {
        func or(_ text: String?) -> String { text.map { "\"\($0)\"" } ?? "null" }
        return #"{"id":"\#(id)","name":"Page \#(id)","identifier":"\#(kind)","state":"\#(state)","text":"\#(text)","date":\#(or(date)),"postId":\#(date == nil ? "null" : "\"p\""),"problem":\#(or(problem))}"#
    }
    private func names(_ all: [any Spot]) -> Names { Names(kinds: ["x": "Facebook", "y": "Instagram"], all: all) }
    nonisolated private static let first = #"{"id":"old","state":"done","photos":2,"again":[],"posts":[{"key":"p1","photos":[],"channels":[{"id":"a","name":"A","identifier":"x","postId":"1","date":"2027-01-02T09:00:00Z","state":"scheduled"}]},{"key":"p2","photos":[],"channels":[],"held":{"reason":"What is it?","question":true}}]}"#
    private static let ninth = PostMedia(id: "m9", path: "https://example.test/9.jpg")

    @Test func everyChannelIsNamedBeforeTheFirstPress() throws {
        let channels = try result(#"{"id":"1","state":"done","posts":[\#(post("p", place("a", "x", "waiting"), place("b", "y", "waiting"), place("c", "t", "waiting")))]}"#).first.posts[0].channels
        let names = Names(kinds: ["x": "Facebook", "y": "Instagram", "t": "Telegram"], all: channels)
        #expect(names.listed(channels) == "Facebook, Instagram and Telegram" && names.listed([channels[0]]) == "Facebook")
    }

    @Test func whatWasLeftOutIsNoQuestion() async throws {
        let held = #""photos":[],"channels":[],"held":"#
        let both = try result(
            #"{"id":"1","state":"done","again":["2"],"posts":[{"key":"p1",\#(held){"reason":"A child can be seen.","question":false}},{"key":"p2",\#(held){"reason":"Nearly the same.","question":true,"unused":true}}]}"#,
            #"{"id":"2","state":"done","replaces":"1","posts":[{"key":"p1",\#(held){"reason":"Press Schedule.","question":false,"unused":true}}]}"#)
        #expect(both.unused.map(\.id) == ["1 p2"])
        // the post of an answer waits for a yes, whatever it is called
        #expect(both.needsYou.map(\.id) == ["1 p1", "2 p1"] && PhotoWords.title(both) == "2 posts need a quick look" && !both.noneYet)

        // and it may go without a word more
        server.set { $0.ready["old"] = Self.first }
        let desk = await desk()
        let id = try #require(desk.begin(again: [Self.ninth], replaces: .init(batch: "old", post: "p2"), question: "Nearly the same.", isOptional: true))
        #expect(try desk.missing(#require(desk[id])) == nil)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.first?.body.contains("note") } == false)
    }

    private func asked(_ questions: Bool..., more: String? = nil, again: String = "") throws -> PhotoResult {
        let posts = questions.enumerated().map { #"{"key":"p\#($0.offset)","photos":[],"channels":[],"held":{"reason":"R","question":\#($0.element)}}"# } + [more].compactMap(\.self)
        return try result(#"{"id":"1","state":"done","again":[\#(again)],"posts":[\#(posts.joined(separator: ","))]}"#)
    }

    @Test func saysWhatThePhotosNeedWhenNothingCouldBeScheduled() throws {
        let all = [try asked(true, true), try asked(true, false), try asked(true), try asked(false)]
        #expect(all.map(PhotoWords.title) == ["2 posts need a quick answer", "2 posts need a quick look", "1 post needs a quick answer", "1 post needs a quick look"])
        #expect(all.map(PhotoWords.asks) == all.map(PhotoWords.title) && all.allSatisfy(\.noneYet))
    }

    @Test func onlyWhatWasNeverScheduledIsLeftOutAllAtOnce() throws {
        func offers(_ result: PhotoResult, leaves: Bool, undoes: Bool) -> Bool { result.canLeaveAll == leaves && result.canUndo == undoes }
        #expect(try offers(asked(true, true), leaves: true, undoes: false))
        #expect(try offers(asked(true, false), leaves: true, undoes: false))
        // that one has a button of its own
        #expect(try offers(asked(true), leaves: false, undoes: false))
        let scheduled = try asked(true, true, more: post("p", place("a", "x", "scheduled")))
        #expect(offers(scheduled, leaves: false, undoes: true))
        // it may go out again
        for state in ["sent", "removed"] { #expect(try offers(asked(true, true, more: post("p", place("a", "x", state))), leaves: false, undoes: false), "\(state)") }
        // an answer that didn't load may be scheduled
        #expect(try offers(asked(true, true, again: #""2""#), leaves: false, undoes: true))
        let leave = PhotoWords.undo(try asked(true, true)), undo = PhotoWords.undo(scheduled)
        #expect([leave.button, leave.title, leave.yes] == ["Leave them all out", "Leave out all of these?", "Yes, leave them out"])
        #expect([undo.button, undo.title, undo.yes] == ["Undo all", "Take them all off your calendar?", "Yes, undo all"])
    }

    @Test func thePostOfAnAnswerWaitsForAYes() throws {
        let both = try result(
            #"{"id":"1","state":"done","again":["2"],"posts":[]}"#,
            #"{"id":"2","state":"done","replaces":"1","posts":[{"key":"p1","photos":[],"channels":[{"id":"a","name":"A","identifier":"x","state":"waiting","text":"W"}],"held":{"reason":"Here’s your post.","question":false}}]}"#)
        #expect(both.needsYou.count == 1 && both.planned.isEmpty)
        #expect(PhotoWords.title(PhotoResult(answers: Array(both.answers.dropFirst()))) == "This one isn’t scheduled yet")
        #expect(PhotoWords.create(isAnswer: true, askAll: false) == "Write my post" && !PhotoWords.afterwards(isAnswer: true, askAll: false).contains("undo"))
    }

    @Test func everyPostCanWaitForAYes() async throws {
        server.set { $0.extra = #""askAll":false,"#; $0.next = [.neverArrives] }
        let desk = await desk()
        let id = try await ready(desk)
        #expect(desk[id].map(desk.askAll) == false)
        desk.change(id) { $0.askAll = true }
        desk.press(id)
        // it is part of what they said yes to
        #expect(store.kept(id)?.press?.askAll == true)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.allSatisfy { $0.body.contains(#""askAll":true"#) } })
        #expect(PhotoWords.create(isAnswer: false, askAll: true) == "Create my posts" && PhotoWords.afterwards(isAnswer: false, askAll: true) == "You’ll read every post before it is scheduled.")
        #expect(PhotoWords.often(1, from: nil, askAll: true) == "A post a day, from your next free day, once you’ve said yes to each")
    }

    @Test func aServerThatDoesntKnowThatChoiceIsntSentIt() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        desk.change(id) { $0.askAll = true }
        #expect(try desk.askAll(of: #require(desk[id])) == nil)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.first?.body.contains("askAll") } == false)
    }

    @Test func whatTheNoteSaidAndNoPostDoesIsTold() throws {
        func batch(_ id: String, _ text: String, _ more: String = "") -> String { #"{"id":"\#(id)","state":"done",\#(more)"posts":[\#(post("p1", place("a", "x", "scheduled", text: text)))]}"# }
        let said = #""unsaid":["3 January","2 pm","St John’s"],"again":["2"],"#
        #expect(try result(batch("1", "At St Johns", said), batch("2", #"Until 3\nJANUARY"#)).unsaid == ["2 pm"])
        #expect(try result(batch("1", "Hello", said)).unsaid == ["3 January", "2 pm", "St John’s"])
        #expect(try result(batch("1", "Hello")).unsaid.isEmpty)
        #expect(PhotoWords.unsaid(["a", "b", "c"], anyScheduled: true) == "None of these posts mentions “a”, “b” or “c”, which was in your note. If one should, change it in your calendar.")
        #expect(PhotoWords.unsaid(["2 pm"], anyScheduled: false) == "None of these posts mentions “2\u{a0}pm”, which was in your note. If one should, you can change it in your calendar once it’s scheduled.")
    }

    @Test func aChosenChannelThatStoppedWorkingStaysChosen() async throws {
        server.set { $0.stopped = true }
        let desk = await desk()
        let id = try await ready(desk)
        func batch() throws -> PhotoBatch { try #require(desk[id]) }
        #expect(try desk.channels(of: batch()) == ["a", "b"] && desk.missing(batch()) == nil)
        #expect(PhotoWords.wontGo("B", "It was disconnected") == "These posts won’t go to B. It was disconnected.")
        let shop = try #require(desk.setup?.channels.first), names = Names(kinds: [shop.identifier: "Facebook"], all: [])
        #expect(PhotoWords.wontGo(names.label(shop), "Needs connecting again") == "These posts won’t go to \(shop.name) on Facebook. Needs connecting again.")
        // with nothing else they are asked, and none is picked for them
        desk.change(id) { $0.channels = ["b"] }
        #expect(try desk.missing(batch()) == .channels)
        desk.press(id)
        #expect(try batch().press == nil)
        desk.change(id) { $0.channels = ["b", "a"] }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.first?.body.contains(#""channels":["a","b"]"#) } == true)
    }

    @Test func theFirstDayIsOnlySaidWhenItIsKnown() async throws {
        let today = try #require(When().day("2026-12-28")).addingTimeInterval(12 * 60 * 60)
        func from(_ next: String, _ edit: (inout PhotoBatch) -> Void = { _ in }) async -> Date? {
            server.set { $0.extra = #""next":\#(next),"# }
            let desk = await desk(at: today)
            var batch = PhotoBatch(person: "me", business: "b")
            edit(&batch)
            return desk.from(batch)
        }
        let day = try #require(await from(#""2026-12-29""#))
        #expect(PhotoWords.often(1, from: day, askAll: false) == "A post a day, from Tue 29 Dec")
        #expect(PhotoWords.often(2, from: nil, askAll: false) == "A post every other day, from your next free day")
        #expect(await from(#""2026-12-29""#) { $0.everyDays = 1 } == nil)
        #expect(await from(#""2026-12-29""#) { $0.channels = ["a", "b"] } == nil)
        // as it was after all
        #expect(await from(#""2026-12-29""#) { $0.channels = ["a"]; $0.everyDays = 2 } == day)
        // kept on the phone since then, not there, or nothing we can read
        for next in [#""2026-12-28""#, "null", #""soon""#] { #expect(await from(next) == nil, "\(next)") }
    }

    /// Pressed, sent and never answered, and then taken back to change something.
    private func unanswered(_ desk: PhotoDesk, _ id: UUID, _ trick: PhotoServer.Trick) async throws -> String {
        server.set { $0.next = [trick]; $0.deaf = true }
        desk.press(id)
        try await until { desk.troubles[id] == .offline }
        let name = try #require(desk[id]?.press?.id)
        desk.takeBack(id)
        server.set { $0.deaf = false }
        #expect(desk[id]?.press == nil && desk[id]?.before?.press.id == name && !desk.isUnfinished)
        return name
    }

    @Test(arguments: [PhotoServer.Trick.lostAnswer, .neverArrives])
    fileprivate func nothingChangedIsTheSameBatch(_ trick: PhotoServer.Trick) async throws {
        let desk = await desk()
        let id = try await ready(desk), name = try await unanswered(desk, id, trick)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { Array($0.known.keys) } == [name] && desk.led[id] == name)
        #expect(server[\.sent.count] == (trick == .lostAnswer ? 1 : 2))
    }

    @Test func somethingChangedTakesThePlaceOfTheOneThatArrived() async throws {
        let desk = await desk()
        let id = try await ready(desk), name = try await unanswered(desk, id, .lostAnswer)
        desk.change(id) { $0.note = "Two days" }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server[\.sent.count] == 2 && server.state.withLock { $0.sent.last?.body.contains(#""instead":"\#(name)""#) } == true)
        let new = try #require(desk[id]?.press?.id)
        #expect(new != name && desk.led[id] == new)
    }

    @Test func somethingChangedIsNewWhenNothingHadArrived() async throws {
        let desk = await desk()
        let id = try await ready(desk), name = try await unanswered(desk, id, .neverArrives)
        try desk.remove(#require(desk[id]?.photos.first?.id), from: id)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.last?.body.contains("instead") } == false && server.state.withLock { $0.known[name] } == nil && server[\.known.count] == 1)
    }

    @Test func theFirstTryStandsWhenTheChangedOneIsRefused() async throws {
        let desk = await desk()
        let id = try await ready(desk), name = try await unanswered(desk, id, .lostAnswer)
        desk.change(id) { $0.everyDays = 7 }
        server.set { $0.refusal = (409, #"{"message":"Some posts from your first try have been changed."}"#) }
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.refusal == "Some posts from your first try have been changed. Your first try still stands: see “Your last photos”.")
        // as it was before: that one is shown
        server.set { $0.refusal = nil }
        desk.change(id) { $0.everyDays = nil }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(desk.led[id] == name && server[\.sent.count] == 2)
    }

    @Test func oneThatFailedDoesntStand() async throws {
        let desk = await desk()
        let id = try await ready(desk), name = try await unanswered(desk, id, .lostAnswer)
        server.set { $0.ready[name] = #"{"id":"\#(name)","state":"failed","photos":2,"posts":[]}"#; $0.refusal = (402, #"{"message":"No posts left."}"#) }
        desk.change(id) { $0.note = "Two days" }
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.refusal == "No posts left.")
    }

    @Test func aQuestionIsAnsweredOnce() async throws {
        server.set { $0.ready["old"] = Self.first }
        let desk = await desk()
        await desk.reload("old")
        let id = try #require(desk.begin(again: [Self.ninth], note: "A boiler", replaces: .init(batch: "old", post: "p2"), question: "What is it?"))
        _ = try await unanswered(desk, id, .lostAnswer)
        desk.change(id) { $0.note = "A blue boiler" }
        desk.press(id)
        try await until { desk.led[id] == "old" }
        #expect(server[\.sent.count] == 1)
    }

    @Test func postsAreInTheOrderTheyGoOutAnswersAmongThem() throws {
        let both = try result(
            #"{"id":"1","state":"done","again":["2"],"posts":[\#(post("a", place("a", "x", "failed"))),\#(post("b", place("a", "x", "scheduled", date: "2027-01-05T09:00:00.000Z"))),\#(post("c", place("a", "x", "sent", date: "2027-01-01T09:00:00.000Z")))]}"#,
            #"{"id":"2","state":"done","replaces":"1","posts":[\#(post("a", place("a", "x", "scheduled", date: "2027-01-03T09:00:00.000Z")))]}"#)
        #expect(both.planned.map(\.id) == ["1 c", "2 a", "1 b", "1 a"])
    }

    @Test func answersInTheShortListAreCountedByTheServer() async throws {
        server.set {
            $0.batches = #"[{"id":"one","replaces":null,"state":"done","photos":3,"posts":4,"needsYou":2}]"#
            $0.ready["one"] = #"{"id":"one","state":"done","photos":3,"again":["two"],"posts":[]}"#
            $0.ready["two"] = #"{"id":"two","state":"done","photos":1,"replaces":"one","posts":[]}"#
        }
        let desk = await desk()
        #expect(desk.waiting == 2 && PhotoWords.last(desk.waiting) == "Your last photos: 2 need you")
        await desk.reload("one")
        #expect(desk.past.map { PhotoWords.outcome($0) } == ["4 posts, 2 need you"])
        // not beside the card that says so
        #expect(desk.news == ["one"] && desk.waiting == 0)
    }

    @Test func anAnswerThatLandedIsFoundWithItsQuestion() async throws {
        server.set { $0.ready["old"] = Self.first }
        let before = await desk()
        await before.reload("old")
        let id = try #require(before.begin(again: [Self.ninth], note: "A boiler", replaces: .init(batch: "old", post: "p2"), question: "What is it?"))
        before.press(id)
        try await until { before[id]?.landed == true }
        let name = try #require(before[id]?.press?.id)
        before.close()
        server.set { $0.ready[name] = #"{"id":"\#(name)","state":"done","photos":1,"replaces":"old","posts":[{"key":"p1","photos":[],"channels":[],"held":{"reason":"Here’s your post.","question":false}}]}"# }
        // the short list says nothing about it
        let desk = await desk()
        await desk.refresh()
        #expect(desk.news == ["old"] && desk.result("old")?.needsYou.map(\.id) == ["\(name) p1"])
    }

    @Test func whereAPostDidntGetToAndWhy() throws {
        let off = "It is switched off."
        let one = post("a", place("a", "x", "scheduled", date: "2027-01-03T09:00:00.000Z"), place("b", "y", "failed", problem: "It is switched off"))
        let two = post("b", place("a", "x", "scheduled", date: "2027-01-04T09:00:00.000Z"), place("b", "y", "failed", text: "", problem: off), place("c", "x", "failed", problem: "Too long."))
        let result = try result(#"{"id":"1","state":"done","posts":[\#(one),\#(two)]}"#), posts = result.planned.map(\.post)
        let names = names(posts[1].channels)
        #expect(self.names(posts[0].channels).missed(posts[0]) == ["on Instagram. \(off)"])
        // two on one platform go by their own names
        #expect(names.missed(posts[1]) == ["on Instagram. \(off)", "on Page c. Too long."])
        #expect(names.told(result).map(\.why) == ["on Instagram. \(off)"] && names.told(result).map(\.count) == [2])
        #expect(PhotoWords.missed("on Instagram. \(off)", by: 2) == "2 posts aren’t scheduled on Instagram. \(off)")
        // one without words can't be tried again
        #expect(posts.map { $0.toRetry.map(\.id) } == [["b"], ["c"]] && PhotoWords.tryAgain(on: names.of(posts[1].toRetry)) == "Try Page c again")
        #expect(posts.map(names.more) == ["Read it in full", "Read it in full"])
        let own = try self.result(#"{"id":"1","state":"done","posts":[\#(post("a", place("a", "x", "scheduled", text: "One"), place("b", "y", "scheduled", text: "Two")))]}"#)
        #expect(self.names([]).more(own.first.posts[0]) == "Read the words for Facebook and Instagram")
        #expect(PhotoWords.read(for: ["Harbour Plumbing", "Harbour Plumbing Showroom"]) == "Read the words for each")
        let many = try self.result(#"{"id":"1","state":"done","posts":[\#(post("a", place("1", "x", "sent"), place("2", "x", "sent"), place("3", "x", "sent"), place("4", "x", "sent")))]}"#).first.posts[0].channels
        #expect(self.names(many).listed(many) == "4 channels" && self.names(many).listed(Array(many.prefix(2))) == "Page 1 and Page 2")
        #expect(self.names([many[0]]).listed([many[0]]) == "Facebook" && names.label(many[0]) == "Page 1 on Facebook")
    }

    @Test(arguments: [400, 402, 403, 404, 409, 429, 503])
    func theServersReasonsAreShownForOnePostToo(_ status: Int) async throws {
        server.set { $0.ready["one"] = #"{"id":"one","state":"done","photos":1,"posts":[{"key":"p1","photos":[],"channels":[],"held":{"reason":"R"}}]}"#; $0.no = (status, #"{"message":"Why not."}"#) }
        let desk = await desk()
        await desk.reload("one")
        await desk.act("one", "posts/p1/leave")
        #expect(desk.remarks["one"] == "Why not.")
        // switched off, it has none for the owner
        server.set { $0.no = (404, #"{"message":"Not found"}"#) }
        await desk.act("one", "undo")
        #expect(desk.remarks["one"] == Problem.unavailable.words)
    }

    @Test(arguments: [404, 409])
    func anAnswerToSomethingThatIsntWaitingLeadsBack(_ status: Int) async throws {
        server.set {
            $0.ready["old"] = #"{"id":"old","state":"done","photos":2,"again":[],"posts":[]}"#
            $0.refusal = (status, #"{"message":"These posts changed a moment ago. Please check them and try again."}"#)
        }
        let desk = await desk()
        let id = try #require(desk.begin(again: [PostMedia(id: "m9", path: "https://example.test/9.jpg")], note: "A boiler", replaces: .init(batch: "old", post: "p2")))
        desk.press(id)
        try await until { desk.led[id] == "old" && desk.answers["old"] != nil }
        try await Task.sleep(for: .milliseconds(50))
        #expect(desk[id] == nil && server[\.sent.count] == 1 && server[\.known.count] == 0)
        #expect(desk.remarks["old"] == "These posts changed a moment ago. Please check them and try again.")
    }

    @Test func answersCountWithTheirFirstBatch() async throws {
        let desk = await desk()
        await desk.refresh()
        let soon = Date.now.addingTimeInterval(5).ISO8601Format()
        func post(_ key: String, _ date: String) -> String { #"{"key":"\#(key)","photos":[],"held":null,"channels":[{"id":"a","name":"A","identifier":"x","postId":"1","date":"\#(date)","state":"scheduled"}]}"# }
        let first = #"{"id":"one","state":"done","photos":3,"again":["two"],"replaces":null,"first":"2027-01-03T09:00:00Z","posts":[\#(post("p1", "2027-01-03T09:00:00Z")),\#(post("p2", "2027-01-04T09:00:00Z"))]}"#
        let second = #"{"id":"two","state":"done","photos":1,"again":[],"replaces":"one","first":"2027-01-02T09:00:00Z","posts":[\#(post("p1", "2027-01-02T09:00:00Z"))]}"#
        server.set {
            $0.ready = ["one": first, "two": second]
            $0.batches = #"[{"id":"two","replaces":"one","state":"done","finishedAt":"\#(soon)","photos":1,"posts":1,"needsYou":0},{"id":"one","replaces":null,"state":"done","finishedAt":"2026-01-01T00:00:00Z","photos":3,"posts":2,"needsYou":1},{"id":"three","replaces":"long ago","state":"done","finishedAt":"2026-01-01T00:00:00Z","photos":1,"posts":1,"needsYou":0}]"#
        }
        await desk.refresh()
        let result = try #require(desk.result("one"))
        #expect(desk.news == ["one"] && result.planned.count == 3 && result.firstDate == ServerDate.parse("2027-01-02T09:00:00Z"))
        // one line for the two, and one of its own for the answer whose first batch isn't there any more
        #expect(desk.past.map(\.id) == ["one", "three"] && desk.past.map(\.posts) == [3, 1] && desk.past[0].needsYou == 1)
        desk.look(at: "one")
        #expect(desk.news.isEmpty && store.wasLooked(at: "two", for: owner))
        // undoing the first undoes both
        #expect(await desk.act("one", "undo") == nil)
        #expect(desk.answers["two"] == nil && desk.result("one")?.state == .undone)
    }

    @Test func anUndoThatDidntReachAllOfItCanBePressedAgain() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let name = try #require(desk[id]?.press?.id)
        server.set { $0.stuck = true }
        #expect(await desk.act(name, "undo") != nil)
        #expect(desk.remarks[name] == "We couldn’t take everything off your calendar. Please try again." && desk.result(name)?.still == 1 && desk.stuck.map(\.id) == [name])
        server.set { $0.stuck = false }
        #expect(await desk.act(name, "undo") == nil)
        #expect(desk.remarks[name] == nil && desk.result(name)?.still == 0 && desk.stuck.isEmpty)
    }

    @Test func nothingIsLeftOutOnceOneOfThemIsScheduled() async throws {
        let waits = #"{"key":"p1","photos":[],"channels":[],"held":{"reason":"R"}},{"key":"p2","photos":[],"channels":[],"held":{"reason":"R"}}"#
        let batches = ["", "," + post("p3", place("a", "x", "scheduled"))].map { #"{"id":"one","state":"done","photos":3,"again":[],"posts":[\#(waits)\#($0)]}"# }
        server.set { $0.ready["one"] = batches[0] }
        let desk = await desk()
        await desk.reload("one")
        #expect(desk.result("one")?.canLeaveAll == true)
        // on the website, with the question open here
        server.set { $0.ready["one"] = batches[1] }
        #expect(await desk.act("one", "undo") == .changed)
        #expect(desk.answers["one"]?.state == .done && desk.result("one")?.canUndo == true && desk.remarks["one"] == PhotoWords.changedMeanwhile)
        // seen, and asked in its own words
        #expect(await desk.act("one", "undo") == nil)
        #expect(desk.answers["one"]?.state == .undone && desk.remarks["one"] == nil)
    }

    @Test func whenNothingCanBeWrittenItSaysSo() async throws {
        server.set { $0.refusal = (503, #"{"statusCode":503,"message":"We can’t write posts just now."}"#) }
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.refusal == "We can’t write posts just now." && server[\.sent.count] == 1 && desk[id]?.photos.count == 2)
    }

    @Test func undoSaysHowManyHadGone() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let name = try #require(desk[id]?.press?.id)
        #expect(await desk.act(name, "undo") == nil)
        #expect(desk.answers[name]?.state == .undone && desk.answers[name]?.gone == 2 && desk.batches.isEmpty)
    }

    @Test func aFinishedOneIsNewsUntilItIsLookedAt() async throws {
        let desk = await desk()
        await desk.refresh()
        let soon = Date.now.addingTimeInterval(5).ISO8601Format()
        server.set {
            $0.batches = #"[{"id":"new","state":"done","finishedAt":"\#(soon)"},{"id":"old","state":"done","finishedAt":"2026-01-01T00:00:00Z"}]"#
            for id in ["new", "old"] { $0.known[id] = .init(body: "", business: "b", state: "done") }
        }
        var reads = 0
        desk.changed = { reads += 1 }
        await desk.refresh()
        await desk.refresh()
        #expect(desk.news == ["new"] && reads == 1)
        desk.look(at: "new")
        #expect(desk.news.isEmpty)
        let again = await self.desk()
        await again.refresh()
        #expect(again.news.isEmpty)
    }

    @Test func aYesInTheShareSheetIsNeverWrittenOver() async throws {
        server.set { $0.refusal = (503, "") }
        let sheet = await desk()
        let id = try await ready(sheet)
        let app = await desk()
        app.carryOn()
        #expect(app[id]?.press == nil)
        sheet.press(id)
        try await until { sheet.troubles[id] != nil }
        sheet.close()
        let yes = try #require(store.kept(id)?.press)
        // the app still has the one from before
        app.change(id) { $0.note = "Something else" }
        app.press(id)
        app.remove(try #require(app[id]?.photos.first?.id), from: id)
        app.throwAway(id)
        #expect(app[id]?.press?.id == yes.id && store.kept(id)?.press?.id == yes.id)
        #expect(store.kept(id)?.note == "" && store.kept(id)?.photos.count == 2)
        server.set { $0.refusal = nil }
        app.tryAgain(id)
        try await until { app[id]?.landed == true }
        #expect(server[\.known.count] == 1)
        // and one that has arrived stays so
        let late = await desk()
        late.carryOn()
        late.change(id) { $0.note = "Too late" }
        #expect(store.kept(id)?.landed == true && store.kept(id)?.note == "")
    }

    @Test func aPhotoThatDoesntComeCanBeLeftOut() async throws {
        let desk = await desk(), photo = try MediaTests.photo()
        desk.patience = .milliseconds(20)
        let begun = desk.begin([{ photo }, { try await Task.sleep(for: .seconds(60)); return nil }])
        let id = try #require(begun)
        try await until { desk.slow[id] != nil }
        #expect(desk[id]?.readied == 1 && desk[id].flatMap(desk.missing) == .photos)
        desk.goOnWithoutSlow(id)
        try await until { desk[id]?.sent == 1 }
        #expect(desk[id]?.photos.count == 1 && desk.slow.isEmpty && desk[id].flatMap(desk.missing) == nil)
    }

    @Test func moreCanBeAddedUntilTheButtonIsPressed() async throws {
        let desk = await desk(), photos = try (0..<14).map { _ in try MediaTests.photo() }
        let begun = desk.begin([{ photos[0] }])
        let id = try #require(begun)
        try await until { desk[id]?.sent == 1 }
        desk.add([{ photos[1] }, { photos[2] }], to: id)
        try await until { desk[id]?.sent == 3 }
        #expect(desk[id].map(desk.room) == 7 && store.kept(id)?.photos.count == 3)
        // no more than the server takes
        desk.add(photos[3...].map { photo in { photo } }, to: id)
        try await until { desk[id]?.sent == 10 }
        #expect(desk[id]?.photos.count == 10 && desk[id].map(desk.room) == 0)
        desk.remove(try #require(desk[id]?.photos.first?.id), from: id)
        desk.press(id)
        #expect(desk[id].map(desk.room) == 0)
        desk.add([{ photos[13] }], to: id)
        #expect(desk[id]?.photos.count == 9)
    }

    // MARK: What the reviewers found

    @Test func anAnswerForOneBusinessIsNeverKeptUnderAnother() async throws {
        server.set {
            $0.ready["one"] = #"{"id":"one","organizationId":"b","state":"done","photos":1,"posts":[]}"#
            $0.ready["wrong"] = #"{"id":"wrong","organizationId":"someone else's","state":"done","photos":1,"posts":[]}"#
        }
        let desk = await desk()
        await desk.reload("wrong")
        #expect(desk.answers.isEmpty)
        server.set { $0.slow = true }
        let late = Task { await desk.act("one", "posts/p1/leave") }, read = Task { await desk.refresh() }
        try await Task.sleep(for: .milliseconds(30))
        desk.open(Owner(person: "me", business: Business(id: "second", name: "Second")), api: api(server.carrier, business: "second"))
        server.set { $0.slow = false }
        #expect(await late.value == nil)
        await read.value
        #expect(desk.answers.isEmpty && desk.remarks.isEmpty && desk.news.isEmpty)
    }

    @Test func whatIsntThereAnyMoreIsntFollowed() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(desk.writing.count == 1)
        server.set { $0.known = [:] }
        try await until { desk.writing.isEmpty }
        #expect(desk[id] == nil)
    }

    @Test func nothingIsFollowedWhileTheAppIsClosed() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        desk.isVisible = false
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let looked = server[\.looked]
        try await Task.sleep(for: .milliseconds(60))
        #expect(server[\.looked] == looked && desk.writing.count == 1)
        desk.isVisible = true
        try await until { server[\.looked] > looked }
    }

    @Test func aFullPhoneStopsAndNeverGoesRound() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        let folder = store.file("", of: id).path(percentEncoded: false)
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder)
        desk.press(id)
        #expect(desk[id]?.press == nil && desk.troubles[id] == .full && server[\.sent.count] == 0)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
        server.set { $0.slow = true }
        desk.press(id)
        try await Task.sleep(for: .milliseconds(30))
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder)
        server.set { $0.slow = false }
        try await until { desk.troubles[id] == .full }
        try await Task.sleep(for: .milliseconds(60))
        #expect(desk[id]?.landed == false && server[\.sent.count] == 1)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: folder)
        desk.tryAgain(id)
        try await until { desk[id]?.landed == true }
        #expect(server[\.known.count] == 1 && server[\.sent.count] == 1)
    }

    @Test func aFullPhoneIsntABadPhoto() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder.path(percentEncoded: false))
        do {
            _ = try await MediaFile.prepare(try MediaTests.photo(), in: folder)
            Issue.record("It can't be written there")
        } catch { #expect(Problem(error) == .full) }
        #expect(Problem(CocoaError(.fileReadNoSuchFile)) == .unreadable && Problem(URLError(.timedOut)) == .unavailable && Problem(URLError(.notConnectedToInternet)) == .offline)
    }

    @Test func photosForALostBusinessAreGivenBack() async throws {
        server.set { $0.next = Array(repeating: .neverArrives, count: 500) }
        let first = await desk()
        let id = try await ready(first)
        first.press(id)
        try await until { first.troubles[id] == .offline }
        first.close()
        server.set { $0.next = []; $0.sent = []; $0.gone = ["b"] }
        let desk = await desk(Owner(person: "me", business: Business(id: "second", name: "Second")))
        var told = 0
        desk.refused = { _ in told += 1 }
        await desk.refresh()
        try await until { desk[id]?.refusal != nil }
        #expect(desk[id]?.press == nil && told == 1 && server[\.sent.count] == 0)
        await desk.refresh()
        try await until { desk[id]?.sent == 2 }
        #expect(desk.unsent.map(\.id) == [id] && desk[id]?.refusal?.contains("no longer have access") == true)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.map(\.business) } == ["second"])
    }

    @Test func aYesIsNeverTakenAlongToAnotherBusiness() async throws {
        let desk = await desk()
        let photo = try MediaTests.photo()
        server.set { $0.gone = ["b"] }
        let id = try #require(desk.begin([{ photo }]))
        try await until { desk[id]?.isReady == true && desk[id]?.business == "" }
        // still under the one that was lost
        #expect(try desk.missing(#require(desk[id])) == .setup)
        desk.press(id)
        #expect(desk[id]?.press == nil)
        // one that was written down with a yes before this was put right
        var old = PhotoBatch(person: "me", business: "")
        old.photos = [.init(uploaded: PostMedia(id: "m9", path: "https://example.test/9.jpg"))]
        old.press = .init(id: "p", at: .now, zone: "Europe/London", about: nil, channels: nil, everyDays: nil, askPeople: nil)
        try store.keep(old)
        desk.open(Owner(person: "me", business: Business(id: "second", name: "Second")), api: api(server.carrier, business: "second"))
        await desk.refresh()
        try await until { desk[id]?.sent == 1 }
        try await Task.sleep(for: .milliseconds(50))
        #expect(Set(desk.unsent.map(\.id)) == [id, old.id] && desk.batches.allSatisfy { $0.press == nil } && server[\.sent.count] == 0)
        desk.press(id)
        try await until { desk[id]?.landed == true }
        #expect(server.state.withLock { $0.sent.map(\.business) } == ["second"])
    }

    @Test func anAnswerThatCameTooLateWhileNobodyLookedIsKeptWithTheReason() async throws {
        server.set {
            $0.ready["old"] = #"{"id":"old","state":"done","photos":2,"again":[],"posts":[]}"#
            $0.refusal = (409, #"{"message":"That one isn’t waiting any more."}"#)
        }
        let first = await desk()
        first.isVisible = false
        var told: [UUID] = []
        first.refused = { told.append($0.id) }
        let id = try #require(first.begin(again: [PostMedia(id: "m9", path: "https://example.test/9.jpg")], note: "A boiler", replaces: .init(batch: "old", post: "p2"), question: "What is it?"))
        first.press(id)
        try await until { !told.isEmpty }
        #expect(told == [id])
        first.close()
        let desk = await desk()
        await desk.refresh()
        #expect(desk[id]?.note == "A boiler" && desk[id]?.refusal == "That one isn’t waiting any more." && desk[id]?.press == nil)
        #expect(desk.unsent.map(\.id) == [id] && server[\.sent.count] == 1)
        // now they are looking: back to the first batch
        desk.press(id)
        try await until { desk.led[id] == "old" }
        #expect(desk[id] == nil)
    }

    @Test func photosThatDidntFitAreStillThereAfterMakingRoom() async throws {
        let desk = await desk()
        let photo = try MediaTests.photo(), root = store.root.path(percentEncoded: false)
        try FileManager.default.createDirectory(at: store.root, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: root)
        let id = try #require(desk.begin([{ photo }]))
        #expect(desk.troubles[id] == .full)
        desk.tryAgain(id)
        #expect(desk.troubles[id] == .full)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: root)
        await desk.refresh()
        #expect(desk[id]?.photos.count == 1)
        desk.tryAgain(id)
        #expect(store.has(id))
        try await until { desk[id]?.sent == 1 }
        #expect(desk.troubles[id] == nil)
    }

    @Test func aPhotoThatCouldntBeWrittenDownCanBeTriedAgain() async throws {
        let desk = await desk(), store = store
        let first = try MediaTests.photo(), second = try MediaTests.photo()
        var tries = 0, kept = Data(), list = URL.temporaryDirectory
        let id = try #require(desk.begin([{
            tries += 1
            guard tries == 1 else { return second }
            // no room for the list, only for the photo
            kept = try Data(contentsOf: list)
            try FileManager.default.removeItem(at: list)
            try FileManager.default.createDirectory(at: list.appending(path: "full"), withIntermediateDirectories: true)
            return first
        }]))
        list = store.file("batch.json", of: id)
        try await until { desk.troubles[id] == .full }
        #expect(try FileManager.default.contentsOfDirectory(atPath: store.file("", of: id).path(percentEncoded: false)) == ["batch.json"])
        try FileManager.default.removeItem(at: list)
        try kept.write(to: list)
        desk.tryAgain(id)
        try await until { desk[id]?.sent == 1 }
        #expect(tries == 2)
        // nor does one that was left there by an older app stand in the way
        try store.take(try MediaTests.photo(), as: "in.jpg", for: id)
        try store.take(try MediaTests.photo(), as: "in.jpg", for: id)
        #expect(Problem(CocoaError(.fileWriteFileExists)) != .full && Problem(CocoaError(.fileWriteOutOfSpace)) == .full)
    }

    @Test func aYesTakenBackInTheOtherIsNeverSent() async throws {
        server.set { $0.next = [.neverArrives]; $0.deaf = true }
        let app = await desk(), sheet = await desk()
        let id = try await ready(app)
        sheet.carryOn()
        app.press(id)
        // no signal: it was tried once, and is being looked for
        try await until { app.troubles[id] == .offline }
        sheet.takeBack(id)
        #expect(sheet[id]?.press == nil && sheet[id]?.before != nil)
        server.set { $0.deaf = false }
        try await until { app[id]?.press == nil }
        try await Task.sleep(for: .milliseconds(60))
        #expect(server[\.sent.count] == 1 && server[\.known.count] == 0)
        #expect(store.kept(id)?.press == nil && store.kept(id)?.before != nil)
    }

    @Test func aYesTakenBackWhileItIsLookedForIsNeverSent() async throws {
        let desk = await desk()
        server.set { $0.next = [.neverArrives]; $0.whileLooking = { [desk] in for batch in desk.unsent { desk.takeBack(batch.id) } } }
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.press == nil && desk[id]?.before != nil }
        try await Task.sleep(for: .milliseconds(60))
        #expect(server[\.sent.count] == 1 && server[\.known.count] == 0)
        #expect(desk[id]?.press == nil && store.kept(id)?.press == nil)
    }

    @Test func changesThatWaitedOverADaySayTheFirstTryStands() async throws {
        let first = await desk()
        let id = try await ready(first)
        _ = try await unanswered(first, id, .lostAnswer)
        first.change(id) { $0.note = "Two days" }
        server.set { $0.deaf = true }
        first.press(id)
        try await until { first.troubles[id] == .offline }
        first.close()
        server.set { $0.deaf = false }
        let second = await desk(at: .now.addingTimeInterval(25 * 3600))
        await second.refresh()
        try await until { second[id]?.refusal != nil }
        #expect(second[id]?.refusal == "There was no connection for over a day, so your changes weren’t sent. Do you still want them? Your first try still stands: see “Your last photos”.")
        #expect(server[\.sent.count] == 1)
    }

    @Test func whatTheAppSentCanBeStoppedInTheShareSheet() async throws {
        let sheet = await desk(), app = await desk()
        let id = try await ready(sheet)
        app.carryOn()
        app.press(id)
        try await until { app[id]?.landed == true }
        sheet.press(id)
        let sent = try #require(sheet.sent(id))
        #expect(sheet.led[id] == nil && sent == app[id]?.press?.id && server[\.sent.count] == 1)
        #expect(await sheet.act(sent, "undo") == nil)
        #expect(sheet[id] == nil && sheet.sent(id) == nil)
    }

    @Test func nobodyIsLookingUntilThereIsAScreen() {
        #expect(!AppModel(carrier: server.carrier, photos: store).photos.isVisible)
        #expect(PhotoDesk(store: store).isVisible)
    }

    @Test func afterSigningOutNothingTriesAgainByItself() async throws {
        let desk = await desk()
        let id = try await ready(desk)
        #expect(!desk.canGoOn)
        server.set { $0.refusal = (401, "{}") }
        desk.press(id)
        #expect(desk.canGoOn)
        try await until { desk.troubles[id] == .signedOut }
        #expect(desk.isUnfinished && !desk.canGoOn && desk.left?.id == id)
        // they are back
        server.set { $0.refusal = nil }
        await desk.refresh()
        try await until { desk[id]?.landed == true }
        #expect(!desk.canGoOn && desk.left == nil)
    }

    @Test func aNoToAYesIsTold() async throws {
        server.set { $0.refusal = (403, #"{"message":"No posts left."}"#) }
        let desk = await desk()
        var told: [UUID] = []
        desk.refused = { told.append($0.id) }
        let id = try await ready(desk)
        desk.press(id)
        try await until { desk[id]?.refusal != nil }
        #expect(told == [id])
    }

    @Test func photosThatWereNeverCopiedAreSaidToBeGone() async throws {
        var some = PhotoBatch(person: "me", business: "b"), all = some
        all.id = UUID()
        let here = "in.jpg"
        try store.keep(some)
        try store.take(try MediaTests.photo(), as: here, for: some.id)
        some.photos = [.init(source: here), .init(), .init()]
        all.photos = [.init(), .init()]
        try store.keep(some)
        try store.keep(all)
        // the share sheet is still busy with this one
        var shared = PhotoBatch(person: "me", business: "b")
        shared.photos = [.init()]
        shared.isShared = true
        try store.keep(shared)
        let desk = await desk()
        await desk.refresh()
        #expect(desk.leftOut[some.id] == 2 && desk[some.id]?.photos.count == 1)
        #expect(desk[all.id] == nil && desk.notice?.contains("The 2 photos") == true)
        #expect(desk[shared.id] == nil && store.has(shared.id))
        desk.readNotice()
        #expect(desk.notice == nil)
    }

    @Test func whatTheAppFinishedTheShareSheetNeverSendsAgain() async throws {
        let sheet = await desk()
        let id = try await ready(sheet)
        store.remove(id)
        sheet.press(id)
        try await Task.sleep(for: .milliseconds(40))
        #expect(sheet[id] == nil && server[\.sent.count] == 0)
    }

    @Test func anUndoneOneWithSomethingLeftIsFoundAgain() async throws {
        server.set {
            $0.batches = #"[{"id":"u","state":"undone","photos":2},{"id":"v","state":"undone","photos":2}]"#
            $0.ready["u"] = #"{"id":"u","state":"undone","photos":2,"posts":[],"gone":0,"still":1}"#
            $0.ready["v"] = #"{"id":"v","state":"undone","photos":2,"posts":[],"gone":0,"still":0}"#
        }
        let desk = await desk()
        await desk.refresh()
        #expect(desk.stuck.map(\.id) == ["u"] && server[\.looked] == 2)
        await desk.refresh()
        #expect(server[\.looked] == 3)
        #expect(PhotoWords.outcome(desk.past[0], still: 1) == "Not all undone yet" && PhotoWords.outcome(desk.past[1]) == "Undone")
    }

    @Test func onlyWhatIsScheduledIsCalledThat() throws {
        func post(_ key: String, _ state: String, id: String = #""1""#) -> String { #"{"key":"\#(key)","photos":[],"channels":[{"id":"a","name":"A","identifier":"x","postId":\#(id),"state":"\#(state)","text":"W"}]}"# }
        let posts = [post("1", "scheduled"), post("2", "scheduled"), post("3", "sent"), post("4", "failed"), post("5", "draft"), post("6", "failed", id: "null"), post("7", "removed")]
        let answer: PhotoAnswer = try API.read(Data(#"{"id":"1","state":"done","photos":1,"posts":[\#(posts.joined(separator: ","))]}"#.utf8))
        let result = PhotoResult(answers: [answer])
        #expect(PhotoWords.title(result) == "2 posts are scheduled")
        #expect(PhotoWords.others(result) == "1 went out, 1 didn’t go out, 1 couldn’t be scheduled, 1 is back in drafts")
    }

    @Test func everyChannelsWordsAreThere() throws {
        let post: PhotoAnswer = try API.read(Data(#"{"id":"1","state":"done","photos":1,"posts":[{"key":"k","photos":[],"held":{"reason":"R"},"channels":[{"id":"a","name":"A","identifier":"x","state":"waiting","text":"Same"},{"id":"b","name":"B","identifier":"y","state":"waiting","text":"Other"},{"id":"c","name":"C","identifier":"z","state":"waiting","text":"Same"}]}]}"#.utf8))
        #expect(post.posts[0].wordings.map(\.words) == ["Same", "Other"] && post.posts[0].wordings[0].channels.map(\.id) == ["a", "c"])
    }

    @Test func anUndoWhoseAnswerWasLostIsNoProblem() async throws {
        server.set { $0.ready["one"] = #"{"id":"one","state":"done","photos":1,"posts":[]}"#; $0.lostUndo = true }
        let desk = await desk()
        await desk.reload("one")
        #expect(await desk.act("one", "undo") == nil)
        #expect(desk.answers["one"]?.state == .undone && desk.remarks.isEmpty)
    }

    @Test func anAnswerThatCantBeReadKeepsWhatWasThere() async throws {
        server.set { $0.ready["one"] = #"{"id":"one","state":"done","photos":3,"again":[],"posts":[{"key":"p1","photos":[],"channels":[]}]}"# }
        let desk = await desk()
        await desk.reload("one")
        server.set {
            $0.ready["one"] = #"{"id":"one","state":"done","photos":3,"again":["two"],"posts":[]}"#
            $0.ready["two"] = "nothing we can read"
        }
        await desk.reload("one")
        #expect(desk.answers["one"]?.posts.count == 1)
    }

    @Test func aServerThatNeverHeardOfItIsOff() async throws {
        server.set { $0.unknown = true }
        let desk = await desk()
        #expect(desk.setup == nil && desk.setupProblem == nil)
    }

    @Test func switchedOffShowsNothing() async {
        server.set { $0.on = false }
        #expect(await desk().setup?.on == false)
    }
}
