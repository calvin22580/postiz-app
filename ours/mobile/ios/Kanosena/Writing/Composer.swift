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
final class Composer {
    enum Upload: Equatable { case preparing(Double), sending(Double), failed(String) }
    enum Step: Equatable { case writing, checking, saving }
    enum Done: Equatable { case saved(SaveKind, Date?), leave }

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

    private let model: AppModel
    private let api: API
    private let store: DraftStore

    init(_ draft: Draft, model: AppModel, store: DraftStore = .shared) {
        self.draft = draft
        self.model = model
        self.store = store
        api = model.api
    }

    var channels: [Channel] { model.channels.value ?? [] }
    var isLocked: Bool { draft.unsure != nil || draft.asItIs || step != .writing }
    var isEditing: Bool { draft.original != nil }

    /// Every change goes through here, so that it is on the phone at once.
    func change(_ change: (inout Draft) -> Void) {
        guard draft.unsure == nil, !draft.asItIs else { return }
        let before = draft
        change(&draft)
        guard draft != before else { return }
        problems = []
        if draft.isEmpty { store.remove(draft.id) } else { try? store.keep(draft) }
    }

    func binding<Value>(_ path: WritableKeyPath<Draft, Value>) -> Binding<Value> {
        Binding { self.draft[keyPath: path] } set: { value in self.change { $0[keyPath: path] = value } }
    }

    // MARK: Opening

    func open() async {
        // a photo the phone never finished handing over, before the app was closed
        change { $0.media.removeAll { $0.file == nil && $0.uploaded == nil } }
        for item in draft.media where item.uploaded == nil { startUpload(item.id) }
        if draft.channels.isEmpty, draft.original == nil {
            let last = UserDefaults.standard.stringArray(forKey: lastKey) ?? []
            let usable = channels.filter(canWrite)
            let chosen = usable.count == 1 ? usable : usable.filter { last.contains($0.id) }
            change { $0.channels = chosen.map(\.id) }
        }
        if draft.timing == .nextFree { await findFreeTime() }
    }

    private var lastKey: String { "channels.\(draft.business)" }

    /// Whether this app can write for it. The others are written for on the website.
    func canWrite(_ channel: Channel) -> Bool { !channel.disabled && !channel.needsConnecting && model.overview?.kind(channel.kind) != nil }

