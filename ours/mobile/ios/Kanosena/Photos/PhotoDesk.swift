import Foundation
import Observation

/// Turns photos into posts: makes them ready, sends them one by one, asks for
/// the posts exactly once and follows them until they are written. Goes on by
/// itself after the owner pressed the button, also when the app was closed.
@MainActor @Observable
final class PhotoDesk {
    typealias Load = @MainActor () async throws -> URL?

    private(set) var owner: Owner?
    private(set) var setup: PhotoSetup?
    /// Why there are no choices to show yet.
    private(set) var setupProblem: Problem?
    private(set) var batches: [PhotoBatch] = []
    /// What the server said last, for the business that is open.
    private(set) var answers: [String: PhotoAnswer] = [:]
    /// Finished, and not looked at yet.
    private(set) var news: [String] = []
    private(set) var troubles: [UUID: Problem] = [:]
    /// Photos that couldn't be opened.
    private(set) var leftOut: [UUID: Int] = [:]
    /// A photo that is taking long to get here, from iCloud for instance.
    private(set) var slow: [UUID: UUID] = [:]
    /// Found half sent when the app was opened.
    private(set) var resumed: Set<UUID> = []
    /// Where a batch of this phone has led: the result it is shown in.
    private(set) var led: [UUID: String] = [:]
    /// What the server said when something about a result didn't work.
    private(set) var remarks: [String: String] = [:]

    /// Something about photos that aren't there any more, for Home to say once.
    private(set) var notice: String?

    let store: PhotoStore
    @ObservationIgnored private var api: API?
    @ObservationIgnored private var cache: DiskCache?
    @ObservationIgnored private var loads: [UUID: Load] = [:]
    @ObservationIgnored private var work: [UUID: Task<Void, Never>] = [:]
    @ObservationIgnored private var watch: Task<Void, Never>?
    /// Written down at least once.
    @ObservationIgnored private var saved: Set<UUID> = []
    /// Nobody is looking while the app is closed, so nothing is followed then.
    @ObservationIgnored var isVisible = true {
        didSet { if isVisible { follow() } else { unfollow() } }
    }
    /// The one in the share sheet.
    @ObservationIgnored var isShared = false
    /// Keeps the phone from stopping us straight away; ends when called.
    @ObservationIgnored var hold: () -> () -> Void = { {} }
    /// Posts were made, moved or taken away.
    @ObservationIgnored var changed: () -> Void = {}
    /// The server said no to what the owner had said yes to.
    @ObservationIgnored var refused: (PhotoBatch) -> Void = { _ in }
    @ObservationIgnored var now: () -> Date = { .now }
    @ObservationIgnored var zone: () -> TimeZone = { BusinessZone.shared.zone }
    @ObservationIgnored var pause: (Double) async throws -> Void = { try await Task.sleep(for: .seconds($0)) }

    static let longestWait: TimeInterval = 24 * 60 * 60
    @ObservationIgnored var patience: Duration = .seconds(20)

    init(store: PhotoStore = .shared) { self.store = store }

    // MARK: Whose

    /// Another person or business shows nothing of the one before. What was
    /// already pressed for another business of the same person is still sent.
    func open(_ new: Owner, api: API, cache: DiskCache? = nil) {
        self.api = api
        self.cache = cache
        if new.person != owner?.person {
            stop()
            batches = []
            resumed = []
            notice = nil
        }
        if new.person != owner?.person || new.business.id != owner?.business.id {
            unfollow()
            setup = nil
            setupProblem = nil
            answers = [:]
            news = []
            led = [:]
            remarks = [:]
        }
        owner = new
    }

    func close() {
        stop()
        owner = nil
        api = nil
        cache = nil
        setup = nil
        batches = []
        answers = [:]
        news = []
        troubles = [:]
        resumed = []
        led = [:]
        remarks = [:]
        notice = nil
    }

    private func stop() {
        for task in work.values { task.cancel() }
        work = [:]
        unfollow()
        loads = [:]
    }

    private func unfollow() {
        watch?.cancel()
        watch = nil
    }

    /// Asked for one of them, an answer is never kept for another.
    private func isOpen(_ asked: Owner) -> Bool { owner?.person == asked.person && owner?.business.id == asked.business.id }

    /// The server under the business a batch was made for, and only while the
    /// person who made it is the one signed in.
    private func api(for batch: PhotoBatch) -> API? {
        guard let owner, owner.person == batch.person, !batch.business.isEmpty, var api, api.token != nil else { return nil }
        api.business = batch.business
        return api
    }

    // MARK: What there is

