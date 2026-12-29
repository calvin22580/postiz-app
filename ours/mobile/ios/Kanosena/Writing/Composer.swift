import SwiftUI

/// What the server says about the words before they are saved
/// (POST /posts/valid).
struct Check: Decodable, Sendable {
    let id: String
    let settingsError: String?
    /// true when it is good, otherwise the reason.
    let errors: JSONValue?
    let emptyContent: Bool?
    let tooLong: Bool?
    let maximumCharacters: Int?
}

/// One post being written: the draft, its uploads and its way to the server.
@MainActor @Observable
final class Composer: Identifiable {
    typealias Load = @Sendable () async throws -> URL?
    enum Upload: Equatable { case preparing(Double), sending(Double), failed(String) }
    enum Step: Equatable { case writing, checking, saving }
    enum Done: Equatable { case saved(SaveKind, Date?), leave
        /// The business's owner says yes first.
        case waiting
        /// An earlier press had worked. Whether it goes out by itself, nobody said.
        case savedBefore
    }

    private(set) var draft: Draft
    private(set) var step: Step = .writing
    private(set) var uploads: [UUID: Upload] = [:]
    /// What to put right, said after a press.
    private(set) var problems: [String] = []
    /// Someone changed the post since it was opened.
    private(set) var isStale = false
    /// How often an unsure save has been tried again.
    private(set) var tries = 0
    private(set) var checks: [Check] = []
    private(set) var done: Done?
    /// The phone has no room for what is being written.
    private(set) var isFull = false

    nonisolated let id: UUID
    private let model: AppModel
    private let api: API
    private let store: DraftStore
    @ObservationIgnored private var hasOpened = false
    /// Its session ended while something was still under way.
    @ObservationIgnored private var isRetired = false
    @ObservationIgnored private var work: [UUID: Task<Void, Never>] = [:]
    /// Where to get a photo or video from once more, while the app is open.
    @ObservationIgnored private var loads: [UUID: Load] = [:]

    /// Only made by `AppModel.composer(for:)`, so that a draft has one.
    init(_ draft: Draft, model: AppModel, api: API, store: DraftStore) {
        id = draft.id
        self.draft = draft
        self.model = model
        self.api = api
        self.store = store
    }

    /// Saved, thrown away or left behind: it never writes anything again.
    var isOver: Bool { done != nil || isRetired }
    private var isHere: Bool { !isOver && draft.business == api.business }

    var channels: [Channel] { model.channels.value ?? [] }
    var isLocked: Bool { draft.unsure != nil || draft.asItIs || step != .writing }
    var isEditing: Bool { draft.original != nil }

    /// Every change goes through here, so that it is on the phone at once.
    func change(_ change: (inout Draft) -> Void) {
        guard !isOver, draft.unsure == nil, !draft.asItIs else { return }
        let before = draft
        change(&draft)
        guard draft != before else { return }
        problems = []
        if draft.isEmpty { store.remove(draft.id); isFull = false } else {
            store.keepSoon(draft) { worked in Task { @MainActor in if self.isFull == worked { self.isFull = !worked } } }
        }
    }

    /// Another day, pressed in the calendar.
    func plan(for date: Date) { change { $0.timing = .picked; $0.date = date } }

    /// Whoever was signed in has left. The draft stays on the phone.
    func retire() {
        isRetired = true
        stop()
    }

    private func stop() {
        work.values.forEach { $0.cancel() }
        work = [:]
        loads = [:]
    }

    private func finish(_ how: Done) {
        done = how
        stop()
        store.remove(draft.id)
        model.finished(self)
        model.tell(how)
    }

    func binding<Value>(_ path: WritableKeyPath<Draft, Value>) -> Binding<Value> {
        Binding { self.draft[keyPath: path] } set: { value in self.change { $0[keyPath: path] = value } }
    }

    // MARK: Opening

    /// The first time it is on screen.
    func open() async {
        guard isHere, !hasOpened else { return }
        hasOpened = true
        // the phone never finished handing these over before the app was closed
        let gone = draft.media.filter { $0.file == nil && $0.source == nil && $0.uploaded == nil && uploads[$0.id] == nil }.map(\.id)
        change { $0.media.removeAll { gone.contains($0.id) } }
        for item in draft.media where item.uploaded == nil && uploads[item.id] == nil { startUpload(item.id) }
        if draft.channels.isEmpty, draft.original == nil {
            let last = UserDefaults.standard.stringArray(forKey: lastKey) ?? []
            let usable = channels.filter(canWrite)
            let chosen = usable.count == 1 ? usable : usable.filter { last.contains($0.id) }
            change { $0.channels = chosen.map(\.id) }
        }
        dropGone()
        await renewCheck()
        if !gone.isEmpty { problems = [String(localized: "A photo or video wasn’t ready before the app closed. Add it again.")] }
    }

