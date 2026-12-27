import Foundation
import Testing
@testable import Kanosena

struct ResultsTests {
    private func metric(_ json: String) throws -> Metric { try API.read(Data(json.utf8)) }

    @Test func readsNumbersHoweverTheyAreWritten() throws {
        #expect(try metric(#"{"label":"Reach","total":"1234"}"#).words == "1,234")
        #expect(try metric(#"{"label":"Reach","total":7}"#).words == "7")
        #expect(try metric(#"{"label":"Engagement","total":"4.27","average":true}"#).words == "4.3%")
        #expect(try metric(#"{"label":"Kept watching","total":"0.5","ratio":true}"#).words == "50%")
        #expect(try metric(#"{"label":"Reach","data":[]}"#).value == nil)
    }

    @Test func comparesOnlyWithRealNumbersFromBefore() throws {
        #expect(try metric(#"{"label":"Reach","total":"120","previous":{"total":"100","from":"a","to":"b"}}"#).change == .up(20))
        #expect(try metric(#"{"label":"Reach","total":"80","previous":{"total":"100"}}"#).change == .down(20))
        #expect(try metric(#"{"label":"Reach","total":"100","previous":{"total":"100"}}"#).change == .same)
        #expect(try metric(#"{"label":"Reach","total":"100","previous":{"total":"0"}}"#).change == nil)
        #expect(try metric(#"{"label":"Reach","total":"100"}"#).change == nil)
    }

    @Test func namesTheBestPostOnlyWhenThereIsSomethingToCompare() throws {
        func post(_ id: String, _ reach: Int) -> String {
            #"{"id":"\#(id)","content":"x","image":"","publishDate":"2026-12-20T09:00:00.000Z","analytics":[{"label":"Shares","total":"0"},{"label":"Reach","total":"\#(reach)"}]}"#
        }
        let two: [MeasuredPost] = try API.read(Data("[\(post("a", 5)),\(post("b", 9))]".utf8))
        #expect(MeasuredPost.best(two)?.post.id == "b")
        #expect(MeasuredPost.best(two)?.metric.label == "Reach")
        #expect(MeasuredPost.best([two[0]]) == nil)
    }

    @Test func takesTheAddressOutOfANotice() {
        let sent = Notice(content: "Your post has been published on Facebook at https://example.com/post/1", createdAt: .now).reading([:])
        #expect(sent.text == "Your post has been published on Facebook")
        #expect(sent.link?.absoluteString == "https://example.com/post/1")
        let channel = Notice(content: "Could not refresh your linkedin-page channel.", createdAt: .now).reading(["linkedin-page": "LinkedIn", "x": "X"])
        #expect(channel.text == "Could not refresh your LinkedIn channel.")
    }

    @Test func readsWhereANotificationLeads() {
        #expect(Tap(["type": "fail", "organizationId": "o", "aps": [:]])?.business == "o")
        #expect(Tap(["aps": [:]]) == nil)
    }
}