    /// Reads what is on the phone, goes on with it, and asks the server for the rest.
    func refresh() async {
        carryOn()
        guard let owner, let api else { return }
        await loadSetup()
        guard isOpen(owner), let setup else { return }
        for batch in setup.batches {
            if batch.state == .undone {
                // read once, and again while some of it is still on the calendar
                guard batch.replaces == nil, answers[batch.id] == nil || result(batch.id)?.still ?? 0 > 0 else { continue }
            } else {
                guard answers[batch.id]?.state != batch.state, batch.state == .writing || store.isNews(batch, for: owner) else { continue }
            }
            await fetch(root(of: batch.id), owner, api)
            guard isOpen(owner) else { return }
        }
        for batch in batches where batch.landed && batch.business == owner.business.id {
            guard let id = batch.press?.id else { continue }
            if answers[id] == nil { await fetch(id, owner, api) }
            guard isOpen(owner) else { return }
            // an answer is shown with the questions it is one to
            let top = root(of: id)
            if top != id, answers[top] == nil { await fetch(top, owner, api) }
            guard isOpen(owner) else { return }
        }
        follow()
    }

    func loadSetup() async {
        guard let api, let owner else { return }
        let source = Source(api: api, cache: cache)
        if setup == nil, let kept: PhotoSetup = try? await source.offline.get("ours/photo-posts"), isOpen(owner), isFor(owner, kept.organizationId) { setup = kept }
        do {
            let new: PhotoSetup = try await source.get("ours/photo-posts")
            guard isOpen(owner), isFor(owner, new.organizationId) else { return }
            setup = new
            setupProblem = nil
        } catch {
            guard isOpen(owner) else { return }
            setupProblem = Problem(error)
            // a server that has never heard of it: that is simply off
            if case .refused(_, 404) = Problem(error) {
                setup = nil
                setupProblem = nil
            }
        }
    }

    private func isFor(_ owner: Owner, _ business: String?) -> Bool { business == nil || business == owner.business.id }

    /// The batch, and those that answer its questions with it.
    @discardableResult
    private func fetch(_ id: String, _ owner: Owner, _ api: API) async -> Problem? {
        do {
            var found = [try await api.photoPosts(id)], next = 0
            while next < found.count {
                for answer in found[next].again where !found.contains(where: { $0.id == answer }) {
                    // without one we never saw, the count would be too low: then what we had stays
                    do { found.append(try await api.photoPosts(answer)) } catch Problem.refused(_, 404) {} catch where isOpen(owner) && answers[answer] != nil {}
                }
                next += 1
            }
            guard isOpen(owner) else { return nil }
            for answer in found { keep(answer, for: owner) }
        } catch Problem.refused(_, 404) {
            guard isOpen(owner) else { return nil }
            // it isn't there any more, so there is nothing to wait for
            answers[id] = nil
            news.removeAll { $0 == id }
            for batch in batches where batch.landed && batch.press?.id == id { forget(batch.id) }
        } catch { return Problem(error) }
        return nil
    }

    private func keep(_ answer: PhotoAnswer, for owner: Owner) {
        guard isOpen(owner), isFor(owner, answer.organizationId) else { return }
        let before = answers[answer.id]?.state
        answers[answer.id] = answer
        // only now, as it says itself what it is an answer to
        let top = root(of: answer.id)
        if answer.state == .undone {
            news.removeAll { $0 == answer.id }
            // those that answered it were undone with it
            for (id, other) in answers where id != answer.id && other.state != .undone && root(of: id) == answer.id { answers[id] = nil }
        }
        guard answer.state == .done || answer.state == .failed, before != .done, before != .failed else { return }
        let isNew = !news.contains(top) && !store.wasLooked(at: answer.id, for: owner)
        if isNew { news.insert(top, at: 0) }
        // also when it was made in the share sheet: the lists were read before it
        if before == .writing || isNew { changed() }
    }

    /// The first batch of the ones that belong together.
    func root(of id: String) -> String {
        var top = id, seen: Set = [id]
        while let above = above(top), seen.insert(above).inserted { top = above }
        return top
    }

    private func above(_ id: String) -> String? {
        answers[id]?.replaces ?? setup?.batches.first { $0.id == id }?.replaces
    }

    /// The batch with those that belong to it, as far as they are known.
    func result(_ id: String) -> PhotoResult? {
        guard let top = answers[id] else { return nil }
        var all = [top], next = 0
        while next < all.count {
            all += all[next].again.compactMap { again in all.contains { $0.id == again } ? nil : answers[again] }
            next += 1
        }
        return PhotoResult(answers: all)
    }