    /// A channel that was removed since can't be seen here, so it can't be
    /// taken off by hand either.
    func dropGone() {
        guard isHere, !isEditing, draft.unsure == nil, model.channels.problem == nil, model.channels.updated != nil, let known = model.channels.value else { return }
        let gone = draft.channels.filter { id in !known.contains { $0.id == id } }
        guard !gone.isEmpty else { return }
        change { $0.channels.removeAll { gone.contains($0) } }
        problems = [String(localized: "A channel you chose isn’t connected any more, so it’s no longer on this post.")]
    }

    /// The check that comes with an assistant's post is only good for the
    /// session it was loaded in, and this draft may be older than that.
    private func renewCheck() async {
        guard let original = draft.original, original.check != nil, draft.unsure == nil, !draft.asItIs else { return }
        do {
            let post: PostGroup = try await api.get("posts/group/\(original.group)")
            if post.version == original.version { change { $0.original = Original(post) } } else { isStale = true }
        } catch Problem.refused(_, status: 404) { isStale = true } catch {}
    }

    private var lastKey: String { "channels.\(draft.business)" }

    /// Whether this app can write for it. The others are written for on the website.
    func canWrite(_ channel: Channel) -> Bool { !channel.disabled && !channel.needsConnecting && model.overview?.kind(channel.kind) != nil }

    func toggle(_ channel: Channel) {
        change { draft in
            if let place = draft.channels.firstIndex(of: channel.id) {
                // words just for it stay, for when it is chosen again
                draft.channels.remove(at: place)
            } else { draft.channels.append(channel.id) }
        }
    }

    func setting(_ channel: String, _ name: String) -> JSONValue? {
        draft.allSettings(for: channel, kind(channel))[name]
    }
    func set(_ channel: String, _ name: String, to value: JSONValue) {
        change { $0.settings[channel, default: [:]][name] = value }
    }
    func kind(_ channel: String) -> PhoneOverview.Kind? { model.channel(channel).flatMap { model.overview?.kind($0.kind) } }

    // MARK: When

    /// Keeps "Next free time" true for as long as the editor is on screen: a
    /// draft may be hours old, and one channel has its own free times.
    func followFreeTime() async {
        while !Task.isCancelled, isHere, draft.timing == .nextFree, draft.unsure == nil, !draft.asItIs {
            let channels = draft.channels
            // never while a save is on its way with the time that was pressed
            if step == .writing, let date = try? await freeTime(), step == .writing, !Task.isCancelled, draft.timing == .nextFree, draft.channels == channels {
                let said = problems
                change { $0.date = date }
                problems = said
            }
            // until it has passed, or a little later when nothing answered
            try? await Task.sleep(for: .seconds(max(15, draft.date?.timeIntervalSinceNow ?? 0)))
        }
    }

    private func freeTime() async throws -> Date {
        let slot: FreeSlot = try await api.get(draft.channels.count == 1 ? "posts/find-slot/\(draft.channels[0])" : "posts/find-slot")
        return slot.date
    }

    // MARK: Photos and videos

    /// Adds a photo or video at once, and gets it ready and sent behind it.
    func add(isVideo: Bool, _ load: @escaping Load) {
        guard !isLocked, !isOver else { return }
        let item = DraftMedia(isVideo: isVideo)
        change { $0.media.append(item) }
        loads[item.id] = load
        startUpload(item.id)
    }

    func add(_ items: [MediaItem]) {
        change { draft in
            draft.media += items.map { item in
                let media = PostMedia(id: item.id, path: item.path)
                return DraftMedia(isVideo: media.isVideo, uploaded: media, alt: item.alt ?? "")
            }
        }
    }

    /// Goes on from wherever it got to: fetching it, converting it or sending it.
    func startUpload(_ id: UUID) {
        guard !isOver else { return }
        work[id]?.cancel()
        uploads[id] = item(id)?.file == nil ? .preparing(0) : .sending(0)
        work[id] = Task {
            let time = BackgroundTime()
            defer { time.end() }
            do {
                if item(id)?.file == nil { try await prepare(id) }
                try await send(id)
            } catch where !Task.isCancelled && item(id) != nil {
                uploads[id] = .failed(Problem(error).words)
            } catch {}
            // getting it ready may have made the folder again
            if done != nil { store.remove(draft.id) }
        }
    }

