import Foundation
import Synchronization
import Testing
@testable import Kanosena

struct SaveTests {
    let one = Attempt(kind: .schedule, channels: ["a"], body: .object([:]))
    let two = Attempt(kind: .schedule, channels: ["a", "b"], body: .object([:]))
    private func judge(_ status: Int, _ body: String = "", _ attempt: Attempt, first: Bool = true, original: String? = nil, headers: [String: String] = [:]) -> Saver.Verdict {
        Saver.judge(Answer(status: status, data: Data(body.utf8), headers: headers), to: attempt, original: original, first: first)
    }

    @Test func aSuccessNamesEveryChannelOnce() {
        #expect(judge(201, #"[{"postId":"1","integration":"a"}]"#, one) == .settled(.yes()))
        #expect(judge(201, #"[{"postId":"1","integration":"a"},{"postId":"2","integration":"b"}]"#, two) == .settled(.yes()))
        for body in [#"[{"postId":"1","integration":"a"}]"#, #"[{"postId":"1","integration":"a"},{"postId":"1","integration":"b"}]"#,
                     #"[{"postId":"1","integration":"a"},{"postId":"2","integration":"a"}]"#, "[]", "", "{}"] {
            #expect(judge(201, body, two) == .settled(.unsure))
        }
        // a changed post keeps its own id
        #expect(judge(201, #"[{"postId":"1","integration":"a"}]"#, one, original: "1") == .settled(.yes()))
        // for the business's owner to say yes to
        #expect(judge(201, #"[{"postId":"1","integration":"a","waiting":true}]"#, one) == .settled(.yes(waiting: true)))
        #expect(judge(201, #"[{"postId":"1","integration":"a"},{"postId":"2","integration":"b","waiting":true}]"#, two) == .settled(.yes(waiting: true)))
        #expect(judge(201, #"[{"postId":"9","integration":"a"}]"#, one, original: "1") == .settled(.unsure))
    }

    @Test(arguments: [true, false]) func whatTheServerSaysForSure(first: Bool) {
        #expect(judge(409, #"{"calendarAlreadySaved":true}"#, one, first: first) == .settled(.yes(waiting: nil)))
        #expect(judge(409, #"{"calendarAlreadySaved":true}"#, two, first: first) == .settled(.unsure))
        #expect(judge(409, #"{"calendarAlreadySaved":true,"savedIntegrationIds":["b"]}"#, two, first: first) == .partly(["b"]))
        #expect(judge(409, #"{"calendarAlreadySaved":true,"savedIntegrationIds":["other"]}"#, two, first: first) == .settled(.unsure))
        #expect(judge(409, #"{"calendarStale":true}"#, one, first: first) == .settled(.no(.changed)))
        #expect(judge(409, #"{"calendarStale":true}"#, two, first: first) == .settled(.unsure))
        #expect(judge(409, #"{"calendarStale":true,"calendarRefused":true}"#, two, first: first) == .settled(.no(.changed)))
        #expect(judge(400, #"{"calendarRefused":true,"message":"In the past"}"#, two, first: first) == .settled(.no(.reason("In the past"))))
        #expect(judge(403, #"{"calendarRefused":true,"message":"No"}"#, two, first: first) == .settled(.no(.reason("No"))))
    }