    func toggle(_ channel: Channel) {
        change { draft in
            if let place = draft.channels.firstIndex(of: channel.id) {
                draft.channels.remove(at: place)
                draft.textFor[channel.id] = nil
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

    func findFreeTime() async {
        let slot: FreeSlot? = try? await api.get(draft.channels.count == 1 ? "posts/find-slot/\(draft.channels[0])" : "posts/find-slot")
        if let slot, draft.timing == .nextFree { change { $0.date = slot.date } }
    }

    // MARK: Photos and videos

    /// Adds a photo or video at once, and gets it ready and sent behind it.
    func add(isVideo: Bool, _ load: @escaping @Sendable () async throws -> URL?) {
        guard !isLocked else { return }
        let item = DraftMedia(isVideo: isVideo)
        change { $0.media.append(item) }
        uploads[item.id] = .preparing(0)
        let folder = store.file("", of: draft.id)
        Task {
            do {
                guard let source = try await load() else { throw Problem.unreadable }
                defer { try? FileManager.default.removeItem(at: source) }
                let name = try await MediaFile.prepare(source, in: folder) { done in
                    Task { @MainActor in if case .preparing = self.uploads[item.id] { self.uploads[item.id] = .preparing(done) } }
                }
                update(item.id) { $0.file = name; $0.isVideo = name.hasSuffix(".mp4") }
                await send(item.id)
            } catch { uploads[item.id] = .failed(Problem(error).words) }
        }
    }

    func add(_ items: [MediaItem]) {
        change { draft in
            draft.media += items.map { item in
                let media = PostMedia(id: item.id, path: item.path)
                return DraftMedia(isVideo: media.isVideo, uploaded: media, alt: item.alt ?? "")
            }
        }
    }

    func startUpload(_ id: UUID) { Task { await send(id) } }

    private func send(_ id: UUID) async {
        guard let name = draft.media.first(where: { $0.id == id })?.file else { return }
        uploads[id] = .sending(0)
        do {
            let saved = try await api.upload(store.file(name, of: draft.id)) { done in
                Task { @MainActor in if case .sending = self.uploads[id] { self.uploads[id] = .sending(done) } }
            }
            update(id) { $0.uploaded = saved }
            uploads[id] = nil
        } catch { uploads[id] = .failed(Problem(error).words) }
    }

    func update(_ id: UUID, _ change: (inout DraftMedia) -> Void) {
        self.change { draft in
            if let place = draft.media.firstIndex(where: { $0.id == id }) { change(&draft.media[place]) }
        }
    }

    func remove(_ id: UUID) {
        uploads[id] = nil
        if let name = draft.media.first(where: { $0.id == id })?.file { try? FileManager.default.removeItem(at: store.file(name, of: draft.id)) }
        change { $0.media.removeAll { $0.id == id } }
    }

    func move(_ id: UUID, by step: Int) {
        change { draft in
            guard let place = draft.media.firstIndex(where: { $0.id == id }), draft.media.indices.contains(place + step) else { return }
            draft.media.swapAt(place, place + step)
        }
    }

    /// The picture to show for it, from this phone while it has one.
    func picture(_ item: DraftMedia) -> URL? {
        if let name = item.file { return store.file(name, of: draft.id) }
        return item.uploaded.flatMap { AppModel.address(of: $0.path) }
    }

    // MARK: Checking the length while writing

    struct Length: Equatable { let left: Int, channel: String, isOver: Bool }

    /// The strictest channel's room for more words.
    var length: Length? {
        let all = checks.compactMap { check -> Length? in
            guard let most = check.maximumCharacters, draft.channels.contains(check.id) else { return nil }
            let left = most - draft.words(for: check.id).count
            return Length(left: left, channel: check.id, isOver: left < 0 || check.tooLong == true)
        }
        return all.first(where: \.isOver) ?? all.min { $0.left < $1.left }
    }

    func checkLength() async {
        guard !draft.channels.isEmpty, draft.unsure == nil else { checks = []; return }
        try? await Task.sleep(for: .milliseconds(500))
        if !Task.isCancelled, let found = try? await askServer() { checks = found }
    }

    private struct Posts: Encodable { let posts: JSONValue }

    private func askServer() async throws -> [Check] {
        guard case .object(let body) = draft.body(.schedule, known: channels, overview: model.overview), let posts = body["posts"] else { return [] }
        return try API.read(try await api.send("POST", "posts/valid", Posts(posts: posts)).data)
    }

    // MARK: Saving

    func missing(_ kind: SaveKind) -> [Missing] { draft.missing(kind, known: channels, overview: model.overview) }

    func save(_ kind: SaveKind) async {
        guard step == .writing, draft.unsure == nil else { return }
        problems = []
        let missing = missing(kind)
        guard missing.isEmpty else { problems = missing.map(words); return }
        step = .checking
        defer { step = .writing }
        if kind == .schedule, draft.timing == .nextFree {
            let before = draft.date
            await findFreeTime()
            if draft.date != before, let date = draft.date {
                problems = [String(localized: "That time has just been taken. The next free one is \(When().exact(date)).")]
                return
            }
        }
        do {
            if kind != .draft {
                let found = try await askServer().compactMap(words)
                guard found.isEmpty else { problems = found; return }
            }
            step = .saving
            try await finish(kind) { try await $0.save(self.draft, as: kind, known: self.channels, overview: self.model.overview) }
        } catch let problem as Problem {
            problems = [problem == .offline ? String(localized: "You're offline, so nothing was sent. Your post is safe on this phone.") : problem.words]
        } catch {
            problems = [String(localized: "This phone couldn't store your post, so nothing was sent. Free up some space, then try again.")]
        }
    }

    func tryAgain() async {
        guard step == .writing, let kind = draft.unsure?.kind else { return }
        step = .saving
        defer { step = .writing }
        tries += 1
        try? await finish(kind) { try await $0.again(self.draft) }
    }

    /// The owner looked, and it isn't there.
    func startOver() {
        // the post itself is still on the server, to press again
        guard !draft.asItIs else { return throwAway() }
        draft.unsure = nil
        tries = 0
        try? store.keep(draft)
    }

    private func finish(_ kind: SaveKind, _ run: (Saver) async throws -> (Draft, Saved)) async throws {
        let api = api, store = store
        let background = UIApplication.shared.beginBackgroundTask()
        defer { UIApplication.shared.endBackgroundTask(background) }
        let date = draft.date
        let (after, saved) = try await run(Saver(send: { try await api.save($0) }, keep: { try store.keep($0) }))
        draft = after
        switch saved {
        case .yes:
            if draft.original == nil { UserDefaults.standard.set(draft.channels, forKey: lastKey) }
            store.remove(draft.id)
            model.changed()
            done = .saved(kind, date)
            if kind == .schedule {
                Task {
                    // after the screen it was written on has gone
                    try? await Task.sleep(for: .seconds(1.5))
                    Notifier.shared.offer()
                }
            }
        case .no(.reason(let reason)): problems = [reason ?? String(localized: "Kanosena couldn't take this post. Nothing was saved.")]
        case .no(.changed): isStale = true
        case .no(.signedOut): api.onProblem(.signedOut)
        case .no(.businessGone): api.onProblem(.businessGone)
        case .unsure: model.changed()
        }
    }

    // MARK: When someone else changed it

    /// Opens the newer version, with the owner's words on it or without.
    func reload(keepingMine: Bool) async {
        guard let id = draft.original?.parts.first?.id else { return }
        step = .checking
        defer { step = .writing }
        do {
            guard let group = try await Source(api: api, cache: nil).group(ofPost: id) else {
                problems = [String(localized: "This post isn't there any more.")]
                return
            }
            let post: PostGroup = try await api.get("posts/group/\(group)")
            guard post.first.state != .sent else {
                problems = [String(localized: "This post has gone out, so it can't be changed any more.")]
                return
            }
            if keepingMine {
                change { $0.original = Original(post) }
            } else if let newer = Draft(editing: post, business: draft.business) {
                store.remove(draft.id)
                draft = newer
            } else {
                problems = [String(localized: "The newer version can only be opened on the website.")]
                return
            }
            isStale = false
        } catch { problems = [Problem(error).words] }
    }

    func throwAway() {
        store.remove(draft.id)
        done = .leave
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
            ? String(localized: "A photo or video didn't upload. Try it again, or remove it.")
            : String(localized: "Your photos and videos are still uploading.")
        case .time: String(localized: "Choose when it goes out.")
        case .past: String(localized: "That time has passed. Choose a later one.")
        case .media(let id): String(localized: "Add a photo or video for \(name(id)).")
        case .tooMany(let id, let most): String(localized: "\(name(id)) takes \(most) photos or videos at most.")
        case .videoAlone(let id): String(localized: "On \(name(id)), a video goes on its own, without other photos or videos.")
        case .noVideo(let id): String(localized: "\(name(id)) takes photos here, not videos.")
        case .oneVideo(let id): String(localized: "\(name(id)) needs one video, and nothing else.")
        case .field(let id, let label): String(localized: "\(name(id)) needs this: \(label).")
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
