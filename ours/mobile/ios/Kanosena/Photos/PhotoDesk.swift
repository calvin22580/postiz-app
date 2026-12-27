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

    let store: PhotoStore
    @ObservationIgnored private var api: API?
    @ObservationIgnored private var cache: DiskCache?
    @ObservationIgnored private var loads: [UUID: Load] = [:]
    @ObservationIgnored private var work: [UUID: Task<Void, Never>] = [:]
    @ObservationIgnored private var watch: Task<Void, Never>?
    /// Keeps the phone from stopping us straight away; ends when called.
    @ObservationIgnored var hold: () -> () -> Void = { {} }
    /// Posts were made, moved or taken away.
    @ObservationIgnored var changed: () -> Void = {}
    @ObservationIgnored var now: () -> Date = { .now }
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
        }
        if new.person != owner?.person || new.business.id != owner?.business.id {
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
    }

    private func stop() {
        for task in work.values { task.cancel() }
        work = [:]
        watch?.cancel()
        watch = nil
        loads = [:]
    }

    /// The server under the business a batch was made for, and only while the
    /// person who made it is the one signed in.
    private func api(for batch: PhotoBatch) -> API? {
        guard let owner, owner.person == batch.person, var api, api.token != nil else { return nil }
        api.business = batch.business
        return api
    }

    // MARK: What there is

    /// Reads what is on the phone, goes on with it, and asks the server for the rest.
    func refresh() async {
        carryOn()
        await loadSetup()
        guard let owner, let api, let setup else { return }
        for batch in setup.batches where batch.state != .undone && answers[batch.id]?.state != batch.state {
            guard batch.state == .writing || store.isNews(batch, for: owner) else { continue }
            await fetch(root(of: batch.id), api)
        }
        for batch in batches where batch.landed && batch.business == owner.business.id {
            if let id = batch.press?.id, answers[id] == nil { await fetch(id, api) }
        }
        follow()
    }

    func loadSetup() async {
        guard let api, let owner else { return }
        let source = Source(api: api, cache: cache)
        if setup == nil, let kept: PhotoSetup = try? await source.offline.get("ours/photo-posts") { setup = kept }
        do {
            let new: PhotoSetup = try await source.get("ours/photo-posts")
            guard owner.business == self.owner?.business else { return }
            setup = new
            setupProblem = nil
        } catch {
            guard owner.business == self.owner?.business else { return }
            setupProblem = Problem(error)
            // a server that has never heard of it
            if case .refused(_, 404) = Problem(error) { setup = nil }
        }
    }

    /// The batch, and those that answer its questions with it.
    private func fetch(_ id: String, _ api: API) async {
        let business = owner?.business.id
        do {
            var found = [try await api.photoPosts(id)], next = 0
            while next < found.count {
                for answer in found[next].again where !found.contains(where: { $0.id == answer }) {
                    if let one = try? await api.photoPosts(answer) { found.append(one) }
                }
                next += 1
            }
            if owner?.business.id == business { for answer in found { keep(answer) } }
        } catch Problem.refused(_, 404) {
            for batch in batches where batch.landed && batch.press?.id == id { forget(batch.id) }
        } catch {}
    }

    private func keep(_ answer: PhotoAnswer) {
        let before = answers[answer.id]?.state, top = root(of: answer.id)
        answers[answer.id] = answer
        if answer.state == .undone {
            news.removeAll { $0 == answer.id }
            // those that answered it were undone with it
            for (id, other) in answers where id != answer.id && other.state != .undone && root(of: id) == answer.id { answers[id] = nil }
        }
        guard answer.state == .done || answer.state == .failed, before != .done, before != .failed else { return }
        let isNew = owner.map { !news.contains(top) && !store.wasLooked(at: answer.id, for: $0) } ?? false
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

    /// On the phone and not with the server yet, for the business that is open.
    var unsent: [PhotoBatch] { batches.filter { !$0.landed && $0.business == owner?.business.id } }
    var writing: [PhotoAnswer] { answers.values.filter { $0.state == .writing }.sorted { $0.id < $1.id } }
    /// Undone, but the calendar wouldn't let go of all of it.
    var stuck: [PhotoResult] { answers.keys.sorted().compactMap(result).filter { $0.still > 0 } }
    subscript(_ id: UUID) -> PhotoBatch? { batches.first { $0.id == id } }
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
        for load in photos {
            let photo = PhotoBatch.Photo()
            batch.photos.append(photo)
            loads[photo.id] = load
        }
        return add(batch)
    }

    /// The same photos again, for a post that was held back or a batch that
    /// didn't work. They are with the server already.
    func begin(again photos: [PostMedia], note: String = "", channels: [String]? = nil, replaces: PhotoBatch.Place? = nil, question: String? = nil) -> UUID? {
        guard let owner, !photos.isEmpty else { return nil }
        var batch = PhotoBatch(person: owner.person, business: owner.business.id)
        batch.photos = photos.map { PhotoBatch.Photo(uploaded: $0) }
        batch.note = note
        batch.channels = channels
        batch.replaces = replaces
        batch.question = question
        return add(batch)
    }

    private func add(_ batch: PhotoBatch) -> UUID {
        batches.append(batch)
        do { try store.keep(batch) } catch { troubles[batch.id] = Problem(error) }
        start(batch.id)
        return batch.id
    }

    /// Changes what the owner can still change. After the button was pressed
    /// that is nothing.
    func change(_ id: UUID, _ edit: (inout PhotoBatch) -> Void) {
        catchUp(id)
        guard self[id]?.press == nil else { return }
        write(id) { edit(&$0); $0.refusal = nil }
    }

    func remove(_ photo: UUID, from id: UUID) {
        guard let batch = self[id], batch.press == nil, let gone = batch.photos.first(where: { $0.id == photo }) else { return }
        loads[photo] = nil
        change(id) { $0.photos.removeAll { $0.id == photo } }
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
        store.remove(id)
    }

    /// The app and the share sheet can have the same one open. A yes that was
    /// given in the other, or that the server has it, is never written over.
    private func catchUp(_ id: UUID) {
        guard let place = batches.firstIndex(where: { $0.id == id }), let kept = store.kept(id) else { return }
        if kept.press != nil && batches[place].press == nil || kept.landed && !batches[place].landed { batches[place] = kept }
    }

    @discardableResult
    private func write(_ id: UUID, _ edit: (inout PhotoBatch) -> Void) -> Bool {
        catchUp(id)
        guard let place = batches.firstIndex(where: { $0.id == id }) else { return false }
        var new = batches[place]
        edit(&new)
        guard new != batches[place] else { return true }
        do { try store.keep(new) } catch {
            troubles[id] = .full
            return false
        }
        batches[place] = new
        return true
    }

    // MARK: What will be sent

    /// What is chosen now: the owner's own choice, or the usual ones.
    func channels(of batch: PhotoBatch) -> [String] {
        let usable = setup?.channels.filter { $0.why == nil } ?? []
        guard let chosen = batch.channels else { return usable.filter(\.chosen).map(\.id) }
        return usable.filter { chosen.contains($0.id) }.map(\.id)
    }
    func everyDays(of batch: PhotoBatch) -> Int { batch.everyDays ?? setup?.everyDays ?? 1 }
    func askPeople(of batch: PhotoBatch) -> Bool { batch.askPeople ?? setup?.askPeople ?? true }
    /// Nothing when the business is known already.
    func about(of batch: PhotoBatch) -> String? { setup?.about == nil ? nil : batch.about ?? "" }

    enum Missing: Equatable { case setup, photos, about, channels, words }

    func missing(_ batch: PhotoBatch) -> Missing? {
        if setup == nil { return .setup }
        if !batch.isReady { return .photos }
        if let about = about(of: batch), about.trimmingCharacters(in: .whitespacesAndNewlines).count < 3 { return .about }
        if channels(of: batch).isEmpty, batch.replaces == nil || batch.channels != nil { return .channels }
        if batch.question != nil, batch.note.isBlank { return .words }
        return nil
    }

    /// The owner's yes. Only ever called by their own press: what they saw is
    /// fixed and written down before anything is asked of the server.
    func press(_ id: UUID) {
        catchUp(id)
        guard let batch = self[id], batch.press == nil, missing(batch) == nil else { return }
        // an answer goes where the first batch went, unless the owner chose otherwise
        let isAnswer = batch.replaces != nil
        let press = PhotoBatch.Press(
            id: UUID().uuidString.lowercased(), at: now(), zone: TimeZone.autoupdatingCurrent.identifier,
            about: about(of: batch)?.trimmingCharacters(in: .whitespacesAndNewlines),
            channels: isAnswer && batch.channels == nil ? nil : channels(of: batch),
            everyDays: isAnswer ? batch.everyDays : everyDays(of: batch), askPeople: isAnswer ? batch.askPeople : askPeople(of: batch))
        guard write(id, { $0.press = press; $0.refusal = nil }) else { return }
        start(id)
    }

    // MARK: Sending

    /// Everything on this phone that isn't finished yet.
    func carryOn() {
        guard let owner else { return }
        let kept = store.all(person: owner.person)
        // the share sheet may have added, sent or removed some
        batches.removeAll { mine in work[mine.id] == nil && !kept.contains { $0.id == mine.id } }
        for batch in kept where work[batch.id] == nil {
            if let place = batches.firstIndex(where: { $0.id == batch.id }) { batches[place] = batch } else {
                batches.append(batch)
                if batch.press != nil, !batch.landed { resumed.insert(batch.id) }
            }
            // a photo that never got here is gone
            if batch.press == nil {
                let lost = batch.photos.filter { $0.source == nil && $0.file == nil && $0.uploaded == nil && loads[$0.id] == nil }.map(\.id)
                if lost.count == batch.photos.count { forget(batch.id); continue }
                if !lost.isEmpty { write(batch.id) { $0.photos.removeAll { lost.contains($0.id) } } }
            }
            if !batch.landed { start(batch.id) } else if now().timeIntervalSince(batch.made) > 7 * Self.longestWait { forget(batch.id) }
        }
    }

    func tryAgain(_ id: UUID) {
        work.removeValue(forKey: id)?.cancel()
        start(id)
    }

    /// Anything the owner said yes to that isn't with the server.
    var isUnfinished: Bool { batches.contains { $0.press != nil && !$0.landed } }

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
                troubles[id] = nil
                wait = 2
                if self[id]?.press == nil, self[id]?.refusal != nil { return }
            } catch {
                if Task.isCancelled || self[id] == nil { return }
                let problem = Problem(error)
                switch problem {
                case .refused(let words, _):
                    if self[id]?.press == nil { troubles[id] = problem } else { refuse(id, words) }
                    return
                case .signedOut, .businessGone, .full:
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
                write(photo.id, of: id) { $0.source = name }
                source = name
            }
            guard let source else { throw Problem.unreadable }
            let name = try await MediaFile.prepare(store.file(source, of: id), in: store.file("", of: id))
            loads[photo.id] = nil
            guard self[id]?.photos.contains(where: { $0.id == photo.id }) == true else { return store.drop(name, of: id) }
            write(photo.id, of: id) { $0.file = name; $0.source = nil }
            store.drop(source, of: id)
        } catch where !Task.isCancelled && Problem(error) != .full {
            // the rest can go without it, and the screen says so
            guard self[id]?.photos.contains(where: { $0.id == photo.id }) == true else { return }
            remove(photo.id, from: id)
            leftOut[id, default: 0] += 1
        }
    }

    private func upload(_ photo: PhotoBatch.Photo, of id: UUID, _ api: API) async throws {
        guard let name = photo.file else { throw Problem.unreadable }
        let saved = try await api.upload(store.file(name, of: id))
        write(photo.id, of: id) { $0.uploaded = saved }
    }

    private func write(_ photo: UUID, of id: UUID, _ edit: (inout PhotoBatch.Photo) -> Void) {
        write(id) { batch in
            if let place = batch.photos.firstIndex(where: { $0.id == photo }) { edit(&batch.photos[place]) }
        }
    }

    /// Asks for the posts. The server makes one batch for one id, however
    /// often it hears it, and the id is written down before it is first used.
    private func ask(_ batch: PhotoBatch, _ api: API) async throws {
        guard let press = batch.press else { return }
        let isOld = now().timeIntervalSince(press.at) > Self.longestWait
        if press.tried || isOld {
            if let found = try await find(press.id, api) { return land(batch.id, found) }
            if isOld { return refuse(batch.id, String(localized: "There was no connection for over a day, so nothing was made. Do you still want these posts?")) }
        }
        guard write(batch.id, { $0.press?.tried = true }) else { throw Problem.full }
        let answer = try await api.send(batch)
        switch answer.status {
        case 200..<300:
            // one that broke off half way is no answer: it is asked for again
            land(batch.id, try API.read(answer.data))
        case 404 where batch.replaces != nil, 409:
            // someone has this id already: show it, or let the owner start again
            if let found = try await find(press.id, api) { return land(batch.id, found) }
            if let first = batch.replaces?.batch, try await find(first, api) != nil {
                return giveBack(batch, to: first, API.message(answer.data), api)
            }
            refuse(batch.id, batch.replaces == nil ? String(localized: "These photos couldn’t be sent. Press the button to start again.") : String(localized: "These photos couldn’t be sent. They’re still on this phone."))
        case 401: try api.checked(answer)
        case 403 where answer.headers["reload"] == "true": try api.checked(answer)
        case 408, 425: throw Problem.unavailable
        case 400..<500:
            let words = API.message(answer.data).flatMap { answer.status == 404 ? nil : $0 }
            // a photo the server no longer has goes up again
            if answer.status == 400 { write(batch.id) { for place in $0.photos.indices where $0.photos[place].file != nil { $0.photos[place].uploaded = nil } } }
            refuse(batch.id, words ?? String(localized: "These photos couldn’t be sent. They’re still on this phone."))
        case 503:
            // with a reason nothing was made, and trying by itself won't help
            guard let words = API.reason(answer) else { throw Problem.unavailable }
            if let found = try await find(press.id, api) { return land(batch.id, found) }
            refuse(batch.id, words)
        default: throw Problem.unavailable
        }
    }

    /// The post it was for isn't waiting any more and nothing was made: back
    /// to the first batch, as it is now.
    private func giveBack(_ batch: PhotoBatch, to first: String, _ words: String?, _ api: API) {
        let top = root(of: first)
        forget(batch.id)
        guard batch.business == owner?.business.id else { return }
        remarks[top] = words ?? String(localized: "That one isn’t waiting any more, so nothing new was made.")
        led[batch.id] = top
        if !news.contains(top) { news.insert(top, at: 0) }
        Task { await fetch(top, api) }
    }

    private func find(_ id: String, _ api: API) async throws -> PhotoAnswer? {
        let answer = try await api.answer("GET", "ours/photo-posts/\(id)")
        if answer.status == 404 { return nil }
        return try API.read(api.checked(answer).data)
    }

    /// A real no. It is the owner's again, and pressing once more is a new yes
    /// with a new id.
    private func refuse(_ id: UUID, _ words: String) {
        write(id) { $0.press = nil; $0.refusal = words }
        resumed.remove(id)
    }

    private func land(_ id: UUID, _ answer: PhotoAnswer) {
        guard let batch = self[id] else { return }
        write(id) { $0.landed = true; for place in $0.photos.indices { $0.photos[place].file = nil } }
        for name in batch.photos.compactMap(\.file) { store.drop(name, of: id) }
        resumed.remove(id)
        guard batch.business == owner?.business.id else { return }
        // it takes the place of the post it is about
        if let place = batch.replaces {
            answers[place.batch]?.posts.removeAll { $0.key == place.post }
            if answers[place.batch]?.again.contains(answer.id) == false { answers[place.batch]?.again.append(answer.id) }
        }
        keep(answer)
        let top = root(of: answer.id)
        led[id] = top
        remarks[top] = nil
        if top != answer.id, let api { Task { await fetch(top, api) } }
        follow()
    }

    // MARK: Following what is being written

    private func follow() {
        guard watch == nil, !writing.isEmpty else { return }
        watch = Task {
            var wait = 3.0
            while !Task.isCancelled, let api, let owner, !writing.isEmpty {
                do { try await pause(wait) } catch { return }
                for answer in writing where self.owner == owner { await fetch(answer.id, api) }
                wait = min(wait + 0.5, 10)
            }
            if !Task.isCancelled { watch = nil }
        }
    }

    // MARK: After

    /// Undoes it, or decides about one post. Nothing when it worked, or why not.
    @discardableResult
    func act(_ id: String, _ what: String) async -> Problem? {
        guard let api else { return .signedOut }
        let top = root(of: id)
        remarks[top] = nil
        do {
            let done = try await api.answer("POST", "ours/photo-posts/\(id)/\(what)")
            // the calendar wouldn't let go of all of it, and says so
            if done.status == 503, let words = API.reason(done) { throw Problem.refused(words, status: 503) }
            // the answer is the batch as it is now; without one, ask
            if let answer: PhotoAnswer = try? API.read(api.checked(done).data) { keep(answer) } else { await fetch(id, api) }
            if answers[id]?.state == .undone, let batch = batch(of: id) { forget(batch.id) }
            changed()
            return nil
        } catch {
            await fetch(top, api)
            remarks[top] = Problem(error).words
            changed()
            return Problem(error)
        }
    }

    func reload(_ id: String) async { if let api { await fetch(id, api) } }
}
