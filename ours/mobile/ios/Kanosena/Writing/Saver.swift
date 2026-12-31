import Foundation

/// How a save ended, in the only three ways there are.
enum Saved: Equatable, Sendable {
    /// Every channel's post is on the server. The draft can go. `waiting` is
    /// for the business's owner to say yes first, and nil when the server only
    /// told us that an earlier press had worked.
    case yes(waiting: Bool? = false)
    /// Not saved, apart from the channels in `saved`. The draft has the others,
    /// and can be changed and saved again.
    case no(Refusal, saved: [String] = [])
    /// It may have worked. Only the very same save may be sent again.
    case unsure

    enum Refusal: Equatable, Sendable {
        case reason(String?)
        /// Someone changed the post since it was opened.
        case changed
        case signedOut, businessGone
    }
}

/// Saves a post once, however often it is sent and whatever happens to the
/// connection (ours/docs/phone-apps.md, "Saving a post, once").
struct Saver: Sendable {
    let send: @Sendable (Data) async throws -> Answer
    /// Writes the draft to the phone. Always before anything is sent, so an
    /// app that is closed halfway still knows what may have been saved.
    let keep: @Sendable (Draft) async throws -> Void

    /// The first press. Nothing may be missing from the draft.
    func save(_ draft: Draft, as kind: SaveKind, known: [Channel], overview: PhoneOverview?, now: Date = .now) async throws -> (Draft, Saved) {
        guard draft.unsure == nil else { return try await again(draft) }
        let ids = Dictionary(uniqueKeysWithValues: draft.channels.map { ($0, UUID().uuidString.lowercased()) })
        var draft = draft
        draft.unsure = Attempt(kind: kind, channels: draft.channels, body: draft.body(kind, saveIds: ids, known: known, overview: overview, now: now))
        return try await attempt(draft, first: true)
    }

    /// "Try again", after a save that may have worked.
    func again(_ draft: Draft) async throws -> (Draft, Saved) { try await attempt(draft, first: false) }

    private func attempt(_ start: Draft, first: Bool) async throws -> (Draft, Saved) {
        var draft = start, first = first
        while let tried = draft.unsure {
            try await keep(draft)
            let answer: Answer
            do { answer = try await send(Self.encoder.encode(tried.body)) } catch let error as Unsent where first {
                // as it was before the press: it never left this phone
                draft.unsure = nil
                try await keep(draft)
                throw error
            } catch { return (draft, .unsure) }
            switch Self.judge(answer, to: tried, original: draft.original?.parts.first?.id, first: first) {
            case .settled(let saved):
                if case .no(let why, _) = saved {
                    draft.unsure = nil
                    try await keep(draft)
                    return (draft, .no(why, saved: tried.saved ?? []))
                }
                return (draft, saved)
            case .partly(let done):
                // these had worked: only the others are still to be saved, as they were
                let left = tried.channels.filter { !done.contains($0) }
                if left.isEmpty { return (draft, .yes(waiting: nil)) }
                draft.channels = left
                draft.unsure = tried.only(left)
                first = false
            }
        }
        return (draft, .unsure)
    }

    private static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return encoder
    }()

    enum Verdict: Equatable { case settled(Saved), partly([String]) }

    private struct Receipt: Decodable { let postId: String?, integration: String?, waiting: Bool? }
    private struct Told: Decodable {
        let calendarAlreadySaved, calendarStale, calendarRefused: Bool?
        let savedIntegrationIds: [String]?
    }

    /// What an answer to POST /posts means. Channels are saved one after the
    /// other, so with several of them most refusals say nothing about the
    /// rest. After an answer that never came (`first` is false) a refusal
    /// counts only when the server gives it after looking for that earlier save.
    static func judge(_ answer: Answer, to attempt: Attempt, original: String?, first: Bool) -> Verdict {
        let single = attempt.channels.count == 1
        if (200..<300).contains(answer.status) {
            let receipts = (try? JSONDecoder().decode([Receipt].self, from: answer.data)) ?? []
            let posts = receipts.compactMap(\.postId).filter { !$0.isEmpty }
            let complete = receipts.count == attempt.channels.count && Set(posts).count == receipts.count
                && Set(receipts.compactMap(\.integration)) == Set(attempt.channels)
                && (original.map(posts.contains) ?? true)
            return .settled(complete ? .yes(waiting: receipts.contains { $0.waiting == true }) : .unsure)
        }
        let told = try? JSONDecoder().decode(Told.self, from: answer.data)
        let refused = told?.calendarRefused == true
        if answer.status == 409, told?.calendarAlreadySaved == true {
            guard let ids = told?.savedIntegrationIds else { return .settled(single ? .yes(waiting: nil) : .unsure) }
            let known = !ids.isEmpty && Set(ids).count == ids.count && Set(ids).isSubset(of: attempt.channels)
            return known ? .partly(ids) : .settled(.unsure)
        }
        if answer.status == 409, told?.calendarStale == true { return .settled(single || refused ? .no(.changed) : .unsure) }
        if refused, answer.status == 400 || answer.status == 403 { return .settled(.no(.reason(API.message(answer.data)))) }
        guard first else { return .settled(.unsure) }
        switch API.problem(answer) {
        case .signedOut: return .settled(.no(.signedOut))
        case .businessGone: return .settled(.no(.businessGone))
        default: break
        }
        if [402, 406].contains(answer.status) || single && [400, 403, 404, 422].contains(answer.status) {
            return .settled(.no(.reason(API.message(answer.data))))
        }
        return .settled(.unsure)
    }
}

extension Attempt {
    fileprivate func only(_ left: [String]) -> Attempt {
        guard case .object(var body) = body, case .array(let posts)? = body["posts"] else { return self }
        body["posts"] = .array(posts.filter { post in
            guard case .object(let fields) = post, case .object(let channel)? = fields["integration"], let id = channel["id"]?.string else { return false }
            return left.contains(id)
        })
        return Attempt(kind: kind, channels: left, body: .object(body), saved: (saved ?? []) + channels.filter { !left.contains($0) })
    }
}