    @Test func refusalsOnTheFirstTry() {
        for status in [402, 406] { #expect(judge(status, #"{"message":"M"}"#, two) == .settled(.no(.reason("M")))) }
        for status in [400, 403, 404, 422] {
            #expect(judge(status, #"{"message":"M"}"#, one) == .settled(.no(.reason("M"))))
            #expect(judge(status, #"{"message":"M"}"#, two) == .settled(.unsure))
        }
        #expect(judge(401, "", two) == .settled(.no(.signedOut)))
        #expect(judge(403, "", two, headers: ["reload": "true"]) == .settled(.no(.businessGone)))
        for status in [409, 429, 500, 502, 504, 302] { #expect(judge(status, "", one) == .settled(.unsure)) }
    }

    @Test func refusalsAfterAnAnswerThatNeverCameSettleNothing() {
        for status in [400, 401, 402, 403, 404, 406, 422, 429, 500] { #expect(judge(status, #"{"message":"M"}"#, one, first: false) == .settled(.unsure)) }
    }

    // MARK: From the press to the end

    /// Plays the given answers in order (nil is a lost connection) and keeps what was sent and stored.
    private final class Play: Sendable {
        let sent = Mutex<[Data]>([]), kept = Mutex<[Draft]>([])
        let answers: [Answer?]
        init(_ answers: [Answer?]) { self.answers = answers }
        var saver: Saver {
            Saver(send: { data in
                let turn = self.sent.withLock { $0.append(data); return $0.count - 1 }
                #expect(self.kept.withLock { $0.count } > turn, "kept before it is sent")
                guard let answer = self.answers[turn] else { throw URLError(.networkConnectionLost) }
                return answer
            }, keep: { draft in self.kept.withLock { $0.append(draft) } })
        }
        func posts(_ turn: Int) throws -> [[String: JSONValue]] {
            struct Body: Decodable { let posts: [[String: JSONValue]] }
            return try JSONDecoder().decode(Body.self, from: sent.withLock { $0[turn] }).posts
        }
    }
    private func answer(_ status: Int, _ body: String) -> Answer { Answer(status: status, data: Data(body.utf8), headers: [:]) }
    private func draft(_ channels: [String]) -> Draft {
        var draft = Draft(business: "b")
        draft.text = "Hello"
        draft.channels = channels
        draft.date = Date(timeIntervalSince1970: 1_800_000_000)
        return draft
    }

    @Test func sendsTheSameAgainAfterALostConnection() async throws {
        let play = Play([nil, answer(409, #"{"calendarAlreadySaved":true}"#)])
        let (kept, first) = try await play.saver.save(draft(["a"]), as: .schedule, known: [], overview: nil)
        #expect(first == .unsure && kept.unsure != nil)
        // the app may have been closed in between
        let read = try JSONDecoder().decode(Draft.self, from: JSONEncoder().encode(kept))
        let (_, second) = try await play.saver.again(read)
        #expect(second == .yes(waiting: nil))
        #expect(play.sent.withLock { $0[0] == $0[1] })
        let id = try #require(play.posts(0).first?["calendarSaveId"]?.string)
        #expect(UUID(uuidString: id) != nil && id == id.lowercased())
    }

    @Test func sendsOnlyTheOthersWhenSomeHadWorked() async throws {
        let play = Play([nil, answer(409, #"{"calendarAlreadySaved":true,"savedIntegrationIds":["a"]}"#), answer(201, #"[{"postId":"2","integration":"b"}]"#)])
        let (kept, _) = try await play.saver.save(draft(["a", "b"]), as: .schedule, known: [], overview: nil)
        let (_, saved) = try await play.saver.again(kept)
        #expect(saved == .yes())
        #expect(try play.posts(2) == [play.posts(0)[1]])
    }

    @Test func aRefusalOfTheRestNamesWhatWasSaved() async throws {
        let play = Play([nil, answer(409, #"{"calendarAlreadySaved":true,"savedIntegrationIds":["a"]}"#), nil, answer(400, #"{"calendarRefused":true}"#)])
        let (kept, _) = try await play.saver.save(draft(["a", "b"]), as: .schedule, known: [], overview: nil)
        let (half, second) = try await play.saver.again(kept)
        #expect(second == .unsure && half.channels == ["b"])
        // the app may have been closed in between
        let read = try JSONDecoder().decode(Draft.self, from: JSONEncoder().encode(half))
        let (left, third) = try await play.saver.again(read)
        #expect(third == .no(.reason(nil), saved: ["a"]) && left.channels == ["b"] && left.unsure == nil)
    }

    @Test func aRefusalOpensTheDraftAgainWithNewIds() async throws {
        let play = Play([answer(400, #"{"calendarRefused":true,"message":"M"}"#), answer(201, #"[{"postId":"1","integration":"a"}]"#)])
        let (kept, first) = try await play.saver.save(draft(["a"]), as: .schedule, known: [], overview: nil)
        #expect(first == .no(.reason("M")) && kept.unsure == nil && play.kept.withLock { $0.last?.unsure == nil })
        let (_, second) = try await play.saver.save(kept, as: .schedule, known: [], overview: nil)
        #expect(second == .yes())
        #expect(try play.posts(0)[0]["calendarSaveId"] != play.posts(1)[0]["calendarSaveId"])
    }

    @Test func nothingIsSentWhenItCannotBeKept() async {
        let saver = Saver(send: { _ in Issue.record("sent"); return Answer(status: 500, data: Data(), headers: [:]) }, keep: { _ in throw CocoaError(.fileWriteOutOfSpace) })
        await #expect(throws: CocoaError.self) { try await saver.save(draft(["a"]), as: .schedule, known: [], overview: nil) }
    }
}
