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
        /// What an undo says instead of doing all of it.
        var stuck = false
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
            return try state.withLock { state in
                func batch(_ id: String) -> String { #"{"id":"\#(id)","state":"\#(state.known[id]!.state)","reason":null,"photos":2,"first":null,"posts":[],"again":[],"replaces":\#(state.known[id]!.replaces.map { "\"\($0)\"" } ?? "null")}"# }
                if path.hasSuffix("upload-simple") {
                    state.uploads += 1
                    return say(201, #"{"id":"m\#(state.uploads)","path":"https://example.test/\#(state.uploads).jpg"}"#)
                }
                if path.hasSuffix("/photo-posts"), request.httpMethod == "GET" {
                    return say(200, state.on ? #"{"on":true,"most":10,"noteMax":500,"about":\#(state.about),"everyDays":2,"askPeople":true,"batches":\#(state.batches),"channels":[{"id":"a","name":"Mine","identifier":"facebook","picture":null,"chosen":true,"why":null},{"id":"b","name":"Mine","identifier":"instagram","picture":null,"chosen":true,"why":"Connect it again."}]}"# : #"{"on":false}"#)
                }
                if path.hasSuffix("/undo") {
                    let id = request.url!.pathComponents.dropLast().last!
                    if state.stuck {
                        state.ready[id] = #"{"id":"\#(id)","state":"undone","photos":2,"posts":[],"again":[],"gone":0,"still":1}"#
                        return say(503, #"{"statusCode":503,"message":"We couldn’t take everything off your calendar. Please try again."}"#)
                    }
                    state.ready[id] = nil
                    return say(201, #"{"id":"\#(id)","state":"undone","reason":null,"photos":2,"first":null,"posts":[],"gone":2}"#)
                }
                if request.httpMethod == "GET", path.contains("/photo-posts/") {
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

private extension JSONValue { var object: [String: JSONValue]? { if case .object(let fields) = self { fields } else { nil } } }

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
        let id = try await ready(first)
        first.press(id)
        try await until { first.troubles[id] == .offline }
        let name = try #require(first[id]?.press?.id)
        first.close()
        server.set { $0.next = [] }

        let second = await desk()
        await second.refresh()
        #expect(second.resumed.contains(id) || second[id]?.landed == true)
        try await until { second[id]?.landed == true }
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
        // where and how often are the first batch's, as long as the owner says nothing else
        #expect(!body.contains("channels") && !body.contains("everyDays") && !body.contains("askPeople"))
        // it is shown in the first one, in place of the question
        let new = try #require(desk[id]?.press?.id), result = try #require(desk.result("old"))
        #expect(desk.led[id] == "old" && result.writing == 1 && result.needsYou.isEmpty && result.answers.map(\.id) == ["old", new])
    }

    @Test func onlyWhatTheOwnerChangedIsSentWithAnAnswer() async throws {
        let desk = await desk()
        let id = try #require(desk.begin(again: [PostMedia(id: "m9", path: "https://example.test/9.jpg")], note: "A boiler", replaces: .init(batch: "old", post: "p2")))
        desk.change(id) { $0.everyDays = 7 }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let body = try #require(server.state.withLock { $0.sent.first?.body })
        #expect(body.contains(#""everyDays":7"#) && !body.contains("channels") && !body.contains("askPeople"))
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

    @Test func switchedOffShowsNothing() async {
        server.set { $0.on = false }
        #expect(await desk().setup?.on == false)
    }
}
