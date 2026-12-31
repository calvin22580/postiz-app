import Foundation

extension AppModel {
    /// Says how a save ended, wherever it was pressed.
    func tell(_ done: Composer.Done) {
        switch done {
        case .saved(.draft, _): say(String(localized: "Saved in your drafts"))
        case .saved(.now, _): say(String(localized: "On its way"))
        case .saved(.update, _): say(String(localized: "Changes saved"))
        case .saved(.schedule, let date): say(date.map { String(localized: "Scheduled for \(When().near($0))") } ?? String(localized: "Scheduled"))
        case .waiting: say(String(localized: "Saved. It goes out once your business’s owner says yes."))
        case .savedBefore: say(String(localized: "It was saved. You’ll find it in Queue."))
        case .leave: break
        }
    }

    /// Sends a saved post on exactly as it is: approved, posted now or tried
    /// again. Answers with what is in the way, if anything.
    func send(_ post: PostGroup, as kind: SaveKind) async -> [String] {
        guard let business else { return [] }
        // pressed before, and not settled yet
        if let same = live(resending: post.group) {
            guard same.step == .writing else { return [String(localized: "This post is still being sent. Give it a moment.")] }
            writing = same
            return []
        }
        var draft = Draft(same: post, business: business.id)
        if kind == .now { draft.timing = .now }
        guard let composer = composer(for: draft) else { return [] }
        await composer.save(kind)
        guard composer.done == nil, !composer.isOver else { return [] }
        if composer.draft.unsure != nil {
            // the same screen as for any other post we couldn't confirm
            if writing == nil, self.business == business { writing = composer }
            return []
        }
        let problems = composer.isStale ? [Problem.changed.words] : composer.problems
        composer.throwAway()
        changed()
        return problems
    }
}