    private func item(_ id: UUID) -> DraftMedia? { draft.media.first { $0.id == id } }

    private func prepare(_ id: UUID) async throws {
        if item(id)?.source == nil {
            guard let file = try await loads[id]?() else { throw Problem.unreadable }
            // into the draft's own folder first: the phone may empty the other one
            let name = "in-\(UUID().uuidString.lowercased()).\(file.pathExtension)"
            try store.take(file, as: name, for: draft.id)
            guard item(id) != nil, !isOver else { return store.drop(name, of: draft.id) }
            update(id) { $0.source = name }
        }
        guard let source = item(id)?.source else { throw Problem.unreadable }
        let name = try await MediaFile.prepare(store.file(source, of: draft.id), in: store.file("", of: draft.id)) { done in
            Task { @MainActor in if case .preparing = self.uploads[id] { self.uploads[id] = .preparing(done) } }
        }
        guard item(id) != nil, !isOver else { return store.drop(name, of: draft.id) }
        update(id) { $0.file = name; $0.source = nil; $0.isVideo = name.hasSuffix(".mp4") }
        store.drop(source, of: draft.id)
        loads[id] = nil
        uploads[id] = .sending(0)
    }

    private func send(_ id: UUID) async throws {
        guard !isOver, let name = item(id)?.file else { return }
        let saved = try await api.upload(store.file(name, of: draft.id)) { done in
            Task { @MainActor in if case .sending = self.uploads[id] { self.uploads[id] = .sending(done) } }
        }
        guard item(id) != nil else { return }
        update(id) { $0.uploaded = saved }
        uploads[id] = nil
    }

    func update(_ id: UUID, _ change: (inout DraftMedia) -> Void) {
        self.change { draft in
            if let place = draft.media.firstIndex(where: { $0.id == id }) { change(&draft.media[place]) }
        }
    }

    func remove(_ id: UUID) {
        guard !isLocked, !isOver, let item = item(id) else { return }
        work.removeValue(forKey: id)?.cancel()
        loads[id] = nil
        uploads[id] = nil
        change { $0.media.removeAll { $0.id == id } }
        for name in [item.file, item.source] { if let name { store.drop(name, of: draft.id) } }
    }

    func move(_ id: UUID, by step: Int) {
        change { draft in
            guard let place = draft.media.firstIndex(where: { $0.id == id }), draft.media.indices.contains(place + step) else { return }
            draft.media.swapAt(place, place + step)
        }
    }

    /// The picture to show for it, from this phone while it has one.
    func picture(_ item: DraftMedia) -> URL? {
        if let name = item.file ?? item.source { return store.file(name, of: draft.id) }
        return item.uploaded.flatMap { Site.address(of: $0.path) }
    }

    // MARK: Checking the length while writing

    struct Length: Equatable { let left: Int, channel: String, isOver: Bool, isNear: Bool }

    /// The strictest channel's room for more words.
    var length: Length? {
        let all = checks.compactMap { check -> Length? in
            guard let most = check.maximumCharacters, draft.channels.contains(check.id) else { return nil }
            // counted as the server does, where an emoji is two or more
            let left = most - draft.words(for: check.id).utf16.count
            return Length(left: left, channel: check.id, isOver: left < 0 || check.tooLong == true, isNear: left < most * 3 / 10)
        }
        return all.first(where: \.isOver) ?? all.min { $0.left < $1.left }
    }

    func checkLength() async {
        guard !draft.channels.isEmpty, draft.unsure == nil else { checks = []; return }
        try? await Task.sleep(for: .milliseconds(500))
        if !Task.isCancelled, let found = try? await askServer(channels, model.overview) { checks = found }
    }

    private struct Posts: Encodable { let posts: JSONValue }

    private func askServer(_ known: [Channel], _ overview: PhoneOverview?) async throws -> [Check] {
        guard case .object(let body) = draft.body(.schedule, known: known, overview: overview), let posts = body["posts"] else { return [] }
        return try API.read(try await api.send("POST", "posts/valid", Posts(posts: posts)).data)
    }

    // MARK: Saving

    func missing(_ kind: SaveKind) -> [Missing] { draft.missing(kind, known: channels, overview: model.overview) }

