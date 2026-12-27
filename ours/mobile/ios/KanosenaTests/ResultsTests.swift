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

    @Test func takesTheAddressOutOfANotice() {
        let sent = Notice(content: "Your post has been published on Facebook at https://example.com/post/1", createdAt: .now).reading
        #expect(sent.text == "Your post has been published on Facebook")
        #expect(sent.link?.absoluteString == "https://example.com/post/1")
        #expect(Notice(content: "Nothing to see here", createdAt: .now).reading.link == nil)
        #expect(Notice(content: "Meet us at noon", createdAt: .now).reading.text == "Meet us at noon")
        #expect(Notice(content: #"<b>Bread &amp; cakes</b>: <a href="https://example.com/a">see it here</a>"#, createdAt: .now).reading.text == "Bread & cakes: see it here")
        #expect(Notice(content: "Out on two: https://example.com/1 https://example.com/2", createdAt: .now).reading.text == "Out on two:")
    }

    @Test func readsWhereANotificationLeads() {
        #expect(Tap(["type": "fail", "organizationId": "o", "aps": [:]])?.business == "o")
        #expect(Tap(["aps": [:]]) == nil)
    }
}
