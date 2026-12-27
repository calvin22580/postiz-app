import Foundation
import Testing
@testable import Kanosena

private final class Here {}

func fixture(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: Here.self).url(forResource: name, withExtension: "json", subdirectory: "fixtures"))
    return try Data(contentsOf: url)
}

func read<Value: Decodable>(_ name: String, as type: Value.Type = Value.self) throws -> Value { try API.read(fixture(name)) }

/// Every answer in ours/mobile/fixtures can be read.
struct FixtureTests {
    @Test func calendar() throws {
        let posts = try read("calendar", as: CalendarAnswer.self).posts
        #expect(posts.count == 14)
        #expect(Set(posts.map(\.state)) == [.sent, .failed, .scheduled, .draft])
        let first = try #require(posts.first)
        #expect(first.text == "Leeks, carrots and the last of the squash are in. We’re open until 5 today.")
        #expect(first.channel.kind == "facebook")
        #expect(first.storedDate == "2026-12-21T12:30:00.000Z")
        #expect(Set(posts.map(\.id)).count == posts.count)
    }

    @Test(arguments: [("list-scheduled", 6), ("list-draft", 4), ("list-published", 3), ("list-all", 11)])
    func lists(name: String, count: Int) throws {
        let page = try read(name, as: PostPage.self)
        #expect(page.posts.count == count)
        #expect(page.total == count)
        #expect(!page.hasMore)
    }

    @Test func assistantPostsDoNotMove() throws {
        let drafts = try read("list-draft", as: PostPage.self).posts
        #expect(drafts.filter(\.byAssistant).count == 3)
        #expect(drafts.allSatisfy { $0.canMove != $0.byAssistant })
    }

    @Test func onePost() throws {
        let group = try read("group", as: PostGroup.self)
        #expect(group.first.image.count == 2)
        #expect(group.siblings.count == 1)
        #expect(group.settings["__type"] == .string("facebook"))
        #expect(group.siblings.first?.settings["collaborators"] == .array([]))
        #expect(ServerDate.parse(group.version) != nil && group.version == group.first.updatedAt)
        #expect(group.canEditHere)
        // what the server said about a photo goes back with it
        #expect(group.first.image.first?.fields["type"] == .string("image"))
    }

    @Test func channels() throws {
        let channels = try read("channels", as: ChannelList.self).integrations
        #expect(channels.count == 5)
        #expect(channels.filter(\.needsConnecting).map(\.kind) == ["linkedin-page"])
    }

    @Test func phone() throws {
        let phone = try read("phone", as: PhoneOverview.self)
        #expect(phone.on)
        #expect(phone.channels.count == 13)
        #expect(phone.kind("instagram-standalone")?.needsMedia == true)
        #expect(phone.kind("somewhere-new") == nil)
        #expect(phone.allows(version: "1.0.0"))
        #expect(!phone.allows(version: "0.9.9"))
    }

    @Test func phoneSwitchedOffOrNewer() throws {
        let off: PhoneOverview = try API.read(Data(#"{"on":false}"#.utf8))
        #expect(!off.on)
        // a kind of channel asking for something this version can't show is left to the website
        let newer: PhoneOverview = try API.read(Data(#"{"on":true,"oldest":"1.10.0","channels":[{"providers":["a"],"maxMedia":1,"video":"mixed","settings":{},"fields":[{"setting":"x","label":"X","type":"map"}]},{"providers":["b"],"maxMedia":1,"video":"none","settings":{},"fields":[]}]}"#.utf8))
        #expect(newer.kind("a") == nil)
        #expect(newer.kind("b") != nil)
        #expect(!newer.allows(version: "1.9.0"))
    }

    @Test func everythingElse() throws {
        #expect(try read("organizations", as: [Business].self).first?.name == "Brook Lane Farm Shop (example)")
        #expect(try read("user", as: Me.self).email == "shop@example.test")
        #expect(try read("waiting", as: Waiting.self).waiting?.count == 3)
        #expect(try read("captions", as: CaptionAnswer.self).waiting.isEmpty)
        #expect(try read("media", as: MediaPage.self).results.count == 3)
        #expect(try read("notifications", as: NoticeCount.self).total == 0)
        #expect(try read("notifications-list", as: NoticeList.self).notifications.count == 4)
        #expect(try read("performance", as: Performance.self).dimensions.count == 3)
        #expect(try read("plan", as: PlanAnswer.self).usage.first { $0.key == "postsScheduled" }?.limit == 15)
        // no zone means UTC
        #expect(try read("find-slot", as: FreeSlot.self).date == Date(timeIntervalSince1970: 1_798_374_600))
    }
}
