import Foundation
import Observation

/// What one screen shows: the last content it got, when that was, and what
/// went wrong since. Content stays on screen while it is loaded again.
@MainActor @Observable
final class Loader<Value: Sendable> {
    private(set) var value: Value?
    private(set) var updated: Date?
    private(set) var problem: Problem?
    private(set) var isLoading = false
    @ObservationIgnored private var turn = 0

    /// Nothing to show yet, and nothing wrong yet either.
    var isFirstLoad: Bool { value == nil && problem == nil }

    func load(_ work: @Sendable () async throws -> Value) async {
        turn += 1
        let mine = turn
        isLoading = true
        do {
            let new = try await work()
            guard mine == turn else { return }
            value = new
            updated = .now
            problem = nil
        } catch {
            guard mine == turn else { return }
            // leaving the screen isn't a problem to tell anyone about
            if !(error is CancellationError || (error as? URLError)?.code == .cancelled) { problem = Problem(error) }
        }
        isLoading = false
    }

    /// Shows what was kept on this phone, until something newer arrives.
    func show(_ kept: Value, from date: Date) {
        guard value == nil else { return }
        value = kept
        updated = date
    }

    func forget() {
        turn += 1
        value = nil
        updated = nil
        problem = nil
        isLoading = false
    }

    func change(_ edit: (inout Value) -> Void) {
        guard var new = value else { return }
        edit(&new)
        value = new
    }
}

extension Loader where Value: Decodable {
    /// What was kept on this phone first, until the server has answered.
    func read(_ source: Source, _ path: String, _ query: [String: String] = [:], keep name: String? = nil, tidy: @Sendable @escaping (Value) -> Value = { $0 }) async {
        let name = name ?? path
        if value == nil {
            let kept: Value? = try? await source.offline.get(path, keep: name)
            // another choice was made meanwhile: this isn't what the screen is about any more
            guard !Task.isCancelled else { return }
            if let kept, let date = source.cache?.load(name)?.date { show(tidy(kept), from: date) }
        }
        guard !Task.isCancelled else { return }
        await load { tidy(try await source.get(path, query, keep: name)) }
    }
}
