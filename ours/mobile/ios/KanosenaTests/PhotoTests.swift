import Foundation
import Synchronization
import Testing
@testable import Kanosena

/// The server's side of ours/photo-posts, with the rules it promised.
private final class PhotoServer: Sendable {
    struct Known { var body: String, business: String?, state: String }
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
    }
    /// Arrives and its answer is lost; or never arrives.
    enum Trick { case lostAnswer, neverArrives }
    let state = Mutex(State())
    subscript<Value: Sendable>(_ what: KeyPath<State, Value> & Sendable) -> Value { state.withLock { $0[keyPath: what] } }
    func set(_ change: @Sendable (inout sending State) -> Void) { state.withLock { change(&$0) } }

    var carrier: PretendServer {
        PretendServer { [self] request in
            let path = request.url?.path() ?? "", business = request.value(forHTTPHeaderField: "showorg")
            func say(_ status: Int, _ text: String) -> Answer { Answer(status: status, data: Data(text.utf8), headers: [:]) }
            return try state.withLock { state in
                func batch(_ id: String) -> String { #"{"id":"\#(id)","state":"\#(state.known[id]!.state)","reason":null,"photos":2,"first":null,"posts":[]}"# }
                if path.hasSuffix("upload-simple") {
                    state.uploads += 1
                    return say(201, #"{"id":"m\#(state.uploads)","path":"https://example.test/\#(state.uploads).jpg"}"#)
                }
                if path.hasSuffix("/photo-posts"), request.httpMethod == "GET" {
                    return say(200, state.on ? #"{"on":true,"most":10,"noteMax":500,"about":\#(state.about),"everyDays":2,"askPeople":true,"batches":\#(state.batches),"channels":[{"id":"a","name":"Mine","identifier":"facebook","picture":null,"chosen":true,"why":null},{"id":"b","name":"Mine","identifier":"instagram","picture":null,"chosen":true,"why":"Connect it again."}]}"# : #"{"on":false}"#)
                }
                if path.hasSuffix("/undo") {
                    let id = request.url!.pathComponents.dropLast().last!
                    return say(201, #"{"id":"\#(id)","state":"undone","reason":null,"photos":2,"first":null,"posts":[],"gone":2}"#)
                }
                if request.httpMethod == "GET", path.contains("/photo-posts/") {
                    state.looked += 1
                    let id = request.url!.lastPathComponent
                    guard state.known[id]?.business == business, state.known[id] != nil else { return say(404, #"{"message":"Not found"}"#) }
                    return say(200, batch(id))
                }
                guard path.hasSuffix("/photo-posts") else { return say(200, "[]") }
                let body = String(decoding: request.httpBody ?? Data(), as: UTF8.self)
                let id = try JSONDecoder().decode(JSONValue.self, from: request.httpBody ?? Data()).object?["id"]?.string ?? ""
                state.sent.append((id, body, business))
                let trick = state.next.isEmpty ? nil : state.next.removeFirst()
                if trick == .neverArrives { throw URLError(.notConnectedToInternet) }
                if let (status, words) = state.refusal { return say(status, words) }
                if let old = state.known[id] {
                    if old.body != body || old.business != business { return say(409, #"{"message":"Conflict"}"#) }
                } else { state.known[id] = Known(body: body, business: business, state: "writing") }
                if trick == .lostAnswer { throw URLError(.networkConnectionLost) }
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
        #expect(setup.on && setup.about == nil && !setup.demo && setup.most == 20 && setup.channels.map(\.chosen) == [true, true, false] && setup.batches.map(\.state) == [.done] && setup.batches[0].needsYou == 2)
        let done = try read("photo-done", as: PhotoAnswer.self)
        #expect(done.planned.map(\.key) == ["p2", "p3", "p4"] && done.needsYou.map(\.key) == ["p1", "p5"] && done.canUndo && done.goneOut == 0)
        #expect(done.needsYou.map { $0.held?.question } == [false, true])
        let undone = try read("photo-undone", as: PhotoAnswer.self)
        #expect(undone.state == .undone && undone.gone == 0 && !undone.canUndo)
        #expect(try read("photo-writing", as: PhotoAnswer.self).state == .writing)
        let off: PhotoSetup = try API.read(Data(#"{"on":false}"#.utf8))
        #expect(!off.on)
    }

    @Test func aWordWeDontKnowIsNeverSent() throws {
        let answer: PhotoAnswer = try API.read(Data(#"{"id":"1","state":"done","photos":1,"posts":[{"key":"k","photos":[],"held":null,"channels":[{"id":"a","name":"A","identifier":"x","state":"levitating"}]}]}"#.utf8))
        #expect(answer.posts[0].channels[0].state == .unknown && answer.goneOut == 0)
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
        let id = try #require(desk.begin(again: [PostMedia(id: "m9", path: "https://example.test/9.jpg")], channels: ["a"], replaces: .init(batch: "old", post: "p2"), question: "What is it?"))
        #expect(desk[id].map(desk.missing) == .words)
        desk.change(id) { $0.note = "A new boiler" }
        desk.press(id)
        try await until { desk[id]?.landed == true }
        let body = try #require(server.state.withLock { $0.sent.first?.body })
        #expect(server[\.uploads] == 0 && body.contains(#""replaces":{"batch":"old","post":"p2"}"#) && body.contains(#""note":"A new boiler""#))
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