    /// The last ones, with those that belong together as one.
    var past: [PhotoSetup.Batch] {
        let rows = setup?.batches ?? []
        // the first of them may be too long ago to be among these
        let together = Dictionary(grouping: rows) { row in rows.contains { $0.id == root(of: row.id) } ? root(of: row.id) : row.id }
        return rows.compactMap { row in
            guard let all = together[row.id] else { return nil }
            var row = row
            row.posts = all.reduce(0) { $0 + ($1.posts ?? 0) }
            row.needsYou = all.reduce(0) { $0 + ($1.needsYou ?? 0) }
            return row
        }
    }

    /// Posts and questions that wait for the owner, apart from those a card of its own tells about.
    var waiting: Int { past.filter { !news.contains($0.id) && $0.state == .done }.reduce(0) { $0 + ($1.needsYou ?? 0) } }

    /// On the phone and not with the server yet, for the business that is open.
    var unsent: [PhotoBatch] { batches.filter { !$0.landed && $0.business == owner?.business.id } }
    var writing: [PhotoAnswer] { answers.values.filter { $0.state == .writing }.sorted { $0.id < $1.id } }
    func readNotice() { notice = nil }
    /// Undone, but the calendar wouldn't let go of all of it.
    var stuck: [PhotoResult] { answers.keys.sorted().compactMap(result).filter { $0.still > 0 } }
    subscript(_ id: UUID) -> PhotoBatch? { batches.first { $0.id == id } }
    /// The name the server knows it by. The app may have sent the one that is in the share sheet.
    func sent(_ id: UUID) -> String? { led[id] ?? self[id].flatMap { $0.landed ? $0.press?.id : nil } }
    func batch(of answer: String) -> PhotoBatch? { batches.first { $0.landed && $0.press?.id == answer } }

    /// It was on the screen: Home needn't mention it any more.
    func look(at id: String) {
        guard let owner, let result = result(id) else { return }
        for answer in result.answers where answer.state != .writing {
            store.look(at: answer.id, for: owner)
            if answer.state != .failed, let batch = batch(of: answer.id) { forget(batch.id) }
        }
        if result.state != .writing { news.removeAll { $0 == id } }
    }

    // MARK: Making one

    /// A new batch, on the phone from its first photo.
    func begin(_ photos: [Load]) -> UUID? {
        guard let owner, !photos.isEmpty else { return nil }
        var batch = PhotoBatch(person: owner.person, business: owner.business.id)
        batch.isShared = isShared ? true : nil
        for load in photos {
            let photo = PhotoBatch.Photo()
            batch.photos.append(photo)
            loads[photo.id] = load
        }
        return add(batch)
    }

    /// The same photos again, for a post that was held back or a batch that
    /// didn't work. They are with the server already.
    func begin(again photos: [PostMedia], note: String = "", as press: PhotoBatch.Press? = nil, replaces: PhotoBatch.Place? = nil, question: String? = nil, isOptional: Bool = false) -> UUID? {
        guard let owner, !photos.isEmpty else { return nil }
        var batch = PhotoBatch(person: owner.person, business: owner.business.id)
        batch.photos = photos.map { PhotoBatch.Photo(uploaded: $0) }
        batch.note = note
        batch.channels = press?.channels
        batch.everyDays = press?.everyDays
        batch.askPeople = press?.askPeople
        batch.askAll = press?.askAll
        batch.replaces = replaces
        batch.question = question
        batch.isOptional = isOptional ? true : nil
        return add(batch)
    }

    private func add(_ batch: PhotoBatch) -> UUID {
        batches.append(batch)
        startNew(batch)
        // a channel may have stopped working since it was last asked
        Task { await loadSetup() }
        return batch.id
    }

    /// On the phone first. While there is no room for it, it waits for "Try again".
    private func startNew(_ batch: PhotoBatch) {
        do {
            try store.keep(batch)
            saved.insert(batch.id)
            start(batch.id)
        } catch { troubles[batch.id] = .full }
    }

    /// Changes what the owner can still change. After the button was pressed
    /// that is nothing.
    func change(_ id: UUID, _ edit: (inout PhotoBatch) -> Void) {
        catchUp(id)
        guard self[id]?.press == nil else { return }
        try? write(id) { edit(&$0); $0.refusal = nil }
    }

    /// How many more fit. None in an answer: that is about the photos it asks about.
    func room(in batch: PhotoBatch) -> Int {
        batch.press == nil && batch.question == nil && batch.replaces == nil ? max((setup?.most ?? 0) - batch.photos.count, 0) : 0
    }

    /// More for the same pile, after the ones it has.
    func add(_ photos: [Load], to id: UUID) {
        catchUp(id)
        guard let batch = self[id] else { return }
        let new = photos.prefix(room(in: batch)).map { (photo: PhotoBatch.Photo(), load: $0) }
        guard let last = new.last?.photo else { return }
        for one in new { loads[one.photo.id] = one.load }
        change(id) { $0.photos += new.map(\.photo) }
        guard self[id]?.photos.contains(where: { $0.id == last.id }) == true else {
            for one in new { loads[one.photo.id] = nil }
            return
        }
        start(id)
    }

