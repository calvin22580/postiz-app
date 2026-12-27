import Testing
@testable import Kanosena

struct ApproveTests {
    @Test func aPostIsOnlyApprovedAsItWasRead() {
        var reading = Reading()
        reading.shows("1", version: "a")
        #expect(!reading.canApprove)
        reading.pictures = .shown
        #expect(!reading.canApprove)
        reading.hasSettled = true
        #expect(reading.canApprove)
        reading.shows("1", version: "a")
        #expect(reading.canApprove)
        // changed under the owner's finger
        reading.shows("1", version: "b")
        reading.pictures = .shown
        reading.hasSettled = true
        #expect(reading.isChanged && !reading.canApprove)
        reading.sawTheChange()
        #expect(!reading.isChanged && !reading.canApprove)
        reading.hasSettled = true
        #expect(reading.canApprove)
        // the next one isn't approved by a second tap
        reading.shows("2", version: "b")
        #expect(!reading.isChanged && !reading.canApprove)
    }
}
