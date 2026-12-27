import Foundation

extension AppModel {
    /// Says how a save ended, wherever it was pressed.
    func tell(_ done: Composer.Done) {
        switch done {
        case .saved(.draft, _): say(String(localized: "Saved in your drafts"))
        case .saved(.now, _): say(String(localized: "On its way"))
        case .saved(.update, _): say(String(localized: "Changes saved"))
        case .saved(.schedule, let date): say(date.map { String(localized: "Scheduled for \(When().near($0))") } ?? String(localized: "Scheduled"))
        case .leave: break
        }
    }

    /// Sends a saved post on exactly as it is: approved, posted now or tried
    /// again. Answers with what is in the way, if anything.
    func send(_ post: PostGroup, as kind: SaveKind) async -> [String] {
        guard let business else { return [] }
        var draft = Draft(same: post, business: business.id)
        if kind == .now { draft.timing = .now }
        let composer = Composer(draft, model: self)
        await composer.save(kind)
        if let done = composer.done {
            tell(done)
            return []
        }
        if composer.draft.unsure != nil {
            // the same screen as for any other post we couldn't confirm
            writing = composer.draft
            return []
        }
        DraftStore.shared.remove(composer.draft.id)
        if composer.isStale {
            changed()
            return [String(localized: "This post was changed since you opened it. Read it again first.")]
        }
        return composer.problems
    }
}