    func remove(_ photo: UUID, from id: UUID) {
        guard let batch = self[id], batch.press == nil, let gone = batch.photos.first(where: { $0.id == photo }) else { return }
        loads[photo] = nil
        change(id) { $0.photos.removeAll { $0.id == photo } }
        guard self[id]?.photos.contains(where: { $0.id == photo }) != true else { return }
        for name in [gone.source, gone.file] { if let name { store.drop(name, of: id) } }
    }

    /// The rest goes on without the photo that doesn't come.
    func goOnWithoutSlow(_ id: UUID) {
        guard let photo = slow.removeValue(forKey: id), self[id]?.press == nil else { return }
        work.removeValue(forKey: id)?.cancel()
        remove(photo, from: id)
        if self[id]?.photos.isEmpty == false { start(id) }
    }

    func throwAway(_ id: UUID) {
        catchUp(id)
        guard self[id]?.press == nil else { return }
        forget(id)
    }

    private func forget(_ id: UUID) {
        work.removeValue(forKey: id)?.cancel()
        for photo in self[id]?.photos ?? [] { loads[photo.id] = nil }
        batches.removeAll { $0.id == id }
        troubles[id] = nil
        leftOut[id] = nil
        slow[id] = nil
        resumed.remove(id)
        saved.remove(id)
        store.remove(id)
    }

    /// The app and the share sheet can have the same one open. Everything is on
    /// the phone before it is in memory, so what is kept there is the newest: a
    /// yes given or taken back in the other counts here too, and one that the
    /// other has finished and cleared up is over.
    private func catchUp(_ id: UUID) {
        guard let place = batches.firstIndex(where: { $0.id == id }) else { return }
        guard saved.contains(id) else { return }
        if !store.has(id) { return forget(id) }
        if let kept = store.kept(id) { batches[place] = kept }
    }

    /// On the phone first. When that doesn't work nothing has changed, and it says so.
    private func write(_ id: UUID, _ edit: (inout PhotoBatch) -> Void) throws {
        catchUp(id)
        guard let place = batches.firstIndex(where: { $0.id == id }) else { return }
        var new = batches[place]
        edit(&new)
        guard new != batches[place] else { return }
        do { try store.keep(new) } catch {
            troubles[id] = .full
            throw Problem.full
        }
        saved.insert(id)
        batches[place] = new
    }

    // MARK: What will be sent

    /// What is chosen now, by the owner or as usual. Also one that can't be
    /// used now: its posts say so, and it can be tried there again.
    func places(of batch: PhotoBatch) -> [PhotoSetup.Channel] {
        setup?.channels.filter { batch.channels?.contains($0.id) ?? $0.isUsual } ?? []
    }
    func channels(of batch: PhotoBatch) -> [String] { places(of: batch).map(\.id) }
    func everyDays(of batch: PhotoBatch) -> Int { batch.everyDays ?? setup?.everyDays ?? 1 }
    func askPeople(of batch: PhotoBatch) -> Bool { batch.askPeople ?? setup?.askPeople ?? true }
    /// Nothing when the server doesn't know this choice.
    func askAll(of batch: PhotoBatch) -> Bool? { setup?.askAll.map { batch.askAll ?? $0 } }

    /// The day the first one goes out, where we know it: not once the owner
    /// chose another pace or other channels.
    func from(_ batch: PhotoBatch) -> Date? {
        guard let setup, let next = setup.next, everyDays(of: batch) == setup.everyDays,
              Set(channels(of: batch)) == Set(setup.channels.filter(\.isUsual).map(\.id)) else { return nil }
        let when = When(now: now())
        // kept from another day it says nothing
        return when.day(next).flatMap { $0 > when.now ? $0 : nil }
    }

    /// Nothing when the business is known already.
    func about(of batch: PhotoBatch) -> String? { setup?.about == nil ? nil : batch.about ?? "" }

    enum Missing: Equatable { case setup, photos, about, channels, words }

    func missing(_ batch: PhotoBatch) -> Missing? {
        // what can be chosen is only known for the business that is open
        if setup == nil || batch.business != owner?.business.id { return .setup }
        if !batch.isReady { return .photos }
        if let about = about(of: batch), about.trimmingCharacters(in: .whitespacesAndNewlines).count < 3 { return .about }
        // an answer goes where the first batch went
        if batch.replaces == nil, !places(of: batch).contains(where: { $0.why == nil }) { return .channels }
        if batch.question != nil, batch.isOptional != true, batch.note.isBlank { return .words }
        return nil
    }

