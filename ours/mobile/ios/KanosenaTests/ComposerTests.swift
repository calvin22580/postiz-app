import Foundation
import Synchronization
import Testing
@testable import Kanosena

/// One draft, one editor, and what happens to it when the rest of the app moves on.
@MainActor @Suite(.serialized)
struct ComposerTests {
    private let mine = Business(id: "b", name: "Mine"), other = Business(id: "other", name: "Other")
    private let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)

    private func model(_ server: PretendServer) async -> (AppModel, DraftStore) {
        let store = DraftStore(root: folder)
        let model = AppModel(carrier: server, drafts: store)
        await model.switch(to: mine)
        return (model, store)
    }
    private func draft(_ text: String = "Hello") -> Draft {
        var draft = Draft(business: "b")
        draft.text = text
        return draft
    }
    private func unsure(_ kind: SaveKind, _ date: Date) -> Draft {
        var draft = draft()
        draft.channels = ["a"]
        draft.date = date
        draft.unsure = Attempt(kind: kind, channels: ["a"], body: .object([:]))
        return draft
    }
    private func until(_ what: () -> Bool) async throws {
        for _ in 0..<200 where !what() { try await Task.sleep(for: .milliseconds(10)) }
        #expect(what())
    }

    @Test func aDraftHasOneEditorHoweverOftenItIsOpened() async throws {
        let (model, _) = await model(PretendServer(200, "[]"))
        let draft = draft()
        model.open(draft)
        let first = try #require(model.writing)
        first.change { $0.text = "Newer words" }
        model.writing = nil
        // the list still has what it read before
        model.open(draft)
        #expect(model.writing === first && model.writing?.draft.text == "Newer words")
    }

    @Test func aFinishedEditorNeverWritesAgain() async throws {
        let (model, store) = await model(PretendServer(200, "[]"))
        let composer = try #require(model.composer(for: draft()))
        composer.change { $0.text = "Something" }
        #expect(store.all(business: "b").count == 1)
        composer.throwAway()
        composer.change { $0.text = "Back again" }
        composer.add(isVideo: false) { nil }
        await composer.save(.schedule)
        #expect(store.all(business: "b").isEmpty && composer.draft.text == "Something")
        #expect(model.composer(for: draft()) !== composer)
    }

    @Test func anUploadThatEndsLateKeepsTheNewerWords() async throws {
        let gate = Mutex(false)
        let server = PretendServer { request in
            guard request.url?.path().hasSuffix("upload-simple") == true else { return Answer(status: 200, data: Data("[]".utf8), headers: [:]) }
            while !gate.withLock({ $0 }) { try await Task.sleep(for: .seconds(0.01)) }
            return Answer(status: 201, data: Data(#"{"id":"1","path":"https://example.test/a.jpg"}"#.utf8), headers: [:])
        }
        let (model, store) = await model(server)
        let composer = try #require(model.composer(for: draft()))
        let photo = try MediaTests.photo()
        composer.add(isVideo: false) { photo }
        try await until { composer.draft.media.first?.file != nil }
        composer.change { $0.text = "Typed meanwhile" }
        gate.withLock { $0 = true }
        try await until { composer.draft.media.first?.uploaded != nil }
        #expect(composer.uploads.isEmpty && store.all(business: "b").first == composer.draft)
        #expect(composer.draft.text == "Typed meanwhile")
    }

    @Test func anotherBusinessTakesNothingFromThisOne() async throws {
        let server = PretendServer(200, "[]")
        let (model, store) = await model(server)
        let draft = draft()
        try store.keep(draft)
        model.open(draft)
        model.sheet = .account
        let composer = try #require(model.writing)
        await model.switch(to: other)
        #expect(model.writing == nil && model.sheet == nil)
        #expect(store.all(business: "b") == [draft] && store.all(business: "other").isEmpty)
        #expect(model.composer(for: self.draft()) == nil)
        // and it is the same one when they come back
        await model.switch(to: mine)
        model.open(draft)
        #expect(model.writing === composer)
    }

    @Test func aFileThePhoneCannotReadStaysToTryAgain() async throws {
        let (model, store) = await model(PretendServer(200, "[]"))
        let composer = try #require(model.composer(for: draft()))
        let taken = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).mov")
        try Data("not a film".utf8).write(to: taken)
        composer.add(isVideo: true) { taken }
        try await until { if case .failed = composer.uploads.values.first { true } else { false } }
        let source = try #require(composer.draft.media.first?.source)
        #expect(!FileManager.default.fileExists(atPath: taken.path()))
        #expect(FileManager.default.fileExists(atPath: store.file(source, of: composer.id).path()))
        #expect(store.all(business: "b").first?.media.first?.source == source)
        composer.remove(composer.draft.media[0].id)
        #expect(store.all(business: "b").first?.media.isEmpty == true)
        #expect(!FileManager.default.fileExists(atPath: store.file(source, of: composer.id).path()))
    }

    @Test func saysWhenAPhotoWasLostWithTheApp() async throws {
        let (model, _) = await model(PretendServer(200, "[]"))
        var draft = draft()
        draft.media = [DraftMedia(), DraftMedia(uploaded: PostMedia(id: "1", path: "a.jpg"))]
        let composer = try #require(model.composer(for: draft))
        await composer.open()
        #expect(composer.draft.media.count == 1 && composer.problems.count == 1)
    }

    // MARK: A save that may have worked

    @Test func isNotSentAgainOnceItsTimeHasPassed() async throws {
        let now = Date.now
        #expect(unsure(.schedule, now).isTooLate(now: now) && unsure(.update, now).isTooLate(now: now))
        #expect(!unsure(.schedule, now.addingTimeInterval(1)).isTooLate(now: now))
        #expect(!unsure(.draft, now).isTooLate(now: now) && !unsure(.now, now).isTooLate(now: now))

        let server = PretendServer(200, "[]")
        let (model, _) = await model(server)
        let composer = try #require(model.composer(for: unsure(.schedule, now.addingTimeInterval(-60))))
        await composer.tryAgain()
        #expect(!server.asked.withLock { $0.contains { $0.httpMethod == "POST" } })
        composer.startOver()
        #expect(composer.draft.unsure == nil && composer.draft.timing == .picked && composer.draft.date! > .now)
    }

    @Test func isLookedForInTheRightList() {
        let later = Date.now.addingTimeInterval(3600)
        #expect(unsure(.schedule, later).whereToLook() == .scheduled)
        #expect(unsure(.schedule, .now).whereToLook() == .sent)
        #expect(unsure(.now, later).whereToLook() == .sent)
        #expect(unsure(.draft, later).whereToLook() == .drafts)
    }

    @Test func whatWasSavedAlreadyCanWaitForTheOwner() async throws {
        let server = PretendServer { request in
            let waits = request.url?.path().hasSuffix("sign-off") == true
            let text = waits ? #"{"on":true,"waits":true,"marks":[{"postId":"1","status":"WAITING","mine":true}]}"# : #"{"calendarAlreadySaved":true}"#
            return Answer(status: waits ? 200 : 409, data: Data(text.utf8), headers: [:])
        }
        let (model, _) = await model(server)
        let composer = try #require(model.composer(for: unsure(.schedule, .now.addingTimeInterval(3600))))
        await composer.tryAgain()
        #expect(composer.done == .waiting)
    }

    @Test func leavesNothingBehindWhenItWorked() async throws {
        let server = PretendServer(409, #"{"calendarAlreadySaved":true}"#)
        let (model, store) = await model(server)
        let draft = unsure(.schedule, .now.addingTimeInterval(3600))
        try store.keep(draft)
        let composer = try #require(model.composer(for: draft))
        await composer.tryAgain()
        #expect(composer.done == .savedBefore && store.all(business: "b").isEmpty)
        #expect(model.toast?.text == "It was saved. You’ll find it in Queue.")
    }

    @Test func neverSaysScheduledWhileTheOwnerHasToSayYes() async throws {
        for kind in [SaveKind.schedule, .now] {
            let (model, store) = await model(PretendServer(201, #"[{"postId":"1","integration":"a","waiting":true}]"#))
            let draft = unsure(kind, .now.addingTimeInterval(3600))
            try store.keep(draft)
            let composer = try #require(model.composer(for: draft))
            await composer.tryAgain()
            #expect(composer.done == .waiting && store.all(business: "b").isEmpty)
            #expect(model.toast?.text == "Saved. It goes out once your business’s owner says yes.")
        }
    }

    @Test func pressedAgainOnASlowLineItIsStillOnePost() async throws {
        let gate = Mutex(false)
        let server = PretendServer { request in
            guard request.httpMethod == "POST", request.url?.path().hasSuffix("/posts") == true else { return Answer(status: 200, data: Data("[]".utf8), headers: [:]) }
            while !gate.withLock({ $0 }) { try await Task.sleep(for: .seconds(0.01)) }
            return Answer(status: 201, data: Data(#"[{"postId":"1","integration":"a"}]"#.utf8), headers: [:])
        }
        func saves() -> Int { server.asked.withLock { $0.count { $0.httpMethod == "POST" && $0.url?.path().hasSuffix("/posts") == true } } }
        let (model, store) = await model(server)
        var new = draft()
        new.channels = ["a"]
        // one written on the website, so that no list of channels is needed here
        new.original = Original(group: "g", kind: "x", state: .scheduled, version: "v", check: nil, settings: [:], parts: [.init(id: "1", content: "", delay: 0, image: [])], date: .now, repeatsEveryDays: nil, tags: [])
        new.timing = .picked
        new.date = .now.addingTimeInterval(3600)
        let draft = new
        try store.keep(draft)
        model.open(draft)
        let first = try #require(model.writing)
        let saving = Task { await first.save(.schedule) }
        try await until { saves() == 1 }
        // a notification takes them away, and "Finish your post" brings them back
        model.writing = nil
        model.open(try #require(store.all(business: "b").first))
        #expect(model.writing === first)
        await model.writing?.save(.schedule)
        await model.writing?.tryAgain()
        gate.withLock { $0 = true }
        await saving.value
        #expect(saves() == 1 && first.done == .saved(.schedule, draft.date) && store.all(business: "b").isEmpty)
    }

    // MARK: Words for one channel

    @Test func wordsForOneChannelStayWhenItIsSwitchedOff() async throws {
        let (model, _) = await model(PretendServer(200, "[]"))
        let channel = try #require(try read("channels", as: ChannelList.self).integrations.first)
        let composer = try #require(model.composer(for: draft()))
        composer.toggle(channel)
        composer.change { $0.textFor[channel.id] = "Just here" }
        composer.toggle(channel)
        composer.toggle(channel)
        #expect(composer.draft.words(for: channel.id) == "Just here")
    }

    // MARK: Channels and versions that changed meanwhile

    @Test func aChannelThatIsGoneIsTakenOffAndSaid() async throws {
        let (model, _) = await model(PretendServer(200, String(decoding: try fixture("channels"), as: UTF8.self)))
        let known = try #require(model.channels.value?.first)
        var draft = draft()
        draft.channels = [known.id, "gone"]
        let composer = try #require(model.composer(for: draft))
        await composer.open()
        #expect(composer.draft.channels == [known.id] && composer.problems.count == 1)
    }

    @Test func aBrokenChannelHasToComeOffFirst() throws {
        let known = try read("channels", as: ChannelList.self).integrations
        let broken = try #require(known.first { $0.needsConnecting })
        var draft = draft()
        draft.channels = [broken.id]
        draft.date = .now.addingTimeInterval(3600)
        #expect(draft.missing(.schedule, known: known, overview: try read("phone")).contains(.reconnect(broken.id)))
        #expect(!draft.missing(.draft, known: known, overview: try read("phone")).contains(.reconnect(broken.id)))
    }

    @Test func anAssistantsPostGetsTheCheckOfThisSession() async throws {
        let old = try String(decoding: fixture("group"), as: UTF8.self)
        let group: PostGroup = try read("group")
        for (check, version, stale) in [("new", group.version, false), ("new", "2030-01-01T00:00:00.000Z", true)] {
            var fields = try #require(JSONSerialization.jsonObject(with: Data(old.utf8)) as? [String: Any])
            fields["calendarCheck"] = check
            var parts = try #require(fields["posts"] as? [[String: Any]])
            for index in parts.indices { parts[index]["updatedAt"] = version }
            fields["posts"] = parts
            let answer = String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)
            let (model, _) = await model(PretendServer { request in
                Answer(status: 200, data: Data((request.url?.path().contains("posts/group") == true ? answer : "[]").utf8), headers: [:])
            })
            var draft = try #require(Draft(editing: group, business: "b"))
            let was = try #require(draft.original)
            draft.original = Original(group: was.group, kind: was.kind, state: was.state, version: was.version, check: "old", settings: was.settings, parts: was.parts, date: was.date, repeatsEveryDays: nil, tags: [])
            draft.text += " and more"
            let composer = try #require(model.composer(for: draft))
            await composer.open()
            #expect(composer.isStale == stale && composer.draft.original?.check == (stale ? "old" : "new") && composer.draft.text == draft.text)
        }
    }

    @Test func opensNotificationsOnceItIsOnlineAgain() async throws {
        let online = Mutex(false)
        let server = PretendServer { request in
            guard online.withLock({ $0 }) else { throw URLError(.notConnectedToInternet) }
            let path = request.url?.path() ?? ""
            let body = path.hasSuffix("organizations") ? #"[{"id":"b","name":"Mine"},{"id":"other","name":"Other"}]"#
                : path.hasSuffix("self") ? #"{"id":"u","email":"e","orgId":"b"}"#
                : path.hasSuffix("ours/phone") ? #"{"on":true}"# : "[]"
            return Answer(status: 200, data: Data(body.utf8), headers: [:])
        }
        let model = AppModel(carrier: server, drafts: DraftStore(root: folder))
        UserDefaults.standard.set(true, forKey: "installed")
        UserDefaults.standard.set(try JSONEncoder().encode(mine), forKey: "business")
        #expect(Keychain.session.save("t"))
        await model.start()
        #expect(model.phase == .signedIn && model.businesses.isEmpty && model.business == mine)
        online.withLock { $0 = true }
        model.open(try #require(Tap(["type": "fail", "organizationId": "other"])))
        try await until { model.business == other && model.queueList == .attention && model.tab == .queue }
        #expect(model.businesses.count == 2)
        // the photos it is about, with their business
        model.open(try #require(Tap(["type": "info", "organizationId": "b", "page": "/photo-posts?batch=p-1"])))
        try await until { model.photoPage == .server("p-1") }
        #expect(model.business == mine && model.sheet == nil)
        model.photoPage = nil
        // back after a moment nothing is asked for again, after a while everything on the screen is
        let changes = model.changes
        model.left = .now
        await model.catchUp()
        #expect(model.changes == changes)
        let yesterday = Date.now.addingTimeInterval(-86_400)
        model.left = yesterday
        model.calendarDay = yesterday
        await model.catchUp()
        #expect(model.changes == changes + 1 && Calendar.current.isDateInToday(model.calendarDay) && model.left == nil)
        // Write starts a new post, and the unfinished one stays as it was
        model.write()
        let first = try #require(model.writing)
        first.change { $0.text = "Half a post" }
        model.writing = nil
        model.write(on: .now)
        let second = try #require(model.writing)
        #expect(second !== first && second.draft.text.isEmpty && model.myDrafts.contains { $0.text == "Half a post" })
        model.writing = nil
        // a business that isn't theirs any more
        model.open(try #require(Tap(["type": "info", "organizationId": "gone", "page": "/photo-posts?batch=p-2"])))
        try await Task.sleep(for: .milliseconds(900))
        #expect(model.photoPage == nil && model.business == mine)
        model.signOut()
    }

    /// What they chose on the website, else the server's own, and it is still known with no signal.
    @Test func postsAreInTheBusinessesTimeZone() async throws {
        let answer = Mutex((name: #""Asia/Tokyo""#, online: true))
        let server = PretendServer { request in
            let (name, online) = answer.withLock { $0 }
            guard online else { throw URLError(.notConnectedToInternet) }
            let path = request.url?.path() ?? ""
            let body = path.hasSuffix("organizations") ? #"[{"id":"b","name":"Mine"}]"#
                : path.hasSuffix("self") ? #"{"id":"u","email":"e","orgId":"b","timezoneName":\#(name)}"#
                : path.hasSuffix("ours/phone") ? #"{"on":true,"timezone":"Europe/Athens"}"# : "[]"
            return Answer(status: 200, data: Data(body.utf8), headers: [:])
        }
        func opened() async throws -> AppModel {
            let model = AppModel(carrier: server, drafts: DraftStore(root: folder), photos: PhotoStore(root: folder.appending(path: "photos")))
            UserDefaults.standard.set(true, forKey: "installed")
            #expect(Keychain.session.save("t"))
            await model.start()
            return model
        }
        _ = try await opened()
        #expect(When().zone.identifier == "Asia/Tokyo")
        answer.withLock { $0.online = false }
        BusinessZone.shared.use(nil)
        let model = try await opened()
        #expect(model.phase == .signedIn && When().zone.identifier == "Asia/Tokyo" && model.photos.zone().identifier == "Asia/Tokyo")
        for name in ["null", #""""#, #""Mars/Olympus""#] {
            answer.withLock { $0 = (name, true) }
            BusinessZone.shared.use(nil)
            await model.load()
            #expect(When().zone.identifier == "Europe/Athens")
        }
        model.signOut()
        #expect(BusinessZone.shared.known == nil)
    }

    /// The names and the practice channel are known from last time, before the server has said anything.
    @Test(.timeLimit(.minutes(1))) func channelsHaveTheirNamesWhileTheServerIsSlow() async throws {
        let (answers, go) = AsyncStream<Void>.makeStream(), slow = Mutex(false)
        let server = PretendServer { request in
            if slow.withLock({ $0 }) { for await _ in answers {} }
            let path = request.url?.path() ?? ""
            let body = path.hasSuffix("organizations") ? #"[{"id":"names","name":"Mine"}]"#
                : path.hasSuffix("self") ? #"{"id":"u","email":"e","orgId":"names"}"#
                : path.hasSuffix("ours/phone") ? #"{"on":true,"names":{"sandbox":"Test channel"},"channels":[{"providers":["sandbox"],"maxMedia":4,"video":"mixed","settings":{},"fields":[],"test":true}]}"# : "[]"
            return Answer(status: 200, data: Data(body.utf8), headers: [:])
        }
        func made() throws -> AppModel {
            UserDefaults.standard.set(true, forKey: "installed")
            #expect(Keychain.session.save("t"))
            return AppModel(carrier: server, drafts: DraftStore(root: folder), photos: PhotoStore(root: folder.appending(path: "photos")))
        }
        await try made().start()
        slow.withLock { $0 = true }
        let model = try made()
        let opening = Task { await model.start() }
        try await until { model.phase == .signedIn }
        #expect(model.kindTitle("sandbox") == "Test channel" && model.isPractice("sandbox") && model.businesses.isEmpty)
        go.finish()
        await opening.value
        model.signOut()
    }

    /// iOS started the app for photos, and the server says they are signed out: straight away, or only when it comes to sending.
    @Test(.timeLimit(.minutes(1)), arguments: ["organizations", "photo-posts"])
    func photosThatWaitForSomeoneSignedOutAreToldOnce(_ closed: String) async throws {
        let server = PretendServer { request in
            let path = request.url?.path() ?? ""
            if path.hasSuffix(closed), closed == "organizations" || request.httpMethod == "POST" { return Answer(status: 401, data: Data(), headers: [:]) }
            let body = path.hasSuffix("organizations") ? #"[{"id":"b","name":"Mine"}]"#
                : path.hasSuffix("self") ? #"{"id":"u","email":"e","orgId":"b"}"#
                : path.hasSuffix("ours/phone") ? #"{"on":true}"# : "[]"
            return Answer(status: 200, data: Data(body.utf8), headers: [:])
        }
        let photos = PhotoStore(root: folder.appending(path: "photos"))
        for id in ["p", "q"] {
            var batch = PhotoBatch(person: "u", business: "b")
            batch.photos = [.init(uploaded: PostMedia(id: "m", path: "https://example.test/1.jpg"))]
            batch.press = .init(id: id, at: .now, zone: "Europe/London", about: nil, channels: nil, everyDays: nil, askPeople: nil)
            try photos.keep(batch)
        }
        let model = AppModel(carrier: server, drafts: DraftStore(root: folder), photos: photos)
        var told = 0
        model.photos.refused = { _ in told += 1 }
        UserDefaults.standard.set(true, forKey: "installed")
        UserDefaults.standard.set(try JSONEncoder().encode(mine), forKey: "business")
        Owner(person: "u", business: mine).keep()
        #expect(Keychain.session.save("t"))
        await model.finishPhotos()
        try await Task.sleep(for: .milliseconds(100))
        #expect(model.phase == .signedOut && told == 1 && !model.photos.canGoOn)
        // they wait for the owner
        #expect(photos.all(person: "u").count == 2)
    }

    // MARK: Next free time

    /// A server with a free time for each address, that can be out of reach.
    private final class Timetable: Sendable {
        let times = Mutex([String: Date]()), saved = Mutex(0)
        subscript(_ path: String) -> Date? {
            get { times.withLock { $0[path] } }
            set { times.withLock { $0[path] = newValue } }
        }
    }
    private func server(_ table: Timetable) -> PretendServer {
        PretendServer { request in
            let path = request.url?.path() ?? ""
            if path.contains("find-slot") {
                guard let time = table[path.components(separatedBy: "/").last ?? ""] else { throw URLError(.notConnectedToInternet) }
                return Answer(status: 200, data: Data(#"{"date":"\#(ServerDate.wire(time))"}"#.utf8), headers: [:])
            }
            if path.hasSuffix("/posts") { table.saved.withLock { $0 += 1 } }
            return Answer(status: 200, data: Data("[]".utf8), headers: [:])
        }
    }
    private func hour(_ hours: Int) -> Date { Date(timeIntervalSince1970: ((Date.now.timeIntervalSince1970 / 3600).rounded(.down) + Double(hours)) * 3600) }

    @Test func aDraftFromHoursAgoFindsTheNextFreeTimeAgain() async throws {
        let table = Timetable()
        table["find-slot"] = hour(2)
        let (model, _) = await model(server(table))
        var draft = draft()
        draft.date = hour(-3)
        let composer = try #require(model.composer(for: draft))
        for hours in [2, 5] {
            // each time it is on screen
            table["find-slot"] = hour(hours)
            let shown = Task { await composer.followFreeTime() }
            try await until { composer.draft.date == hour(hours) }
            shown.cancel()
            await shown.value
        }
        composer.change { $0.timing = .picked }
        table["find-slot"] = hour(9)
        await composer.followFreeTime()
        #expect(composer.draft.date == hour(5))
    }

    @Test func aDraftFirstOpenedOfflineIsPressedOnceMoreWithItsTime() async throws {
        let table = Timetable()
        let (model, _) = await model(server(table))
        let composer = try #require(model.composer(for: draft()))
        await composer.save(.schedule)
        #expect(composer.draft.date == nil && composer.problems == ["You’re offline, so nothing was sent. Your post is safe on this phone."])
        table["find-slot"] = hour(2)
        await composer.save(.schedule)
        #expect(composer.draft.date == hour(2) && composer.problems.first?.hasPrefix("The next free time is now ") == true)
        // the button now says that time, and what else is missing is said as before
        await composer.save(.schedule)
        #expect(composer.problems == ["Choose where to post it."] && table.saved.withLock { $0 } == 0)
    }

    @Test func oneChannelHasItsOwnFreeTimes() async throws {
        let table = Timetable()
        table["find-slot"] = hour(2)
        table["a"] = hour(4)
        let (model, _) = await model(server(table))
        let composer = try #require(model.composer(for: draft()))
        for (channels, hours) in [([], 2), (["a"], 4), (["a", "b"], 2)] {
            composer.change { $0.channels = channels }
            let shown = Task { await composer.followFreeTime() }
            try await until { composer.draft.date == hour(hours) }
            shown.cancel()
            await shown.value
        }
    }

    // MARK: How long it may be

    /// The server counts as the web does, where most emoji are two.
    @Test func lettersLeftAreCountedAsTheServerDoes() async throws {
        let answer = #"[{"id":"x","maximumCharacters":280},{"id":"f","maximumCharacters":63206}]"#
        let (model, _) = await model(PretendServer { request in
            Answer(status: 200, data: Data((request.url?.path().hasSuffix("posts/valid") == true ? answer : "[]").utf8), headers: [:])
        })
        let composer = try #require(model.composer(for: draft()))
        func length(_ words: String) async -> Composer.Length? {
            composer.change { $0.text = words; $0.channels = ["x", "f"] }
            await composer.checkLength()
            return composer.length
        }
        let far = await length(String(repeating: "a", count: 100))
        #expect(far?.left == 180 && far?.isNear == false && far?.channel == "x")
        let near = await length(String(repeating: "a", count: 268) + "👍")
        #expect(near?.left == 10 && near?.isNear == true && near?.isOver == false)
        let over = await length(String(repeating: "👍", count: 141))
        #expect(over?.left == -2 && over?.isOver == true)
    }

    // MARK: Leaving

    @Test func signingOutStopsNotificationsWithTheSessionThatEnds() async throws {
        let server = PretendServer { request in
            let isLogin = request.url?.path().hasSuffix("auth/login") == true
            return Answer(status: 200, data: Data("{}".utf8), headers: isLogin ? ["set-cookie": "auth=mine; Path=/"] : [:])
        }
        let model = AppModel(carrier: server, drafts: DraftStore(root: folder))
        try await model.signIn(email: "a", password: "b")
        await model.switch(to: mine)
        let composer = try #require(model.composer(for: draft()))
        await Notifier.shared.registered(Data([1, 171]))
        model.signOut()
        #expect(model.api.token == nil && composer.isOver)
        func stops() -> [URLRequest] { server.asked.withLock { $0.filter { $0.url?.path().hasSuffix("notifications/stop") == true } } }
        try await until { !stops().isEmpty }
        let stop = try #require(stops().first)
        #expect(stop.value(forHTTPHeaderField: "auth") == "mine")
        #expect(stop.httpBody == Data(#"{"token":"01ab"}"#.utf8))
    }
}
