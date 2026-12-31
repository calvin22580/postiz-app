import Foundation
import Testing
@testable import Kanosena

/// The same examples as the server's own (phone.spec.ts).
struct ServerWordsTests {
    @Test(arguments: [
        ("Your free trial ended on 01/12/2026. Choose a plan on Plan and usage to keep going.", "Your free trial ended on 01/12/2026."),
        ("Your plan has ended. To carry on, choose Standard on Plan and usage: https://app.example.com/plan", "Your plan has ended."),
        ("You don’t have a plan. Start one on Plan and usage to schedule posts. Your posts are safe.", "You don’t have a plan. Your posts are safe."),
        ("See your plan on Plan and usage: https://app.example.com/plan", "This isn’t included in your plan just now."),
        ("£29.00 is taken on 03/01/2027, and then every month until you cancel.", "£29.00 is taken on 03/01/2027, and then every month until you cancel."),
        ("You’ve used all 15 scheduled posts included in your free trial. Pay £29.00 on Plan and usage. Or see Plan and usage!", "You’ve used all 15 scheduled posts included in your free trial."),
    ])
    func neverPointsToAPlan(text: String, shown: String) throws {
        #expect(ServerWords.shown(text) == shown)
        #expect(API.message(try JSONEncoder().encode(["message": text])) == shown)
        let notice = #"{"content":\#(String(decoding: try JSONEncoder().encode(text), as: UTF8.self)),"createdAt":"2026-12-27T10:00:00.000Z"}"#
        #expect((try API.read(Data(notice.utf8)) as Notice).content == shown)
    }

    @Test func whatIsMissingStaysMissing() throws {
        let channel: PhotoSetup.Channel = try API.read(Data(#"{"id":"a","name":"A","identifier":"x","picture":null,"chosen":true}"#.utf8))
        #expect(channel.why == nil)
    }
}