    func save(_ kind: SaveKind) async {
        guard step == .writing, draft.unsure == nil, !isOver else { return }
        guard isHere else { problems = [elsewhere]; return }
        problems = []
        // as they are now, whatever the rest of the app goes on to
        let known = channels, overview = model.overview
        step = .checking
        defer { step = .writing }
        if kind == .schedule, draft.timing == .nextFree {
            do {
                let date = try await freeTime()
                if date != draft.date {
                    // the button said another time, so it is pressed again
                    change { $0.date = date }
                    problems = [String(localized: "The next free time is now \(When().exact(date)).")] + missing(kind).map(words)
                    return
                }
            } catch where draft.date.map({ $0 <= .now }) ?? true {
                if !isOver { problems = [words(Problem(error))] }
                return
            } catch {}
        }
        let missing = draft.missing(kind, known: known, overview: overview)
        guard missing.isEmpty else { problems = missing.map(words); return }
        do {
            if kind != .draft {
                let found = try await askServer(known, overview).compactMap(words)
                guard found.isEmpty else { problems = found; return }
            }
            step = .saving
            try await finish(kind) { try await $0.save(self.draft, as: kind, known: known, overview: overview) }
        } catch where !isOver { problems = [words(Problem(error))] } catch {}
    }

    private func words(_ problem: Problem) -> String {
        switch problem {
        case .offline: String(localized: "You’re offline, so nothing was sent. Your post is safe on this phone.")
        case .full: String(localized: "This phone couldn’t store your post, so nothing was sent. Free up some space, then try again.")
        default: problem.words
        }
    }
    private var elsewhere: String { String(localized: "This post belongs to another business. Switch to that business first.") }

    /// Sends the very same save again, unless that could now post it at once.
    func tryAgain() async {
        guard step == .writing, let kind = draft.unsure?.kind, !isOver else { return }
        guard isHere else { problems = [elsewhere]; return }
        problems = []
        tries += 1
        guard !draft.isTooLate() else { return }
        step = .saving
        defer { step = .writing }
        do { try await finish(kind) { try await $0.again(self.draft) } } catch where !isOver { problems = [words(Problem(error))] } catch {}
    }

    /// The owner looked, and it isn't there.
    func startOver() {
        // the post itself is still on the server, to press again
        guard !draft.asItIs else { return throwAway() }
        guard !isOver else { return }
        let isLate = draft.isTooLate()
        draft.unsure = nil
        tries = 0
        problems = []
        if isLate { draft.timing = .picked; draft.date = MoveSheet.nextHour }
        do { try store.keep(draft) } catch { isFull = true }
    }

    private func finish(_ kind: SaveKind, _ run: (Saver) async throws -> (Draft, Saved)) async throws {
        let api = api, date = draft.date
        let time = BackgroundTime()
        defer { time.end() }
        let (after, saved) = try await run(Saver(send: { try await api.save($0) }, keep: { try await self.keep($0) }))
        guard !isOver else { return }
        if case .yes = saved {} else { draft = after }
        switch saved {
        case .yes(var waiting):
            if draft.original == nil { UserDefaults.standard.set(draft.channels, forKey: lastKey) }
            let goesOut = kind == .schedule || kind == .now
            // saved by an earlier press, and that answer doesn't say whether it waits for the owner
            if waiting == nil, kind != .draft, (try? await api.signOff())?.holds(draft.original?.parts.first?.id) == true { waiting = true }
            guard !isOver else { return }
            finish(waiting == true ? .waiting : waiting == nil && goesOut ? .savedBefore : .saved(kind, date))
            // one that waits for the owner, or repeats, is where the server says it is
            if waiting == false, let news = settled(kind, date) { model.changed(news, for: api.business) } else { model.changed() }
            if kind == .schedule, waiting != true {
                Task {
                    // after the screen it was written on has gone
                    try? await Task.sleep(for: .seconds(1.5))
                    Notifier.shared.offer()
                }
            }
        case .no(let why, let done):
            if !done.isEmpty { model.changed() }
            switch why {
            case .reason(let reason): problems = refused(reason, done)
            case .changed: isStale = true
            case .signedOut: api.onProblem(.signedOut, api)
            case .businessGone: api.onProblem(.businessGone, api)
            }
        case .unsure: model.changed()
        }
    }

    /// A saved post as it stands now, for the lists that had it.
    private func settled(_ kind: SaveKind, _ date: Date?) -> Settled? {
        guard let old = draft.original, let part = old.parts.first, let channel = draft.channels.first, old.repeatsEveryDays == nil else { return nil }
        let post = PostSummary(
            part.id, group: old.group, content: draft.asItIs ? part.content : PostText.html(draft.words(for: channel)),
            date: kind == .now ? .now : date ?? old.date, state: kind == .draft ? .draft : kind == .update ? old.state : .scheduled,
            writtenBy: old.check == nil ? nil : "MCP", channel: model.summary(ofChannel: channel, kind: old.kind)
        )
        return Settled(id: part.id, post: post, media: draft.asItIs ? nil : draft.media.compactMap(\.uploaded))
    }

