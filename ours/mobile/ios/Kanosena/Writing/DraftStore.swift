import Foundation

/// The drafts on this phone and their photos and videos. They stay until
/// they are saved to the server or the owner throws them away, also after
/// signing out.
struct DraftStore: Sendable {
    static let shared = DraftStore(root: URL.applicationSupportDirectory.appending(path: "drafts"))
    let root: URL
    /// Everything in turn, so a late change never lands after the draft was removed.
    private let line = DispatchQueue(label: "com.kanosena.drafts")

    /// What was read, until a draft changes: Home asks for it at every redraw. Only touched in turn.
    private final class Memory: @unchecked Sendable { var drafts: [String: [Draft]] = [:] }
    private let memory = Memory()

    init(root: URL) { self.root = root }

    private func folder(_ id: UUID) -> URL { root.appending(path: id.uuidString) }
    func file(_ name: String, of id: UUID) -> URL { folder(id).appending(path: name) }

    func keep(_ draft: Draft) throws { try line.sync { try write(draft) } }

    /// The same without waiting for the disk, for every letter that is typed.
    func keepSoon(_ draft: Draft, _ done: @escaping @Sendable (_ worked: Bool) -> Void) {
        line.async { done((try? write(draft)) != nil) }
    }

    private func write(_ draft: Draft) throws {
        memory.drafts[draft.business] = nil
        try FileManager.default.createDirectory(at: folder(draft.id), withIntermediateDirectories: true)
        try JSONEncoder().encode(draft).write(to: file("draft.json", of: draft.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Moves a file from elsewhere on the phone into the draft's folder.
    func take(_ source: URL, as name: String, for id: UUID) throws {
        try line.sync {
            try FileManager.default.createDirectory(at: folder(id), withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: source, to: file(name, of: id))
        }
    }

    /// Removes one file, after the draft that no longer names it was kept.
    func drop(_ name: String, of id: UUID) { line.async { try? FileManager.default.removeItem(at: file(name, of: id)) } }

    func remove(_ id: UUID) { line.sync { memory.drafts = [:]; try? FileManager.default.removeItem(at: folder(id)) } }

    /// Newest first. Those from before we wrote down whose they are, are everyone's.
    func all(business: String, person: String? = nil) -> [Draft] { line.sync { known(business) }.filter { $0.person == nil || $0.person == person } }

    private func known(_ business: String) -> [Draft] {
        if let drafts = memory.drafts[business] { return drafts }
        let drafts = read(business)
        memory.drafts[business] = drafts
        return drafts
    }

    private func read(_ business: String) -> [Draft] {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return folders.compactMap { folder -> (Draft, Date)? in
            let file = folder.appending(path: "draft.json")
            guard let data = try? Data(contentsOf: file), let draft = try? JSONDecoder().decode(Draft.self, from: data), draft.business == business else { return nil }
            let date = try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            return (draft, date ?? .distantPast)
        }
        .sorted { $0.1 > $1.1 }.map(\.0)
    }
}