    /// The owner's yes. Only ever called by their own press: what they saw is
    /// fixed and written down before anything is asked of the server.
    func press(_ id: UUID) {
        catchUp(id)
        guard let batch = self[id], batch.press == nil, missing(batch) == nil else { return }
        // an answer goes where, and as often as, the first batch did
        let isFirst = batch.replaces == nil
        var press = PhotoBatch.Press(
            id: UUID().uuidString.lowercased(), at: now(), zone: zone().identifier,
            about: about(of: batch)?.trimmingCharacters(in: .whitespacesAndNewlines),
            channels: isFirst ? channels(of: batch) : nil, everyDays: isFirst ? everyDays(of: batch) : nil, askPeople: isFirst ? askPeople(of: batch) : nil,
            askAll: isFirst ? askAll(of: batch) : nil)
        // the same photos and choices are the same batch, however often they are pressed
        if let before = batch.before {
            var same = batch
            same.press = press
            same.press?.id = before.press.id
            same.press?.zone = before.press.zone
            same.press?.instead = before.press.instead
            if (try? same.body()) == before.body {
                let at = press.at
                press = before.press
                press.at = at
            }
        }
        do { try write(id) { $0.press = press; $0.refusal = nil } } catch { return }
        start(id)
    }

    /// The owner wants to change something, or doesn't want it any more,
    /// before the server has answered. It may have arrived: that is asked
    /// before anything else is sent.
    func takeBack(_ id: UUID) {
        catchUp(id)
        guard let batch = self[id], let press = batch.press, !batch.landed else { return }
        work.removeValue(forKey: id)?.cancel()
        resumed.remove(id)
        if let body = try? batch.body() { try? write(id) { if press.tried { $0.before = .init(press: press, body: body) }; $0.press = nil } }
        // photos that weren't sent yet go on, and all of it does when this couldn't be written down
        start(id)
    }

    // MARK: Sending

    /// Everything on this phone that isn't finished yet.
    func carryOn() {
        guard let owner else { return }
        let kept = store.all(person: owner.person)
        // the share sheet may have added, sent or removed some. One that didn't fit on the phone is only here
        batches.removeAll { mine in saved.contains(mine.id) && work[mine.id] == nil && !kept.contains { $0.id == mine.id } }
        for var batch in kept where work[batch.id] == nil {
            // the share sheet is still copying these
            if batch.isShared == true, batch.press == nil, !batch.isReady, now().timeIntervalSince(batch.made) < 600 { continue }
            saved.insert(batch.id)
            if batch.business.isEmpty {
                batch.business = owner.business.id
                // a yes was for the business it was given under, and never for another
                batch.press = nil
                do { try store.keep(batch) } catch { continue }
            }
            if let place = batches.firstIndex(where: { $0.id == batch.id }) { batches[place] = batch } else {
                batches.append(batch)
                if batch.press != nil, !batch.landed { resumed.insert(batch.id) }
            }
            // a photo that never got here is gone
            if batch.press == nil {
                let lost = batch.photos.filter { $0.source == nil && $0.file == nil && $0.uploaded == nil && loads[$0.id] == nil }.map(\.id)
                if lost.count == batch.photos.count {
                    // the sheet is saying why
                    if lost.isEmpty, leftOut[batch.id] != nil { continue }
                    forget(batch.id)
                    if !lost.isEmpty { notice = PhotoWords.lost(lost.count) }
                    continue
                }
                if !lost.isEmpty {
                    do { try write(batch.id) { $0.photos.removeAll { lost.contains($0.id) } } } catch { continue }
                    leftOut[batch.id, default: 0] += lost.count
                }
            }
            if !batch.landed { start(batch.id) } else if now().timeIntervalSince(batch.made) > 7 * Self.longestWait { forget(batch.id) }
        }
    }

    func tryAgain(_ id: UUID) {
        work.removeValue(forKey: id)?.cancel()
        if let batch = self[id], !saved.contains(id) { startNew(batch) } else { start(id) }
    }

    /// Anything the owner said yes to that isn't with the server.
    var isUnfinished: Bool { batches.contains { $0.press != nil && !$0.landed } }

    /// And trying again can help. Not after they were signed out: then nothing is sent for them until they are back.
    var canGoOn: Bool { isUnfinished && !batches.contains { $0.press != nil && !$0.landed && troubles[$0.id] == .signedOut } }

    /// The first of those on this phone, also when nothing was read from it yet.
    var left: PhotoBatch? { owner.flatMap { store.all(person: $0.person).first { $0.press != nil && !$0.landed } } }

    /// Waits until nothing more is being sent.
    func finishWork() async { for task in work.values { await task.value } }