    private func refused(_ reason: String?, _ done: [String]) -> [String] {
        guard !done.isEmpty else { return [reason ?? String(localized: "Kanosena couldn’t take this post. Nothing was saved.")] }
        let names = done.map { name($0) }.formatted(.list(type: .and).locale(When.locale))
        return [String(localized: "It’s saved for \(names), but not for the rest."), reason].compactMap(\.self)
    }

    private func keep(_ draft: Draft) throws {
        guard !isOver else { throw CancellationError() }
        try store.keep(draft)
    }

    // MARK: When someone else changed it

    /// Opens the newer version, with the owner's words on it or without.
    func reload(keepingMine: Bool) async {
        guard isHere, let id = draft.original?.parts.first?.id else { return }
        step = .checking
        defer { step = .writing }
        do {
            guard let group = try await Source(api: api, cache: nil).group(ofPost: id) else {
                problems = [String(localized: "This post isn’t there any more.")]
                return
            }
            let post: PostGroup = try await api.get("posts/group/\(group)")
            guard post.first.state != .sent else {
                problems = [String(localized: "This post has gone out, so it can’t be changed any more.")]
                return
            }
            // also with the owner's words on it: this app would lose the rest
            guard var newer = Draft(editing: post, business: draft.business) else {
                problems = [String(localized: "The newer version can only be opened on the website.")]
                return
            }
            guard !isOver else { return }
            newer.person = draft.person
            if keepingMine { change { $0.original = Original(post) } } else {
                stop()
                uploads = [:]
                store.remove(draft.id)
                newer.id = draft.id
                draft = newer
            }
            isStale = false
        } catch { problems = [Problem(error).words] }
    }

    func throwAway() {
        if !isOver { finish(.leave) }
    }

    // MARK: Words

    private func name(_ channel: String) -> String {
        guard let channel = model.channel(channel) else { return String(localized: "this channel") }
        let same = channels.filter { $0.kind == channel.kind }.count > 1
        return same ? "\(model.kindName(channel.kind)) (\(channel.name))" : model.kindName(channel.kind)
    }

    func words(_ missing: Missing) -> String {
        switch missing {
        case .channel: String(localized: "Choose where to post it.")
        case .words: String(localized: "Write something, or add a photo.")
        case .uploading: uploads.values.contains { if case .failed = $0 { true } else { false } }
            ? String(localized: "A photo or video didn’t upload. Try it again, or remove it.")
            : String(localized: "Your photos and videos are still uploading.")
        case .time: String(localized: "Choose when it goes out.")
        case .past: String(localized: "That time has passed. Choose a later one.")
        case .media(let id): String(localized: "Add a photo or video for \(name(id)).")
        case .tooMany(let id, let most): String(localized: "\(name(id)) takes \(most) photos or videos at most.")
        case .videoAlone(let id): String(localized: "On \(name(id)), a video goes on its own, without other photos or videos.")
        case .noVideo(let id): String(localized: "\(name(id)) takes photos here, not videos.")
        case .oneVideo(let id): String(localized: "\(name(id)) needs one video, and nothing else.")
        case .field(let id, let label): String(localized: "\(name(id)) needs this: \(label).")
        case .reconnect(let id): String(localized: "\(name(id)) needs connecting again on the website first. Take it off this post to carry on.")
        case .website(let id): String(localized: "Posts for \(name(id)) are written on the website.")
        }
    }

    private func words(_ check: Check) -> String? {
        let name = name(check.id)
        if check.emptyContent == true { return String(localized: "Write something for \(name), or add a photo.") }
        if check.tooLong == true { return String(localized: "Your words are too long for \(name). It takes \(check.maximumCharacters ?? 0) characters.") }
        if let reason = check.settingsError, !reason.isEmpty { return "\(name): \(reason)" }
        if let reason = check.errors?.string, !reason.isEmpty { return "\(name): \(reason)" }
        return nil
    }
}

/// A little longer to finish, after the owner has gone to another app.
@MainActor
final class BackgroundTime {
    private var id = UIBackgroundTaskIdentifier.invalid
    init() { id = UIApplication.shared.beginBackgroundTask { [weak self] in self?.end() } }
    func end() {
        if id != .invalid { UIApplication.shared.endBackgroundTask(id) }
        id = .invalid
    }
}
