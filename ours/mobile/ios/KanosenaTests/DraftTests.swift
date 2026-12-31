import Foundation
import Testing
@testable import Kanosena

struct DraftTests {
    private func parts() throws -> (channels: [Channel], phone: PhoneOverview, group: PostGroup) {
        try (read("channels", as: ChannelList.self).integrations, read("phone"), read("group"))
    }
    private func fields(_ value: JSONValue?) -> [String: JSONValue] { if case .object(let fields)? = value { fields } else { [:] } }
    private func list(_ value: JSONValue?) -> [JSONValue] { if case .array(let list)? = value { list } else { [] } }

    @Test func aNewPostForTwoChannels() throws {
        let (channels, phone, _) = try parts()
        let x = try #require(channels.first { $0.kind == "x" }), shop = try #require(channels.first { $0.kind == "facebook" })
        var draft = Draft(business: "b")
        draft.text = "Eggs & <ham>\nSee you"
        draft.channels = [x.id, shop.id]
        draft.textFor[x.id] = "Short"
        draft.settings[shop.id] = ["post_type": .string("story")]
        draft.date = ServerDate.parse("2026-12-30T09:00:00")
        let body = fields(draft.body(.schedule, saveIds: [x.id: "1", shop.id: "2"], known: channels, overview: phone))
        #expect(body["type"] == .string("schedule") && body["date"] == .string("2026-12-30T09:00:00") && body["shortLink"] == .bool(false))
        #expect(body["inter"] == nil)
        let posts = list(body["posts"]).map(fields)
        #expect(fields(posts[0]["settings"]) == ["__type": .string("x"), "who_can_reply_post": .string("everyone")])
        #expect(fields(posts[1]["settings"]) == ["__type": .string("facebook"), "post_type": .string("story")])
        #expect(posts[1]["calendarSaveId"] == .string("2") && posts[1]["calendarVersion"] == nil)
        #expect(fields(list(posts[0]["value"])[0])["content"] == .string("<p>Short</p>"))
        #expect(fields(list(posts[1]["value"])[0])["content"] == .string("<p>Eggs &amp; &lt;ham&gt;</p><p>See you</p>"))
    }

    @Test func aChangedPostGoesBackAsItCame() throws {
        let (channels, phone, group) = try parts()
        var draft = try #require(Draft(editing: group, business: "b"))
        #expect(draft.mainKind == .update)
        draft.media[0].alt = "A box of eggs"
        let post = fields(list(fields(draft.body(.update, known: channels, overview: phone))["posts"])[0])
        #expect(post["group"] == .string(group.group) && post["calendarVersion"] == .string(group.version))
        #expect(fields(post["settings"]) == group.settings)
        let part = fields(list(post["value"])[0]), images = list(part["image"]).map(fields)
        #expect(part["id"] == .string(group.first.id) && part["content"] == .string(group.first.content))
        #expect(images[0]["alt"] == .string("A box of eggs"))
        #expect(images[1] == group.first.image[1].fields)
        draft.date = draft.date?.addingTimeInterval(3600)
        #expect(draft.mainKind == .schedule)
        draft.timing = .now
        #expect(draft.mainKind == .now)
    }

    @Test func saysWhatIsMissing() throws {
        let (channels, phone, _) = try parts()
        func id(_ kind: String) throws -> String { try #require(channels.first { $0.kind == kind }?.id) }
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        func missing(_ kind: SaveKind = .schedule, _ change: (inout Draft) throws -> Void) rethrows -> [Missing] {
            var draft = Draft(business: "b")
            draft.date = now.addingTimeInterval(60)
            try change(&draft)
            return draft.missing(kind, known: channels, overview: phone, now: now)
        }
        #expect(missing { _ in } == [.channel, .words])
        #expect(try missing { $0.text = "Hi"; $0.channels = [try id("instagram")] } == [.media(try id("instagram"))])
        #expect(try missing(.draft) { $0.text = "Hi"; $0.channels = [try id("instagram")] } == [])
        #expect(try missing { $0.text = "Hi"; $0.channels = [try id("x")]; $0.date = now } == [.past])
        #expect(try missing(.now) { $0.text = "Hi"; $0.channels = [try id("x")]; $0.date = nil } == [])
        #expect(try missing { $0.channels = [try id("x")]; $0.media = [DraftMedia(file: "a.jpg")] } == [.uploading])
        let photo = DraftMedia(uploaded: PostMedia(id: "1", path: "a.jpg")), video = DraftMedia(isVideo: true, uploaded: PostMedia(id: "2", path: "a.mp4"))
        #expect(try missing { $0.channels = [try id("facebook")]; $0.media = [photo, video] } == [.videoAlone(try id("facebook"))])
        #expect(try missing { $0.channels = [try id("x")]; $0.media = Array(repeating: photo, count: 5) } == [.tooMany(try id("x"), most: 4)])
    }

    @Test func staysOnThePhoneForItsOwnBusiness() throws {
        let store = DraftStore(root: URL.temporaryDirectory.appending(path: UUID().uuidString))
        defer { try? FileManager.default.removeItem(at: store.root) }
        var draft = Draft(business: "b")
        draft.text = "Not lost"
        try store.keep(draft)
        #expect(store.all(business: "b") == [draft])
        #expect(store.all(business: "other").isEmpty)
        // whoever signs in next on this phone doesn't see it
        draft.person = "me"
        try store.keep(draft)
        #expect(store.all(business: "b", person: "me") == [draft] && store.all(business: "b", person: "someone else").isEmpty && store.all(business: "b").isEmpty)
        store.remove(draft.id)
        #expect(store.all(business: "b", person: "me").isEmpty)
    }

    @Test func saysWhatIsThereWithoutWords() {
        var draft = Draft(business: "b")
        #expect(draft.unwritten == "No words yet")
        draft.media = [DraftMedia(uploaded: PostMedia(id: "1", path: "a.jpg"))]
        #expect(draft.unwritten == "1 photo, no words yet")
        draft.media.append(DraftMedia(uploaded: PostMedia(id: "2", path: "b.jpg")))
        #expect(draft.unwritten == "2 photos, no words yet")
        draft.media.append(DraftMedia(isVideo: true, uploaded: PostMedia(id: "3", path: "c.mp4")))
        #expect(draft.unwritten == "No words yet")
    }

    @Test func isReadFromDiskOnlyAfterAChange() throws {
        let store = DraftStore(root: URL.temporaryDirectory.appending(path: UUID().uuidString))
        defer { try? FileManager.default.removeItem(at: store.root) }
        var draft = Draft(business: "b")
        draft.text = "Once"
        try store.keep(draft)
        #expect(store.all(business: "b") == [draft])
        try FileManager.default.removeItem(at: store.root)
        #expect(store.all(business: "b") == [draft])
        // every change is seen
        draft.text = "Twice"
        try store.keep(draft)
        #expect(store.all(business: "b") == [draft])
        draft.text = "Typed"
        store.keepSoon(draft) { _ in }
        #expect(store.all(business: "b") == [draft])
    }
}