    private func start(_ id: UUID) {
        guard work[id] == nil else { return }
        troubles[id] = nil
        let end = hold()
        work[id] = Task {
            await run(id)
            end()
            if !Task.isCancelled { work[id] = nil }
        }
    }

    private func run(_ id: UUID) async {
        var wait = 2.0
        while !Task.isCancelled, let batch = self[id], !batch.landed {
            do {
                if let photo = batch.photos.first(where: { $0.file == nil && $0.uploaded == nil }) {
                    try await prepare(photo, of: id)
                } else {
                    guard let api = api(for: batch) else { return }
                    if let photo = batch.photos.first(where: { $0.uploaded == nil }) {
                        try await upload(photo, of: id, api)
                    } else if batch.press == nil {
                        return
                    } else { try await ask(batch, api) }
                }
                // straight round again only when something came of it
                if self[id] == batch { throw Problem.unavailable }
                troubles[id] = nil
                wait = 2
                // the server said no: the owner decides again
                if batch.press != nil, self[id]?.press == nil { return }
            } catch {
                if Task.isCancelled || self[id] == nil { return }
                let problem = Problem(error)
                switch problem {
                case .refused(let words, _):
                    if self[id]?.press == nil { troubles[id] = problem } else { try? refuse(id, words) }
                    return
                case .businessGone:
                    giveUp(id)
                    return
                case .signedOut, .full:
                    troubles[id] = problem
                    return
                default:
                    troubles[id] = problem
                    do { try await pause(problem == .tooMany ? 60 : wait) } catch { return }
                    wait = min(wait * 2, 15)
                }
            }
        }
    }

    private func prepare(_ photo: PhotoBatch.Photo, of id: UUID) async throws {
        do {
            var source = photo.source
            if source == nil {
                let late = Task {
                    try await Task.sleep(for: patience)
                    if self[id]?.press == nil { slow[id] = photo.id }
                }
                defer {
                    late.cancel()
                    if slow[id] == photo.id { slow[id] = nil }
                }
                guard let file = try await loads[photo.id]?() else { throw Problem.unreadable }
                let name = "in-\(photo.id.uuidString.lowercased()).\(file.pathExtension)"
                guard self[id]?.photos.contains(where: { $0.id == photo.id }) == true else { return try FileManager.default.removeItem(at: file) }
                try store.take(file, as: name, for: id)
                do { try write(photo.id, of: id) { $0.source = name } } catch {
                    store.drop(name, of: id)
                    throw error
                }
                source = name
            }
            guard let source else { throw Problem.unreadable }
            let name = try await MediaFile.prepare(store.file(source, of: id), in: store.file("", of: id), still: true)
            guard self[id]?.photos.contains(where: { $0.id == photo.id }) == true else { return store.drop(name, of: id) }
            do { try write(photo.id, of: id) { $0.file = name; $0.source = nil } } catch {
                store.drop(name, of: id)
                throw error
            }
            loads[photo.id] = nil
            store.drop(source, of: id)
        } catch where !Task.isCancelled && Problem(error) != .full {
            // a phone without room can't be told from a photo that won't open
            if store.isFull { throw Problem.full }
            // the rest can go without it, and the screen says so
            guard self[id]?.photos.contains(where: { $0.id == photo.id }) == true else { return }
            try leaveOut(photo, of: id)
        }
    }

    private func leaveOut(_ photo: PhotoBatch.Photo, of id: UUID) throws {
        try write(id) { batch in
            batch.photos.removeAll { $0.id == photo.id }
            // what they said yes to had it: they decide about the rest again
            if batch.press != nil {
                batch.press = nil
                batch.refusal = String(localized: "One of your photos isn’t on this phone any more. Press the button to go on without it.")
            }
        }
        loads[photo.id] = nil
        for name in [photo.source, photo.file] { if let name { store.drop(name, of: id) } }
        leftOut[id, default: 0] += 1
    }

    private func upload(_ photo: PhotoBatch.Photo, of id: UUID, _ api: API) async throws {
        guard let name = photo.file, FileManager.default.fileExists(atPath: store.file(name, of: id).path(percentEncoded: false)) else { return try leaveOut(photo, of: id) }
        let saved = try await api.upload(store.file(name, of: id))
        try write(photo.id, of: id) { $0.uploaded = saved }
    }

    private func write(_ photo: UUID, of id: UUID, _ edit: (inout PhotoBatch.Photo) -> Void) throws {
        try write(id) { batch in
            if let place = batch.photos.firstIndex(where: { $0.id == photo }) { edit(&batch.photos[place]) }
        }
    }

    /// Asks for the posts. The server makes one batch for one id, however
    /// often it hears it, and the id is written down before it is first used.
    private func ask(_ batch: PhotoBatch, _ api: API) async throws {
        guard var press = batch.press else { return }
        if let before = batch.before?.press, before.id != press.id, !press.tried {
            // made with something the owner has changed since: only what they see now counts
            let arrived = try await find(before.id, api)
            // but a question is answered once
            if let arrived, batch.replaces != nil { return try land(batch.id, arrived) }
            press.instead = arrived?.id ?? before.instead
        }
        let isOld = now().timeIntervalSince(press.at) > Self.longestWait
        if press.tried || isOld {
            if let found = try await find(press.id, api) { return try land(batch.id, found) }
            if isOld {
                let why = press.instead == nil
                    ? String(localized: "There was no connection for over a day, so nothing was made. Do you still want these posts?")
                    : String(localized: "There was no connection for over a day, so your changes weren’t sent. Do you still want them?")
                return try await refuse(batch.id, why, instead: press.instead, api)
            }
        }
        // they can have taken it back while that was asked, also in the share sheet
        try Task.checkCancellation()
        catchUp(batch.id)
        guard self[batch.id]?.press?.id == press.id else { return }
        press.tried = true
        try write(batch.id) { $0.press = press }
        var asked = batch
        asked.press = press
        let answer = try await api.send(asked), words = API.told(answer)
        switch answer.status {
        case 200..<300:
            // one that broke off half way is no answer: it is asked for again
            try land(batch.id, API.read(answer.data))
        case 404 where batch.replaces != nil, 409:
            // someone has this id already: show it, or let the owner start again
            if let found = try await find(press.id, api) { return try land(batch.id, found) }
            if let first = batch.replaces?.batch, try await find(first, api) != nil {
                return try giveBack(batch, to: first, words, api)
            }
            if batch.replaces != nil { return try refuse(batch.id, stillHere) }
            try await refuse(batch.id, press.instead == nil ? sendAgain : words ?? sendAgain, instead: press.instead, api)
        case 401: try api.checked(answer)
        case 403 where answer.headers["reload"] == "true": try api.checked(answer)
        case 408, 425: throw Problem.unavailable
        case 400..<500:
            // a photo the server no longer has goes up again
            if answer.status == 400 { try write(batch.id) { for place in $0.photos.indices where $0.photos[place].file != nil { $0.photos[place].uploaded = nil } } }
            try await refuse(batch.id, words ?? stillHere, instead: press.instead, api)
        case 503:
            // with a reason nothing was made, and trying by itself won't help
            guard let words else { throw Problem.unavailable }
            if let found = try await find(press.id, api) { return try land(batch.id, found) }
            try await refuse(batch.id, words, instead: press.instead, api)
        default: throw Problem.unavailable
        }
    }

    private var stillHere: String { String(localized: "These photos couldn’t be sent. They’re still on this phone.") }
    private var sendAgain: String { String(localized: "These photos couldn’t be sent. Press the button to start again.") }

    /// Refused, so the one before still stands, unless it failed or was undone.
    private func refuse(_ id: UUID, _ words: String, instead: String?, _ api: API) async throws {
        var words = words
        if let instead, let first = try? await find(instead, api), first.state == .writing || first.state == .done {
            words += " " + String(localized: "Your first try still stands: see “Your last photos”.")
        }
        try refuse(id, words)
    }

    /// The post it was for isn't waiting any more and nothing was made: back
    /// to the first batch, as it is now. While nobody is looking at that, the
    /// reason and what they typed are kept until they do.
    private func giveBack(_ batch: PhotoBatch, to first: String, _ words: String?, _ api: API) throws {
        let why = words ?? String(localized: "That one isn’t waiting any more, so nothing new was made.")
        guard isVisible, let owner, batch.business == owner.business.id else { return try refuse(batch.id, why) }
        let top = root(of: first)
        forget(batch.id)
        remarks[top] = why
        led[batch.id] = top
        if !news.contains(top) { news.insert(top, at: 0) }
        Task { await fetch(top, owner, api) }
    }

    private func find(_ id: String, _ api: API) async throws -> PhotoAnswer? {
        let answer = try await api.answer("GET", "ours/photo-posts/\(id)")
        if answer.status == 404 { return nil }
        return try API.read(api.checked(answer).data)
    }

    /// A real no. It is the owner's again, and pressing once more is a new yes
    /// with a new id.
    private func refuse(_ id: UUID, _ words: String) throws {
        let before = self[id]
        try write(id) { $0.press = nil; $0.refusal = words }
        resumed.remove(id)
        if let before, before.press != nil { refused(before) }
    }

    /// The business it was for isn't theirs any more. The photos are the
    /// owner's again, for the business they open next.
    private func giveUp(_ id: UUID) {
        guard let batch = self[id] else { return }
        let words = String(localized: "These photos were for a business you no longer have access to, so nothing was made. You can use them for another one instead.")
        do {
            try write(id) {
                $0.photos = $0.photos.filter { $0.file != nil || $0.source != nil }.map { PhotoBatch.Photo(id: $0.id, source: $0.source, file: $0.file) }
                ($0.press, $0.before, $0.replaces, $0.question, $0.isOptional, $0.channels, $0.about) = (nil, nil, nil, nil, nil, nil, nil)
                $0.business = ""
                $0.refusal = words
            }
        } catch { return }
        resumed.remove(id)
        if self[id]?.photos.isEmpty == true {
            forget(id)
            notice = String(localized: "Your answer was for a business you no longer have access to, so nothing was made.")
        }
        if batch.press != nil { refused(batch) }
    }

    private func land(_ id: UUID, _ answer: PhotoAnswer) throws {
        guard let batch = self[id] else { return }
        // the photos aren't needed any more, and make room to write it down
        for name in batch.photos.compactMap(\.file) { store.drop(name, of: id) }
        try write(id) {
            $0.landed = true
            // it can be the one from before the owner took it back
            if let before = $0.before?.press, before.id == answer.id { $0.press = before }
            $0.before = nil
            for place in $0.photos.indices { $0.photos[place].file = nil }
        }
        resumed.remove(id)
        guard let owner, batch.business == owner.business.id else { return }
        // it takes the place of the post it is about
        if let place = batch.replaces {
            answers[place.batch]?.posts.removeAll { $0.key == place.post }
            if answers[place.batch]?.again.contains(answer.id) == false { answers[place.batch]?.again.append(answer.id) }
        }
        keep(answer, for: owner)
        let top = root(of: answer.id)
        led[id] = top
        remarks[top] = nil
        if top != answer.id, let api { Task { await fetch(top, owner, api) } }
        follow()
    }

    // MARK: Following what is being written

    private func follow() {
        guard isVisible, watch == nil, !writing.isEmpty, let owner, let api else { return }
        watch = Task {
            var wait = 3.0
            follow: while !Task.isCancelled, isOpen(owner), !writing.isEmpty {
                do { try await pause(wait) } catch { return }
                for answer in writing where !Task.isCancelled && isOpen(owner) {
                    let problem = await fetch(answer.id, owner, api)
                    if problem == .signedOut || problem == .businessGone { break follow }
                }
                wait = min(wait + 0.5, 10)
            }
            if !Task.isCancelled { watch = nil }
        }
    }

    // MARK: After

    /// Undoes it, or decides about one post. Nothing when it worked, or why not.
    @discardableResult
    func act(_ id: String, _ what: String) async -> Problem? {
        guard let owner, let api else { return .signedOut }
        let top = root(of: id)
        remarks[top] = nil
        // they said yes to leaving out what isn't scheduled: by now one of them may be
        if what == "undo", result(top)?.canLeaveAll == true {
            let lost = await fetch(top, owner, api)
            guard isOpen(owner) else { return nil }
            let isUndone = answers[top]?.state == .undone
            if lost != nil || result(top)?.canLeaveAll != true, !isUndone {
                remarks[top] = lost?.words ?? PhotoWords.changedMeanwhile
                return lost ?? .changed
            }
        }
        var problem: Problem?
        do {
            let done = try await api.answer("POST", "ours/photo-posts/\(id)/\(what)")
            if let words = API.told(done) { throw Problem.refused(words, status: done.status) }
            // switched off, it has no words for the owner
            if done.status == 404 { throw Problem.unavailable }
            let data = try api.checked(done).data
            // the answer is the batch as it is now; without one, ask
            if let answer: PhotoAnswer = try? API.read(data) { keep(answer, for: owner) } else { await fetch(id, owner, api) }
        } catch {
            problem = Problem(error)
            await fetch(top, owner, api)
        }
        // they are looking at something else by now
        guard isOpen(owner) else { return nil }
        // only the answer was lost
        if let lost = problem, !lost.isRefusal, isDone(id, what) { problem = nil }
        if let problem { remarks[top] = problem.words }
        if answers[id]?.state == .undone, let batch = batch(of: id) { forget(batch.id) }
        changed()
        return problem
    }

    private func isDone(_ id: String, _ what: String) -> Bool {
        guard let answer = answers[id] else { return false }
        if what == "undo" { return answer.state == .undone && answer.still ?? 0 == 0 }
        guard let post = answer.posts.first(where: { what.hasPrefix("posts/\($0.key)/") }) else { return true }
        return post.held == nil && !post.isRefused
    }

    func reload(_ id: String) async { if let owner, let api { await fetch(id, owner, api) } }
}
